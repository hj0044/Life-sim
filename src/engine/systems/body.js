// body: 신체(state.body = { adult_height, build }).
// 키는 성인 최종키 하나만 저장하고, 현재 키 = 최종키 × age_curves.height[성별](나이).
// build(체형)는 변동값 칸만 있다(0 마름 ~ 50 보통 ~ 100 비만). 식습관·운동 초점이 생기면 움직인다.
import { rollAdultHeight, rollBuild } from '../gen/protagonist.js';
import { compare } from '../core/conditions.js';
import { interp, clamp } from '../core/curves.js';

export function heightAt(adultHeight, curve, age) {
  return adultHeight * interp(curve, age);
}

const schemas = {
  'defs/body': {
    type: 'object',
    required: ['sex', 'build_labels'],
    properties: {
      sex: { type: 'object', required: ['M', 'F'], values: { type: 'string' } },
      build_labels: {
        type: 'array',
        items: { type: 'object', required: ['max', 'name'], properties: { max: { type: 'number', min: 0, max: 100 }, name: { type: 'string' } } },
        custom: (v) => (v.at(-1)?.max === 100 ? null : '마지막 max는 100이어야 함'),
      },
    },
  },
};

export default {
  id: 'body',
  order: 320,
  schemas,

  initState(state, ctx) {
    state.body ??= {};
    state.body.adult_height ??= rollAdultHeight(ctx, ctx.select('profile.sex'));
    state.body.build ??= rollBuild(ctx);
  },

  selectors: {
    /** 현재 키(cm) */
    height: (state, ctx, date) =>
      heightAt(state.body.adult_height, ctx.data.age_curves.height[ctx.select('profile.sex')], ctx.select('time.ageExact', date)),
    adultHeight: (state) => state.body.adult_height,
    build: (state) => state.body.build,
    buildLabel: (state, ctx) => ctx.data['defs/body'].build_labels.find((l) => state.body.build <= l.max)?.name ?? '',
  },

  actions: {
    /** 최종키 조정(cm) */
    adjustAdultHeight(state, delta) {
      state.body.adult_height = clamp(state.body.adult_height + delta, 120, 220);
    },
    adjustBuild(state, delta) {
      state.body.build = clamp(state.body.build + delta, 0, 100);
    },
  },

  conditions: {
    // { "height": ">=180" }  현재 키
    height: (state, spec, ctx) => compare(ctx.select('body.height'), spec),
  },

  effects: {
    // { "height": 2 }  최종키 +2cm (성장기 이벤트 등)
    height: (state, delta, ctx) => ctx.dispatch('body.adjustAdultHeight', delta),
  },
};
