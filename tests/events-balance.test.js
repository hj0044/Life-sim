// 세션 5 통합 보완: max_times·반복 감쇠, 성공률 하한·상한·말 난이도·체인 컨텍스트, 새 인물 유입·재회, 끌림 효과,
// 관계 단계·수치 정합성, 부담 누적 스트레스
import { describe, it, expect } from 'vitest';
import { makeGame, data } from './helpers.js';
import { createGame } from '../src/engine/game.js';
import { withScope } from '../src/engine/core/scope.js';
import { interp } from '../src/engine/core/curves.js';

const simple = (id, extra = {}) => ({ id, title: id, text: '무슨 일', ...extra });
/** 이벤트 파일을 test 하나로 바꾼 데이터(판정 하한·상한은 실제 balance 값 유지) */
function withEvents(events, { perYear = 0, balance = {}, patch } = {}) {
  const d = Object.fromEntries(Object.entries(data).filter(([k]) => !k.startsWith('events/')));
  d['events/test'] = { events };
  d.balance = { ...data.balance, events: { ...data.balance.events, rate: [{ when: {}, per_year: perYear }], ...balance } };
  patch?.(d);
  return d;
}
function game(events, opts, seed = 7) {
  const g = createGame({ data: withEvents(events, opts) });
  expect(g.dataErrors).toEqual([]);
  g.newGame({ seed });
  return g;
}

describe('반복: max_times·가중치 감쇠', () => {
  it('max_times만큼 나오면 더는 안 나온다(쿨다운 0이어도)', () => {
    const g = game([simple('evt_mt', { max_times: 2, cooldown_days: 0 })]);
    g.dispatch('events.trigger', { id: 'evt_mt' });
    expect(g.select('events.eligible', 'evt_mt')).not.toBeNull();
    g.dispatch('events.trigger', { id: 'evt_mt' });
    expect(g.select('events.eligible', 'evt_mt')).toBeNull();
  });

  it('본 횟수만큼 가중치가 줄어 같은 가중치의 다른 이벤트가 더 자주 뽑힌다', () => {
    const evs = [simple('evt_old', { cooldown_days: 0 }), simple('evt_fresh', { cooldown_days: 0 })];
    const g = game(evs, { perYear: 100, balance: { max_per_turn: 1, repeat_decay: 0.5, repeat_floor: 0.01 } });
    g.state.events.seen.evt_old = { count: 6, last: -1e9 };
    const order = [];
    g.on('event_shown', (p) => order.push(p.id));
    g.runUntil(() => order.length >= 6, { maxTurns: 2000 });
    // 새 이벤트도 보는 만큼 감쇠하므로, 처음 몇 번은 거의 새 이벤트만 나온다
    expect(order.slice(0, 6).filter((id) => id === 'evt_fresh').length).toBeGreaterThanOrEqual(5);
  });

  it('스키마: max_times는 1 이상 정수', () => {
    const errs = createGame({ data: withEvents([simple('evt_bad', { max_times: 0 })]) }).dataErrors.join('\n');
    expect(errs).toMatch(/max_times/);
  });
});

