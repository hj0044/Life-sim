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

// DESIGN 14.18-2: 초점 칸이 줄면 멈추고, 늘면(부상 회복) 멈추지 않고 알림만
describe('여러 턴 진행 — 칸 수 변화', () => {
  const adult = () => {
    const g = makeGame(777); // 30살 직장인, 자유 칸 3
    g.runUntil((s) => s.time.age >= 30, { maxTurns: 40000 });
    resolve(g);
    return g;
  };
  it('부상으로 칸이 줄면 멈춘다', () => {
    const g = adult();
    const before = g.select('focus.control').playerSlots;
    let hurt = false;
    let r;
    // 턴 사이에 부상(선택 이벤트로 먼저 멈추면 고르고 다시)
    for (let i = 0; i < 20 && !hurt; i++) {
      resolve(g);
      r = fastForward(g, {
        mode: 'birthday',
        stopWhen: (x) => {
          if (!hurt) { hurt = true; x.dispatch('health.addCondition', { id: 'injury', days: 60 }); }
          return null;
        },
      });
    }
    expect(hurt).toBe(true);
    expect(g.select('focus.control').playerSlots).toBeLessThan(before);
    expect(r.reason).toBe('focus');
    expect(r.turns).toBe(1);
  });
  it('부상이 끝나 칸이 늘면 멈추지 않고 알림을 남긴다', () => {
    const g = adult();
    const full = g.select('focus.control').playerSlots;
    g.dispatch('health.addCondition', { id: 'injury', days: 10 });
    const hurt = g.select('focus.control').playerSlots;
    expect(hurt).toBeLessThan(full);
    // 선택 이벤트로 먼저 멈추면 고르고 다시 — 부상이 끝나는 턴을 지나는 진행에서 본다
    let r;
    let up;
    for (let i = 0; i < 20 && !up; i++) {
      resolve(g);
      r = fastForward(g, { mode: 'birthday' });
      up = r.notices.find((n) => n.type === 'slots_up');
      if (!up) expect(r.reason, '칸이 늘 때 멈추면 안 된다').not.toBe('focus');
    }
    expect(up, JSON.stringify(r.notices)).toBeTruthy();
    expect(up.from).toBe(hurt);
    expect(up.to).toBe(full);
    if (r.reason !== 'pending' && !r.reason.startsWith('log:')) expect(daysBetween(up.date, r.to)).toBeGreaterThan(0); // 알림 뒤에도 계속 진행(다른 이유로 같은 턴에 멈춘 게 아니면)
  });
});
