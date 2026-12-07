// 성능 예산: 인물 풀 100명 기준 0→80세 한 판(자동 진행)이 로컬 0.6초, CI 1.5초 이하. 측정 상세는 npm run perf.
// npm test는 이 파일을 다른 테스트가 끝난 뒤 따로 돌린다(병렬 실행과 시간 다툼 방지). 예산 바꾸기: PERF_BUDGET=0.8 npm test
// 워밍업 1판 뒤 시드 3개를 2번씩 돌린 중앙값으로 잰다(JIT·GC 흔들림 완화).
import { describe, it, expect } from 'vitest';
import { performance } from 'node:perf_hooks';
import { createGame } from '../src/engine/game.js';
import { data } from '../src/data/bundle.js';

const BUDGET = process.env.CI ? 1.5 : Number(process.env.PERF_BUDGET ?? 0.6);
const SEEDS = [20270101, 777, 4242];

function playOnce(seed) {
  const t0 = performance.now();
  const g = createGame({ data });
  g.newGame({ seed });
  g.runUntil((s) => s.time.age >= 80, { maxTurns: 100000 });
  return (performance.now() - t0) / 1000;
}

describe('성능 예산', () => {
  it(`인물 ${data.npcs.npcs.length}명 · 0→80세 한 판 중앙값 ≤ ${BUDGET}초`, () => {
    expect(data.npcs.npcs.length).toBeGreaterThanOrEqual(100);
    playOnce(1);
    const t = [];
    for (let r = 0; r < 2; r++) for (const s of SEEDS) t.push(playOnce(s));
    t.sort((a, b) => a - b);
    const med = t[Math.floor(t.length / 2)];
    console.log(`성능: 0→80세 한 판 중앙값 ${med.toFixed(3)}초 (최소 ${t[0].toFixed(3)} · 최대 ${t.at(-1).toFixed(3)})`);
    expect(med).toBeLessThanOrEqual(BUDGET);
  }, 120000);
});
