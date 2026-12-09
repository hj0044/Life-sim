// 세션 4-1: 가족 생성·유전, NPC 풀·등급·자율 사건, 관계 3축·단계·갈등, 조건식·효과식
import { describe, it, expect } from 'vitest';
import { makeGame, data } from './helpers.js';
import { createGame } from '../src/engine/game.js';
import { inheritTalents, inheritHeight } from '../src/engine/gen/protagonist.js';

const withData = (patch) => {
  const d = { ...data, ...patch };
  const g = createGame({ data: d });
  return g;
};

describe('NPC 데이터 스키마', () => {
  it('NPC 100명(또래 60·윗세대 25·아랫세대 15)이 검증을 통과한다', () => {
    const g = makeGame();
    expect(g.dataErrors).toEqual([]);
    const gens = data.npcs.npcs.reduce((m, n) => ((m[n.generation] = (m[n.generation] ?? 0) + 1), m), {});
    expect(gens).toEqual({ peer: 60, elder: 25, junior: 15 });
    expect(data.npcs.npcs.map((n) => n.id)).toEqual(Array.from({ length: 100 }, (_, i) => `npc_${String(i + 1).padStart(3, '0')}`));
  });

  it('잘못된 NPC(능력치 누락·값 목록 밖·세대 나이 범위·중복 id)를 잡는다', () => {
    const base = data.npcs.npcs[0];
    const { logic, ...talents } = base.talents;
    void logic;
    const bad = [
      { ...base, id: 'npc_901', talents },
      { ...base, id: 'npc_902', family: { ...base.family, region: '제주' } },
      { ...base, id: 'npc_903', generation: 'elder', age_offset: 5 },
      { ...base, id: 'npc_904', values: ['돈', '권력'] },
      { ...base, id: 'npc_905', personality: { ...base.personality, humor: 50 } },
      { ...base },
    ];
    const errs = withData({ npcs: { npcs: [...data.npcs.npcs, ...bad] } }).dataErrors.join('\n');
    expect(errs).toMatch(/npc_901|능력치 12종/);
    expect(errs).toMatch(/제주/);
    expect(errs).toMatch(/elder age_offset/);
    expect(errs).toMatch(/권력/);
    expect(errs).toMatch(/humor/);
    expect(errs).toMatch(/npc_001.*중복|중복/);
  });
});

