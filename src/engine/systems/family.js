// family: 주인공의 가족(state.family = { surname, wealth, region, type, members: { [id]: 부모 } }).
// order 2: 주인공 능력치·성격·키(order 5~320)보다 먼저 부모를 만들어 유전에 쓴다(gen/protagonist.js).
// 부모는 인물 풀에서 뽑지 않는다(DESIGN 11.4). 관계 수치는 relations, 등급·접촉 규칙은 npc 시스템이 다룬다.
import { generateFamily } from '../gen/family.js';

const weightList = (itemProps, required) => ({
  type: 'array',
  items: { type: 'object', required: [...required, 'weight'], properties: { ...itemProps, weight: { type: 'number', min: 0 } } },
});

const schemas = {
  'defs/family': {
    type: 'object',
    required: ['surnames', 'given', 'wealth', 'regions', 'jobs', 'roles'],
    properties: {
      surnames: weightList({ name: { type: 'string' } }, ['name']),
      given: { type: 'object', required: ['M', 'F'], values: { type: 'array', items: { type: 'string' } } },
      wealth: weightList({ level: { type: 'integer', min: 1, max: 5 } }, ['level']),
      regions: weightList({ id: { type: 'string', id: 'region' } }, ['id']),
      jobs: {
        type: 'object',
        required: ['1', '2', '3', '4', '5'],
        values: { type: 'array', items: { type: 'string' }, custom: (v) => (v.length ? null : '직업 목록이 비었음') },
      },
      roles: { type: 'object', required: ['M', 'F'], values: { type: 'string', ref: 'npc_role' } },
    },
  },
  'balance.family': {
    type: 'object',
    required: ['parent_age_at_birth', 'inherit', 'parent_value_ratio', 'parent_style'],
    properties: {
      inherit: {
        type: 'object',
        required: ['talent_sd', 'height_sd', 'height_sex_offset', 'personality_mix'],
        properties: { personality_mix: { type: 'number', min: 0, max: 1 }, talent_sd: { type: 'number', min: 0 }, height_sd: { type: 'number', min: 0 } },
      },
    },
  },
};

export default {
  id: 'family',
  order: 2,
  schemas,

  initState(state, ctx) {
    if (!state.family) state.family = generateFamily(ctx);
    state.family.members ??= {};
  },

  selectors: {
    /** { surname, wealth(1~5), region, type } */
    info: (state) => {
      const { surname, wealth, region, type } = state.family;
      return { surname, wealth, region, type };
    },
    /** 부모 기록 배열(유전·표시용) */
    parents: (state) => Object.values(state.family.members).filter((m) => m.role === 'father' || m.role === 'mother'),
    members: (state) => Object.values(state.family.members),
    member: (state, ctx, id) => state.family.members[id] ?? null,
    isMember: (state, ctx, id) => !!state.family.members[id],
  },
};
