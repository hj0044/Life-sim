// relations: 주인공과 인물(가족·NPC)의 관계(DESIGN 10). 정의: data/defs/relations.json, 수치: balance.relations.
//
// state.relations = { people: { [personId]: {
//   intimacy, trust, romance        3축(-100~100)
//   affinity                        궁합(접촉 효율·접촉으로 닿는 친밀 상한 배율)
//   attraction                      끌림(0이면 연애 축이 자라지 않음)
//   flags: []                       관계 플래그(dating·engaged·married 등 — 고백·프러포즈 이벤트(세션 5)가 붙임)
//   friend_stage, romance_stage     현재 단계 id(역할 axes에 없는 축은 null)
//   friend_peak, romance_peak       지금까지 가장 높았던 단계
//   conflict                        갈등 상태 id | null(서먹·절교·이별·이혼)
//   no_contact                      접촉 없이 지난 일수
//   acc                             마지막 계산 뒤 지난 일수(등급별 계산 간격 = npc.tier)
//   last_focus                      마지막으로 사람 초점을 받은 턴(없으면 undefined)
//   history: []                     함께한 일(구조화, 최근 balance.relations.history_max개): { kind, turn, age, ... } — kind: met/stage/conflict/npc_event/event
//                                   kind: met | stage | conflict | npc_event — 인물 상세 타임라인용(로그는 log_max로 잘리므로 따로 둔다)
// } } }
//
// 사람 초점(DESIGN 10.3): focusTargets(만난 사람 = 관계 있는 사람)를 focus에 제공하고,
// person_focused를 받으면 친밀·신뢰(끌림 있으면 연애)를 balance.relations.focus 만큼 올리고 접촉으로 친다.
//
// 매 기간: 접촉(npc.contact = 역할 규칙) 있으면 친밀·신뢰·(끌림 있으면)연애가 포화 성장,
// 없으면 grace_days 뒤부터 친밀·연애가 0으로 감소. 음수 신뢰는 아주 느리게 0까지 회복.
// 그다음 갈등 → 단계를 데이터 조건식으로 다시 계산(조건식 relation의 대상 생략 = 이 사람).
import { compare, splitArg } from '../core/conditions.js';
const REL_ARG_KEYS = ['target', 'count']; // splitArg용(같은 배열이어야 캐시가 맞는다)
import { daysBetween } from '../core/dates.js';
import { clamp, interp } from '../core/curves.js';
import { scopeOf, withScope, checkIn } from '../core/scope.js';
import { rollSpec } from '../gen/people.js';

const AXES = ['friend', 'romance'];
const defs = (ctx) => ctx.data['defs/relations'];
const bal = (ctx) => ctx.data.balance.relations;
const stagesOf = (ctx, axis) => defs(ctx).stages[axis];
const axisRange = (ctx, id) => defs(ctx).axes.find((a) => a.id === id) ?? { min: -100, max: 100 };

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

/** 관계 필터 일치(조건식 relation) */
function matches(ctx, r, f) {
  if (!r) return false;
  for (const k in f) {
    const spec = f[k];
    let ok;
    switch (k) {
      case 'intimacy': case 'trust': case 'romance': case 'attraction': ok = compare(r[k], spec); break;
      case 'friend_stage': case 'friend_peak': ok = stageCompare(ctx, 'friend', r[k], spec); break;
      case 'romance_stage': case 'romance_peak': ok = stageCompare(ctx, 'romance', r[k], spec); break;
      case 'conflict': ok = spec === false ? !r.conflict : spec === true ? !!r.conflict : [].concat(spec).includes(r.conflict); break;
      case 'flag': ok = [].concat(spec).every((x) => r.flags.includes(x)); break;
      case 'flags_none': ok = ![].concat(spec).some((x) => r.flags.includes(x)); break;
      case 'since_contact': ok = compare(r.no_contact, spec); break;
      default: throw new Error(`relation 조건: 알 수 없는 키 '${k}'`);
    }
    if (!ok) return false;
  }
  return true;
}

const nameOf = (ctx, id) => ctx.select('npc.brief', id)?.name ?? id;
const roleOf = (ctx, id) => ctx.select('npc.role', id);
const hasAxis = (ctx, id, axis) => (roleOf(ctx, id)?.axes ?? []).includes(axis);
const romanticFlags = new Set(['dating', 'engaged', 'married']);

function romanticTarget(ctx, id) {
  const gender = ctx.select('npc.brief', id)?.gender;
  return gender != null && gender !== ctx.select('profile.sex');
}