describe('가족 생성·유전', () => {
  it('부모 2명: 직업 이름·집안·성격·재능을 가진다', () => {
    const g = makeGame(3);
    const parents = g.select('family.geneticParents');
    expect(parents.map((p) => p.role).sort()).toEqual(['father', 'mother']);
    const info = g.select('family.info');
    expect(info.wealth).toBeGreaterThanOrEqual(1);
    expect(info.wealth).toBeLessThanOrEqual(5);
    const H = data['defs/family'].household;
    const jobNames = new Set([...H.job_fields.flatMap((f) => f.jobs.map((j) => j.name)), ...Object.values(H.none_job)]);
    for (const p of g.select('family.parents')) {
      expect(jobNames).toContain(p.job);
      expect(Object.keys(p.talents)).toHaveLength(12);
      expect(p.age_at_birth).toBeGreaterThanOrEqual(20);
      expect(g.select('relations.get', p.id).intimacy).toBeGreaterThan(50);
    }
    expect(parents.find((p) => p.role === 'father').name.startsWith(info.surname)).toBe(true);
  });

  it('유전 공식: 편차 0이면 부모 평균, 키는 성별 보정', () => {
    const g = makeGame();
    const ctx = g.ctx;
    const ids = data['defs/stats'].stats.map((s) => s.id);
    const p1 = { talents: Object.fromEntries(ids.map((id) => [id, 80])), adult_height: 180 };
    const p2 = { talents: Object.fromEntries(ids.map((id) => [id, 40])), adult_height: 160 };
    const t = inheritTalents(ctx, [p1, p2], () => 0);
    for (const id of ids) expect(t[id]).toBe(60);
    const off = data.balance.family.inherit.height_sex_offset;
    expect(inheritHeight(ctx, [p1, p2], 'M', 0)).toBe(170 + off.M);
    expect(inheritHeight(ctx, [p1, p2], 'F', 0)).toBe(170 + off.F);
    // 범위 밖은 자른다
    const hi = inheritTalents(ctx, [p1, p1], () => 50);
    for (const id of ids) expect(hi[id]).toBe(data.balance.gen.talent.max);
  });

  it('주인공 재능·키는 부모와 상관이 있다(시드 여러 개)', () => {
    const xs = [];
    const ys = [];
    const hx = [];
    const hy = [];
    for (let seed = 1; seed <= 120; seed++) {
      const g = makeGame(seed);
      const ps = g.select('family.geneticParents');
      for (const id of ['logic', 'stamina', 'looks']) {
        xs.push((ps[0].talents[id] + ps[1].talents[id]) / 2);
        ys.push(g.state.stats[id].talent);
      }
      hx.push((ps[0].adult_height + ps[1].adult_height) / 2);
      hy.push(g.state.body.adult_height - data.balance.family.inherit.height_sex_offset[g.select('profile.sex')]);
    }
    const corr = (a, b) => {
      const ma = a.reduce((s, x) => s + x, 0) / a.length;
      const mb = b.reduce((s, x) => s + x, 0) / b.length;
      let num = 0, da = 0, db = 0;
      a.forEach((x, i) => { num += (x - ma) * (b[i] - mb); da += (x - ma) ** 2; db += (b[i] - mb) ** 2; });
      return num / Math.sqrt(da * db);
    };
    expect(corr(xs, ys)).toBeGreaterThan(0.5);
    expect(corr(hx, hy)).toBeGreaterThan(0.5);
    // 분포 폭은 세션 2 랜덤(sd 16)과 비슷하게 유지
    const m = ys.reduce((s, x) => s + x, 0) / ys.length;
    const sd = Math.sqrt(ys.reduce((s, x) => s + (x - m) ** 2, 0) / ys.length);
    expect(sd).toBeGreaterThan(11);
    expect(sd).toBeLessThan(20);
  });
});

describe('NPC 풀·역할·현재 능력치', () => {
  it('새 게임: 풀에서 선발해 역할을 배정하고, 아직 안 만난 인물은 배경 등급', () => {
    const g = makeGame(5);
    const people = Object.values(g.state.npc.people);
    expect(people.length).toBeGreaterThan(0);
    for (const p of people) {
      expect(p.tier).toBe('background');
      expect(p.met).toBe(false);
      const role = data['defs/npc'].roles.find((r) => r.id === p.role);
      expect(role.generation).toBe(g.select('npc.person', p.id).generation);
    }
    // 반 친구는 같은 나이만
    for (const p of people.filter((x) => x.role === 'classmate')) expect(g.select('npc.person', p.id).age_offset).toBe(0);
  });

  it('현재 능력치는 나이·재능으로 계산(재능 이하, 나이 들면 상한 따라 변함)', () => {
    const g = makeGame(5);
    const id = Object.keys(g.state.npc.people)[0];
    g.dispatch('npc.meet', { id });
    const a = g.select('npc.person', id);
    expect(a.met).toBe(true);
    for (const [k, v] of Object.entries(a.stats)) expect(v).toBeLessThanOrEqual(a.talents[k]);
    g.runUntil((s) => s.time.age >= 30, { maxTurns: 5000 });
    const b = g.select('npc.person', id);
    expect(b.age).toBe(a.age + 30);
    expect(b.stats).not.toEqual(a.stats);
  });
});

