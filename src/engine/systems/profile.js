// profile: 주인공 기본 정보(state.profile = { sex, name }). 이름은 새 게임 때 UI에서 입력(null이면 미입력).
import { rollSex } from '../gen/protagonist.js';

const list = (v) => (Array.isArray(v) ? v : [v]);

export default {
  id: 'profile',
  order: 1,

  initState(state, ctx) {
    state.profile ??= {};
    state.profile.sex ??= rollSex(ctx);
    state.profile.name ??= null;
  },

  selectors: {
    sex: (state) => state.profile.sex,
    name: (state) => state.profile.name,
  },

  actions: {
    /** { name } — 1~12자, 앞뒤 공백 제거 */
    setName(state, { name }) {
      const n = String(name ?? '').trim().slice(0, 12);
      if (!n) return { ok: false, reason: '이름이 비었어요' };
      state.profile.name = n;
      return { ok: true };
    },
  },

  conditions: {
    // { "sex": "F" }
    sex: (state, arg) => list(arg).includes(state.profile.sex),
  },
};
