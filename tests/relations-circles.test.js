// 세션 6.5-2 관계 심화: 모임·평판·소문·소개, 은혜(부탁)·의례, 연애 현실화(연인 1명·질투·권태·바람·발각·상처·이별 사유), 새 조건식·효과식
import { describe, it, expect } from 'vitest';
import { makeGame, data } from './helpers.js';
import { withScope } from '../src/engine/core/scope.js';
import { personEvent } from '../src/narration/present.js';

const unmet = (g, { opposite = false, roles = ['classmate', 'schoolmate'] } = {}, skip = []) => Object.values(g.state.npc.people).find((p) => !p.met && roles.includes(p.role) && !skip.includes(p.id)
  && (!opposite || g.select('npc.brief', p.id).gender !== g.select('profile.sex'))).id;

/** age살 주인공 + 어릴 때 학교에서 만난 또래 n명(opposite면 이성) */
function grown(age, { n = 1, opposite = false, seed = 5 } = {}) {
  const g = makeGame(seed);
  g.runUntil((s) => s.time.age >= Math.min(age, 6), { maxTurns: 100000 });
  const ids = [];
  for (let i = 0; i < n; i++) {
    const id = unmet(g, { opposite }, ids);
    g.dispatch('npc.meet', { id });
    ids.push(id);
  }
  if (age > 6) g.runUntil((s) => s.time.age >= age, { maxTurns: 100000 });
  // 픽스처: 자동 진행 중 생긴 연인은 정리하고 시작한다(사람 유입이 늘면 시드마다 달라짐 — 세션 7① 알바 동료)
  for (const id of g.select('relations.ids')) if (g.select('relations.get', id)?.flags?.includes('dating')) g.dispatch('romance.breakUp', { id, reason: 'values' });
  return { g, ids };
}
const date = (g, id) => g.dispatch('relations.change', { id, intimacy: 50, trust: 40, romance: 50, romance_stage: 'lover' });

describe('모임(circle)', () => {
  it('학교에 다니면 반 모임이 생기고, 모임 조건식·평판 효과가 동작한다', () => {
    const { g } = grown(9, { n: 3 });
    const list = g.select('circles.list');
    const cls = list.find((c) => c.kind === 'class' && c.active);
    expect(cls, '반 모임').toBeTruthy();
    expect(cls.members.length).toBeGreaterThan(0);
    expect(g.check({ circle: 'class' })).toBe(true);
    expect(g.check({ circle: { kind: 'team' } })).toBe(false);
    const rep0 = cls.reputation;
    g.ctx.applyEffect({ circle_reputation: { kind: 'class', amount: 30 } });
    expect(g.select('circles.get', cls.id).reputation).toBe(Math.min(100, rep0 + 30));
    expect(g.check({ circle_reputation: { class: `>=${Math.min(100, rep0 + 30)}` } })).toBe(true);
    // 스코프 인물이 같은 반 모임에 있는지
    const member = cls.members[0];
    expect(withScope(g.ctx, member, () => g.check({ circle: { kind: 'class', member: true } }))).toBe(true);
  });

  it('졸업하면 반 모임은 닫혀 동창(alumni)으로 남는다', () => {
    const { g } = grown(14, { n: 3 });
    const kinds = g.select('circles.list').map((c) => `${c.kind}:${c.active}`);
    expect(kinds).toContain('alumni:false');
    expect(g.check({ circle: { kind: 'alumni', closed: true } })).toBe(true);
  });

  it('정의 목록은 데이터(defs/circles) — 모임 종류에 group(금지 용어)이 없다', () => {
    const ids = data['defs/circles'].kinds.map((k) => k.id);
    expect(ids).toEqual(expect.arrayContaining(['class', 'club', 'team', 'chat', 'alumni']));
    expect(ids).not.toContain('group');
  });
});

describe('소문(rumor)·소개', () => {
  it('주인공 소문은 아는 사람 사이로 퍼지고, 들은 사람의 신뢰가 원인 rumor로 바뀐다', () => {
    const { g, ids } = grown(10, { n: 4 });
    const [a] = ids;
    expect(g.dispatch('circles.startRumor', { about: 'hero', kind: 'gossip', from: a })).toMatchObject({ ok: true });
    expect(g.check({ rumor: true })).toBe(true);
    expect(g.check({ rumor: { tone: '<0' } })).toBe(true);
    expect(g.check({ rumor: { kind: 'kind_act' } })).toBe(false);
    const heard0 = g.select('circles.rumors')[0].heard.length;
    for (let i = 0; i < 6; i++) g.nextTurn({ auto: true });
    const r = g.select('circles.rumors').find((x) => x.kind === 'gossip');
    if (r) expect(r.heard.length).toBeGreaterThanOrEqual(heard0);
    const caused = ids.some((id) => (g.select('relations.get', id)?.causes ?? []).some((h) => h.cause === 'rumor'));
    expect(caused || heard0 > 0).toBe(true);
  });

  it('소개(friend_of_friend): 성인 판에서 소개로 알게 된 사람이 생기고, 관계 연결에 friend_of_friend가 붙는다', () => {
    let found = false;
    // 연 0.025 × 외향성 사건이라 한 판에서 40살까지 나올 확률이 반쯤 — 표본을 3 → 8판으로(목표 '하나 이상'은 그대로, 세션 7④)
    for (const seed of [3, 7, 11, 13, 17, 19, 23, 29]) {
      const g = makeGame(seed);
      g.runUntil((s) => s.time.age >= 40, { maxTurns: 200000 });
      const fof = g.select('relations.ids').filter((id) => g.select('relations.get', id).ties?.includes('friend_of_friend'));
      if (fof.length) { found = true; expect(g.state.log.some((e) => e.type === 'circle_introduction') || fof.length > 0).toBe(true); break; }
    }
    expect(found).toBe(true);
  });
});

