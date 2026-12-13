// 건강 모델 최소판(DESIGN 9.1, 세션 7③ [B]): 질병 구조·요약값 목표·번아웃 단계·병역 판정 z·초점 칸·나 탭 카드
import { describe, it, expect } from 'vitest';
import { createGame } from '../src/engine/game.js';
import { evaluate } from '../src/engine/core/conditions.js';
import { data } from './helpers.js';
import { healthView, militaryLines, moneyView, homeView } from '../src/narration/present.js';

const game = (seed = 11, age = 30) => {
  const g = createGame({ data });
  g.newGame({ seed, preset: { profile: { sex: 'M', name: '민준' } } });
  g.runUntil((s) => s.time.age >= age, { maxTurns: 100000, auto: true });
  return g;
};

describe('건강(9.1)', () => {
  it('요약 목표 = 나이 기준선 + 체질 + 습관 + 질병 + 마음, status 드리프트가 그 값을 본다', () => {
    const g = game();
    const p = g.select('health.parts');
    expect(p.target).toBeGreaterThan(5);
    expect(p.target).toBeLessThanOrEqual(100);
    expect(g.select('health.target')).toBeCloseTo(p.target, 0);
    expect(data.balance.status.drift.health.target_selector).toBe('health.target');
  });

  it('급성 질병: 초점 칸 1개 고정(조건 health_condition) → 나으면 풀린다, 만성은 목표를 낮춘다', () => {
    const g = game();
    // 그 나이에 이미 앓는 급성 질병(감기 등 — 시드·난수 순서에 따라 다름)은 먼저 낫게 해 둔다
    for (const c of [...g.state.health.conditions].filter((x) => x.kind === 'acute')) g.dispatch('health.cure', { id: c.id });
    const before = g.select('health.parts').target;
    g.dispatch('health.addCondition', { id: 'injury', days: 20 });
    expect(evaluate({ health_condition: 'acute' }, g.state, g.ctx)).toBe(true);
    expect(g.select('focus.time').fixed.some((f) => f.id === 'sick')).toBe(true);
    g.dispatch('health.cure', { id: 'injury' });
    expect(evaluate({ health_condition: 'acute' }, g.state, g.ctx)).toBe(false);
    g.dispatch('health.addCondition', { id: 'hypertension' });
    expect(evaluate({ health_condition: 'chronic' }, g.state, g.ctx)).toBe(true);
    expect(g.select('health.parts').target).toBeLessThan(before);
    const v = healthView(g);
    expect(v.conds.map((c) => c.k)).toContain('고혈압');
  });

  it('번아웃: 스트레스 장기 평균이 문턱을 넘으면 단계가 오르고, 인사평가·퇴사 확률에 반영된다', () => {
    const g = game();
    g.state.health.stress_avg = 80;
    g.state.status.stress = 90;
    g.dispatch('health.check', { days: 28 });
    expect(g.select('health.burnout')).toBeGreaterThanOrEqual(2);
    expect(evaluate({ burnout: '>=2' }, g.state, g.ctx)).toBe(true);
    const H = data.balance.health;
    expect(H.burnout_eval[2]).toBeLessThan(0);
    expect(H.burnout_quit[3]).toBeGreaterThan(H.burnout_quit[1]);
    expect(healthView(g).now.some((l) => l.k === '번아웃')).toBe(true);
  });

  it('병역 판정은 건강 z(health.z)를 쓴다 — 만성 질환이 있으면 z가 낮다', () => {
    const g = game(11, 10);
    const z0 = g.select('military.healthZ');
    g.dispatch('health.addCondition', { id: 'diabetes' });
    expect(g.select('military.healthZ')).toBeLessThan(z0);
    expect(g.select('health.z')).toBe(g.select('military.healthZ'));
  });

  it('나 탭 카드: 군 복무·내 돈·내 집 — 어른이면 지금 줄이 있다', () => {
    const g = game(11, 32);
    const mv = moneyView(g);
    expect(mv.now.map((l) => l.k)).toContain('현금');
    expect(mv.now.map((l) => l.k)).toContain('순자산');
    expect(militaryLines(g).length).toBeGreaterThan(0);
    const hv = homeView(g);
    expect(hv.now[0].k).toBe('사는 곳');
  });
});
