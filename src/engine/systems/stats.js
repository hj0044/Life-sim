// stats: 능력치(state.stats = { [statId]: { talent, value } }). 정의: data/defs/stats.json
//
// 2층 구조(DESIGN 6.1)
//   재능(talent): 태어날 때 정해지는 상한(0~100)
//   현재값(value): 0 ~ 실효상한. 실효상한 = 재능 × age_curves.capacity[정의의 capacity](나이)
//     → 어릴 땐 상한이 낮고, 늙으면 상한이 내려와 현재값도 따라 내려온다(노화).
// 성장량 = base × 경과년수 × (1 - value/실효상한) × 성실성보정 × 나이보정 × 상태보정
// 매 기간 "자연 성장"(balance.stats.natural_growth, 작음)을 적용하고, 초점 등 외부 성장은 stats.grow 액션으로 받는다.
// 감소(balance.stats.decay): 성인 이후, stats.grow로 쓰이지 않은 지 grace_years가 지난 능력치는
//   하한(실효상한 × floor_ratio)을 향해 지수적으로 내려간다. 하한 아래로는 내려가지 않는다.
//   state.stats[id].idle = 마지막으로 쓰인 뒤 지난 년수.
import { rollTalents } from '../gen/protagonist.js';
import { compare } from '../core/conditions.js';
import { interp, clamp, curveSchema } from '../core/curves.js';
import { daysBetween, addDays } from '../core/dates.js';

const defsOf = (ctx) => ctx.data['defs/stats'];

/** 성장 공식(순수 함수). 반환: 증가량(≥0) */
export function growthAmount({ base, years, value, cap, conscientiousness = 1, age = 1, status = 1 }) {
  if (cap <= 0 || value >= cap || base <= 0 || years <= 0) return 0;
  const g = base * years * (1 - value / cap) * conscientiousness * age * status;
  return Math.min(g, cap - value);
}

function capRatio(def, age, ctx) {
  return interp(ctx.data.age_curves.capacity[def.capacity], age);
}

function effCap(state, def, age, ctx) {
  return state.stats[def.id].talent * capRatio(def, age, ctx);
}

/** 성장 보정 중 능력치와 무관한 것(성실성·상태). 한 번에 여러 능력치를 키울 때 한 번만 계산한다 */
function commonModifiers(ctx) {
  const b = ctx.data.balance.stats;
  let status = 1;
  for (const id in b.status_mod) status *= interp(b.status_mod[id], ctx.select('status.value', id));
  return { conscientiousness: ctx.select('personality.modifier', b.conscientiousness_mod, 'conscientiousness'), status };
}

/** 성장 공식의 보정 3종 */
function modifiers(def, age, ctx, common = commonModifiers(ctx)) {
  return { ...common, age: interp(ctx.data.age_curves.learning[def.learning ?? 'default'], age) };
}

/** 한 능력치를 성장 공식대로 키운다 (common: 미리 계산한 commonModifiers) */
function grow(state, { stat, base, years, age }, ctx, common) {
  const def = defById(ctx, stat);
  const a = age ?? ctx.select('time.ageExact');
  const s = state.stats[stat];
  const amount = growthAmount({ base, years, value: s.value, cap: effCap(state, def, a, ctx), ...modifiers(def, a, ctx, common) });
  s.value += amount;
  return amount;
}

/** 안 쓴 능력치 감소. 반환: 감소량(≥0) */
export function decayAmount({ value, cap, idle, age, years, rule }) {
  if (!rule || age < rule.start_age || idle <= rule.grace_years || !(rule.rate > 0)) return 0;
  const floor = cap * rule.floor_ratio;
  if (value <= floor) return 0;
  return (value - floor) * (1 - Math.exp(-rule.rate * years));
}

// 감소 규칙은 데이터 객체마다 능력치별로 한 번만 합친다(턴마다 새 객체를 만들지 않게)
const decayCache = new WeakMap();
function decayRule(ctx, id) {
  const d = ctx.data.balance.stats.decay;
  if (!d) return null;
  let byId = decayCache.get(d);
  if (!byId) decayCache.set(d, (byId = new Map()));
  let rule = byId.get(id);
  if (!rule) {
    const { per_stat, _note, ...base } = d;
    byId.set(id, (rule = { ...base, ...(per_stat?.[id] ?? {}) }));
  }
  return rule;
}