describe('관계 단계·갈등', () => {
  // 5세: 학교 역할(반 친구·선후배)은 아직 안 만났고 접촉 규칙(학교)도 꺼져 있다 → 새 관계를 깨끗하게 시험
  const metPeer = (seed = 5, { opposite = false } = {}) => {
    const g = makeGame(seed);
    g.runUntil((s) => s.time.age >= 5, { maxTurns: 100 });
    const id = Object.values(g.state.npc.people).find((p) => !p.met && ['classmate', 'schoolmate'].includes(p.role)
      && (!opposite || g.select('npc.brief', p.id).gender !== g.select('profile.sex'))).id;
    g.dispatch('npc.meet', { id });
    expect(g.select('npc.contact', id)).toBeNull();
    return { g, id };
  };

  it('수치가 오르면 단계가 오르고 로그·이벤트가 남는다', () => {
    const { g, id } = metPeer();
    const seen = [];
    g.on('relation_stage_changed', (e) => e.id === id && seen.push(e.to));
    g.dispatch('relations.change', { id, intimacy: 40, trust: 30 });
    expect(g.select('relations.get', id).friend_stage).toBe('friend');
    g.dispatch('relations.change', { id, intimacy: 40, trust: 30 });
    expect(g.select('relations.get', id).friend_stage).toBe('best_friend');
    expect(seen).toEqual(['friend', 'best_friend']);
    expect(g.state.log.filter((e) => e.type === 'relation_stage' && e.npc === id).map((e) => e.to)).toEqual(['friend', 'best_friend']);
    expect(g.select('relations.get', id).friend_peak).toBe('best_friend');
  });

  it('연애: 연인은 dating 플래그(이벤트)가 있어야, 연애가 식으면 이별 갈등', () => {
    const { g, id } = metPeer(5, { opposite: true });
    g.dispatch('relations.change', { id, intimacy: 50, trust: 30, romance: 50 });
    expect(g.select('relations.get', id).romance_stage).toBe('some');
    g.dispatch('relations.change', { id, flags_add: ['dating'] });
    expect(g.select('relations.get', id).romance_stage).toBe('lover');
    expect(g.check({ relation_stage: { lover: true } })).toBe(true);
    g.dispatch('relations.change', { id, romance: -45 });
    const r = g.select('relations.get', id);
    expect(r.conflict).toBe('breakup');
    expect(r.flags).toContain('ex');
    expect(r.flags).not.toContain('dating');
    expect(r.romance_stage).toBe('none');
    // 세션 6.5(DESIGN 10.4): 화면 라벨은 조합 규칙(defs labels) — "전 연인" = breakup 이력의 표시 라벨
    expect(g.select('relations.label', id)).toBe('전 연인');
  });

  it('신뢰가 크게 깎이면 절교, 음수 신뢰는 아주 느리게 회복', () => {
    const { g, id } = metPeer();
    g.dispatch('relations.change', { id, trust: -100 });
    expect(g.select('relations.get', id).conflict).toBe('broken');
    const t0 = g.select('relations.get', id).trust;
    g.runUntil((s) => s.time.age >= 6, { maxTurns: 100 });
    const t1 = g.select('relations.get', id).trust;
    expect(t1).toBeGreaterThan(t0);
    expect(t1 - t0).toBeLessThanOrEqual(data.balance.relations.trust.recover_per_year * 1.2 + 1e-9);
  });

  it('접촉이 없으면 친밀이 서서히 감소', () => {
    const { g, id } = metPeer();
    g.dispatch('relations.change', { id, intimacy: 40 });
    const a = g.select('relations.get', id).intimacy;
    g.runUntil((s) => s.time.age >= 6, { maxTurns: 100 });
    const b = g.select('relations.get', id).intimacy;
    expect(b).toBeLessThan(a);
    expect(b).toBeGreaterThan(0);
  });
});