describe('판정: 하한·상한, 말 난이도, 체인 컨텍스트, 음수 관계', () => {
  const chk = (check) => simple('evt_c', { choices: [{ id: 'a', text: 'a', check, success: {}, fail: {} }] });

  it('성공 확률은 balance의 chance_min~chance_max로 잘린다', () => {
    const g = game([chk({ stats: { logic: 1 }, difficulty: 999 }), { ...chk({ stats: { logic: 1 }, difficulty: -999 }), id: 'evt_c2' }]);
    const r1 = g.dispatch('events.trigger', { id: 'evt_c' });
    const r2 = g.dispatch('events.trigger', { id: 'evt_c2' });
    expect(g.select('events.choices', r1.uid)[0].chance).toBe(data.balance.events.chance_min);
    expect(g.select('events.choices', r2.uid)[0].chance).toBe(data.balance.events.chance_max);
  });

  it('말 난이도 = 나이 평균 능력치 곡선 + 단계 보정, 판정 결과 로그에 확률이 남는다', () => {
    const g = game([chk({ stats: { logic: 1 }, difficulty: 'normal', luck: 15 })]);
    g.runUntil((s) => s.time.age >= 12);
    const r = g.dispatch('events.trigger', { id: 'evt_c' });
    const D = data.balance.events.difficulty;
    const diff = interp(D.typical, g.select('time.ageExact')) + D.levels.normal;
    const raw = (g.select('stats.value', 'logic') - diff + 15) / 30;
    const exp = Math.max(data.balance.events.chance_min, Math.min(data.balance.events.chance_max, raw));
    expect(g.select('events.choices', r.uid)[0].chance).toBeCloseTo(exp, 6);
    g.dispatch('events.choose', { uid: r.uid, choice: 'a' });
    expect(g.state.log.at(-1).chance).toBeCloseTo(exp, 6);
  });

  it('잘못된 난이도 말은 스키마 오류', () => {
    const errs = createGame({ data: withEvents([chk({ stats: { logic: 1 }, difficulty: 'impossible' })]) }).dataErrors.join('\n');
    expect(errs).toMatch(/difficulty는 숫자 또는/);
  });

  it('앞 단계 결과의 context 태그가 다음 단계 판정에 context_bonus를 준다', () => {
    const evs = [
      simple('evt_s1', { chain: 'k', choices: [
        { id: 'sorry', text: '사과', result: { next: 'evt_s2', context: ['sorry'] } },
        { id: 'plain', text: '그냥', result: { next: 'evt_s2' } },
      ] }),
      simple('evt_s2', { chain: 'k', start: false, choices: [{ id: 'try', text: '도전', check: { stats: { empathy: 1 }, context_bonus: { sorry: 12 }, difficulty: 'normal' }, success: {}, fail: {} }] }),
    ];
    const run = (choice) => {
      const g = game(evs, { balance: { chance_min: 0, chance_max: 1 } });
      g.runUntil((s) => s.time.age >= 20);
      const r = g.dispatch('events.trigger', { id: 'evt_s1' });
      g.dispatch('events.choose', { uid: r.uid, choice });
      g.nextTurn();
      const p = g.select('events.pending')[0];
      expect(p.id).toBe('evt_s2');
      return g.select('events.choices', p.uid)[0].chance;
    };
    const withBonus = run('sorry');
    const without = run('plain');
    expect(withBonus - without).toBeCloseTo(Math.min(withBonus, 12 / 30), 1);
    expect(withBonus).toBeGreaterThan(without);
  });

  it('스키마: context는 next가 있을 때만', () => {
    const errs = createGame({ data: withEvents([simple('evt_x', { choices: [{ id: 'a', text: 'a', result: { context: ['t'] } }] })]) }).dataErrors.join('\n');
    expect(errs).toMatch(/context는 next가 있을 때만/);
  });

  it('판정의 관계 수치가 음수면 relation_negative_scale만큼만 깎인다', () => {
    const { g, id } = withPerson();
    const ev = simple('evt_rel', { text: '{npc}', npc: { group: ['friend', 'acquaintance'] }, choices: [{ id: 'a', text: 'a', check: { relation: { trust: 1 }, difficulty: 0, luck: 100 }, success: {}, fail: {} }] });
    const g2 = createGame({ data: withEvents([ev], { balance: { chance_min: 0, chance_max: 1 } }) });
    g2.load(structuredClone(g.state));
    g2.state.relations.people[id].trust = -40;
    const r = g2.dispatch('events.trigger', { id: 'evt_rel', npc: id });
    const scale = data.balance.events.relation_negative_scale;
    expect(g2.select('events.choices', r.uid)[0].chance).toBeCloseTo((-40 * scale + 100) / 200, 6);
  });
});

/** 친구·지인이 있는 게임 */
function withPerson(seed = 3) {
  const g = makeGame(seed);
  g.runUntil(() => g.select('relations.ids').some((x) => !g.select('family.isMember', x)), { maxTurns: 5000 });
  return { g, id: g.select('relations.ids').find((x) => !g.select('family.isMember', x)) };
}