/** 현재값을 [0, 실효상한]으로 */
function clampAll(state, age, ctx) {
  for (const def of defsOf(ctx).stats) {
    const s = state.stats[def.id];
    s.value = clamp(s.value, 0, effCap(state, def, age, ctx));
  }
}

function defById(ctx, id) {
  const def = defsOf(ctx).stats.find((d) => d.id === id);
  if (!def) throw new Error(`unknown stat '${id}'`);
  return def;
}

function groupAvg(state, ctx, groupId) {
  const defs = defsOf(ctx).stats.filter((d) => d.group === groupId);
  const avg = (f) => defs.reduce((sum, d) => sum + f(state.stats[d.id]), 0) / defs.length;
  return { value: avg((s) => s.value), talent: avg((s) => s.talent) };
}

const schemas = {
  'defs/stats': {
    type: 'object',
    required: ['groups', 'stats'],
    properties: {
      groups: {
        type: 'array',
        items: { type: 'object', required: ['id', 'name'], properties: { id: { type: 'string', id: 'stat_group' }, name: { type: 'string' } } },
      },
      stats: {
        type: 'array',
        items: {
          type: 'object',
          required: ['id', 'name', 'group', 'capacity'],
          properties: {
            id: { type: 'string', id: 'stat' },
            name: { type: 'string' },
            desc: { type: 'string' },
            group: { type: 'string', ref: 'stat_group' },
            capacity: { type: 'string', ref: 'capacity_curve' },
            learning: { type: 'string', ref: 'learning_curve' },
            init_ratio: { type: 'number', min: 0, max: 1 },
            deprecated: { type: 'boolean' },
          },
        },
      },
    },
  },
  age_curves: {
    type: 'object',
    keyId: 'age_curve',
    required: ['height', 'capacity', 'learning', 'health_baseline'],
    properties: {
      height: { type: 'object', required: ['M', 'F'], values: curveSchema },
      capacity: { type: 'object', keyId: 'capacity_curve', values: curveSchema },
      learning: { type: 'object', required: ['default'], keyId: 'learning_curve', values: curveSchema },
      health_baseline: curveSchema,
    },
  },
  'balance.stats': {
    type: 'object',
    required: ['natural_growth', 'conscientiousness_mod', 'status_mod'],
    properties: {
      natural_growth: {
        type: 'object',
        required: ['default'],
        properties: {
          default: { type: 'number', min: 0 },
          per_stat: { type: 'object', keyRef: 'stat', values: { type: 'number', min: 0 } },
          by_age: curveSchema,
        },
      },
      conscientiousness_mod: curveSchema,
      decay: {
        type: 'object',
        required: ['start_age', 'grace_years', 'rate', 'floor_ratio'],
        properties: {
          start_age: { type: 'number', min: 0 },
          grace_years: { type: 'number', min: 0 },
          rate: { type: 'number', min: 0 },
          floor_ratio: { type: 'number', min: 0, max: 1 },
          per_stat: {
            type: 'object',
            keyRef: 'stat',
            values: { type: 'object', properties: { start_age: { type: 'number', min: 0 }, grace_years: { type: 'number', min: 0 }, rate: { type: 'number', min: 0 }, floor_ratio: { type: 'number', min: 0, max: 1 } } },
          },
        },
      },
      status_mod: { type: 'object', keyRef: 'status', values: curveSchema },
    },
  },
};

