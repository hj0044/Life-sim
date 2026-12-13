// relations: 주인공과 인물(가족·NPC)의 관계(DESIGN 10). 정의: data/defs/relations.json, 수치: balance.relations.
//
// state.relations = {
//   people: { [personId]: {
//     intimacy, trust, romance        3축(-100~100) — 주인공 → 상대
//     their: { intimacy, romance, attraction }  상대 → 주인공(비대칭, 짝사랑 = one_sided 조건)
//     affinity, compat_tags: []       개인 궁합(성격 조합 규칙으로 만날 때 정함)과 잘 맞는/부딪히는 이유
//     attraction                      끌림(0이면 연애 축이 자라지 않음)
//     ties: []                        연결(복수, 처음 알게 된 경로 = npc 역할 + 위계·재회로 붙는 연결)
//     flags: []                       관계 플래그(dating·engaged·married는 연애 단계 전환 효과 relation.romance_stage만 붙인다)
//     friend_stage, romance_stage     현재 단계 id(역할 axes에 없는 축은 null) / friend_peak, romance_peak 최고 단계
//     conflict                        단절 상태 id | null(서먹·절교·이별·이혼)
//     sentiment                       감정(warm·neutral·rival·feud·grudge)
//     causes: []                      최근 변화 원인 [{ cause, ref, turn, d }] — 전환의 계기(turning_point)를 여기서 고른다
//     memories: []                    공유 기억 [{ tag, strength, turn }] / recall: active·fading·forgotten
//     favor                           은혜·부탁 잔고(+면 상대가 나에게 갚을 것, -면 내가 빚짐)
//     no_contact, acc, last_focus, drift(활성 관계망 한도를 넘어 멀어지는 중), reunion_days(재회 뒤 다시 보는 기간)
//     history: []                     함께한 일(구조화, 최근 history_max개): kind met/stage/conflict/sentiment/reunion/npc_event/event
//   } },
//   first_love: personId | null,      첫사랑(처음 연인이 된 사람)
//   net_acc,                          활성 관계망 한도 다시 세기까지 쌓인 일수
// }
//
// 원칙(세션 6.5): 모든 관계 변화는 원인(contact event personality rumor favor time ritual)을 남기고,
// 단계·단절·감정 전환은 수치 문턱 + 최근 같은 방향 원인 하나(계기)로만 일어난다. 계기가 없으면 전환을 미룬다.
// 전역 플래그 dating·engaged·married는 관계 상태에서 자동 파생(단일 출처 = relations).
import { compare, splitArg, inList } from '../core/conditions.js';
const REL_ARG_KEYS = ['target', 'count']; // splitArg용(같은 배열이어야 캐시가 맞는다)
import { daysBetween } from '../core/dates.js';
import { clamp, interp } from '../core/curves.js';
import { scopeOf, withScope, checkIn } from '../core/scope.js';
import { causeOf } from '../core/cause.js';
import { rollSpec } from '../gen/people.js';
import { noteCause, pickTurning, CAUSE_KINDS } from '../relations/causes.js';
import { addMemory, addTogether, decayMemories, strongest, recallOf, memoryDef } from '../relations/memory.js';
import { rollCompat, traitPair } from '../relations/compat.js';
import { labelOf, tieName, primaryTie } from '../relations/labels.js';

const AXES = ['friend', 'romance'];
const defs = (ctx) => ctx.data['defs/relations'];
const bal = (ctx) => ctx.data.balance.relations;
const stagesOf = (ctx, axis) => defs(ctx).stages[axis];
const axisRange = (ctx, id) => defs(ctx).axes.find((a) => a.id === id) ?? { min: -100, max: 100 };
const active = (list) => list.filter((x) => !x.deprecated && !x.reserved);

function stageIndex(ctx, axis, id) {
  if (id == null) return -1;
  const i = stagesOf(ctx, axis).findIndex((s) => s.id === id);
  if (i < 0) throw new Error(`relation: '${axis}' 축에 '${id}' 단계 없음`);
  return i;
}

/** ">=friend" / "friend" / ["friend","best_friend"] 단계 비교 */
function stageCompare(ctx, axis, value, spec) {
  if (Array.isArray(spec)) return spec.includes(value);
  const m = String(spec).trim().match(/^(>=|<=|==|!=|>|<)?\s*(\w+)$/);
  if (!m) throw new Error(`relation: 단계 비교 형식 오류 ${spec}`);
  return compare(stageIndex(ctx, axis, value), `${m[1] ?? '=='}${stageIndex(ctx, axis, m[2])}`);
}

/** 짝사랑: 'me'(내가 좋아함) | 'them'(상대가 좋아함) | null */
function oneSided(ctx, r) {
  const O = bal(ctx).one_sided;
  const theirs = r.their?.romance ?? 0;
  if (r.romance >= O.high && theirs < O.low) return 'me';
  if (theirs >= O.high && r.romance < O.low) return 'them';
  return null;
}

/** 기억 조건: "first_love" · ["a","b"](하나라도) · { "first_love": ">=30" } */
function memoryMatch(r, spec) {
  const mem = r.memories ?? [];
  if (typeof spec === 'string' || Array.isArray(spec)) return [].concat(spec).some((t) => mem.some((m) => m.tag === t && m.strength > 0));
  return Object.entries(spec).every(([t, s]) => compare(mem.find((m) => m.tag === t)?.strength ?? 0, s));
}

/** 관계 필터 일치(조건식 relation) */
function matches(ctx, r, f) {
  if (!r) return false;
  for (const k in f) {
    const spec = f[k];
    let ok;
    switch (k) {
      case 'intimacy': case 'trust': case 'romance': case 'attraction': ok = compare(r[k], spec); break;
      case 'their_intimacy': ok = compare(r.their?.intimacy ?? 0, spec); break;
      case 'their_romance': ok = compare(r.their?.romance ?? 0, spec); break;
      case 'friend_stage': case 'friend_peak': ok = stageCompare(ctx, 'friend', r[k], spec); break;
      case 'romance_stage': case 'romance_peak': ok = stageCompare(ctx, 'romance', r[k], spec); break;
      case 'conflict': ok = spec === false ? !r.conflict : spec === true ? !!r.conflict : [].concat(spec).includes(r.conflict); break;
      case 'flag': ok = [].concat(spec).every((x) => r.flags.includes(x)); break;
      case 'flags_none': ok = ![].concat(spec).some((x) => r.flags.includes(x)); break;
      case 'since_contact': ok = compare(r.no_contact, spec); break;
      case 'favor': ok = compare(r.favor ?? 0, spec); break;
      case 'tie': ok = [].concat(spec).some((x) => r.ties?.includes(x)); break;
      case 'compat_tags': ok = [].concat(spec).some((x) => r.compat_tags?.includes(x)); break;
      case 'sentiment': ok = inList(spec, r.sentiment ?? 'neutral'); break;
      case 'recall': ok = inList(spec, r.recall ?? 'active'); break;
      case 'memory': ok = memoryMatch(r, spec); break;
      case 'one_sided': { const o = oneSided(ctx, r); ok = spec === true ? !!o : spec === false ? !o : o === spec; break; }
      default: throw new Error(`relation 조건: 알 수 없는 키 '${k}'`);
    }
    if (!ok) return false;
  }
  return true;
}

const nameOf = (ctx, id) => ctx.select('npc.brief', id)?.name ?? id;
const roleOf = (ctx, id) => ctx.select('npc.role', id);
const hasAxis = (ctx, id, axis) => (roleOf(ctx, id)?.axes ?? []).includes(axis);
const isFamily = (ctx, id) => roleOf(ctx, id)?.group === 'family';
const romanticFlags = new Set(['dating', 'engaged', 'married', 'casual', 'cohabit', 'divorce_filed']);

function romanticTarget(ctx, id) {
  const gender = ctx.select('npc.brief', id)?.gender;
  return gender != null && gender !== ctx.select('profile.sex');
}

const nowTurn = (state) => state.turn ?? 0;

/** 역할(처음 알게 된 경로) → 연결 + 위계 규칙(defs tie_rules) */
function addTies(ctx, id, r, role) {
  if (!role) return;
  r.ties ??= [];
  const push = (t) => {
    const i = r.ties.indexOf(t);
    if (i >= 0) r.ties.splice(i, 1);
    r.ties.push(t); // 마지막 = 가장 최근(대표 연결)
  };
  push(role);
  for (const rule of defs(ctx).tie_rules ?? []) if (rule.role === role && checkIn(ctx, id, rule.when ?? {})) push(rule.add);
}

