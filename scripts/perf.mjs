// 성능 측정: 고정 시드로 0→80세 자동 진행 한 판의 시간.
//   npm run perf               — 시드 3개 × 반복, 중앙값 출력
//   npm run perf -- --npc 10   — 인물 풀을 앞 N명으로 줄여서
//   npm run perf -- --profile  — 한 판을 CPU 프로파일(.cpuprofile)로 저장 (node --cpu-prof)
import { performance } from 'node:perf_hooks';
import { data as full } from './node-data.mjs';
import { createGame } from '../src/engine/game.js';

const arg = (name, def) => {
  const i = process.argv.indexOf(`--${name}`);
  return i < 0 ? def : Number(process.argv[i + 1]);
};
const npcN = arg('npc', 0);
const runs = arg('runs', 3);
const seeds = [20270101, 777, 4242];
const data = npcN ? { ...full, npcs: { ...full.npcs, npcs: full.npcs.npcs.slice(0, npcN) } } : full;

export function playOnce(seed) {
  const t0 = performance.now();
  const g = createGame({ data });
  g.newGame({ seed });
  const t1 = performance.now();
  g.runUntil((s) => s.time.age >= 80, { maxTurns: 100000 });
  const t2 = performance.now();
  return { ms: t2 - t0, setup: t1 - t0, turns: g.state.turn };
}

playOnce(1); // 워밍업(JIT)
const times = [];
for (let r = 0; r < runs; r++) for (const s of seeds) times.push(playOnce(s));
const ms = times.map((t) => t.ms).sort((a, b) => a - b);
const med = ms[Math.floor(ms.length / 2)];
console.log(`인물 ${data.npcs.npcs.length}명 · 0→80세 한 판: 중앙값 ${(med / 1000).toFixed(3)}초 (최소 ${(ms[0] / 1000).toFixed(3)} · 최대 ${(ms.at(-1) / 1000).toFixed(3)}, ${times.length}판, 준비 ${Math.round(times.reduce((a, t) => a + t.setup, 0) / times.length)}ms, 평균 ${Math.round(times.reduce((a, t) => a + t.turns, 0) / times.length)}턴)`);
