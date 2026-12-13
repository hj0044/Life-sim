import { describe, it, expect } from 'vitest';
import { data, makeGame } from './helpers.js';
import { createGame } from '../src/engine/game.js';
import { growthAmount } from '../src/engine/systems/stats.js';
import defaultSystems from '../src/engine/systems/index.js';

const act = (id) => ({ kind: 'activity', id });
const toStage = (g, stage) => g.runUntil(() => g.select('time.schoolStage').id === stage);

describe('단계별 선택권 (balance.focus.control)', () => {
  it('미취학: 부모가 전부 정하고 잠김', () => {
    const g = makeGame(1);
    g.nextTurn({ auto: true });
    const c = g.select('focus.control');
    expect(c.mode).toBe('parent');
    expect(c.playerSlots).toBe(0);
    const plan = g.select('focus.plan');
    expect(plan.slots.every((s) => s === null || s.by === 'parent')).toBe(true);
    expect(g.dispatch('focus.setSlot', { index: 0, slot: act('rest') })).toMatchObject({ ok: false });
  });

  it('초등: 2칸만 직접, 나머지는 부모', () => {
    const g = makeGame(1);
    toStage(g, 'elementary');
    const c = g.select('focus.control');
    expect(c).toMatchObject({ mode: 'partial', playerSlots: 2 });
    const free = g.select('focus.time').free;
    expect(c.parentSlots).toBe(free - 2);
    expect(g.dispatch('focus.setSlot', { index: 0, slot: act('rest') }).ok).toBe(false); // 부모 칸
    expect(g.dispatch('focus.setSlot', { index: free - 1, slot: act('rest') }).ok).toBe(true);
  });

  it('중학생부터 전부 직접', () => {
    const g = makeGame(1);
    toStage(g, 'middle');
    const c = g.select('focus.control');
    expect(c.mode).toBe('player');
    expect(c.playerSlots).toBe(g.select('focus.time').free);
    expect(g.select('focus.plan').slots.every((s) => s === null)).toBe(true);
  });

  it('고정 일정(학교)이 칸을 차지한다', () => {
    const g = makeGame(1);
    toStage(g, 'high');
    const t = g.select('focus.time');
    expect(t.fixed.map((f) => f.id)).toEqual(['school', 'self_study']);
    expect(t.free).toBe(t.total - 3);
  });
});

describe('자원 한도', () => {
  it('시간·돈·에너지 한도를 넘는 배치는 거부', () => {
    const g = makeGame(2);
    toStage(g, 'middle');
    g.state.family.income_decile = 5; // 중간 소득 가정(월 50만) — 연간 가계 결산으로 분위가 바뀔 수 있어 고정
    const L = g.select('focus.limits');
    // 돈: 학원 2칸 = 60만 > 50만
    expect(g.dispatch('focus.setSlot', { index: 0, slot: act('academy') }).ok).toBe(true);
    expect(g.dispatch('focus.setSlot', { index: 1, slot: act('academy') })).toMatchObject({ ok: false, reason: '돈 부족' });
    // 최대 칸
    g.dispatch('focus.clear');
    for (let i = 0; i < 3; i++) g.dispatch('focus.setSlot', { index: i, slot: act('study') });
    expect(g.dispatch('focus.setSlot', { index: 3, slot: act('study') }).reason).toMatch(/최대/);
    // 에너지: 한도 × (1 + overuse_limit)까지만
    g.dispatch('focus.clear');
    const r = [0, 1, 2, 3].map((i) => g.dispatch('focus.setSlot', { index: i, slot: act(i < 2 ? 'exercise' : 'academy') }).ok);
    const u = g.select('focus.usage');
    expect(u.energy).toBeLessThanOrEqual(L.energyMax);
    expect(u.money).toBeLessThanOrEqual(L.money);
    expect(r).toContain(true);
    // 시간: 칸 수 밖은 없음
    expect(g.dispatch('focus.setSlot', { index: L.time, slot: act('rest') }).ok).toBe(false);
  });

  it('setPlan은 무효하면 아무것도 바꾸지 않는다', () => {
    const g = makeGame(2);
    toStage(g, 'middle');
    g.state.family.income_decile = 5; // 월 50만 규칙 고정
    const before = structuredClone(g.select('focus.plan'));
    expect(g.dispatch('focus.setPlan', { slots: [act('academy'), act('academy'), null, null] }).ok).toBe(false);
    expect(g.select('focus.plan')).toEqual(before);
  });

  it('해금 조건: 꾸미기는 10세부터', () => {
    const g = makeGame(2);
    expect(g.select('focus.options', 0).activities.find((a) => a.id === 'grooming').unlocked).toBe(false);
    g.runUntil((s) => s.time.age >= 16);
    expect(g.dispatch('focus.setSlot', { index: 0, slot: act('grooming') }).ok).toBe(true);
  });

  it('에너지 과다 사용은 스트레스, 휴식은 회복', () => {
    const run = (plan) => {
      const g = makeGame(4);
      toStage(g, 'middle');
      g.state.status.stress = 30;
      expect(g.dispatch('focus.setPlan', { slots: plan }).ok).toBe(true);
      g.nextTurn({ auto: true });
      return { stress: g.state.status.stress, overuse: g.select('focus.result').overuse };
    };
    const hard = run([act('exercise'), act('exercise'), act('study'), act('study')]);
    const rest = run([act('rest'), act('rest'), act('reading'), null]);
    expect(rest.overuse).toBe(0);
    expect(hard.stress).toBeGreaterThan(rest.stress);
  });

  it('사람 초점: 관계 없는(안 만난) 사람은 거부, 같은 사람 두 칸도 거부', () => {
    const g = makeGame(2);
    toStage(g, 'middle');
    const stranger = g.select('npc.list', { met: false })[0];
    expect(g.dispatch('focus.setSlot', { index: 0, slot: { kind: 'person', target: stranger } })).toMatchObject({ ok: false, reason: '대상 없음' });
    expect(g.dispatch('focus.setSlot', { index: 0, slot: { kind: 'person', target: 'fam_mother' } }).ok).toBe(true);
    expect(g.dispatch('focus.setSlot', { index: 1, slot: { kind: 'person', target: 'fam_mother' } })).toMatchObject({ ok: false, reason: '이미 넣은 사람' });
  });

  it('사람 초점: 대상별 비용(역할 데이터)이 붙고, person_focused로 친밀이 오른다', () => {
    const g = makeGame(2);
    toStage(g, 'middle');
    const friend = g.select('relations.focusTargets').find((t) => t.group === 'friend');
    expect(friend, '중학생이면 친구가 1명 이상').toBeTruthy();
    const roleCost = g.select('npc.role', friend.id).focus.cost;
    const opt = g.select('focus.options').person.targets.find((t) => t.id === friend.id);
    expect(opt.cost.money).toBe(roleCost.money + (g.select('npc.brief', friend.id).life.moved ? data.balance.relations.focus.moved_extra.money : 0));

    const seen = [];
    g.on('person_focused', (p) => seen.push(p.target));
    const run = (focus) => {
      const h = makeGame(2);
      toStage(h, 'middle');
      if (focus) expect(h.dispatch('focus.setSlot', { index: 0, slot: { kind: 'person', target: friend.id } }).ok).toBe(true);
      else h.dispatch('focus.setSlot', { index: 0, slot: act('rest') });
      for (let i = 1; i < h.select('focus.plan').slots.length; i++) if (!h.select('focus.isLocked', i)) h.dispatch('focus.setSlot', { index: i, slot: act('rest') });
      const before = h.select('relations.get', friend.id).intimacy;
      h.nextTurn({ auto: true });
      return h.select('relations.get', friend.id).intimacy - before;
    };
    expect(run(true)).toBeGreaterThan(run(false));
    expect(g.dispatch('focus.setSlot', { index: 0, slot: { kind: 'person', target: friend.id } }).ok).toBe(true);
    g.nextTurn({ auto: true });
    expect(seen).toEqual([friend.id]);
  });

  it('부모 몫 자동 배분에 가족·친구가 자연스럽게 들어간다(0~7세)', () => {
    const g = makeGame(5);
    const picked = new Set();
    g.runUntil(() => {
      for (const s of g.select('focus.plan').slots) if (s?.kind === 'person') picked.add(g.select('npc.role', s.target)?.group);
      return g.select('time.age') >= 7;
    });
    expect(picked.has('family')).toBe(true);
  });
});