function create(state, ctx, id, { random = true } = {}) {
  if (state.relations.people[id]) return state.relations.people[id];
  const role = roleOf(ctx, id);
  const start = role?.start ?? {};
  const B = bal(ctx);
  let affinity = 1;
  let compat_tags = [];
  let attraction = 0;
  let theirAttraction = 0;
  const eligible = (role?.axes ?? []).includes('romance') && romanticTarget(ctx, id);
  if (random) {
    // 개인 궁합: 성격 조합 규칙(defs compat) + 잡음(세션 6.5). 규칙 데이터가 없으면 옛 방식(정규분포)
    if (defs(ctx).compat?.rules?.length) ({ affinity, tags: compat_tags } = rollCompat(ctx, defs(ctx), B.affinity, id));
    else affinity = Math.round(rollSpec(ctx, B.affinity, false) * 100) / 100;
    if (eligible) {
      const S = ctx.data.balance.social_affinity.romance;
      const near = Math.abs(ctx.select('socialAffinity.rank') - ctx.select('socialAffinity.rank', id)) <= 1;
      const similarity = ctx.select('socialAffinity.between', id);
      const chance = B.romance.attraction.opposite * (S.attraction_base + S.similarity * similarity + S.near_class * Number(near));
      const strength = () => Math.round(ctx.rng.float(B.romance.strength.min, B.romance.strength.max) * 100) / 100;
      if (ctx.rng.chance(chance)) attraction = strength();
      // 상대의 끌림은 따로 뽑는다(서로 끌리기 쉽지만 늘 같지는 않다 — 짝사랑의 바탕)
      const T = B.their ?? {};
      if (ctx.rng.chance(attraction > 0 ? T.attraction_mutual ?? 0 : T.attraction_base ?? 0)) theirAttraction = strength();
    }
  }
  const r = {
    intimacy: start.intimacy ?? 0,
    trust: start.trust ?? 0,
    romance: eligible ? start.romance ?? 0 : 0,
    their: { intimacy: start.intimacy ?? 0, romance: 0, attraction: theirAttraction },
    affinity,
    compat_tags,
    attraction,
    ties: [],
    flags: [],
    friend_stage: null,
    romance_stage: null,
    friend_peak: null,
    romance_peak: null,
    conflict: null,
    sentiment: 'neutral',
    causes: [],
    memories: [],
    recall: 'active',
    no_contact: 0,
    acc: 0,
    drift: false,
    reunion_days: 0, favor: 0,
    history: [],
  };
  state.relations.people[id] = r;
  addTies(ctx, id, r, role?.id);
  if (!isFamily(ctx, id)) addMemory(defs(ctx), r, 'met', nowTurn(state));
  remember(state, ctx, id, { kind: 'met', role: role?.id ?? null });
  evaluate(state, ctx, id, { silent: true });
  ctx.emit('relation_created', { id });
  return r;
}

/** 함께한 일 기록(최근 history_max개) */
function remember(state, ctx, id, item) {
  const r = state.relations.people[id];
  if (!r) return;
  r.history ??= [];
  // 새 게임 초기화 중(time보다 먼저 초기화됨)엔 0세
  const age = state.time ? ctx.select('time.age') : 0;
  // 날짜는 사건 상세(공통 화면)·같은 나이 여러 기록 구분용. 이벤트 효과 안에서 생긴 기록은 그 이벤트 id(event)를 붙여 사건 상세로 잇는다(세션 7-1, review-6.5 A-04·B-03)
  const c = causeOf(ctx);
  const event = item.kind !== 'event' && c?.cause === 'event' ? c.ref : undefined;
  r.history.push({ ...item, ...(event ? { event } : {}), turn: nowTurn(state), age, date: state.time?.date ? { ...state.time.date } : null });
  const max = bal(ctx).history_max ?? 30;
  if (r.history.length > max) r.history.splice(0, r.history.length - max);
}

// 포화 성장: target까지 rate만큼, 가까울수록 느리게
function approach(v, target, rate) {
  if (v >= target || rate <= 0) return v;
  const room = target - v;
  return v + Math.min(room, rate * Math.min(1, room / Math.max(1, Math.abs(target))));
}
const toward0 = (v, amount) => (v > 0 ? Math.max(0, v - amount) : Math.min(0, v + amount));

/** 원인 적기(이 사람). d = 변화량 */
function note(state, ctx, r, cause, ref, d, commit = false) {
  noteCause(r, bal(ctx).causes, nowTurn(state), cause, ref, d, commit);
}

/** 상대 외향성 배율(상대 쪽 친밀 성장) */
function theirExt(ctx, id) {
  const e = ctx.select('npc.big5', id)?.extraversion;
  return e == null ? 1 : interp(bal(ctx).extraversion_mod, e);
}

// shared: 같은 날짜 변화 안에서 사람마다 같은 값(주인공 외향성 배율) — 처음 필요할 때 한 번만
function tick(state, ctx, id, days, shared = {}) {
  const r = state.relations.people[id];
  const B = bal(ctx);
  const years = days / 365.2425;
  const romAge = () => ctx.select('time.age') >= B.romance.min_age && (ctx.select('npc.brief', id)?.age ?? 0) >= B.romance.min_age;
  let c = r.drift ? null : ctx.select('npc.contact', id);
  let ref = c ? roleOf(ctx, id)?.id ?? null : null;
  // 재회 뒤 다시 보는 기간: 역할 접촉이 없어도 기억 세기만큼 다시 가까워진다
  if (!c && r.reunion_days > 0) {
    const RU = B.reunion;
    const f = Math.min(RU.max_factor, strongest(r) / RU.ref_strength);
    c = { intimacy: RU.intimacy_per_year * f, cap: (RU.cap_by_peak[r.friend_peak ?? 'stranger'] ?? 20) * Math.min(1, f) };
    ref = 'reunion';
  }
  if (r.reunion_days > 0) r.reunion_days = Math.max(0, r.reunion_days - days);
  const before = { intimacy: r.intimacy, trust: r.trust, romance: r.romance };
  if (c) {
    const ext = (shared.ext ??= interp(B.extraversion_mod, ctx.select('personality.trait', 'extraversion')));
    const social = ctx.select('socialAffinity.adultFriendship', id)?.contact ?? 1;
    const cap = Math.min(100, c.cap * r.affinity * social);
    r.intimacy = approach(r.intimacy, cap, c.intimacy * r.affinity * ext * years);
    r.trust = approach(r.trust, B.trust.cap, B.trust.gain_per_year * years);
    const t = (r.their ??= { intimacy: r.intimacy, romance: 0, attraction: 0 });
    t.intimacy = approach(t.intimacy, cap, c.intimacy * r.affinity * theirExt(ctx, id) * years);
    if (hasAxis(ctx, id, 'romance') && (r.attraction > 0 || t.attraction > 0) && romAge()) {
      if (r.attraction > 0) r.romance = approach(r.romance, B.romance.cap * r.attraction, B.romance.gain_per_year * years);
      if (t.attraction > 0) t.romance = approach(t.romance, B.romance.cap * t.attraction, B.romance.gain_per_year * years);
    }
    r.no_contact = 0;
    addTogether(defs(ctx), r, (B.memory?.together_per_year ?? 0) * years, nowTurn(state));
  } else {
    const over = Math.max(0, r.no_contact + days - B.decay.grace_days) - Math.max(0, r.no_contact - B.decay.grace_days);
    // 활성 관계망을 넘친 사람은 유예 없이 바로 멀어진다
    const y = (r.drift ? days : over) / 365.2425;
    r.no_contact += days;
    r.intimacy = toward0(r.intimacy, B.decay.intimacy_per_year * y);
    r.romance = toward0(r.romance, B.decay.romance_per_year * y);
    if (r.their) {
      r.their.intimacy = toward0(r.their.intimacy, B.decay.intimacy_per_year * y);
      r.their.romance = toward0(r.their.romance, B.decay.romance_per_year * y);
    }
  }
  if (r.trust < 0) r.trust = Math.min(0, r.trust + B.trust.recover_per_year * years);
  clampAxes(ctx, r);
  // 원인: 접촉(궁합이 만든 몫은 성격으로 나눠 적는다) / 시간
  const d = { intimacy: r.intimacy - before.intimacy, trust: r.trust - before.trust, romance: r.romance - before.romance };
  if (c) {
    const P = B.causes.personality_min ?? 0.08;
    const extra = r.affinity - 1;
    if (Math.abs(extra) >= P && d.intimacy) {
      const share = extra / r.affinity;
      const tag = r.compat_tags?.find((t) => Math.sign(defs(ctx).compat.rules.find((x) => x.id === t)?.affinity ?? 0) === Math.sign(extra)) ?? null;
      note(state, ctx, r, 'personality', tag, { intimacy: d.intimacy * share });
      d.intimacy *= 1 - share;
    }
    note(state, ctx, r, 'contact', ref, d);
  } else note(state, ctx, r, 'time', r.drift ? 'drift' : 'no_contact', d);
  decayMemories(defs(ctx), r, years, !!c);
  updateRecall(state, ctx, id, r);
  if (r.recall !== 'active') maybeReunite(state, ctx, id, r, years);
}

function clampAxes(ctx, r) {
  for (const k of ['intimacy', 'trust', 'romance']) {
    const { min, max } = axisRange(ctx, k);
    r[k] = Math.round(clamp(r[k], min, max) * 1000) / 1000;
  }
  if (r.their) {
    for (const k of ['intimacy', 'romance']) {
      const { min, max } = axisRange(ctx, k);
      r.their[k] = Math.round(clamp(r.their[k], min, max) * 1000) / 1000;
    }
  }
}

// ── 망각·재회 ──
function updateRecall(state, ctx, id, r) {
  const next = recallOf(bal(ctx).recall, r, isFamily(ctx, id));
  if (next !== r.recall) {
    const from = r.recall;
    r.recall = next;
    ctx.emit('relation_recall_changed', { id, from, to: next });
  }
}