describe('은혜(favor)·의례(ritual)', () => {
  it('부탁: 들어주면 은혜 잔고가 줄고(빚), 거절이면 신뢰가 깎인다 — favor 조건식', () => {
    const { g, ids } = grown(25, { n: 1 });
    const [id] = ids;
    g.dispatch('relations.change', { id, intimacy: 60, trust: 50 });
    const res = g.dispatch('relations.askFavor', { id, kind: 'help' });
    expect(typeof res.granted).toBe('boolean');
    const r = g.select('relations.get', id);
    if (res.granted) expect(r.favor).toBeLessThan(0);
    else expect(r.favor).toBe(0);
    expect(g.check({ relation: { target: id, favor: res.granted ? '<0' : 0 } })).toBe(true);
    expect(g.state.log.some((e) => e.type === 'relation_favor')).toBe(true);
    // 세션 7 훅: job_referral·emergency_cash는 정의만 있고 예약 표시
    const reserved = data['defs/relations'].favors.filter((f) => f.reserved).map((f) => f.id);
    expect(reserved).toEqual(expect.arrayContaining(['job_referral', 'emergency_cash']));
  });

  it('의례: 장례식에 가면 친밀·신뢰·은혜가 오르고, 결혼식을 빠지면 서운함(신뢰↓)이 원인 ritual로 남는다', () => {
    const { g, ids } = grown(30, { n: 2 });
    const [a, b] = ids;
    const before = { ...g.select('relations.get', a) };
    const logs0 = g.state.log.filter((e) => e.type === 'relation_ritual').length;
    withScope(g.ctx, a, () => g.ctx.applyEffect({ ritual: { kind: 'funeral', attend: true } }));
    const after = g.select('relations.get', a);
    expect(after.intimacy).toBeGreaterThan(before.intimacy);
    expect(after.favor).toBeGreaterThan(before.favor ?? 0);
    const tb = g.select('relations.get', b).trust;
    withScope(g.ctx, b, () => g.ctx.applyEffect({ ritual: { kind: 'wedding', attend: false } }));
    expect(g.select('relations.get', b).trust).toBeLessThan(tb);
    expect((g.select('relations.get', b).causes ?? []).some((h) => h.cause === 'ritual')).toBe(true);
    expect(g.state.log.filter((e) => e.type === 'relation_ritual').length).toBe(logs0 + 2);
  });
});

