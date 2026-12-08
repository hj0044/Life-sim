import { describe, it, expect } from 'vitest';
import { data, makeGame } from './helpers.js';
import { growthAmount } from '../src/engine/systems/stats.js';
import { heightAt } from '../src/engine/systems/body.js';
import { interp } from '../src/engine/core/curves.js';

describe('곡선 보간', () => {
  const c = [[0, 0], [10, 100]];
  it('선형 보간·끝값 고정', () => {
    expect(interp(c, 5)).toBe(50);
    expect(interp(c, -3)).toBe(0);
    expect(interp(c, 99)).toBe(100);
  });
});

describe('성장 공식 (DESIGN 6.1)', () => {
  const base = { base: 10, years: 1, cap: 80 };
  it('현재값 0이면 base × 년수 × 보정', () => {
    expect(growthAmount({ ...base, value: 0 })).toBe(10);
    expect(growthAmount({ ...base, value: 0, conscientiousness: 1.3, age: 1.5, status: 0.5 })).toBeCloseTo(9.75);
  });
  it('상한에 가까울수록 느려지고, 상한에선 0', () => {
    expect(growthAmount({ ...base, value: 40 })).toBe(5);
    expect(growthAmount({ ...base, value: 60 })).toBe(2.5);
    expect(growthAmount({ ...base, value: 80 })).toBe(0);
    expect(growthAmount({ ...base, value: 90 })).toBe(0);
  });
  it('상한을 넘지 않는다', () => {
    expect(growthAmount({ ...base, base: 1000, value: 79 })).toBe(1);
  });
  it('기간이 길면 그만큼 자란다', () => {
    expect(growthAmount({ ...base, value: 0, years: 0.25 })).toBe(2.5);
  });
});

describe('키 곡선 (DESIGN 7장)', () => {
  const { M, F } = data.age_curves.height;
  it('표의 값 그대로', () => {
    expect(heightAt(100, F, 0)).toBeCloseTo(31);
    expect(heightAt(100, M, 0)).toBeCloseTo(29);
    expect(heightAt(100, F, 12)).toBeCloseTo(94);
    expect(heightAt(100, M, 14)).toBeCloseTo(94);
    expect(heightAt(170, M, 18)).toBeCloseTo(170);
  });
  it('중간 나이는 선형 보간, 18세 이후 최종키', () => {
    expect(heightAt(100, F, 1)).toBeCloseTo(42);
    expect(heightAt(100, M, 11)).toBeCloseTo(82.5);
    expect(heightAt(180, M, 40)).toBeCloseTo(180);
  });
  it('게임에서 현재 키는 나이에 따라 자란다', () => {
    const g = makeGame(3);
    const adult = g.state.body.adult_height;
    const curve = data.age_curves.height[g.state.profile.sex];
    expect(g.select('body.height')).toBeCloseTo(adult * curve[0][1]);
    let prev = g.select('body.height');
    for (let i = 0; i < 12; i++) {
      g.nextTurn({ auto: true });
      const h = g.select('body.height');
      expect(h).toBeGreaterThan(prev);
      prev = h;
    }
  });
});

describe('stats 시스템', () => {
  it('정의 목록의 12종을 모두 생성(재능 0~100, 현재값 ≤ 실효상한)', () => {
    const g = makeGame(11);
    const defs = data['defs/stats'].stats;
    expect(defs).toHaveLength(12);
    expect(Object.keys(g.state.stats).sort()).toEqual(defs.map((d) => d.id).sort());
    for (const d of defs) {
      const s = g.state.stats[d.id];
      expect(s.talent).toBeGreaterThanOrEqual(0);
      expect(s.talent).toBeLessThanOrEqual(100);
      expect(s.value).toBeLessThanOrEqual(g.select('stats.cap', d.id) + 1e-9);
    }
    expect(g.select('stats.summary')).toHaveLength(5);
  });

  it('자연 성장: 어린 시절에 자란다', () => {
    const g = makeGame(11);
    const before = g.state.stats.logic.value;
    g.runUntil((s) => s.time.age >= 10);
    expect(g.state.stats.logic.value).toBeGreaterThan(before);
  });

  it('성실성이 높으면 더 빨리 자란다', () => {
    const run = (consc) => {
      const g = makeGame(5);
      g.state.personality.big5.conscientiousness = consc;
      g.runUntil((s) => s.time.age >= 12);
      return g.state.stats.logic.value;
    };
    expect(run(90)).toBeGreaterThan(run(10));
  });

  it('상태(스트레스)가 나쁘면 덜 자란다', () => {
    const g = makeGame(5);
    const low = g.select('stats.modifiers', 'logic').status;
    g.state.status.stress = 95;
    expect(g.select('stats.modifiers', 'logic').status).toBeLessThan(low);
  });

  it('노화: 30대 이후 체력 실효상한이 내려가고 현재값도 따라온다', () => {
    const g = makeGame(5);
    g.runUntil((s) => s.time.age >= 30);
    const cap30 = g.select('stats.cap', 'stamina');
    g.runUntil((s) => s.time.age >= 70);
    expect(g.select('stats.cap', 'stamina')).toBeLessThan(cap30);
    expect(g.state.stats.stamina.value).toBeLessThanOrEqual(g.select('stats.cap', 'stamina') + 1e-9);
  });
});