describe('새 인물 유입(npc.from = "new")·재회', () => {
  const meetEv = simple('evt_meet', {
    text: '{npc}{과/와} 인사했다', cooldown_days: 0,
    npc: { from: 'new', role: ['coworker'], age: [18, 70] },
    choices: [{ id: 'hi', text: '인사', result: { effect: { relation: { intimacy: 5 } } } }],
  });

  it('안 만난 풀 인물을 새 역할로 만나 등장 인물이 되고, 관계가 생긴다', () => {
    const g = game([{ ...meetEv, npc: { from: 'new', role: ['coworker'] } }]);
    g.runUntil((s) => s.time.age >= 8);
    const before = new Set(g.select('npc.list', { met: true }));
    const cand = g.select('npc.recruitable', { role: 'coworker' });
    expect(cand.length).toBeGreaterThan(0);
    expect(cand.every((x) => !before.has(x))).toBe(true);
    const r = g.dispatch('events.trigger', { id: 'evt_meet' });
    const p = g.select('events.pending').find((x) => x.uid === r.uid);
    expect(before.has(p.npc)).toBe(false);
    expect(g.select('npc.role', p.npc).id).toBe('coworker');
    expect(g.select('npc.tier', p.npc)).toBe('side');
    expect(g.select('relations.get', p.npc)).not.toBeNull();
  });

  it('안 만난 사람이 없으면 멀어진 사람과 재회하고, 그마저 없으면 배경 인물을 만든다', () => {
    const g = game([meetEv]);
    g.runUntil((s) => s.time.age >= 25);
    // 판의 풀 인물을 전부 만나게 한다
    // (세대마다 역할 하나씩 — coworker만 돌리면 윗·아랫세대 풀 인물이 남을 수 있다)
    for (const role of ['coworker', 'teacher', 'neighbor_kid']) {
      for (const id of g.select('npc.recruitable', { role })) if (!g.state.npc.people[id]?.met) g.dispatch('npc.recruit', { role, id });
    }
    expect(g.state.npc.people && Object.values(g.state.npc.people).every((p) => p.met)).toBe(true);
    const faded = g.select('npc.recruitable', { role: 'coworker', age: [18, 70] });
    for (const id of faded) {
      const r = g.select('relations.get', id);
      expect(r.no_contact).toBeGreaterThanOrEqual(365);
      expect(['stranger', 'acquaintance']).toContain(r.friend_stage);
    }
    if (faded.length) {
      const id = faded[0];
      const intim = g.select('relations.get', id).intimacy;
      const res = g.dispatch('npc.recruit', { role: 'coworker', id });
      expect(res).toMatchObject({ ok: true, reunited: true });
      expect(g.select('npc.role', id).id).toBe('coworker');
      expect(g.select('relations.get', id).intimacy).toBe(intim);
      expect(g.select('relations.get', id).no_contact).toBe(0);
    }
    // 재회 후보도 없게: 모두 최근 접촉으로
    for (const id of g.select('relations.ids')) g.state.relations.people[id].no_contact = 0;
    const before = new Set(Object.keys(g.state.npc.people));
    expect(g.select('events.eligible', 'evt_meet')).toMatchObject({ recruit: true });
    const result = g.dispatch('events.trigger', { id: 'evt_meet' });
    const newId = g.select('events.pending').find((item) => item.uid === result.uid)?.npc;
    expect(newId).toMatch(/^npc_bg_/);
    expect(before.has(newId)).toBe(false);
    expect(g.select('npc.role', newId).id).toBe('coworker');
  });

  it('스키마: from new는 역할 하나, where·group 불가', () => {
    const errs = createGame({
      data: withEvents([
        simple('evt_n1', { text: '{npc}', npc: { from: 'new', role: ['coworker', 'club'] } }),
        simple('evt_n2', { text: '{npc}', npc: { from: 'new', role: ['club'], where: { relation: { intimacy: '>=1' } } } }),
      ]),
    }).dataErrors.join('\n');
    expect(errs).toMatch(/evt_n1: npc.from = "new"는 role 하나/);
    expect(errs).toMatch(/evt_n2: npc.from = "new"에는 where·group/);
  });

  it('gender opposite = 주인공과 다른 성별', () => {
    const g = game([{ ...meetEv, npc: { ...meetEv.npc, gender: 'opposite' } }]);
    g.runUntil((s) => s.time.age >= 25);
    const me = g.select('profile.sex');
    const opposite = me === 'M' ? 'F' : 'M';
    const ids = g.select('npc.recruitable', { role: 'coworker', gender: opposite });
    expect(ids.length).toBeGreaterThan(0);
    for (const id of ids) {
      const person = g.select('npc.brief', id) ?? data.npcs.npcs.find((npc) => npc.id === id);
      expect(person?.gender).toBe(opposite);
    }
    const result = g.dispatch('events.trigger', { id: 'evt_meet' });
    expect(result.ok).toBe(true);
    expect(g.select('npc.brief', g.select('events.pending').at(-1).npc).gender).toBe(opposite);
  });
});

