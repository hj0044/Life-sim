// status: 상태값(state.status = { health, happiness, stress }, 0~100). 정의: data/defs/status.json
// 매 기간 목표값으로 서서히 돌아간다(balance.status.drift). 스트레스 증가는 신경성 보정을 받는다.
import { compare } from '../core/conditions.js';
import { interp, clamp, curveSchema } from '../core/curves.js';
import { daysBetween } from '../core/dates.js';

const schemas = {
  'defs/status': {
    type: 'object',
    required: ['status'],
    properties: {
      status: {
        type: 'array',
        items: {
          type: 'object',
          required: ['id', 'name', 'default', 'good'],
          properties: {
            id: { type: 'string', id: 'status' },
            name: { type: 'string' },
            icon: { type: 'string' },
            default: { type: 'number', min: 0, max: 100 },
            good: { type: 'boolean' },
          },
        },
      },
    },
  },
  'balance.status': {
    type: 'object',
    required: ['drift', 'neuroticism_stress_mod'],
    properties: {
      drift: {
        type: 'object',
        keyRef: 'status',
        values: {
          type: 'object',
          required: ['rate'],
          properties: {
            target: { type: 'number', min: 0, max: 100 },
            target_curve: { type: 'string', ref: 'age_curve' },
            target_selector: { type: 'string' },
            rate: { type: 'number', min: 0 },
          },
          custom: (v) => (v.target == null && v.target_curve == null ? 'target 또는 target_curve 필요' : null),
        },
      },
      neuroticism_stress_mod: curveSchema,
    },
  },
};

function change(state, deltas, ctx) {
  const neuroMod = ctx.data.balance.status.neuroticism_stress_mod;
  for (const [id, raw] of Object.entries(deltas)) {
    if (!(id in state.status)) throw new Error(`unknown status '${id}'`);
    let d = raw;
    if (id === 'stress' && d > 0) d *= ctx.select('personality.modifier', neuroMod, 'neuroticism');
    state.status[id] = clamp(state.status[id] + d, 0, 100);
  }
  ctx.emit('status_changed', { deltas });
}

export default {
  id: 'status',
  order: 310,
  schemas,

  initState(state, ctx) {
    state.status ??= {};
    for (const d of ctx.data['defs/status'].status) state.status[d.id] ??= d.default;
  },

  on: {
    // 기간이 지나면 목표값으로 회귀
    date_changed(state, { from, to }, ctx) {
      const years = daysBetween(from, to) / 365.2425;
      const age = ctx.select('time.ageExact', to);
      for (const [id, rule] of Object.entries(ctx.data.balance.status.drift)) {
        // target_selector(건강 모델 9.1: health.target)가 있으면 그 시스템이 계산한 목표, 없으면 곡선·고정값
        const target = rule.target_selector && ctx.has(rule.target_selector) ? ctx.select(rule.target_selector)
          : rule.target_curve ? interp(ctx.data.age_curves[rule.target_curve], age) : rule.target;
        const v = state.status[id];
        state.status[id] = clamp(v + (target - v) * (1 - Math.exp(-rule.rate * years)), 0, 100);
      }
    },
  },

  selectors: {
    value: (state, ctx, id) => state.status[id],
    all: (state) => state.status,
  },

  actions: {
    /** { stress: 10, health: -5 } */
    change,
  },

  conditions: {
    // { "state": { "health": "<30" } }
    state: (state, arg) => Object.entries(arg).every(([k, spec]) => compare(state.status[k], spec)),
  },

  effects: {
    // { "state": { "stress": 10 } }
    state: (state, arg, ctx) => ctx.dispatch('status.change', arg),
  },
};