describe('조건식·효과식 핸들러: stat / talent / personality / state / height', () => {
  it('stat·talent (계열 id는 평균)', () => {
    const g = makeGame(8);
    g.runUntil((s) => s.time.age >= 20);
    const v = g.state.stats.logic.value;
    expect(g.check({ stat: { logic: `>=${Math.floor(v)}` } })).toBe(true);
    expect(g.check({ stat: { logic: `>${Math.ceil(v)}` } })).toBe(false);
    g.ctx.applyEffect({ stat: { logic: 2 } });
    expect(g.state.stats.logic.value).toBeCloseTo(Math.min(v + 2, g.select('stats.cap', 'logic')));
    g.ctx.applyEffect({ stat: { logic: -1000 } });
    expect(g.state.stats.logic.value).toBe(0);
    const t = g.state.stats.logic.talent;
    expect(g.check({ talent: { logic: t } })).toBe(true);
    g.ctx.applyEffect({ talent: { logic: 500 } });
    expect(g.state.stats.logic.talent).toBe(100);
    const avg = g.select('stats.group', 'intellect').value;
    expect(g.check({ stat: { intellect: [avg - 0.01, avg + 0.01] } })).toBe(true);
  });

  it('personality (big5 + tags)', () => {
    const g = makeGame(8);
    g.state.personality.big5.extraversion = 70;
    expect(g.check({ personality: { extraversion: '>=60' } })).toBe(true);
    g.ctx.applyEffect({ personality: { extraversion: -20, tags_add: ['의리'] } });
    expect(g.check({ personality: { extraversion: 50, tags: '의리' } })).toBe(true);
    g.ctx.applyEffect({ personality: { extraversion: 999 } });
    expect(g.state.personality.big5.extraversion).toBe(100);
  });

  it('state: 스트레스 증가는 신경성 보정', () => {
    const g = makeGame(8);
    g.state.status.stress = 20;
    g.state.status.health = 90;
    g.state.personality.big5.neuroticism = 100;
    g.ctx.applyEffect({ state: { stress: 10 } });
    expect(g.state.status.stress).toBeCloseTo(35); // 10 × 1.5
    g.state.personality.big5.neuroticism = 0;
    g.ctx.applyEffect({ state: { stress: 10 } });
    expect(g.state.status.stress).toBeCloseTo(41); // 10 × 0.6
    g.ctx.applyEffect({ state: { stress: -100, health: -5 } }); // 감소는 보정 없음
    expect(g.state.status.stress).toBe(0);
    expect(g.check({ state: { stress: 0, health: '<90' } })).toBe(true);
  });

  it('상태값은 목표값으로 돌아간다', () => {
    const g = makeGame(8);
    g.state.status.stress = 90;
    const from = g.select('time.date');
    const to = { ...from, year: from.year + 1 };
    const status = g.systems.find((system) => system.id === 'status');
    status.on.date_changed(g.state, { from, to }, g.ctx);
    const { target, rate } = data.balance.status.drift.stress;
    const years = g.select('time.ageExact', to) - g.select('time.ageExact', from);
    expect(g.select('status.value', 'stress')).toBeCloseTo(target + (90 - target) * Math.exp(-rate * years));
  });

  it('height: 현재 키 조건, 효과는 최종키 조정', () => {
    const g = makeGame(8);
    g.runUntil((s) => s.time.age >= 18);
    const h = g.select('body.height');
    expect(g.check({ height: `>=${Math.floor(h)}` })).toBe(true);
    g.ctx.applyEffect({ height: 3 });
    expect(g.select('body.height')).toBeCloseTo(h + 3);
  });
});