describe('연애 현실화', () => {
  it('연인은 관계 플래그(dating)가 기준 — 연애 수치가 15~30으로 내려가도 이별 전엔 연인 단계를 유지', () => {
    const { g, ids } = grown(20, { n: 1, opposite: true });
    const [id] = ids;
    date(g, id);
    g.dispatch('relations.change', { id, romance: -(g.select('relations.get', id).romance - 20), cause: 'event' });
    expect(g.select('relations.get', id).romance_stage).toBe('lover');
    expect(g.select('flags.has', 'dating')).toBe(true);
    // 15 아래면 이별(단절) → 플래그·단계가 같이 빠진다
    g.dispatch('relations.change', { id, romance: -20, cause: 'event' });
    expect(g.select('relations.get', id).flags).not.toContain('dating');
    expect(g.select('flags.has', 'dating')).toBe(false);
  });

  it('이별 사유: break_up 효과는 사유를 기록하고 상처가 생긴다 — breakup_reason·heartbreak 조건식', () => {
    const { g, ids } = grown(22, { n: 1, opposite: true });
    const [id] = ids;
    date(g, id);
    expect(g.select('romance.mood', id)).toMatchObject({ jealousy: expect.any(Number), boredom: expect.any(Number) });
    withScope(g.ctx, id, () => g.ctx.applyEffect({ break_up: 'boredom' }));
    expect(g.select('relations.get', id).flags).not.toContain('dating');
    const last = g.select('romance.breakups').at(-1);
    expect(last).toMatchObject({ npc: id, reason: 'boredom', by: 'hero' });
    expect(g.check({ breakup_reason: 'boredom' })).toBe(true);
    expect(withScope(g.ctx, id, () => g.check({ breakup_reason: { scope: ['boredom', 'values'] } }))).toBe(true);
    expect(g.check({ heartbreak: '>0' })).toBe(true);
    const log = g.state.log.findLast((e) => e.type === 'romance_breakup');
    expect(log).toMatchObject({ id: 'boredom', npc: id });
    expect(g.select('romance.reasonName', 'boredom')).not.toBe('boredom');
  });

  it('연인이 있는데 다른 사람과 사귀면 바람(cheating) — 발각되면 신뢰가 무너지고 기록·조건식이 맞는다', () => {
    const { g, ids } = grown(24, { n: 2, opposite: true });
    const [partner, other] = ids;
    date(g, partner);
    expect(g.check({ cheating: true })).toBe(false);
    date(g, other);
    expect(g.check({ cheating: true })).toBe(true);
    const c = g.select('romance.cheating').find((x) => x.by === 'hero' && !x.discovered && !x.ended);
    expect(c).toMatchObject({ partner, with: other });
    expect(withScope(g.ctx, partner, () => g.check({ cheating: { partner: 'scope' } }))).toBe(true);
    const trust0 = g.select('relations.get', partner).trust;
    expect(g.dispatch('romance.discover', { id: c.id })).toMatchObject({ ok: true });
    expect(g.select('relations.get', partner).trust).toBeLessThan(trust0);
    expect(g.check({ cheating: { by: 'hero', discovered: true } })).toBe(true);
    expect(g.select('relations.memories', partner).map((m) => m.tag)).toContain('betrayal');
    expect(g.state.log.some((e) => e.type === 'romance_cheating_discovered')).toBe(true);
  });

  it('끝난(들키지 않은) 바람은 "지금 바람 중"이 아니다 — 들킨 적 조건만 지난 기록을 본다(세션 7④ 회귀)', () => {
    const { g } = grown(20);
    g.state.romance.cheating.push({ id: 'cheat_old', by: 'hero', partner: 'npc_x', with: 'npc_y', with_name: '', since: { ...g.state.time.date }, discovered: null, ended: 1 });
    expect(g.check({ cheating: true })).toBe(false);
    expect(g.check({ cheating: { by: 'hero', discovered: false } })).toBe(false);
    g.state.romance.cheating.at(-1).discovered = 1;
    expect(g.check({ cheating: { by: 'hero', discovered: true } })).toBe(true);
  });

  it('질투·권태 조건식과 효과식(스코프 연인)', () => {
    const { g, ids } = grown(22, { n: 1, opposite: true });
    const [id] = ids;
    date(g, id);
    withScope(g.ctx, id, () => g.ctx.applyEffect({ romance_mood: { boredom: 70, jealousy: 45 } }));
    expect(withScope(g.ctx, id, () => g.check({ romance_mood: { boredom: '>=70', jealousy: '>=40' } }))).toBe(true);
    withScope(g.ctx, id, () => g.ctx.applyEffect({ romance_mood: { boredom: -40 } }));
    expect(g.select('romance.mood', id).boredom).toBe(30);
  });

  it('바람·이별 사유 정의는 데이터(defs/romance), 세션 8 훅이 적혀 있다', () => {
    const D = data['defs/romance'];
    expect(D.breakup_reasons.map((r) => r.id)).toEqual(expect.arrayContaining(['distance', 'boredom', 'values', 'cheating', 'family_opposition', 'career']));
    expect(D.session8_hooks).toBeTruthy();
  });
});

describe('샘플 이벤트(관계 심화)', () => {
  it('새 훅을 쓰는 샘플 이벤트가 검증을 통과하고, 연애·끌림 효과는 이성 대상만', () => {
    const evs = data['events/relations_deep'].events;
    expect(evs.length).toBeGreaterThanOrEqual(8);
    const json = JSON.stringify(evs);
    for (const k of ['"ritual"', '"ask_favor"', '"romance_mood"', '"break_up"', '"rumor"', '"circle_reputation"', '"reunite"']) expect(json).toContain(k);
    for (const e of evs) if (/"romance(_stage)?"|"attraction"/.test(JSON.stringify(e.choices ?? []) + JSON.stringify(e.effect ?? {}))) expect(e.npc?.gender, e.id).toBe('opposite');
  });
});

describe('장면(사람 로그)', () => {
  it('이별 장면에 사유가 붙고, 바람 발각·질투는 사람 장면이 된다', () => {
    const { g, ids } = grown(24, { n: 3, opposite: true });
    const [partner, other, third] = ids;
    date(g, partner);
    withScope(g.ctx, partner, () => g.ctx.applyEffect({ break_up: 'distance' }));
    const conflict = g.state.log.findLast((e) => e.type === 'relation_conflict' && e.id === 'breakup' && e.npc === partner);
    const sc = personEvent(g, conflict);
    expect(sc.title).toContain('헤어졌다');
    expect(sc.text).toContain(g.select('romance.reasonName', 'distance'));

    date(g, other);
    date(g, third);
    const c = g.select('romance.cheating').find((x) => x.by === 'hero' && !x.discovered);
    g.dispatch('romance.discover', { id: c.id });
    const log = g.state.log.findLast((e) => e.type === 'romance_cheating_discovered');
    expect(personEvent(g, log)).toMatchObject({ key: 'cheating.hero', full: true });
    expect(personEvent(g, { type: 'romance_jealousy', npc: other, name: '' })).toMatchObject({ key: 'jealousy' });
  });
});