describe('등급 승격·강등', () => {
  it('가까워지면 주변 → 핵심, 연락이 끊기면 핵심 → 주변', () => {
    // 이벤트(오랜만의 연락 등)가 접촉을 만들지 않게 발생률 0
    const g = createGame({ data: { ...data, balance: { ...data.balance, events: { ...data.balance.events, rate: [{ when: {}, per_year: 0 }] } } } });
    g.newGame({ seed: 5 });
    g.runUntil((s) => s.time.age >= 25, { maxTurns: 5000 });
    const id = Object.values(g.state.npc.people).find((p) => ['classmate', 'schoolmate', 'teacher'].includes(p.role)).id;
    if (!g.state.npc.people[id].met) g.dispatch('npc.meet', { id });
    if (g.state.npc.people[id].tier === 'core') g.dispatch('npc.setTier', { id, tier: 'side' });
    expect(g.select('npc.tier', id)).toBe('side');
    g.dispatch('relations.change', { id, intimacy: 50, trust: 40, contact: true });
    g.nextTurn();
    expect(g.select('npc.tier', id)).toBe('core');
    expect(g.state.log.some((e) => e.type === 'npc_tier' && e.npc === id && e.id === 'core')).toBe(true);
    // 성인이라 학교 역할 접촉 없음 → 2년 뒤 강등(자동 배분이 이 사람을 초점에 넣지 않게 매 턴 빈 배분)
    g.runUntil((s) => {
      g.dispatch('focus.setPlan', { slots: s.focus.plan.slots.map(() => null) });
      return s.time.age >= 28;
    }, { maxTurns: 1000 });
    expect(g.select('npc.tier', id)).toBe('side');
  });

  it('등급별 계산 빈도: 주변 인물의 관계는 월 단위로만 계산', () => {
    // 성인 기간 건너뛰기를 끄고 1주 턴으로 확인
    const turnUnits = data.balance.time.turn_units.map(({ skip, ...u }) => u);
    const g = createGame({ data: { ...data, balance: { ...data.balance, time: { ...data.balance.time, turn_units: turnUnits } } } });
    g.newGame({ seed: 5 });
    g.runUntil((s) => s.time.age >= 25, { maxTurns: 5000 });
    const id = Object.keys(g.state.npc.people)[0];
    g.dispatch('npc.meet', { id });
    g.dispatch('relations.change', { id, intimacy: -100 }); // 승격되지 않게
    g.dispatch('npc.setTier', { id, tier: 'side' });
    g.state.relations.people[id].acc = 0; // 시험용: 계산 주기 처음부터
    g.nextTurn({ auto: true }); // 1주
    expect(g.select('relations.get', id).acc).toBe(7);
    for (let i = 0; i < 4; i++) g.nextTurn({ auto: true });
    expect(g.select('relations.get', id).acc).toBeLessThan(7);
  });

  it('핵심 인물 수는 core_max를 넘지 않는다', () => {
    const d = { ...data, balance: { ...data.balance, npc: { ...data.balance.npc, core_max: 1 } } };
    const g = createGame({ data: d });
    g.newGame({ seed: 5 });
    g.runUntil((s) => s.time.age >= 25, { maxTurns: 5000 });
    for (const id of Object.keys(g.state.npc.people).slice(0, 3)) {
      if (!g.state.npc.people[id].met) g.dispatch('npc.meet', { id });
      g.dispatch('relations.change', { id, intimacy: 60, trust: 50, contact: true });
    }
    g.nextTurn();
    expect(Object.values(g.state.npc.people).filter((p) => p.tier === 'core').length).toBeLessThanOrEqual(1);
  });
});

