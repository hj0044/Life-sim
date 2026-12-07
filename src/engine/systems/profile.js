// profile: 주인공 기본 정보(state.profile). 지금은 성별만. 이름 등은 DESIGN 20장에서 정한 뒤 추가.
import { rollSex } from '../gen/protagonist.js';

const list = (v) => (Array.isArray(v) ? v : [v]);

export default {
  id: 'profile',
  order: 1,

  initState(state, ctx) {
    state.profile ??= {};
    state.profile.sex ??= rollSex(ctx);
  },

  selectors: {
    sex: (state) => state.profile.sex,
  },

  conditions: {
    // { "sex": "F" }
    sex: (state, arg) => list(arg).includes(state.profile.sex),
  },
};
