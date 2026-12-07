// 결정성 스냅샷: 같은 시드 → 같은 결과. 성능 리팩터링(캐시·인덱스·더티 플래그) 전후로 결과가 같아야 한다.
// 콘텐츠·밸런스를 바꿔 결과가 달라지는 게 의도라면 `npx vitest run tests/determinism.test.js -u`로 갱신하고 커밋 메시지에 적는다.
import { describe, it, expect } from 'vitest';
import { createHash } from 'node:crypto';
import { makeGame } from './helpers.js';
import { fastForward } from '../src/engine/systems/pacing.js';

const hash = (v) => createHash('sha1').update(JSON.stringify(v)).digest('hex').slice(0, 16);
// 한 판 요약: 전체 state 해시 + 사람이 읽을 수 있는 몇 가지(달라졌을 때 어디서 갈렸는지 보려고)
const fingerprint = (g) => ({
  turn: g.state.turn,
  date: g.state.time.date,
  stats: Object.fromEntries(Object.entries(g.state.stats).map(([k, v]) => [k, Math.round(v.value * 1000) / 1000])),
  status: Object.fromEntries(Object.entries(g.state.status).map(([k, v]) => [k, Math.round(v * 1000) / 1000])),
  met: Object.values(g.state.npc.people).filter((p) => p.met).length,
  events: Object.values(g.state.events.seen ?? {}).reduce((a, s) => a + s.count, 0),
  state: hash(g.state),
});

describe('결정성 스냅샷 (0→80세)', () => {
  for (const seed of [20270101, 777, 4242]) {
    it(`자동 진행 시드 ${seed}`, () => {
      const g = makeGame(seed);
      g.runUntil((s) => s.time.age >= 80, { maxTurns: 100000 });
      expect(fingerprint(g)).toMatchSnapshot();
    }, 60000);
  }

  it('빨리 넘기기(현재 초점 유지) 시드 99', () => {
    const g = makeGame(99);
    const stops = [];
    while (g.state.time.age < 80) {
      if (g.blocked()) {
        const r = g.dispatch('events.auto', { uid: g.state.events.pending[0].uid });
        if (!r.ok) throw new Error(r.reason);
        continue;
      }
      const r = fastForward(g, { mode: 'moment' });
      if (!r.turns && r.reason !== 'pending') g.nextTurn({ auto: true }); // 첫 턴에서 멈추면(초점 무효 등) 한 턴 진행
      stops.push(r.reason);
    }
    expect({ stops: hash(stops), n: stops.length, ...fingerprint(g) }).toMatchSnapshot();
  }, 60000);
});
