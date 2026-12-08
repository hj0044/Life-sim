// UI_RULES 4: 여러 턴 진행 옵션은 약속한 기간(예상 종료)을 넘기지 않는다. 기본 턴보다 짧은 기간은 실제 단위로 표시.
import { describe, it, expect } from 'vitest';
import { makeGame } from './helpers.js';
import { fastForward } from '../src/engine/systems/pacing.js';
import { daysBetween } from '../src/engine/core/dates.js';

const resolve = (g) => {
  for (const p of [...g.select('events.pending')]) g.dispatch('events.auto', { uid: p.uid });
};

describe('여러 턴 진행 기간 약속', () => {
  it.each([777, 31337, 2024])('유아기~성인기 모든 시기에서 span·birthday·moment가 예상 종료를 넘기지 않는다(시드 %i)', (seed) => {
    const g = makeGame(seed);
    const checked = new Set();
    for (const age of [2, 5, 9, 14, 17, 25, 40]) {
      g.runUntil((s) => s.time.age >= age, { maxTurns: 40000 });
      for (const mode of ['span', 'birthday', 'moment']) {
        resolve(g);
        if (mode === 'birthday' && !g.select('pacing.birthdayRule')) continue;
        const end = g.select('pacing.expectedEnd', mode);
        expect(end, `${age}살 ${mode}`).toBeTruthy();
        const r = fastForward(g, { mode });
        expect(daysBetween(r.to, end.date), `${age}살 ${mode}: ${JSON.stringify(r.to)} > ${JSON.stringify(end.date)}`).toBeGreaterThanOrEqual(0);
        checked.add(mode);
      }
      // span 옵션의 라벨 기간은 그 시기 한 턴보다 짧지 않다
      const span = g.select('pacing.spanRule');
      const turnDays = daysBetween(g.state.time.date, g.select('time.turnEnd'));
      if (span.days != null) expect(span.days).toBeGreaterThanOrEqual(turnDays);
    }
    expect([...checked].sort()).toEqual(['birthday', 'moment', 'span']);
  }, 120000);
});