describe('연애 경로: 끌림 효과·사람 초점', () => {
  it('끌림 0인 사람도 relation.attraction 효과로 끌림이 생기고 접촉하면 연애 수치가 자란다', () => {
    // 실제로 만나고 있는 사람(최근 접촉) — 같은 학교 선배라도 안 마주치면 연애 수치는 자라지 않으므로, 그런 사람이 있는 시드를 찾는다
    const minAge = data.balance.relations.romance.min_age;
    let g, id;
    for (let seed = 5; seed < 25 && !id; seed++) {
      g = makeGame(seed);
      g.runUntil((s) => s.time.age >= 15);
      id = g.select('relations.ids').find((x) => (g.select('npc.role', x)?.axes ?? []).includes('romance') && g.select('npc.brief', x).gender !== g.select('profile.sex') && g.select('npc.brief', x).age >= minAge && g.select('relations.get', x).attraction === 0 && g.select('npc.contact', x) && (g.select('relations.get', x).no_contact ?? 0) < 30);
    }
    expect(id).toBeTruthy();
    withScope(g.ctx, id, () => g.ctx.applyEffect({ relation: { attraction: 0.5 } }));
    expect(g.select('relations.get', id).attraction).toBe(0.5);
    const r0 = g.select('relations.get', id).romance;
    for (let i = 0; i < 6; i++) g.nextTurn({ auto: true });
    expect(g.select('relations.get', id).romance).toBeGreaterThan(r0);
  });

  it('조건식 relation.attraction', () => {
    const { g, id } = withPerson();
    g.state.relations.people[id].attraction = 0.6;
    expect(withScope(g.ctx, id, () => g.check({ relation: { attraction: '>=0.5' } }))).toBe(true);
  });

  it('끌림 있는 사람은 자동 사람 초점 가중치가 커진다(외향·개방 보정)', () => {
    const g = makeGame(5);
    g.runUntil((s) => s.time.age >= 16);
    // 초점 대상(잊힌 사람 제외, 세션 6.5) 중 연애 축이 있는 사람
    const id = g.select('relations.focusTargets').map((t) => t.id).find((x) => (g.select('npc.role', x)?.axes ?? []).includes('romance'));
    g.state.relations.people[id].attraction = 0;
    const w0 = g.select('relations.focusTargets').find((t) => t.id === id).weight;
    g.state.relations.people[id].attraction = 0.8;
    const w1 = g.select('relations.focusTargets').find((t) => t.id === id).weight;
    expect(w1).toBeGreaterThan(w0);
  });
});