describe('조건식·효과식: relation · relation_stage · npc', () => {
  it('특정 인물·그런 사람이 있는지·몇 명인지', () => {
    const g = makeGame(5);
    const ids = Object.keys(g.state.npc.people);
    expect(g.check({ npc: { met: true } })).toBe(true); // 가족은 처음부터 만난 사람
    expect(g.check({ npc: { met: true, family: false } })).toBe(false);
    expect(g.check({ npc: { family: true, count: g.select('family.members').length } })).toBe(true); // 부모 + 형제·조부모
    expect(g.check({ npc: { id: ids[0], met: false } })).toBe(true);
    g.ctx.applyEffect({ npc: { id: ids[0], meet: true } });
    expect(g.check({ npc: { met: true, family: false } })).toBe(true);
    g.ctx.applyEffect({ relation: { target: ids[0], intimacy: 50, trust: 40 } });
    expect(g.check({ relation: { target: ids[0], friend_stage: '>=friend' } })).toBe(roleAxes(ids[0], g).includes('friend'));
    expect(g.check({ relation: { target: 'any', intimacy: '>=50' } })).toBe(true);
    expect(g.check({ relation: { intimacy: '>=0', count: '>=3' } })).toBe(true); // 부모 2 + 1
    expect(g.check({ relation_stage: { stranger: '>=0' } })).toBe(true);
    expect(() => g.check({ relation: { target: ids[0], friend_stage: '>=bff' } })).toThrow();
  });
});

function roleAxes(id, g) {
  return g.select('npc.role', id)?.axes ?? [];
}

describe('자율 사건', () => {
  it('만난 인물에게 진학·연애·이별·이사가 확률로 일어나고 구조화 로그로 남는다', () => {
    const kinds = new Set();
    for (const seed of [1, 2, 3, 4]) {
      const g = makeGame(seed);
      g.runUntil((s) => s.time.age >= 10, { maxTurns: 5000 });
      for (const id of Object.keys(g.state.npc.people)) g.dispatch('npc.meet', { id });
      g.on('log_added', (e) => e.type === 'npc_event' && kinds.add(e.kind));
      g.runUntil((s) => s.time.age >= 45, { maxTurns: 20000 });
    }
    for (const k of ['college', 'dating', 'breakup', 'move']) expect(kinds.has(k)).toBe(true);
    expect(kinds.has('job')).toBe(false); // 세션 7
  }, 30000);
});

describe('사람 초점 대상·함께한 일(세션 4-2)', () => {
  it('focusTargets: 관계 있는 사람 중 잊히지 않은 사람 전부, 역할 비용, 자동 배분 가중치 합 ≤ auto_total', () => {
    const g = makeGame(5);
    g.runUntil((s) => s.time.age >= 14, { maxTurns: 5000 });
    const T = g.select('relations.focusTargets');
    // 세션 6.5(DESIGN 10.4 recall): forgotten인 사람은 활성 관계망 밖 — 사람 탭처럼 초점 대상에서도 빠진다
    const known = g.select('relations.ids').filter((id) => g.select('relations.get', id).recall !== 'forgotten');
    expect(T.map((t) => t.id).sort()).toEqual(known.sort());
    const F = data.balance.relations.focus;
    expect(T.reduce((a, t) => a + t.weight, 0)).toBeLessThanOrEqual(F.auto_total + 1e-6);
    for (const t of T) {
      const role = g.select('npc.role', t.id);
      const moved = g.select('npc.brief', t.id).life.moved;
      expect(t.cost.money).toBe((role.focus.cost.money ?? 0) + (moved ? F.moved_extra.money : 0));
      expect(t.parent_weight).toBe(F.parent_weight[role.group]);
    }
  });

  it('함께한 일: 만남·단계 변화·자율 사건이 오래된 순으로, 최대 history_max개', () => {
    const g = makeGame(5);
    g.runUntil((s) => s.time.age >= 30, { maxTurns: 20000 });
    const max = data.balance.relations.history_max;
    let sawStage = false;
    for (const id of g.select('relations.ids')) {
      const hst = g.select('relations.history', id);
      expect(hst.length).toBeLessThanOrEqual(max);
      if (hst.length < max) expect(hst[0].kind).toBe('met');
      for (let i = 1; i < hst.length; i++) expect(hst[i].turn).toBeGreaterThanOrEqual(hst[i - 1].turn);
      if (hst.some((e) => e.kind === 'stage')) sawStage = true;
      for (const e of hst.filter((x) => x.kind === 'npc_event')) expect(e.life).toBeTruthy();
    }
    expect(sawStage).toBe(true);
  });
});