describe('초점 → 성장 연결', () => {
  it('공부 칸을 넣으면 논리가 더 오른다', () => {
    const run = (plan) => {
      const g = makeGame(6);
      toStage(g, 'middle');
      const before = g.state.stats.logic.value;
      g.dispatch('focus.setPlan', { slots: plan });
      g.nextTurn({ auto: true });
      return g.state.stats.logic.value - before;
    };
    expect(run([act('study'), act('study'), act('rest'), null])).toBeGreaterThan(run([act('rest'), act('play'), null, null]));
  });

  it('결과 = stats.grow(성장 공식)으로 계산한 값, 로그에 남는다', () => {
    const g = makeGame(6);
    toStage(g, 'middle');
    g.dispatch('focus.setPlan', { slots: [act('study'), null, null, null] });
    const s = g.state.stats.logic;
    const cap = g.select('stats.cap', 'logic');
    const mods = g.select('stats.modifiers', 'logic');
    const from = { ...g.state.time.date };
    g.nextTurn({ auto: true });
    const years = (Date.UTC(g.state.time.date.year, g.state.time.date.month - 1, g.state.time.date.day) - Date.UTC(from.year, from.month - 1, from.day)) / 86400000 / 365.2425;
    const base = data['defs/focus'].activities.find((a) => a.id === 'study').stats.logic;
    const expected = growthAmount({ base, years, value: s.value - g.select('focus.result').gains.logic, cap, ...mods });
    expect(g.select('focus.result').gains.logic).toBeCloseTo(expected, 2);
    const log = g.state.log.filter((e) => e.type === 'focus_result').at(-1);
    expect(log).toMatchObject({ id: 'player', slots: ['study'] });
    expect(log.gains.logic).toBeGreaterThan(0);
  });

  it('이전 배분 유지', () => {
    const g = makeGame(6);
    toStage(g, 'middle');
    g.dispatch('focus.setPlan', { slots: [act('study'), act('play'), null, null] });
    g.nextTurn({ auto: true });
    expect(g.select('focus.plan').chosen).toBe(false);
    g.dispatch('focus.keepLast');
    // 칸 수는 그 턴의 사정(부상 등)으로 줄 수 있다 — 고른 배분이 앞에서부터 그대로 돌아오는지 본다
    const ids = g.select('focus.plan').slots.map((s) => s?.id ?? null);
    expect(ids.slice(0, 2)).toEqual(['study', 'play']);
    expect(ids.slice(2).every((x) => x === null)).toBe(true);
  });

  it('안 고르면 성향 기반 자동 배분(성실하면 공부를 더 고른다)', () => {
    const count = (consc) => {
      const g = makeGame(9);
      g.state.personality.big5.conscientiousness = consc;
      toStage(g, 'middle');
      let n = 0;
      g.on('focus_committed', ({ slots }) => (n += slots.filter((s) => s?.id === 'study' || s?.id === 'academy').length));
      for (let i = 0; i < 60; i++) g.nextTurn({ auto: true });
      return n;
    };
    expect(count(95)).toBeGreaterThan(count(5));
  });
});