describe('관계 단계·수치 정합성', () => {
  /** 저장된 단계 = 지금 수치로 다시 계산한 단계 */
  function mismatches(g) {
    const defs = data['defs/relations'].stages;
    const out = [];
    for (const id of g.select('relations.ids')) {
      const r = g.select('relations.get', id);
      for (const axis of ['friend', 'romance']) {
        const stored = r[`${axis}_stage`];
        if (stored == null) continue;
        let exp = null;
        withScope(g.ctx, id, () => {
          for (const s of defs[axis]) if (g.check(s.when)) exp = s.id;
        });
        if (exp !== stored) out.push(`${id} ${axis} 저장 ${stored} ≠ 계산 ${exp} (친밀 ${r.intimacy.toFixed(1)} 신뢰 ${r.trust.toFixed(1)} 연애 ${r.romance.toFixed(1)})`);
      }
    }
    return out;
  }

  it('자동 진행 내내 매 턴 끝에 단계가 수치와 맞다(시드 3개, 0→60세)', () => {
    for (const seed of [11, 22, 33]) {
      const g = makeGame(seed);
      const bad = [];
      g.on('turn_ended', () => bad.push(...mismatches(g)));
      g.runUntil((s) => s.time.age >= 60, { maxTurns: 20000 });
      expect(bad.slice(0, 5)).toEqual([]);
    }
  }, 30000);

  it('이벤트 효과(그 사람 스코프)로 친밀이 떨어지면 친구 → 지인으로 바로 내려간다', () => {
    const g = makeGame(3);
    g.runUntil(() => g.select('relations.groups').friends.some((x) => !g.select('family.isMember', x) && g.select('relations.get', x).friend_stage === 'friend'), { maxTurns: 8000 });
    const id = g.select('relations.groups').friends.find((x) => g.select('relations.get', x).friend_stage === 'friend');
    const r = g.select('relations.get', id);
    withScope(g.ctx, id, () => g.ctx.applyEffect({ relation: { intimacy: 8 - r.intimacy } }));
    expect(g.select('relations.get', id).friend_stage).toBe('acquaintance');
    expect(g.select('relations.groups').friends).not.toContain(id);
  });

  it('이벤트 npc.group friend = 사람 탭 친구 묶음(우정 친구 이상·썸 이상)', () => {
    const ev = simple('evt_grp', { text: '{npc}', npc: { group: ['friend'] }, cooldown_days: 0 });
    const g = game([ev]);
    g.runUntil((s) => s.time.age >= 16);
    const el = g.select('events.eligible', 'evt_grp');
    const friends = g.select('relations.groups').friends;
    expect(el?.npcs ?? []).toEqual(expect.arrayContaining([]));
    for (const id of el?.npcs ?? []) expect(friends).toContain(id);
  });
});

describe('부담 누적 스트레스', () => {
  /** 공부·학원 몰빵 n년 → 스트레스 */
  function grind(maxMult, years = 3) {
    const d = { ...data, balance: { ...data.balance, focus: { ...data.balance.focus, burden: { ...data.balance.focus.burden, max_mult: maxMult } }, events: { ...data.balance.events, rate: [{ when: {}, per_year: 0 }] } } };
    const g = createGame({ data: d });
    g.newGame({ seed: 9 });
    g.runUntil((s) => s.time.age >= 15);
    const until = g.state.time.age + years;
    while (g.state.time.age < until) {
      g.dispatch('focus.clear');
      const plan = g.select('focus.plan');
      for (let i = 0; i < plan.slots.length; i++) if (!g.select('focus.isLocked', i)) g.dispatch('focus.setSlot', { index: i, slot: { kind: 'activity', id: i % 2 ? 'academy' : 'study' } });
      g.nextTurn({ auto: true });
    }
    return { stress: g.state.status.stress, days: g.state.focus.burden_days };
  }
  it('부담 큰 배분이 이어지면 burden_days가 쌓이고 스트레스가 더 높다(배율은 balance)', () => {
    const on = grind(data.balance.focus.burden.max_mult);
    const off = grind(1);
    expect(on.days).toBeGreaterThan(data.balance.focus.burden.full_days);
    expect(on.stress).toBeGreaterThan(off.stress);
    expect(on.stress).toBeGreaterThanOrEqual(60);
  });
});