export default {
  id: 'stats',
  order: 300,
  schemas,

  initState(state, ctx) {
    state.stats ??= {};
    for (const s of Object.values(state.stats)) s.idle ??= 0;
    const missing = defsOf(ctx).stats.filter((d) => !state.stats[d.id]);
    if (!missing.length) return;
    const talents = rollTalents(ctx);
    const age = state.time ? ctx.select('time.ageExact') : 0;
    for (const def of missing) {
      const talent = talents[def.id];
      state.stats[def.id] = { talent, value: talent * capRatio(def, age, ctx) * (def.init_ratio ?? 0.5), idle: 0 };
    }
  },

  on: {
    // 기간이 지나면 자연 성장 → 상한(노화) 반영
    date_changed(state, { from, to }, ctx) {
      const days = daysBetween(from, to);
      const years = days / 365.2425;
      const mid = ctx.select('time.ageExact', addDays(from, Math.floor(days / 2)));
      const natural = ctx.data.balance.stats.natural_growth;
      const ageMul = natural.by_age ? interp(natural.by_age, mid) : 1;
      const common = commonModifiers(ctx);
      for (const def of defsOf(ctx).stats) {
        const base = (natural.per_stat?.[def.id] ?? natural.default) * ageMul;
        grow(state, { stat: def.id, base, years, age: mid }, ctx, common);
      }
      // 안 쓴 능력치 감소(하한 = 실효상한 × floor_ratio)
      for (const def of defsOf(ctx).stats) {
        const s = state.stats[def.id];
        s.idle += years;
        s.value -= decayAmount({ value: s.value, cap: effCap(state, def, mid, ctx), idle: s.idle, age: mid, years, rule: decayRule(ctx, def.id) });
      }
      clampAll(state, ctx.select('time.ageExact', to), ctx);
    },
  },

  selectors: {
    defs: (state, ctx) => defsOf(ctx),
    value: (state, ctx, id) => state.stats[id].value,
    talent: (state, ctx, id) => state.stats[id].talent,
    /** 실효상한(재능 × 나이 상한 비율) */
    cap: (state, ctx, id) => effCap(state, defById(ctx, id), ctx.select('time.ageExact'), ctx),
    /** 계열 평균 { value, talent } */
    group: (state, ctx, id) => groupAvg(state, ctx, id),
    /** UI용: 계열별 묶음 */
    summary(state, ctx) {
      const age = ctx.select('time.ageExact');
      return defsOf(ctx).groups.map((g) => ({
        ...g,
        ...groupAvg(state, ctx, g.id),
        stats: defsOf(ctx)
          .stats.filter((d) => d.group === g.id)
          .map((d) => ({ ...d, ...state.stats[d.id], cap: effCap(state, d, age, ctx) })),
      }));
    },
    /** 성장 공식 보정값(디버그/UI) */
    modifiers: (state, ctx, id) => modifiers(defById(ctx, id), ctx.select('time.ageExact'), ctx),
  },

  actions: {
    /** 성장 공식으로 키우기 { stat, base, years } → 증가량. 초점 시스템이 쓴다. 쓰인 능력치는 감소 대기(idle)가 0으로 */
    grow(state, payload, ctx) {
      if (payload.base > 0) state.stats[payload.stat].idle = 0;
      return grow(state, payload, ctx);
    },
    /** 직접 더하기 { logic: 3 }. 결과는 [0, 실효상한] */
    add(state, deltas, ctx) {
      const age = ctx.select('time.ageExact');
      for (const [id, d] of Object.entries(deltas)) {
        const def = defById(ctx, id);
        const s = state.stats[id];
        s.value = clamp(s.value + d, 0, effCap(state, def, age, ctx));
      }
      ctx.emit('stats_changed', { deltas });
    },
    /** 재능 조정 { logic: 1 } (드묾). 0~100 */
    addTalent(state, deltas, ctx) {
      for (const [id, d] of Object.entries(deltas)) {
        defById(ctx, id);
        state.stats[id].talent = clamp(state.stats[id].talent + d, 0, 100);
      }
      clampAll(state, ctx.select('time.ageExact'), ctx);
    },
  },

  conditions: {
    // { "stat": { "logic": ">=50", "intellect": ">=40" } }  계열 id면 평균
    stat: (state, arg, ctx) =>
      Object.entries(arg).every(([k, spec]) =>
        compare(state.stats[k] ? state.stats[k].value : groupAvg(state, ctx, k).value, spec),
      ),
    // { "talent": { "logic": ">=70" } }
    talent: (state, arg, ctx) =>
      Object.entries(arg).every(([k, spec]) =>
        compare(state.stats[k] ? state.stats[k].talent : groupAvg(state, ctx, k).talent, spec),
      ),
  },

  effects: {
    // { "stat": { "logic": 3 } }
    stat: (state, arg, ctx) => ctx.dispatch('stats.add', arg),
    // { "talent": { "logic": 1 } }
    talent: (state, arg, ctx) => ctx.dispatch('stats.addTalent', arg),
  },
};