function maybeReunite(state, ctx, id, r, years) {
  const RU = bal(ctx).reunion;
  const s = strongest(r);
  if (!RU || s < RU.min_strength) return;
  const f = Math.min(RU.max_factor, s / RU.ref_strength);
  const ok = RU.triggers.filter((t) => ctx.check(t.when ?? {}) && checkIn(ctx, id, t.who ?? {}));
  const rate = ok.reduce((sum, t) => sum + t.per_year, 0);
  if (!rate || !ctx.rng.chance(1 - Math.exp(-rate * f * years))) return;
  const trigger = ctx.rng.weighted(ok, (t) => t.per_year).id;
  reunite(state, ctx, id, trigger);
}

/** 재회: 다시 연락하는 사이(접촉 기간 시작 · 기억 '다시 만난 날' · 장면). 계기 trigger: class_reunion ritual chance sns introduction */
function reunite(state, ctx, id, trigger, { emit = true } = {}) {
  const r = state.relations.people[id];
  if (!r) return { ok: false, reason: '관계 없음' };
  const from = r.recall;
  r.reunion_days = bal(ctx).reunion.contact_days;
  r.no_contact = 0;
  r.drift = false;
  addMemory(defs(ctx), r, 'reunion', nowTurn(state));
  updateRecall(state, ctx, id, r);
  ctx.log({ type: 'relation_reunion', npc: id, name: nameOf(ctx, id), trigger, from });
  remember(state, ctx, id, { kind: 'reunion', trigger, from });
  if (emit) ctx.emit('npc_reunited', { id, trigger, source: 'relations' });
  evaluate(state, ctx, id);
  return { ok: true };
}

// ── 활성 관계망 한도 ──
function updateNetwork(state, ctx) {
  const N = bal(ctx).network;
  if (!N) return;
  const ext = interp(N.extraversion_mod, ctx.select('personality.trait', 'extraversion'));
  const age = interp(N.age_mod, ctx.select('time.ageExact'));
  const by = {};
  // 한 번 멀어진(drift) 사람은 다시 만날 계기(초점·접촉 이벤트·재회)가 있을 때까지 멀어진 채로 둔다 — 한도 안팎을 오가며 단계가 출렁이지 않게
  for (const [id, r] of Object.entries(state.relations.people)) {
    if (r.drift || !r.friend_stage || isFamily(ctx, id) || r.recall !== 'active' || r.romance_stage && r.romance_stage !== 'none') continue;
    (by[r.friend_stage] ??= []).push(r);
  }
  for (const [stage, cap0] of Object.entries(N.caps)) {
    const list = by[stage];
    const cap = Math.max(1, Math.round(cap0 * ext * age));
    if (!list || list.length <= cap) continue;
    // 접촉이 가장 뜸한 사람부터(무접촉 일수 큰 → 친밀 낮은)
    list.sort((a, b) => b.no_contact - a.no_contact || a.intimacy - b.intimacy);
    for (let i = 0; i < list.length - cap; i++) list[i].drift = true;
  }
}