function create(state, ctx, id, { random = true } = {}) {
  if (state.relations.people[id]) return state.relations.people[id];
  const role = roleOf(ctx, id);
  const start = role?.start ?? {};
  const B = bal(ctx);
  let affinity = 1;
  let attraction = 0;
  const eligible = (role?.axes ?? []).includes('romance') && romanticTarget(ctx, id);
  if (random) {
    affinity = Math.round(rollSpec(ctx, B.affinity, false) * 100) / 100;
    if (eligible) {
      const S = ctx.data.balance.social_affinity.romance;
      const near = Math.abs(ctx.select('socialAffinity.rank') - ctx.select('socialAffinity.rank', id)) <= 1;
      const similarity = ctx.select('socialAffinity.between', id);
      const chance = B.romance.attraction.opposite * (S.attraction_base + S.similarity * similarity + S.near_class * Number(near));
      if (ctx.rng.chance(chance)) attraction = Math.round(ctx.rng.float(B.romance.strength.min, B.romance.strength.max) * 100) / 100;
    }
  }
  const r = {
    intimacy: start.intimacy ?? 0,
    trust: start.trust ?? 0,
    romance: eligible ? start.romance ?? 0 : 0,
    affinity,
    attraction,
    flags: [],
    friend_stage: null,
    romance_stage: null,
    friend_peak: null,
    romance_peak: null,
    conflict: null,
    no_contact: 0,
    acc: 0,
    history: [],
  };
  state.relations.people[id] = r;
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
  r.history.push({ ...item, turn: state.turn ?? 0, age });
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

// shared: 같은 날짜 변화 안에서 사람마다 같은 값(주인공 외향성 배율) — 처음 필요할 때 한 번만
function tick(state, ctx, id, days, shared = {}) {
  const r = state.relations.people[id];
  const B = bal(ctx);
  const years = days / 365.2425;
  const c = ctx.select('npc.contact', id);
  if (c) {
    const ext = (shared.ext ??= interp(B.extraversion_mod, ctx.select('personality.trait', 'extraversion')));
    const social = ctx.select('socialAffinity.adultFriendship', id)?.contact ?? 1;
    r.intimacy = approach(r.intimacy, Math.min(100, c.cap * r.affinity * social), c.intimacy * r.affinity * ext * years);
    r.trust = approach(r.trust, B.trust.cap, B.trust.gain_per_year * years);
    if (r.attraction > 0 && hasAxis(ctx, id, 'romance')) {
      const minAge = B.romance.min_age;
      if (ctx.select('time.age') >= minAge && (ctx.select('npc.brief', id)?.age ?? 0) >= minAge) {
        r.romance = approach(r.romance, B.romance.cap * r.attraction, B.romance.gain_per_year * years);
      }
    }
    r.no_contact = 0;
  } else {
    const over = Math.max(0, r.no_contact + days - B.decay.grace_days) - Math.max(0, r.no_contact - B.decay.grace_days);
    r.no_contact += days;
    const y = over / 365.2425;
    r.intimacy = toward0(r.intimacy, B.decay.intimacy_per_year * y);
    r.romance = toward0(r.romance, B.decay.romance_per_year * y);
  }
  if (r.trust < 0) r.trust = Math.min(0, r.trust + B.trust.recover_per_year * years);
  clampAxes(ctx, r);
}

function clampAxes(ctx, r) {
  for (const k of ['intimacy', 'trust', 'romance']) {
    const { min, max } = axisRange(ctx, k);
    r[k] = Math.round(clamp(r[k], min, max) * 1000) / 1000;
  }
}

// 재평가 생략: 단계·갈등 조건이 관계 기록 자신의 값(아래 SIG_FIELDS)만 읽는 데이터라면,
// 그 값들이 지난 평가 때와 같을 때 결과도 같다. 데이터가 다른 것(since_contact, 나이, 다른 사람…)을 읽으면 끈다.
const SIG_FIELDS = ['intimacy', 'trust', 'romance', 'friend_stage', 'romance_stage', 'friend_peak', 'romance_peak', 'conflict'];
const NUM_FIELDS = ['intimacy', 'trust', 'romance'];
const PURE_REL_KEYS = new Set([...SIG_FIELDS, 'flag', 'flags_none']);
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
  const pure = AXES.every((a) => stagesOf(ctx, a).every((s) => ok(s.when))) && d.conflicts.every((c) => ok(c.enter) && ok(c.clear));
  pureCache.set(d, pure ? specs : null);
  return pureCache.get(d);
}
const lastSig = new WeakMap(); // 관계 기록 객체 → 마지막 평가 때 서명(세이브에 넣지 않는 계산 캐시)
const OTHER_FIELDS = SIG_FIELDS.filter((k) => !NUM_FIELDS.includes(k));
// 서명 = [각 비교식의 참/거짓..., 단계·갈등 필드..., 플래그 문자열] (문자열을 만들지 않고 배열로 비교)
const flatCache = new WeakMap();
function flatSpecs(specs) {
  let f = flatCache.get(specs);
  if (!f) flatCache.set(specs, (f = NUM_FIELDS.flatMap((k) => specs[k].map((s) => [k, s]))));
  return f;
}
function sigOf(r, specs) {
  const out = flatSpecs(specs).map(([k, s]) => compare(r[k], s));
  for (const k of OTHER_FIELDS) out.push(r[k] ?? null);
  out.push(r.flags.join(','));
  return out;
}
function sameSig(a, b) {
  if (!a || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

/** 갈등 → 단계 재계산. 바뀐 것은 로그·이벤트로 알린다 */
function evaluate(state, ctx, id, opts = {}) {
  const r = state.relations.people[id];
  const specs = pureSpecs(ctx);
  if (specs && sameSig(lastSig.get(r), sigOf(r, specs))) return;
  evaluateNow(state, ctx, id, opts);
  if (specs) lastSig.set(r, sigOf(r, specs));
}

// 지금 재평가 중인 사람(갈등 on_enter 효과가 change를 다시 부를 때 중첩 재평가를 막는다)
let evaluating = null;
function evaluateNow(state, ctx, id, opts = {}) {
  const prev = evaluating;
  evaluating = id;
  try {
    evaluateInner(state, ctx, id, opts);
  } finally {
    evaluating = prev;
  }
}
function evaluateInner(state, ctx, id, { silent = false } = {}) {
  const r = state.relations.people[id];
  const name = () => nameOf(ctx, id);
  withScope(ctx, id, () => {
    // 갈등
    if (r.conflict) {
      const c = defs(ctx).conflicts.find((x) => x.id === r.conflict);
      if (!c || ctx.check(c.clear ?? {})) {
        const from = r.conflict;
        r.conflict = null;
        if (!silent) {
          ctx.log({ type: 'relation_conflict', id: 'cleared', npc: id, name: name(), from });
          remember(state, ctx, id, { kind: 'conflict', id: 'cleared', from });
        }
        ctx.emit('relation_conflict_changed', { id, from, to: null });
      }
    } else {
      for (const c of defs(ctx).conflicts) {
        if (c.deprecated || !ctx.check(c.enter)) continue;
        r.conflict = c.id;
        if (c.on_enter) ctx.applyEffect(c.on_enter);
        if (!silent) {
          ctx.log({ type: 'relation_conflict', id: c.id, npc: id, name: name(), conflict_name: c.name });
          remember(state, ctx, id, { kind: 'conflict', id: c.id, conflict_name: c.name });
        }
        ctx.emit('relation_conflict_changed', { id, from: null, to: c.id });
        break;
      }
    }
    // 단계
    for (const axis of AXES) {
      const key = `${axis}_stage`;
      let next = null;
      if (hasAxis(ctx, id, axis)) {
        const list = stagesOf(ctx, axis);
        for (const s of list) if (!s.deprecated && ctx.check(s.when ?? {})) next = s.id;
      }
      const from = r[key];
      if (next === from) continue;
      r[key] = next;
      const peak = `${axis}_peak`;
      if (next && stageIndex(ctx, axis, next) > stageIndex(ctx, axis, r[peak])) r[peak] = next;
      if (!silent && from !== null) {
        const st = stagesOf(ctx, axis);
        const item = {
          id: axis, from, to: next,
          from_name: st.find((s) => s.id === from)?.name ?? '', to_name: st.find((s) => s.id === next)?.name ?? '',
          up: stageIndex(ctx, axis, next) > stageIndex(ctx, axis, from),
        };
        ctx.log({ type: 'relation_stage', npc: id, name: name(), ...item });
        remember(state, ctx, id, { kind: 'stage', ...item });
      }
      ctx.emit('relation_stage_changed', { id, axis, from, to: next });
    }
  });
}

function change(state, { id, intimacy = 0, trust = 0, romance = 0, attraction = 0, flags_add, flags_remove, contact = false }, ctx) {
  const r = state.relations.people[id];
  if (!r) return { ok: false, reason: '관계 없음' };
  if (!romanticTarget(ctx, id)) {
    romance = Math.min(0, romance);
    attraction = Math.min(0, attraction);
    flags_add = [].concat(flags_add ?? []).filter((flag) => !romanticFlags.has(flag));
  }
  // 끌림: 이벤트가 0에서도 키울 수 있다(설렘·소개팅). 0~strength.max, 연애 축 없는 역할은 무시
  if (attraction && hasAxis(ctx, id, 'romance')) r.attraction = Math.round(clamp(r.attraction + attraction, 0, bal(ctx).romance.strength.max) * 100) / 100;
  r.intimacy += intimacy;
  r.trust += trust;
  r.romance += romance;
  for (const f of [].concat(flags_add ?? [])) if (!r.flags.includes(f)) r.flags.push(f);
  if (flags_remove) r.flags = r.flags.filter((f) => ![].concat(flags_remove).includes(f));
  if (contact) r.no_contact = 0;
  clampAxes(ctx, r);
  ctx.emit('relation_changed', { id, intimacy, trust, romance });
  // 수치가 바뀌면 단계도 바로 맞춘다(이벤트 효과처럼 그 사람 스코프 안이어도).
  // 갈등 on_enter 안(그 사람을 재평가 중)에서 부르면 바깥 재평가가 이어서 한다
  if (evaluating !== id) evaluate(state, ctx, id);
  return { ok: true };
}

/** 사람 초점: 친밀·신뢰(끌림 있으면 연애)를 포화 성장으로 올리고 접촉으로 친다 */
function focusOn(state, ctx, id, years) {
  const r = state.relations.people[id];
  if (!r) return;
  const F = bal(ctx).focus;
  r.intimacy = approach(r.intimacy, F.cap, F.intimacy_per_year * r.affinity * years);
  r.trust = approach(r.trust, F.cap, F.trust_per_year * years);
  if (r.attraction > 0 && hasAxis(ctx, id, 'romance')) {
    const minAge = bal(ctx).romance.min_age;
    if (ctx.select('time.age') >= minAge && (ctx.select('npc.brief', id)?.age ?? 0) >= minAge) {
      r.romance = approach(r.romance, F.cap * r.attraction, F.romance_per_year * years);
    }
  }
  r.no_contact = 0;
  r.last_focus = state.turn; // 이벤트 등장 인물 규칙 npc.from = "focus"(이번 턴 초점 받은 사람)
  clampAxes(ctx, r);
  ctx.emit('relation_changed', { id, intimacy: 0, trust: 0, romance: 0 });
  evaluate(state, ctx, id);
}

/** 사람 초점 대상: 관계 있는 사람 전부(갈등 중이어도 초점으로 회복을 노릴 수 있다).
 * cost = 역할 focus.cost(+이사 간 사람은 moved_extra), weight = 역할 weight × (base + 친밀/100), 합이 auto_total을 넘으면 비례 축소 */
function focusTargets(state, ctx) {
  const F = bal(ctx).focus;
  const out = [];
  const heroAge = ctx.select('time.age');
  const romanceAge = heroAge >= bal(ctx).romance.min_age;
  let traitMult = null; // 성향 배율은 사람과 무관 — 처음 필요할 때 한 번만
  for (const [id, r] of Object.entries(state.relations.people)) {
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

/** 사람 탭 묶음: 가족 / 친구 / 아는 사람 */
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

const stageList = (axis) => ({
  type: 'array',
  items: {
    type: 'object',
    required: ['id', 'name', 'when'],
    properties: { id: { type: 'string', id: `rel_stage_${axis}` }, name: { type: 'string' }, when: { type: 'condition' }, note: { type: 'string' } },
  },
  custom: (v) => (Object.keys(v[0]?.when ?? { x: 1 }).length ? '첫 단계는 조건 없는 기본 단계({})여야 함' : null),
});

const schemas = {
  'defs/relations': {
    type: 'object',
    required: ['axes', 'stages', 'conflicts'],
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
          properties: { id: { type: 'string', id: 'rel_conflict' }, name: { type: 'string' }, enter: { type: 'condition' }, clear: { type: 'condition' }, on_enter: { type: 'effect' } },
        },
      },
    },
  },
  'balance.relations': {
    type: 'object',
    required: ['decay', 'trust', 'romance', 'affinity', 'extraversion_mod', 'focus', 'history_max'],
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
      affinity: { type: 'object', required: ['mean', 'sd', 'min', 'max'], values: { type: 'number' } },
    },
  },
};

