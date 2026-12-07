// personality: 성격(state.personality = { big5: { id: 0~100 }, tags: [] }). 정의: data/defs/personality.json
// 성격은 "어떻게 행동하나". 다른 시스템은 trait/modifier 셀렉터로 보정값을 읽는다.
import { rollPersonality } from '../gen/protagonist.js';
import { compare } from '../core/conditions.js';
import { interp, clamp } from '../core/curves.js';

const list = (v) => (Array.isArray(v) ? v : [v]);

const schemas = {
  'defs/personality': {
    type: 'object',
    required: ['big5', 'tags'],
    properties: {
      big5: {
        type: 'array',
        items: {
          type: 'object',
          required: ['id', 'name'],
          properties: { id: { type: 'string', id: 'big5' }, name: { type: 'string' }, low: { type: 'string' }, high: { type: 'string' } },
        },
      },
      tags: { type: 'array', items: { type: 'string', id: 'personality_tag' } },
    },
  },
};

export default {
  id: 'personality',
  order: 5,
  schemas,

  initState(state, ctx) {
    if (!state.personality) {
      state.personality = rollPersonality(ctx);
      return;
    }
    // 정의에 새로 생긴 항목은 기본값으로
    state.personality.tags ??= [];
    state.personality.big5 ??= {};
    for (const d of ctx.data['defs/personality'].big5) state.personality.big5[d.id] ??= 50;
  },

  selectors: {
    trait: (state, ctx, id) => state.personality.big5[id],
    big5: (state) => state.personality.big5,
    tags: (state) => state.personality.tags,
    /** 곡선(점 목록)에 성격 수치를 넣은 보정값. 예: modifier(curve, 'conscientiousness') */
    modifier: (state, ctx, curve, id) => interp(curve, state.personality.big5[id]),
  },

  actions: {
    /** { openness: 2, neuroticism: -3 } */
    adjust(state, deltas, ctx) {
      for (const [id, d] of Object.entries(deltas)) {
        if (!(id in state.personality.big5)) throw new Error(`unknown big5 '${id}'`);
        state.personality.big5[id] = clamp(state.personality.big5[id] + d, 0, 100);
      }
      ctx.emit('personality_changed', { deltas });
    },
    addTags(state, tags) {
      for (const t of list(tags)) if (!state.personality.tags.includes(t)) state.personality.tags.push(t);
    },
    removeTags(state, tags) {
      state.personality.tags = state.personality.tags.filter((t) => !list(tags).includes(t));
    },
  },

  conditions: {
    // { "personality": { "extraversion": ">=60", "tags": "의리" } }  tags는 모두 있어야 참
    personality: (state, arg) =>
      Object.entries(arg).every(([k, spec]) =>
        k === 'tags' ? list(spec).every((t) => state.personality.tags.includes(t)) : compare(state.personality.big5[k], spec),
      ),
  },

  effects: {
    // { "personality": { "openness": 2, "tags_add": ["의리"], "tags_remove": ["소심함"] } }
    personality(state, arg, ctx) {
      const { tags_add, tags_remove, ...deltas } = arg;
      if (Object.keys(deltas).length) ctx.dispatch('personality.adjust', deltas);
      if (tags_add) ctx.dispatch('personality.addTags', tags_add);
      if (tags_remove) ctx.dispatch('personality.removeTags', tags_remove);
    },
  },
};