describe('주인공 생성', () => {
  it('같은 시드면 같은 주인공, 다른 시드면 다르다', () => {
    const pick = (g) => ({ p: g.state.personality, s: g.state.stats, b: g.state.body, x: g.state.profile });
    expect(pick(makeGame(99))).toEqual(pick(makeGame(99)));
    expect(pick(makeGame(99))).not.toEqual(pick(makeGame(100)));
  });
  it('성격 Big5 0~100, 태그 2~3개', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const g = makeGame(seed);
      for (const v of Object.values(g.state.personality.big5)) expect(v >= 0 && v <= 100).toBe(true);
      expect(g.state.personality.tags.length).toBeGreaterThanOrEqual(2);
      expect(g.state.personality.tags.length).toBeLessThanOrEqual(3);
      expect(['M', 'F']).toContain(g.state.profile.sex);
    }
  });
});

import { decayAmount } from '../src/engine/systems/stats.js';

describe('안 쓴 능력치 감소 (balance.stats.decay)', () => {
  const rule = { start_age: 20, grace_years: 1, rate: 0.1, floor_ratio: 0.3 };
  it('성인 전·유예 기간 안에는 감소 없음', () => {
    expect(decayAmount({ value: 60, cap: 80, idle: 5, age: 15, years: 1, rule })).toBe(0);
    expect(decayAmount({ value: 60, cap: 80, idle: 0.5, age: 30, years: 1, rule })).toBe(0);
  });
  it('하한(실효상한 × floor_ratio)을 향해 지수 감소, 하한 아래로는 안 내려감', () => {
    const d = decayAmount({ value: 60, cap: 80, idle: 3, age: 30, years: 1, rule });
    expect(d).toBeCloseTo((60 - 24) * (1 - Math.exp(-0.1)));
    expect(decayAmount({ value: 24, cap: 80, idle: 3, age: 30, years: 1, rule })).toBe(0);
    expect(decayAmount({ value: 10, cap: 80, idle: 3, age: 30, years: 1, rule })).toBe(0);
    expect(decayAmount({ value: 60, cap: 80, idle: 3, age: 30, years: 100, rule })).toBeCloseTo(36);
  });
  it('게임: 성인 이후 안 쓰는 능력치는 줄고, 초점을 준 능력치는 안 준다', () => {
    const g = makeGame(21);
    g.runUntil((s) => s.time.age >= 25);
    // 25세부터 운동만
    const before = { logic: g.state.stats.logic.value, stamina: g.state.stats.stamina.value, looks: g.state.stats.looks.value };
    while (g.state.time.age < 30) {
      g.dispatch('focus.setPlan', { slots: [{ kind: 'activity', id: 'exercise' }, { kind: 'activity', id: 'exercise' }, { kind: 'activity', id: 'rest' }, null] });
      g.nextTurn({ auto: true });
    }
    expect(g.state.stats.logic.value).toBeLessThan(before.logic);
    expect(g.state.stats.logic.value).toBeGreaterThanOrEqual(g.select('stats.cap', 'logic') * data.balance.stats.decay.floor_ratio - 1e-9);
    expect(g.state.stats.stamina.idle).toBeLessThan(0.1);
    expect(g.state.stats.logic.idle).toBeGreaterThan(4);
    expect(g.state.stats.looks.value).toBeGreaterThanOrEqual(before.looks); // 외모는 감소 없음
  });
});

describe('milestones (기록 전용)', () => {
  it('이정표는 한 번씩 기록되고, 생일마다 스냅샷이 쌓인다', () => {
    const g = makeGame(31);
    g.runUntil((s) => s.time.age >= 20);
    const ids = g.state.milestones.achieved.map((a) => a.id);
    expect(ids).toContain('ms_birth');
    expect(ids).toContain('ms_elementary');
    expect(ids).toContain('ms_graduate');
    expect(ids).toContain('ms_age20');
    expect(new Set(ids).size).toBe(ids.length);
    expect(g.state.milestones.years.map((y) => y.age)).toEqual([...Array(21).keys()]);
    expect(g.state.milestones.years[7].focus).toBeTypeOf('object');
  });
  it('RNG를 쓰지 않는다: 같은 시드의 게임 진행은 milestones 유무와 무관', async () => {
    const { createGame } = await import('../src/engine/game.js');
    const { default: systems } = await import('../src/engine/systems/index.js');
    const a = createGame({ data, systems });
    const b = createGame({ data, systems: systems.filter((s) => s.id !== 'milestones') });
    a.newGame({ seed: 5 });
    b.newGame({ seed: 5 });
    a.runUntil((s) => s.time.age >= 25);
    b.runUntil((s) => s.time.age >= 25);
    expect(a.state.stats).toEqual(b.state.stats);
    expect(a.state.rng).toEqual(b.state.rng);
  });
});