/** 단계 id가 어느 축인지(relation_stage 조건) */
function axisOfStage(ctx, id) {
  for (const axis of AXES) if (stagesOf(ctx, axis).some((s) => s.id === id)) return axis;
  if (defs(ctx).conflicts.some((c) => c.id === id)) return 'conflict';
  throw new Error(`relation_stage: 알 수 없는 단계 '${id}'`);
}

function romanticEventError(event) {
  if (!event || event.npc?.gender === 'opposite') return null;
  const choices = Array.isArray(event.choices) ? event.choices : [];
  const effects = [event.effect, ...choices.flatMap((c) => [c?.success?.effect, c?.fail?.effect, c?.result?.effect])];
  const romantic = effects.some((effect) => {
    const relation = effect?.relation;
    return relation && (relation.romance !== undefined || relation.attraction !== undefined
      || [].concat(relation.flags_add ?? []).some((flag) => romanticFlags.has(flag)));
  });
  return romantic ? `${event.id}: 연애·끌림 효과는 npc.gender = "opposite" 필요` : null;
}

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
    for (const [id, relation] of Object.entries(state.relations.people)) {
      if (romanticTarget(ctx, id)) continue;
      relation.attraction = 0;
      relation.romance = 0;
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
    // 재회(만남 이벤트가 멀어진 사람을 새 역할로 데려옴): 다시 연락하는 사이
    npc_reunited(state, { id }, ctx) {
      const r = state.relations.people[id];
      if (r) r.no_contact = 0;
    },
    // 그 사람이 등장한 이벤트(events)의 결과를 함께한 일에 남긴다
    event_resolved(state, { id, npc, choice, result, chain }, ctx) {
      if (!npc || !state.relations.people[npc]) return;
      remember(state, ctx, npc, { kind: 'event', id, choice, result, chain: chain ?? null });
    },
    // 등급별 계산 빈도(npc.tier): 핵심 매 턴, 주변 월 단위
    date_changed(state, { from, to }, ctx) {
      const days = daysBetween(from, to);
      const iv = ctx.data.balance.npc.interval_days;
      const shared = {};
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
    /** 화면 표시용 대표 관계 이름: 갈등 > 연애(썸 이상) > 우정 > 역할 */
    label(state, ctx, id) {
      const r = state.relations.people[id];
      if (!r) return null;
      if (r.conflict) return defs(ctx).conflicts.find((c) => c.id === r.conflict)?.name ?? r.conflict;
      if (r.romance_stage && r.romance_stage !== 'none') return stageName(ctx, 'romance', r.romance_stage);
      if (r.friend_stage) return stageName(ctx, 'friend', r.friend_stage);
      return roleOf(ctx, id)?.name ?? null;
    },
    /** { family, friends, acquaintances }: id 배열(친밀 높은 순) */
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
  },

  actions: {
    /** { id, intimacy?, trust?, romance?, flags_add?, flags_remove?, contact? } — 변화량 적용 후 단계 재계산 */
    change,
    /** 접촉했음(사람 초점·이벤트): 무접촉 일수 초기화 { id } */
    touch(state, { id }) {
      const r = state.relations.people[id];
      if (!r) return { ok: false, reason: '관계 없음' };
      r.no_contact = 0;
      return { ok: true };
    },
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
    // { "relation_stage": { "friend": ">=2", "lover": true } }  그 단계 이상(갈등은 그 상태)인 사람 수
    relation_stage(state, arg, ctx) {
      return Object.entries(arg).every(([stage, spec]) => {
        const axis = axisOfStage(ctx, stage);
        const n = Object.values(state.relations.people).filter((r) =>
          axis === 'conflict' ? r.conflict === stage : stageIndex(ctx, axis, r[`${axis}_stage`]) >= stageIndex(ctx, axis, stage),
        ).length;
        return compare(n, spec === true ? '>=1' : spec);
      });
    },
  },

  effects: {
    // { "relation": { "target": "npc_001", "intimacy": 5, "trust": -20, "flags_add": ["dating"] } } (target 생략 = 스코프)
    relation(state, arg, ctx) {
      const { target, ...rest } = arg;
      const id = target ?? scopeOf(ctx);
      if (!id) throw new Error('relation 효과: 대상 없음');
      change(state, { id, ...rest }, ctx);
    },
  },
};