// 재평가 생략: 단계·단절·감정 조건이 관계 기록 자신의 값(아래 SIG_FIELDS)만 읽는 데이터라면,
// 그 값들이 지난 평가 때와 같을 때 결과도 같다. 데이터가 다른 것(since_contact, 나이, 다른 사람…)을 읽으면 끈다.
const NUM_FIELDS = ['intimacy', 'trust', 'romance', 'their_intimacy', 'their_romance'];
const numOf = (r, k) => (k === 'their_intimacy' ? r.their?.intimacy ?? 0 : k === 'their_romance' ? r.their?.romance ?? 0 : r[k]);
const OTHER_FIELDS = ['friend_stage', 'romance_stage', 'friend_peak', 'romance_peak', 'conflict', 'sentiment'];
const PURE_REL_KEYS = new Set([...NUM_FIELDS, ...OTHER_FIELDS, 'flag', 'flags_none', 'tie', 'compat_tags']);
// 데이터 → null(재평가 생략 불가) | { 수치 필드: [비교식...] } — 수치는 "각 비교식의 참/거짓"만 조건 결과에 영향을 준다
const pureCache = new WeakMap();
function pureSpecs(ctx) {
  const d = defs(ctx);
  if (pureCache.has(d)) return pureCache.get(d);
  const specs = Object.fromEntries(NUM_FIELDS.map((f) => [f, []]));
  const ok = (c) => Object.entries(c ?? {}).every(([k, v]) => {
    if (k === 'all' || k === 'any') return v.every(ok);
    if (k === 'not') return ok(v);
    if (k !== 'relation' || !Object.keys(v).every((f) => PURE_REL_KEYS.has(f))) return false;
    for (const f of NUM_FIELDS) if (v[f] !== undefined) specs[f].push(v[f]);
    return true;
  });
  const pure = AXES.every((a) => stagesOf(ctx, a).every((s) => ok(s.when))) && d.conflicts.every((c) => ok(c.enter) && ok(c.clear))
    && (d.sentiments ?? []).every((s) => ok(s.when));
  pureCache.set(d, pure ? specs : null);
  return pureCache.get(d);
}
const lastSig = new WeakMap(); // 관계 기록 객체 → 마지막 평가 때 서명(세이브에 넣지 않는 계산 캐시)
// 서명 = [각 비교식의 참/거짓..., 단계·단절·감정 필드..., 플래그·연결·궁합 태그 문자열] (문자열을 만들지 않고 배열로 비교)
const flatCache = new WeakMap();
function flatSpecs(specs) {
  let f = flatCache.get(specs);
  if (!f) flatCache.set(specs, (f = NUM_FIELDS.flatMap((k) => specs[k].map((s) => [k, s]))));
  return f;
}
function sigOf(r, specs) {
  const out = flatSpecs(specs).map(([k, s]) => compare(numOf(r, k), s));
  for (const k of OTHER_FIELDS) out.push(r[k] ?? null);
  out.push(r.flags.join(','), (r.ties ?? []).join(','), (r.compat_tags ?? []).join(','));
  return out;
}
function sameSig(a, b) {
  if (!a || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

/** 단절 → 단계 → 감정 재계산. 바뀐 것은 로그·이벤트로 알린다 */
function evaluate(state, ctx, id, opts = {}) {
  const r = state.relations.people[id];
  const specs = pureSpecs(ctx);
  if (specs && sameSig(lastSig.get(r), sigOf(r, specs))) return;
  const deferred = evaluateNow(state, ctx, id, opts);
  // 계기가 없어 미룬 전환이 있으면 서명을 남기지 않는다(다음 변화 때 다시 본다)
  if (specs) {
    if (deferred) lastSig.delete(r);
    else lastSig.set(r, sigOf(r, specs));
  }
}

// 지금 재평가 중인 사람(단절 on_enter 효과가 change를 다시 부를 때 중첩 재평가를 막는다)
let evaluating = null;
function evaluateNow(state, ctx, id, opts = {}) {
  const prev = evaluating;
  evaluating = id;
  try {
    return evaluateInner(state, ctx, id, opts);
  } finally {
    evaluating = prev;
  }
}

/** 계기 고르기(이 사람의 최근 원인 중) */
function turning(state, ctx, r, spec) {
  return pickTurning(r, bal(ctx).causes, nowTurn(state), spec);
}

function evaluateInner(state, ctx, id, { silent = false } = {}) {
  const r = state.relations.people[id];
  const name = () => nameOf(ctx, id);
  let deferred = false;
  // 전환 하나: 조용한 평가(만날 때 첫 상태)는 계기 없이, 그 밖엔 계기가 있어야 한다
  const tp = (spec) => {
    if (silent) return { cause: null, ref: null };
    const t = turning(state, ctx, r, spec);
    if (!t) deferred = true;
    return t;
  };
  let romanceChanged = false;
  withScope(ctx, id, () => {
    // 단절 — 지금 단절보다 무거운 단절(replaces에 지금 단절이 있는 것: 서먹 중 이혼 등, 세션 8-1)은 바로 바꿔 든다
    const heavier = r.conflict ? defs(ctx).conflicts.find((x) => !x.deprecated && (x.replaces ?? []).includes(r.conflict) && ctx.check(x.enter)) : null;
    if (heavier) {
      const from = r.conflict;
      r.conflict = null;
      ctx.emit('relation_conflict_changed', { id, from, to: null });
    }
    if (r.conflict) {
      const c = defs(ctx).conflicts.find((x) => x.id === r.conflict);
      if (!c || ctx.check(c.clear ?? {})) {
        const t = c ? tp({ axes: ['intimacy', 'trust', 'romance'], sign: 1 }) : { cause: null };
        if (t) {
          const from = r.conflict;
          r.conflict = null;
          if (!silent) {
            ctx.log({ type: 'relation_conflict', id: 'cleared', npc: id, name: name(), from, turning_point: t });
            remember(state, ctx, id, { kind: 'conflict', id: 'cleared', from, turning_point: t });
          }
          ctx.emit('relation_conflict_changed', { id, from, to: null });
        }
      }
    } else {
      for (const c of defs(ctx).conflicts) {
        if (c.deprecated || !ctx.check(c.enter)) continue;
        const t = tp({ axes: ['intimacy', 'trust', 'romance'], sign: -1 });
        if (!t) break;
        r.conflict = c.id;
        if (c.on_enter) ctx.applyEffect(c.on_enter);
        if (!silent) {
          ctx.log({ type: 'relation_conflict', id: c.id, npc: id, name: name(), conflict_name: c.name, turning_point: t });
          remember(state, ctx, id, { kind: 'conflict', id: c.id, conflict_name: c.name, turning_point: t });
        }
        ctx.emit('relation_conflict_changed', { id, from: null, to: c.id });
        romanceChanged = true; // on_enter가 연애 플래그를 뗄 수 있다
        break;
      }
    }
    // 단계
    for (const axis of AXES) {
      const key = `${axis}_stage`;
      let next = null;
      // 연애 축은 연애 가능한 상대(이성)만 — 로드 때 initState가 정리하는 것과 같은 규칙(세션 7 검수 S7-14: 'none' ↔ null)
      if (hasAxis(ctx, id, axis) && (axis !== 'romance' || romanticTarget(ctx, id))) {
        for (const s of stagesOf(ctx, axis)) if (!s.deprecated && !s.reserved && ctx.check(s.when ?? {})) next = s.id;
      }
      const from = r[key];
      if (next === from) continue;
      const up = from == null || stageIndex(ctx, axis, next) > stageIndex(ctx, axis, from);
      // 역할이 바뀌어 축이 생기거나 사라지는 경우(null ↔ 단계)는 상태 정리라 계기가 필요 없다
      const t = from == null || next == null ? { cause: null, ref: null } : tp({ axes: axis === 'friend' ? ['intimacy', 'trust'] : ['romance', 'intimacy'], sign: up ? 1 : -1 });
      if (!t) continue;
      r[key] = next;
      const peak = `${axis}_peak`;
      if (next && stageIndex(ctx, axis, next) > stageIndex(ctx, axis, r[peak])) r[peak] = next;
      const def = next ? stagesOf(ctx, axis).find((s) => s.id === next) : null;
      if (up && def) stageMemory(state, ctx, id, r, def);
      if (!silent && from !== null) {
        const st = stagesOf(ctx, axis);
        const item = {
          id: axis, from, to: next,
          from_name: st.find((s) => s.id === from)?.name ?? '', to_name: st.find((s) => s.id === next)?.name ?? '',
          up, turning_point: t,
        };
        ctx.log({ type: 'relation_stage', npc: id, name: name(), ...item });
        remember(state, ctx, id, { kind: 'stage', ...item });
      }
      if (axis === 'romance') romanceChanged = true;
      ctx.emit('relation_stage_changed', { id, axis, from, to: next });
    }
    // 감정(마지막으로 맞는 것)
    const list = defs(ctx).sentiments;
    if (list?.length) {
      let next = list[0].id;
      for (const s of list) if (!s.deprecated && ctx.check(s.when ?? {})) next = s.id;
      const from = r.sentiment ?? 'neutral';
      if (next !== from) {
        const hostile = (x) => x === 'feud' || x === 'grudge';
        const spec = next === 'rival' ? { axes: ['intimacy', 'trust'], sign: 0, prefer: 'personality' }
          : hostile(next) ? { axes: ['trust', 'intimacy'], sign: -1 }
          : next === 'warm' || hostile(from) || from === 'rival' ? { axes: ['intimacy', 'trust'], sign: next === 'neutral' && from === 'warm' ? -1 : 1 }
          : { axes: ['intimacy', 'trust'], sign: -1 };
        const t = tp(spec);
        if (t) {
          r.sentiment = next;
          const notice = list.find((s) => s.id === next)?.icon || list.find((s) => s.id === from)?.icon;
          if (!silent && notice) {
            const item = { id: next, from, turning_point: t };
            ctx.log({ type: 'relation_sentiment', npc: id, name: name(), ...item });
            remember(state, ctx, id, { kind: 'sentiment', ...item });
          }
          ctx.emit('relation_sentiment_changed', { id, from, to: next });
        }
      }
    }
  });
  if (romanceChanged) syncDerivedFlags(state, ctx);
  return deferred;
}

/** 단계에 오르면 남는 기억(정의 memory / 처음이면 first_memory) */
function stageMemory(state, ctx, id, r, def) {
  if (def.memory) addMemory(defs(ctx), r, def.memory, nowTurn(state));
  if (def.first_memory && !state.relations.first_love) {
    state.relations.first_love = id;
    addMemory(defs(ctx), r, def.first_memory, nowTurn(state));
  }
}

/** 전역 플래그 dating·engaged·married = 그 연애 단계인 사람이 있는지(DESIGN 10.4 단일 출처) */
function syncDerivedFlags(state, ctx) {
  const map = defs(ctx).derived_flags;
  if (!map || !ctx.has('flags.has')) return;
  const people = Object.values(state.relations.people);
  // 전역 플래그 = 그 관계 플래그(연애 확정 commit이 붙이고 이별·이혼 단절이 뗀다)가 붙은 사람이 있는지.
  // 단계(lover는 연애 수치 문턱도 본다)가 아니라 확정 상태로 본다 — 수치가 잠깐 내려 단계가 흔들려도 사귀는 중이면 dating
  for (const [flag, relFlag] of Object.entries(map)) {
    if (flag.startsWith('_')) continue;
    const on = people.some((r) => r.flags.includes(relFlag));
    if (on !== ctx.select('flags.has', flag)) ctx.dispatch(on ? 'flags.add' : 'flags.remove', flag);
  }
}

/** 연애 단계 전환(효과식 relation.romance_stage): defs commit의 관계 플래그를 붙이고 뗀다 */
function commitStage(state, ctx, id, r, stage) {
  const c = defs(ctx).commit?.[stage];
  if (!c) throw new Error(`relation.romance_stage: '${stage}'는 전환할 수 있는 연애 단계가 아님`);
  for (const f of c.flags_add ?? []) if (!r.flags.includes(f)) r.flags.push(f);
  if (c.flags_remove) r.flags = r.flags.filter((f) => !c.flags_remove.includes(f));
  // 상대가 받아들였다 = 상대도 마음이 있다
  const B = bal(ctx);
  r.their ??= { intimacy: r.intimacy, romance: 0, attraction: 0 };
  r.their.attraction = Math.max(r.their.attraction, B.romance.strength.min);
  r.their.romance = Math.max(r.their.romance, B.one_sided?.high ?? 30);
}

function change(state, { id, intimacy = 0, trust = 0, romance = 0, attraction = 0, flags_add, flags_remove, contact = false, romance_stage, their_intimacy, their_romance, memory, favor, cause, ref }, ctx) {
  const r = state.relations.people[id];
  if (!r) return { ok: false, reason: '관계 없음' };
  const romantic = romanticTarget(ctx, id);
  if (!romantic) {
    romance = Math.min(0, romance);
    attraction = Math.min(0, attraction);
    flags_add = [].concat(flags_add ?? []).filter((flag) => !romanticFlags.has(flag));
    if (their_romance > 0) their_romance = 0;
    romance_stage = undefined;
  }
  const ctxCause = causeOf(ctx);
  const why = cause ?? ctxCause?.cause ?? 'event';
  const why_ref = ref ?? ctxCause?.ref ?? null;
  // 끌림: 이벤트가 0에서도 키울 수 있다(설렘·소개팅). 0~strength.max, 연애 축 없는 역할은 무시
  if (attraction && hasAxis(ctx, id, 'romance')) r.attraction = Math.round(clamp(r.attraction + attraction, 0, bal(ctx).romance.strength.max) * 100) / 100;
  const before = { intimacy: r.intimacy, trust: r.trust, romance: r.romance };
  r.intimacy += intimacy;
  r.trust += trust;
  r.romance += romance;
  // 상대 쪽: 따로 주지 않으면 친밀은 같이, 연애는 상대가 끌릴 때(오름)·늘(내림) 같이 움직인다
  r.their ??= { intimacy: r.intimacy, romance: 0, attraction: 0 };
  r.their.intimacy += their_intimacy ?? intimacy;
  r.their.romance += their_romance ?? (romance < 0 || r.their.attraction > 0 ? romance : 0);
  for (const f of [].concat(flags_add ?? [])) if (!r.flags.includes(f)) r.flags.push(f);
  if (flags_remove) r.flags = r.flags.filter((f) => ![].concat(flags_remove).includes(f));
  if (romance_stage && hasAxis(ctx, id, 'romance')) commitStage(state, ctx, id, r, romance_stage);
  if (romance_stage || flags_add || flags_remove) syncDerivedFlags(state, ctx);
  if (memory) for (const tag of [].concat(memory)) addMemory(defs(ctx), r, tag, nowTurn(state));
  if (favor) {
    const before = r.favor ?? 0;
    r.favor = Math.round(clamp(before + favor, -bal(ctx).favor.limit, bal(ctx).favor.limit) * 10) / 10;
    // 이벤트 효과의 은혜 변화: +면 내가 도와준 것(상대가 갚을 차례), −면 받은 것
    // (경조사 참석의 은혜는 의례 기록이 이미 말한다)
    if (why !== 'ritual') remember(state, ctx, id, { kind: 'favor', id: why_ref, dir: favor > 0 ? 'given' : 'received', granted: true, favor: Math.round((r.favor - before) * 10) / 10, balance: r.favor });
  }
  if (contact) {
    r.no_contact = 0;
    r.drift = false;
    if (r.recall !== 'active') updateRecall(state, ctx, id, r);
  }
  clampAxes(ctx, r);
  note(state, ctx, r, why, why_ref, { intimacy: r.intimacy - before.intimacy, trust: r.trust - before.trust, romance: r.romance - before.romance }, !!romance_stage);
  ctx.emit('relation_changed', { id, intimacy, trust, romance, cause: why });
  // 수치가 바뀌면 단계도 바로 맞춘다(이벤트 효과처럼 그 사람 스코프 안이어도).
  // 단절 on_enter 안(그 사람을 재평가 중)에서 부르면 바깥 재평가가 이어서 한다
  if (evaluating !== id) evaluate(state, ctx, id);
  return { ok: true };
}

/** 부탁하기(주인공 → 상대) { id, kind } — 받아 줄 확률 = 기본 + 친밀·신뢰 + 은혜 잔고. 들어주면 내가 빚지고, 거절당하면 신뢰가 깎인다(원인 favor).
 * 예약 종류(job_referral·emergency_cash)는 세션 7 직업·돈이 favor_asked를 받아 결과를 붙인다 */
function askFavor(state, ctx, { id, kind = 'help' }) {
  const r = state.relations.people[id];
  const def = defs(ctx).favors.find((f) => f.id === kind);
  if (!r || !def) return { ok: false, reason: !r ? '관계 없음' : `알 수 없는 부탁 '${kind}'` };
  const F = bal(ctx).favor;
  const p = clamp(F.base + F.intimacy * r.intimacy + F.trust * r.trust + F.balance * (r.favor ?? 0) - F.cost * def.cost, F.p_min, F.p_max);
  const granted = ctx.rng.chance(p);
  const before = r.favor ?? 0;
  change(state, granted
    ? { id, intimacy: F.granted_intimacy, cause: 'favor', ref: kind }
    : { id, trust: F.refused_trust, their_intimacy: F.refused_their_intimacy, cause: 'favor', ref: kind }, ctx);
  if (granted) r.favor = Math.round(clamp(before - def.cost, -F.limit, F.limit) * 10) / 10;
  const favorDelta = Math.round(((r.favor ?? 0) - before) * 10) / 10;
  // 받은 도움(들어줌)·거절 — 인물 상세 '도움·경조사'(review-6.5 A-04). favor −면 내가 갚을 차례
  remember(state, ctx, id, { kind: 'favor', id: kind, dir: 'received', granted, favor: favorDelta, balance: r.favor ?? 0 });
  ctx.log({ type: 'relation_favor', id: kind, npc: id, name: nameOf(ctx, id), granted, favor_name: def.name, favor: favorDelta, balance: r.favor ?? 0 });
  ctx.emit('favor_asked', { id, kind, granted, reserved: !!def.reserved });
  return { ok: true, granted, chance: p };
}

/** 관계 의례 { kind, attend } — 스코프 인물의 결혼식·장례식·돌잔치·명절 안부. 가면 가까워지고(멀어졌으면 재회), 거기서 그 사람을 아는 옛 지인과 마주치기도. 빠지면 서운함 */
function ritual(state, ctx, id, { kind, attend = true }) {
  const r = state.relations.people[id];
  const def = defs(ctx).rituals.find((x) => x.id === kind);
  if (!r || !def) throw new Error(`ritual: ${!r ? '관계 없음' : `알 수 없는 의례 '${kind}'`}`);
  change(state, { id, ...(attend ? def.attend : def.skip), cause: 'ritual', ref: kind }, ctx);
  ctx.log({ type: 'relation_ritual', id: kind, npc: id, name: nameOf(ctx, id), attend, ritual_name: def.name });
  remember(state, ctx, id, { kind: 'ritual', id: kind, attend });
  if (!attend) return;
  if (r.recall !== 'active') reunite(state, ctx, id, 'ritual');
  // 그 사람을 아는 사람 중 멀어진 사람(모임 그래프)과 다시 마주침
  if (def.reunion_chance && ctx.has('circles.neighbors') && ctx.rng.chance(def.reunion_chance)) {
    const faded = ctx.select('circles.neighbors', id).filter((x) => state.relations.people[x] && state.relations.people[x].recall !== 'active');
    if (faded.length) reunite(state, ctx, ctx.rng.pick(faded), 'ritual');
  }
}

/** 사람 초점: 친밀·신뢰(끌림 있으면 연애)를 포화 성장으로 올리고 접촉으로 친다(원인 contact = 함께 보낸 시간) */
function focusOn(state, ctx, id, years) {
  const r = state.relations.people[id];
  if (!r) return;
  const F = bal(ctx).focus;
  const before = { intimacy: r.intimacy, trust: r.trust, romance: r.romance };
  r.intimacy = approach(r.intimacy, F.cap, F.intimacy_per_year * r.affinity * years);
  r.trust = approach(r.trust, F.cap, F.trust_per_year * years);
  r.their ??= { intimacy: r.intimacy, romance: 0, attraction: 0 };
  r.their.intimacy = approach(r.their.intimacy, F.cap, F.intimacy_per_year * r.affinity * years * (bal(ctx).their?.focus_share ?? 1));
  if (hasAxis(ctx, id, 'romance')) {
    const minAge = bal(ctx).romance.min_age;
    if (ctx.select('time.age') >= minAge && (ctx.select('npc.brief', id)?.age ?? 0) >= minAge) {
      if (r.attraction > 0) r.romance = approach(r.romance, F.cap * r.attraction, F.romance_per_year * years);
      if (r.their.attraction > 0) r.their.romance = approach(r.their.romance, F.cap * r.their.attraction, F.romance_per_year * years * (bal(ctx).their?.focus_share ?? 1));
    }
  }
  r.no_contact = 0;
  r.drift = false;
  r.last_focus = state.turn; // 이벤트 등장 인물 규칙 npc.from = "focus"(이번 턴 초점 받은 사람)
  clampAxes(ctx, r);
  note(state, ctx, r, 'contact', 'focus', { intimacy: r.intimacy - before.intimacy, trust: r.trust - before.trust, romance: r.romance - before.romance });
  if (r.recall !== 'active') updateRecall(state, ctx, id, r);
  ctx.emit('relation_changed', { id, intimacy: 0, trust: 0, romance: 0, cause: 'contact' });
  evaluate(state, ctx, id);
}

/** 사람 초점 대상: 관계 있는 사람 중 잊히지 않은 사람(단절 중이어도 초점으로 회복을 노릴 수 있다).
 * cost = 역할 focus.cost(+이사 간 사람은 moved_extra), weight = 역할 weight × (base + 친밀/100), 합이 auto_total을 넘으면 비례 축소 */
function focusTargets(state, ctx) {
  const F = bal(ctx).focus;
  const out = [];
  const heroAge = ctx.select('time.age');
  const romanceAge = heroAge >= bal(ctx).romance.min_age;
  let traitMult = null; // 성향 배율은 사람과 무관 — 처음 필요할 때 한 번만
  for (const [id, r] of Object.entries(state.relations.people)) {
    if (r.recall === 'forgotten') continue;
    const p = ctx.select('npc.focusInfo', id);
    if (!p) continue;
    const role = roleOf(ctx, id);
    const cost = focusCostOf(F, role, p.moved);
    let raw = (role?.focus?.weight ?? 1) * Math.max(0, F.intimacy_base + r.intimacy / 100);
    // 연애: 끌림·연애 수치가 있으면 성향(외향·개방)에 따라 그 사람에게 더 자주 초점(balance.relations.focus.romance)
    if (F.romance && r.attraction > 0 && (role?.axes ?? []).includes('romance') && romanceAge) {
      if (traitMult == null) {
        traitMult = 1;
        for (const [trait, coef] of Object.entries(F.romance.traits ?? {})) traitMult *= Math.max(0.1, 1 + (coef * (ctx.select('personality.trait', trait) - 50)) / 50);
      }
      raw *= 1 + F.romance.weight * traitMult * Math.max(r.attraction, Math.max(0, r.romance) / 100);
    }
    raw *= ctx.select('socialAffinity.adultFriendship', id)?.focus ?? 1;
    out.push({ id, name: p.name, role: role?.id ?? null, group: role?.group ?? null, cost, weight: raw, parent_weight: F.parent_weight[role?.group] ?? 0 });
  }
  // weight에 먼저 원래 값(raw)을 넣고, 합이 auto_total을 넘으면 비례 축소(새 객체를 만들지 않고)
  let total = 0;
  for (const t of out) total += t.weight;
  if (total > F.auto_total) {
    const scale = F.auto_total / total;
    for (const t of out) t.weight *= scale;
  }
  return out;
}

/** 사람 초점 비용: 역할 focus.cost(+이사 간 사람은 moved_extra) */
function focusCostOf(F, role, moved) {
  const cost = { ...(role?.focus?.cost ?? {}) };
  if (moved) for (const [k, v] of Object.entries(F.moved_extra ?? {})) cost[k] = (cost[k] ?? 0) + v;
  return cost;
}

const stageName = (ctx, axis, id) => stagesOf(ctx, axis).find((s) => s.id === id)?.name ?? null;

/** 이벤트 등장 인물 묶음(npc.group): 가족 / 친구(우정 친구 이상·썸 이상) / 아는 사람 */
function groups(state, ctx) {
  const out = { family: [], friends: [], acquaintances: [] };
  for (const [id, r] of Object.entries(state.relations.people)) {
    const group = roleOf(ctx, id)?.group;
    if (group === 'family') out.family.push(id);
    else if (r.romance_stage && stageIndex(ctx, 'romance', r.romance_stage) >= stageIndex(ctx, 'romance', 'some')) out.friends.push(id);
    else if (r.friend_stage && stageIndex(ctx, 'friend', r.friend_stage) >= stageIndex(ctx, 'friend', 'friend')) out.friends.push(id);
    else out.acquaintances.push(id);
  }
  const byIntimacy = (a, b) => state.relations.people[b].intimacy - state.relations.people[a].intimacy;
  for (const k of Object.keys(out)) out[k].sort(byIntimacy);
  return out;
}

/** 사람 탭 묶음(UI_RULES 6): 라벨 규칙의 group — family · close · faded · other, 그리고 연결별(모임별) */
function board(state, ctx) {
  const out = { family: [], close: [], faded: [], other: [], byTie: {}, labels: {}, forgotten: 0 };
  for (const [id, r] of Object.entries(state.relations.people)) {
    if (r.recall === 'forgotten') {
      out.forgotten++;
      continue;
    }
    const l = labelOf(ctx, defs(ctx), id, r);
    out.labels[id] = l?.text ?? '';
    (out[l?.group] ?? out.other).push(id);
    if (l?.group !== 'family' && l?.group !== 'faded') {
      const tie = primaryTie(r);
      if (tie) (out.byTie[tie] ??= []).push(id);
    }
  }
  const byIntimacy = (a, b) => state.relations.people[b].intimacy - state.relations.people[a].intimacy;
  for (const k of ['family', 'close', 'faded', 'other']) out[k].sort(byIntimacy);
  for (const k of Object.keys(out.byTie)) out.byTie[k].sort(byIntimacy);
  return out;
}

const stageList = (axis) => ({
  type: 'array',
  items: {
    type: 'object',
    required: ['id', 'name', 'when'],
    properties: {
      id: { type: 'string', id: `rel_stage_${axis}` }, name: { type: 'string' }, when: { type: 'condition' }, note: { type: 'string' },
      memory: { type: 'string', ref: 'rel_memory' }, first_memory: { type: 'string', ref: 'rel_memory' }, reserved: { type: 'boolean' }, deprecated: { type: 'boolean' },
    },
  },
  custom: (v) => (Object.keys(v[0]?.when ?? { x: 1 }).length ? '첫 단계는 조건 없는 기본 단계({})여야 함' : null),
});

const flagEdit = { type: 'object', properties: { flags_add: { type: 'array', items: { type: 'string' } }, flags_remove: { type: 'array', items: { type: 'string' } } } };

const schemas = {
  'defs/relations': {
    type: 'object',
    required: ['axes', 'stages', 'conflicts', 'ties', 'sentiments', 'memories', 'labels', 'compat', 'commit', 'derived_flags', 'favors', 'rituals'],
    properties: {
      axes: {
        type: 'array',
        items: {
          type: 'object',
          required: ['id', 'name', 'min', 'max'],
          properties: { id: { type: 'string', enum: ['intimacy', 'trust', 'romance'], id: 'rel_axis' }, name: { type: 'string' }, min: { type: 'number' }, max: { type: 'number' } },
        },
      },
      stages: { type: 'object', required: AXES, properties: { friend: stageList('friend'), romance: stageList('romance') } },
      conflicts: {
        type: 'array',
        items: {
          type: 'object',
          required: ['id', 'name', 'enter', 'clear'],
          properties: { id: { type: 'string', id: 'rel_conflict' }, name: { type: 'string' }, enter: { type: 'condition' }, clear: { type: 'condition' }, on_enter: { type: 'effect' }, note: { type: 'string' }, replaces: { type: 'array', items: { type: 'string' } } },
        },
      },
      ties: {
        type: 'array',
        items: {
          type: 'object',
          required: ['id'],
          properties: { id: { type: 'string', id: 'rel_tie' }, role: { type: 'boolean' }, name: { type: 'string' }, rank: { type: 'string', enum: ['up', 'down'] } },
          custom: (t) => (t.role || t.name ? null : `${t.id}: 역할 재사용(role: true)이 아니면 name 필요`),
        },
      },
      tie_rules: { type: 'array', items: { type: 'object', required: ['role', 'add'], properties: { role: { type: 'string', ref: 'rel_tie' }, add: { type: 'string', ref: 'rel_tie' }, when: { type: 'condition' } } } },
      compat: {
        type: 'object',
        required: ['rules'],
        properties: {
          rules: {
            type: 'array',
            items: { type: 'object', required: ['id', 'name', 'when', 'affinity'], properties: { id: { type: 'string', id: 'rel_compat' }, name: { type: 'string' }, when: { type: 'condition' }, affinity: { type: 'number', min: -1, max: 1 } } },
          },
        },
      },
      sentiments: {
        type: 'array',
        items: { type: 'object', required: ['id', 'name', 'when'], properties: { id: { type: 'string', enum: ['warm', 'neutral', 'rival', 'feud', 'grudge'], id: 'rel_sentiment' }, name: { type: 'string' }, icon: { type: 'string' }, when: { type: 'condition' } } },
        custom: (v) => (v[0]?.id === 'neutral' && !Object.keys(v[0].when ?? {}).length ? null : '첫 감정은 조건 없는 neutral이어야 함'),
      },
      memories: {
        type: 'array',
        items: { type: 'object', required: ['id', 'name', 'decay_per_year'], properties: { id: { type: 'string', id: 'rel_memory' }, name: { type: 'string' }, strength: { type: 'number', min: 0, max: 100 }, max: { type: 'number', min: 0, max: 100 }, decay_per_year: { type: 'number', min: 0 }, reserved: { type: 'boolean' }, note: { type: 'string' } } },
      },
      recall: { type: 'array', items: { type: 'object', required: ['id', 'name'], properties: { id: { type: 'string', enum: ['active', 'fading', 'forgotten'] }, name: { type: 'string' } } } },
      labels: {
        type: 'object',
        required: ['rules'],
        properties: {
          rules: {
            type: 'array',
            items: { type: 'object', required: ['when', 'text', 'group'], properties: { when: { type: 'condition' }, text: { type: 'string' }, group: { type: 'string', enum: ['family', 'close', 'faded', 'other'] } } },
            custom: (v) => (Object.keys(v.at(-1)?.when ?? { x: 1 }).length ? '마지막 라벨 규칙은 조건 없는 기본({})이어야 함' : null),
          },
        },
      },
      commit: { type: 'object', properties: { lover: flagEdit, engaged: flagEdit, spouse: flagEdit } },
      derived_flags: { type: 'object', values: { type: 'string' } },
      favors: { type: 'array', items: { type: 'object', required: ['id', 'name', 'cost'], properties: { id: { type: 'string', id: 'rel_favor' }, name: { type: 'string' }, cost: { type: 'number', min: 0 }, reserved: { type: 'boolean' }, note: { type: 'string' } } } },
      rituals: { type: 'array', items: { type: 'object', required: ['id', 'name', 'attend', 'skip'], properties: { id: { type: 'string', id: 'rel_ritual' }, name: { type: 'string' }, attend: { type: 'object' }, skip: { type: 'object' }, reunion_chance: { type: 'number', min: 0, max: 1 } } } },
    },
  },
  'balance.relations': {
    type: 'object',
    required: ['decay', 'trust', 'romance', 'affinity', 'extraversion_mod', 'focus', 'history_max', 'their', 'one_sided', 'causes', 'memory', 'recall', 'reunion', 'network', 'favor'],
    properties: {
      history_max: { type: 'integer', min: 1 },
      focus: {
        type: 'object',
        required: ['intimacy_per_year', 'trust_per_year', 'romance_per_year', 'cap', 'intimacy_base', 'auto_total', 'parent_weight'],
        properties: {
          intimacy_per_year: { type: 'number', min: 0 }, trust_per_year: { type: 'number', min: 0 }, romance_per_year: { type: 'number', min: 0 },
          cap: { type: 'number', min: 0, max: 100 }, intimacy_base: { type: 'number' }, auto_total: { type: 'number', min: 0 },
          parent_weight: { type: 'object', values: { type: 'number', min: 0 } },
          moved_extra: { type: 'object', values: { type: 'number', min: 0 } },
          romance: { type: 'object', required: ['weight'], properties: { weight: { type: 'number', min: 0 }, traits: { type: 'object', keyRef: 'big5', values: { type: 'number' } } } },
        },
      },
      decay: { type: 'object', required: ['grace_days', 'intimacy_per_year', 'romance_per_year'], values: { type: 'number', min: 0 } },
      trust: { type: 'object', required: ['gain_per_year', 'cap', 'recover_per_year'], values: { type: 'number' } },
      romance: { type: 'object', required: ['min_age', 'gain_per_year', 'cap', 'attraction', 'strength'] },
      affinity: { type: 'object', required: ['mean', 'sd', 'min', 'max'] },
      their: { type: 'object', required: ['attraction_mutual', 'attraction_base'] },
      one_sided: { type: 'object', required: ['high', 'low'] },
      causes: { type: 'object', required: ['window_turns', 'max'] },
      memory: { type: 'object', required: ['together_per_year'] },
      recall: { type: 'object', required: ['active_days', 'active_intimacy', 'fading_min'] },
      reunion: {
        type: 'object',
        required: ['min_strength', 'ref_strength', 'max_factor', 'contact_days', 'intimacy_per_year', 'cap_by_peak', 'triggers'],
        properties: {
          triggers: { type: 'array', items: { type: 'object', required: ['id', 'per_year'], properties: { id: { type: 'string', enum: ['class_reunion', 'ritual', 'chance', 'sns', 'introduction'] }, per_year: { type: 'number', min: 0 }, when: { type: 'condition' }, who: { type: 'condition' } } } },
        },
      },
      network: { type: 'object', required: ['check_days', 'caps', 'extraversion_mod', 'age_mod'] },
      favor: { type: 'object', required: ['base', 'intimacy', 'trust', 'balance', 'cost', 'p_min', 'p_max', 'granted_intimacy', 'refused_trust', 'refused_their_intimacy', 'limit'] },
    },
  },
};

/** 단계 id가 어느 축인지(relation_stage 조건) */
function axisOfStage(ctx, id) {
  for (const axis of AXES) if (stagesOf(ctx, axis).some((s) => s.id === id)) return axis;
  if (defs(ctx).conflicts.some((c) => c.id === id)) return 'conflict';
  throw new Error(`relation_stage: 알 수 없는 단계 '${id}'`);
}

// 이벤트 효과 검사 ── 연애·끌림 효과는 이성 대상만, 연애 확정 플래그는 연애 단계 전환으로만(세션 6.5)
function effectsOf(event) {
  const choices = Array.isArray(event?.choices) ? event.choices : [];
  return [event?.effect, ...choices.flatMap((c) => [c?.success?.effect, c?.fail?.effect, c?.result?.effect])].filter(Boolean);
}
const COMMIT_FLAGS = ['dating', 'engaged', 'married'];
function romanticEventError(event) {
  if (!event) return null;
  const effects = effectsOf(event);
  const direct = effects.some((e) => [].concat(e.flags_add ?? []).some((f) => COMMIT_FLAGS.includes(f))
    || [].concat(e.relation?.flags_add ?? []).some((f) => romanticFlags.has(f)));
  if (direct) return `${event.id}: dating·engaged·married는 직접 붙이지 않는다 — 효과식 relation.romance_stage(연애 단계 전환)를 쓴다(전역 플래그는 자동 파생)`;
  if (event.npc?.gender === 'opposite') return null;
  const romantic = effects.some((effect) => {
    const relation = effect?.relation;
    return relation && (relation.romance !== undefined || relation.attraction !== undefined || relation.romance_stage !== undefined || relation.their_romance !== undefined);
  });
  return romantic ? `${event.id}: 연애·끌림 효과는 npc.gender = "opposite" 필요` : null;
}

/** 스코프 인물 관계로 판정하는 단축 조건(tie·sentiment·one_sided·memory·recall·reunion) */
const scoped = (key) => (state, arg, ctx) => {
  const id = scopeOf(ctx);
  return id ? matches(ctx, state.relations.people[id], { [key]: arg }) : false;
};

export default {
  id: 'relations',
  order: 410,
  schemas(data) {
    // 연애 효과 검사는 관계 시스템이 소유한다. 이벤트 파일 구조 검사는 events가 맡는다.
    const eventRules = Object.keys(data).filter((key) => key.startsWith('events/')).map((key) => [
      `${key}.events`, { type: 'array', items: { custom: romanticEventError, type: 'any' } },
    ]);
    return { ...schemas, ...Object.fromEntries(eventRules) };
  },

  initState(state, ctx) {
    state.relations ??= { people: {} };
    state.relations.people ??= {};
    state.relations.first_love ??= null;
    state.relations.net_acc ??= 0;
    for (const [id, relation] of Object.entries(state.relations.people)) {
      // 세션 6.5 필드 기본값(자기 영역이 없으면 채운다)
      relation.their ??= { intimacy: relation.intimacy, romance: 0, attraction: 0 };
      relation.compat_tags ??= [];
      relation.ties ??= [];
      relation.sentiment ??= 'neutral';
      relation.causes ??= [];
      relation.memories ??= [];
      relation.recall ??= 'active';
      relation.drift ??= false;
      relation.reunion_days ??= 0;
      relation.favor ??= 0;
      if (romanticTarget(ctx, id)) continue;
      relation.attraction = 0;
      relation.romance = 0;
      relation.their.romance = 0;
      relation.their.attraction = 0;
      relation.romance_stage = null;
      relation.romance_peak = null;
      relation.flags = relation.flags.filter((flag) => !romanticFlags.has(flag));
    }
    // 가족은 처음부터 관계가 있다(궁합 1, 랜덤 없음)
    if (ctx.has('family.members')) for (const m of ctx.select('family.members')) if (!state.relations.people[m.id]) create(state, ctx, m.id, { random: false });
  },

  on: {
    npc_met(state, { id }, ctx) {
      create(state, ctx, id);
    },
    // 바람(romance): 얽힌 사람들의 함께한 일에 남긴다(인물 상세의 '연애' — review-6.5 A-02). by: 'hero' | 바람 피운 연인 id
    cheating_started(state, { by, partner, with: withId }, ctx) {
      const hero = by === 'hero';
      if (hero) {
        remember(state, ctx, partner, { kind: 'cheating', id: 'started', by: 'hero', role: 'partner', other: withId ?? null });
        if (withId) remember(state, ctx, withId, { kind: 'cheating', id: 'started', by: 'hero', role: 'with', other: partner });
      }
      // 연인의 바람은 주인공이 모른다 — 들켰을 때만 남긴다
    },
    cheating_discovered(state, { by, partner, with: withId }, ctx) {
      const hero = by === 'hero';
      remember(state, ctx, hero ? partner : by, { kind: 'cheating', id: 'discovered', by: hero ? 'hero' : 'partner', role: 'partner', other: withId ?? null });
      if (hero && withId) remember(state, ctx, withId, { kind: 'cheating', id: 'discovered', by: 'hero', role: 'with', other: partner });
    },
    // 친구의 소개(circles): 누가 이어 줬는지
    introduced(state, { id, via, reunion }, ctx) {
      remember(state, ctx, id, { kind: 'introduction', via: via ?? null, reunion: !!reunion });
    },
    // 사람 초점 칸(focus) → 친밀↑
    person_focused(state, { target, years }, ctx) {
      focusOn(state, ctx, target, years);
    },
    // NPC 자율 사건(이사·진학·연애…)을 함께한 일에 남긴다
    npc_life_event(state, p, ctx) {
      if (!state.relations.people[p.id]) return;
      const { id, kind: life, ...rest } = p;
      remember(state, ctx, id, { ...rest, kind: 'npc_event', life });
    },
    // 재회: npc 유입(만남 이벤트가 멀어진 사람을 새 역할로 데려옴) → 새 연결 + 재회 처리. 관계 시스템이 낸 재회는 이미 처리됨
    npc_reunited(state, { id, role, trigger, source }, ctx) {
      const r = state.relations.people[id];
      if (!r || source === 'relations') return;
      if (role) addTies(ctx, id, r, role);
      reunite(state, ctx, id, trigger ?? (role === 'introduced' ? 'introduction' : 'chance'), { emit: false });
    },
    // 그 사람이 등장한 이벤트(events)의 결과를 함께한 일에 남긴다
    event_resolved(state, { id, npc, choice, result, chain, chance = null }, ctx) {
      if (!npc || !state.relations.people[npc]) return;
      remember(state, ctx, npc, { kind: 'event', id, choice, result, chain: chain ?? null, chance });
    },
    // 등급별 계산 빈도(npc.tier): 핵심 매 턴, 주변 월 단위
    date_changed(state, { from, to }, ctx) {
      const days = daysBetween(from, to);
      const iv = ctx.data.balance.npc.interval_days;
      const shared = {};
      state.relations.net_acc = (state.relations.net_acc ?? 0) + days;
      if (state.relations.net_acc >= (bal(ctx).network?.check_days ?? Infinity)) {
        state.relations.net_acc = 0;
        updateNetwork(state, ctx);
      }
      for (const id of Object.keys(state.relations.people)) {
        const r = state.relations.people[id];
        r.acc += days;
        if (r.acc < (iv[ctx.select('npc.tier', id)] ?? 0)) continue;
        const d = r.acc;
        r.acc = 0;
        tick(state, ctx, id, d, shared);
        evaluate(state, ctx, id);
      }
    },
  },

  selectors: {
    defs: (state, ctx) => defs(ctx),
    /** 관계 기록 | null */
    get: (state, ctx, id) => state.relations.people[id] ?? null,
    /** 관계 있는 사람 id 목록 */
    ids: (state) => Object.keys(state.relations.people),
    /** 단계 정의 { id, name } | null — axis: 'friend'|'romance' */
    stage(state, ctx, id, axis) {
      const r = state.relations.people[id];
      return r?.[`${axis}_stage`] ? { id: r[`${axis}_stage`], name: stageName(ctx, axis, r[`${axis}_stage`]) } : null;
    },
    /** 화면 표시용 대표 관계 이름: 라벨 규칙(defs labels — 연결·우정·연애·단절·감정 조합) */
    label(state, ctx, id) {
      const r = state.relations.people[id];
      if (!r) return null;
      return labelOf(ctx, defs(ctx), id, r)?.text ?? roleOf(ctx, id)?.name ?? null;
    },
    /** 사람 탭 묶음 { family, close, faded, other, byTie: { 연결: [id] }, labels: { id: 라벨 }, forgotten: 숨긴 인원 } */
    board: (state, ctx) => board(state, ctx),
    /** 연결 표시 이름 목록(대표 연결이 마지막) */
    ties: (state, ctx, id) => (state.relations.people[id]?.ties ?? []).map((t) => ({ id: t, name: tieName(ctx, defs(ctx), t) })),
    tieName: (state, ctx, tie) => tieName(ctx, defs(ctx), tie),
    /** 짝사랑 'me' | 'them' | null */
    oneSided: (state, ctx, id) => (state.relations.people[id] ? oneSided(ctx, state.relations.people[id]) : null),
    /** 감정 정의 { id, name, icon } */
    sentiment(state, ctx, id) {
      const s = state.relations.people[id]?.sentiment ?? 'neutral';
      return defs(ctx).sentiments.find((x) => x.id === s) ?? null;
    },
    /** 공유 기억 [{ tag, name, strength }] (센 순) */
    memories: (state, ctx, id) => (state.relations.people[id]?.memories ?? [])
      .map((m) => ({ ...m, name: memoryDef(defs(ctx), m.tag)?.name ?? m.tag }))
      .sort((a, b) => b.strength - a.strength),
    /** 궁합 이유 [{ id, name, affinity }] */
    compat: (state, ctx, id) => (state.relations.people[id]?.compat_tags ?? []).map((t) => defs(ctx).compat.rules.find((x) => x.id === t)).filter(Boolean),
    /** 이벤트 등장 인물 묶음 { family, friends, acquaintances }: id 배열(친밀 높은 순) */
    groups: (state, ctx) => groups(state, ctx),
    /** 사람 초점 대상 [{ id, name, role, group, cost, weight, parent_weight }] — focus 시스템이 읽는다 */
    focusTargets: (state, ctx) => focusTargets(state, ctx),
    /** 한 사람의 초점 비용만(focusTargets의 cost와 같다, 대상이 아니면 null) — 목록 전체를 만들지 않고 */
    focusCost(state, ctx, id) {
      if (!state.relations.people[id]) return null;
      const p = ctx.select('npc.focusInfo', id);
      return p ? focusCostOf(bal(ctx).focus, roleOf(ctx, id), p.moved) : null;
    },
    /** 함께한 일(오래된 순) [{ kind, turn, age, ... }] */
    history: (state, ctx, id) => state.relations.people[id]?.history ?? [],
    causeKinds: () => CAUSE_KINDS,
    /** 부탁 종류 정의 */
    favors: (state, ctx) => defs(ctx).favors,
  },

  actions: {
    /** { id, intimacy?, trust?, romance?, flags_add?, flags_remove?, contact?, romance_stage?, their_intimacy?, their_romance?, memory?, cause?, ref? } — 변화량 적용 후 단계 재계산 */
    change,
    /** 접촉했음(사람 초점·이벤트): 무접촉 일수 초기화 { id } */
    touch(state, { id }, ctx) {
      const r = state.relations.people[id];
      if (!r) return { ok: false, reason: '관계 없음' };
      r.no_contact = 0;
      if (r.recall !== 'active') updateRecall(state, ctx, id, r);
      return { ok: true };
    },
    /** 재회 { id, trigger } — 의례·소개(세션 6.5-2)가 부른다 */
    reunite: (state, { id, trigger = 'chance' }, ctx) => reunite(state, ctx, id, trigger),
    /** 연결 더하기 { id, tie } (소개 friend_of_friend 등) */
    addTie(state, { id, tie }, ctx) {
      const r = state.relations.people[id];
      if (!r) return { ok: false, reason: '관계 없음' };
      addTies(ctx, id, r, tie);
      return { ok: true };
    },
    /** 부탁 { id, kind } → { ok, granted, chance } */
    askFavor: (state, payload, ctx) => askFavor(state, ctx, payload),
  },

  conditions: {
    // { "relation": { "intimacy": ">=30" } }                      스코프의 사람
    // { "relation": { "target": "npc_001", "friend_stage": ">=friend" } }
    // { "relation": { "target": "any", "romance_stage": "lover" } } / { ..., "count": ">=2" }  그런 사람이 있는지·몇 명인지
    relation(state, arg, ctx) {
      const { target, count, rest: f } = splitArg(arg, REL_ARG_KEYS);
      if (count !== undefined || target === 'any') {
        const n = Object.values(state.relations.people).filter((r) => matches(ctx, r, f)).length;
        return compare(n, count ?? '>=1');
      }
      const id = target ?? scopeOf(ctx);
      return id ? matches(ctx, state.relations.people[id], f) : false;
    },
    // { "relation_stage": { "friend": ">=2", "lover": true } }  그 단계 이상(단절은 그 상태)인 사람 수
    relation_stage(state, arg, ctx) {
      return Object.entries(arg).every(([stage, spec]) => {
        const axis = axisOfStage(ctx, stage);
        const n = Object.values(state.relations.people).filter((r) =>
          axis === 'conflict' ? r.conflict === stage : stageIndex(ctx, axis, r[`${axis}_stage`]) >= stageIndex(ctx, axis, stage),
        ).length;
        return compare(n, spec === true ? '>=1' : spec);
      });
    },
    // 스코프 인물 단축: { "tie": "coworker" } { "sentiment": "rival" } { "one_sided": "me" } { "memory": "first_love" } { "recall": "fading" }
    tie: scoped('tie'),
    sentiment: scoped('sentiment'),
    one_sided: scoped('one_sided'),
    memory: scoped('memory'),
    recall: scoped('recall'),
    // { "favor": ">=10" } 스코프 인물의 은혜 잔고(+면 상대가 갚을 것)
    favor: scoped('favor'),
    // { "reunion": true } 스코프 인물이 재회 뒤 다시 보는 기간 / { "reunion": "class_reunion" } 그 계기로 다시 만났는지(함께한 일)
    reunion(state, arg, ctx) {
      const id = scopeOf(ctx);
      const r = id ? state.relations.people[id] : null;
      if (!r) return false;
      if (arg === true || arg === false) return (r.reunion_days > 0) === arg;
      return r.history.some((h) => h.kind === 'reunion' && inList(arg, h.trigger));
    },
    // { "relation_cause": "rumor" } 스코프 인물의 최근 변화 원인 중 그 종류가 있는지 / { "relation_cause": { "cause": "event", "ref": "evt_x" } }
    relation_cause(state, arg, ctx) {
      const id = scopeOf(ctx);
      const r = id ? state.relations.people[id] : null;
      if (!r) return false;
      const W = bal(ctx).causes.window_turns;
      const spec = typeof arg === 'object' && !Array.isArray(arg) ? arg : { cause: arg };
      return (r.causes ?? []).some((c) => nowTurn(state) - c.turn <= W && inList(spec.cause, c.cause) && (spec.ref === undefined || inList(spec.ref, c.ref)));
    },
    // 궁합 규칙용: 주인공·스코프 인물 Big5 비교
    trait_pair: traitPair,
  },

  effects: {
    // { "relation": { "target": "npc_001", "intimacy": 5, "trust": -20, "romance_stage": "lover", "memory": "saved_me" } } (target 생략 = 스코프)
    relation(state, arg, ctx) {
      const { target, ...rest } = arg;
      const id = target ?? scopeOf(ctx);
      if (!id) throw new Error('relation 효과: 대상 없음');
      change(state, { id, ...rest }, ctx);
    },
    // { "reunite": "class_reunion" } 스코프 인물과 그 계기로 재회(동창회 장면 등)
    reunite(state, trigger, ctx) {
      const id = scopeOf(ctx);
      if (!id) throw new Error('reunite 효과: 대상 없음');
      reunite(state, ctx, id, trigger === true ? 'chance' : trigger);
    },
    // { "ask_favor": "help" } 스코프 인물에게 부탁(받아 줄지는 확률 — relations.askFavor)
    ask_favor(state, kind, ctx) {
      const id = scopeOf(ctx);
      if (!id) throw new Error('ask_favor 효과: 대상 없음');
      askFavor(state, ctx, { id, kind: kind === true ? 'help' : kind });
    },
    // { "ritual": { "kind": "wedding", "attend": true } } 스코프 인물의 의례(defs rituals)
    ritual(state, arg, ctx) {
      const id = arg.target ?? scopeOf(ctx);
      if (!id) throw new Error('ritual 효과: 대상 없음');
      ritual(state, ctx, id, arg);
    },
  },
};
