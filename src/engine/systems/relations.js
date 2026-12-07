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
// } } }
//
// 매 기간: 접촉(npc.contact = 역할 규칙) 있으면 친밀·신뢰·(끌림 있으면)연애가 포화 성장,
// 없으면 grace_days 뒤부터 친밀·연애가 0으로 감소. 음수 신뢰는 아주 느리게 0까지 회복.
// 그다음 갈등 → 단계를 데이터 조건식으로 다시 계산(조건식 relation의 대상 생략 = 이 사람).
import { compare } from '../core/conditions.js';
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
  for (const [k, spec] of Object.entries(f)) {
    let ok;
    switch (k) {
      case 'intimacy': case 'trust': case 'romance': ok = compare(r[k], spec); break;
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

const nameOf = (ctx, id) => ctx.select('npc.person', id)?.name ?? id;
const roleOf = (ctx, id) => ctx.select('npc.role', id);
const hasAxis = (ctx, id, axis) => (roleOf(ctx, id)?.axes ?? []).includes(axis);

function create(state, ctx, id, { random = true } = {}) {
  if (state.relations.people[id]) return state.relations.people[id];
  const role = roleOf(ctx, id);
  const start = role?.start ?? {};
  const B = bal(ctx);
  let affinity = 1;
  let attraction = 0;
  if (random) {
    affinity = Math.round(rollSpec(ctx, B.affinity, false) * 100) / 100;
    if ((role?.axes ?? []).includes('romance')) {
      const p = ctx.select('npc.person', id);
      const same = p?.gender === ctx.select('profile.sex');
      if (ctx.rng.chance(same ? B.romance.attraction.same : B.romance.attraction.opposite)) {
        attraction = Math.round(ctx.rng.float(B.romance.strength.min, B.romance.strength.max) * 100) / 100;
      }
    }
  }
  const r = {
    intimacy: start.intimacy ?? 0,
    trust: start.trust ?? 0,
    romance: start.romance ?? 0,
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
  };
  state.relations.people[id] = r;
  evaluate(state, ctx, id, { silent: true });
  ctx.emit('relation_created', { id });
  return r;
}

// 포화 성장: target까지 rate만큼, 가까울수록 느리게
function approach(v, target, rate) {
  if (v >= target || rate <= 0) return v;
  const room = target - v;
  return v + Math.min(room, rate * Math.min(1, room / Math.max(1, Math.abs(target))));
}
const toward0 = (v, amount) => (v > 0 ? Math.max(0, v - amount) : Math.min(0, v + amount));

function tick(state, ctx, id, days) {
  const r = state.relations.people[id];
  const B = bal(ctx);
  const years = days / 365.2425;
  const c = ctx.select('npc.contact', id);
  if (c) {
    const ext = interp(B.extraversion_mod, ctx.select('personality.trait', 'extraversion'));
    r.intimacy = approach(r.intimacy, Math.min(100, c.cap * r.affinity), c.intimacy * r.affinity * ext * years);
    r.trust = approach(r.trust, B.trust.cap, B.trust.gain_per_year * years);
    if (r.attraction > 0 && hasAxis(ctx, id, 'romance')) {
      const minAge = B.romance.min_age;
      if (ctx.select('time.age') >= minAge && (ctx.select('npc.person', id)?.age ?? 0) >= minAge) {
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

/** 갈등 → 단계 재계산. 바뀐 것은 로그·이벤트로 알린다 */
function evaluate(state, ctx, id, { silent = false } = {}) {
  const r = state.relations.people[id];
  const name = () => nameOf(ctx, id);
  withScope(ctx, id, () => {
    // 갈등
    if (r.conflict) {
      const c = defs(ctx).conflicts.find((x) => x.id === r.conflict);
      if (!c || ctx.check(c.clear ?? {})) {
        const from = r.conflict;
        r.conflict = null;
        if (!silent) ctx.log({ type: 'relation_conflict', id: 'cleared', npc: id, name: name(), from });
        ctx.emit('relation_conflict_changed', { id, from, to: null });
      }
    } else {
      for (const c of defs(ctx).conflicts) {
        if (c.deprecated || !ctx.check(c.enter)) continue;
        r.conflict = c.id;
        if (c.on_enter) ctx.applyEffect(c.on_enter);
        if (!silent) ctx.log({ type: 'relation_conflict', id: c.id, npc: id, name: name(), conflict_name: c.name });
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
        ctx.log({
          type: 'relation_stage', id: axis, npc: id, name: name(), from, to: next,
          from_name: st.find((s) => s.id === from)?.name ?? '', to_name: st.find((s) => s.id === next)?.name ?? '',
          up: stageIndex(ctx, axis, next) > stageIndex(ctx, axis, from),
        });
      }
      ctx.emit('relation_stage_changed', { id, axis, from, to: next });
    }
  });
}

function change(state, { id, intimacy = 0, trust = 0, romance = 0, flags_add, flags_remove, contact = false }, ctx) {
  const r = state.relations.people[id];
  if (!r) return { ok: false, reason: '관계 없음' };
  r.intimacy += intimacy;
  r.trust += trust;
  r.romance += romance;
  for (const f of [].concat(flags_add ?? [])) if (!r.flags.includes(f)) r.flags.push(f);
  if (flags_remove) r.flags = r.flags.filter((f) => ![].concat(flags_remove).includes(f));
  if (contact) r.no_contact = 0;
  clampAxes(ctx, r);
  ctx.emit('relation_changed', { id, intimacy, trust, romance });
  // 갈등 on_enter 안에서 부르면(스코프 같은 사람) 재평가는 바깥 evaluate가 이어서 한다
  if (scopeOf(ctx) !== id) evaluate(state, ctx, id);
  return { ok: true };
}

const stageName = (ctx, axis, id) => stagesOf(ctx, axis).find((s) => s.id === id)?.name ?? null;

/** 사람 탭 묶음: 가족 / 친구 / 아는 사람 */
function groups(state, ctx) {
  const out = { family: [], friends: [], acquaintances: [] };
  for (const [id, r] of Object.entries(state.relations.people)) {
    const group = roleOf(ctx, id)?.group;
    if (group === 'family') out.family.push(id);
    else if (r.romance_stage && stageIndex(ctx, 'romance', r.romance_stage) >= stageIndex(ctx, 'romance', 'some')) out.friends.push(id);
    else if (group === 'friend' && r.friend_stage && stageIndex(ctx, 'friend', r.friend_stage) >= stageIndex(ctx, 'friend', 'friend')) out.friends.push(id);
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
    required: ['decay', 'trust', 'romance', 'affinity', 'extraversion_mod'],
    properties: {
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

export default {
  id: 'relations',
  order: 410,
  schemas,

  initState(state, ctx) {
    state.relations ??= { people: {} };
    state.relations.people ??= {};
    // 가족은 처음부터 관계가 있다(궁합 1, 랜덤 없음)
    if (ctx.has('family.members')) for (const m of ctx.select('family.members')) if (!state.relations.people[m.id]) create(state, ctx, m.id, { random: false });
  },

  on: {
    npc_met(state, { id }, ctx) {
      create(state, ctx, id);
    },
    // 등급별 계산 빈도(npc.tier): 핵심 매 턴, 주변 월 단위
    date_changed(state, { from, to }, ctx) {
      const days = daysBetween(from, to);
      const iv = ctx.data.balance.npc.interval_days;
      for (const id of Object.keys(state.relations.people)) {
        const r = state.relations.people[id];
        r.acc += days;
        if (r.acc < (iv[ctx.select('npc.tier', id)] ?? 0)) continue;
        const d = r.acc;
        r.acc = 0;
        tick(state, ctx, id, d);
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
      const { target, count, ...f } = arg;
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
