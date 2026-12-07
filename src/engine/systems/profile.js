// profile: 주인공 기본 정보(state.profile = { sex, name }). 이름을 고르지 않으면 출생 연대에 맞춰 생성한다.
import { rollSex } from '../gen/protagonist.js';
import { generateName, protagonistBirthYear } from '../gen/names.js';

const decades = Array.from({ length: 10 }, (_, i) => String(1940 + i * 10));
const names = {
  type: 'array',
  items: { type: 'string' },
  custom: (items) => items.length >= 40 && new Set(items).size === items.length && items.every((name) => typeof name === 'string' && !!name.trim())
    ? null : '이름은 중복 없이 40개 이상 필요',
};

const list = (v) => (Array.isArray(v) ? v : [v]);

export default {
  id: 'profile',
  order: 1,
  schemas: {
    'defs/names.decades': {
      type: 'object', required: decades,
      properties: Object.fromEntries(decades.map((year) => [
        year, { type: 'object', required: ['M', 'F'], properties: { M: names, F: names } },
      ])),
    },
  },

  initState(state, ctx) {
    state.profile ??= {};
    state.profile.sex ??= rollSex(ctx);
    state.profile.name = String(state.profile.name ?? '').trim().slice(0, 12)
      || generateName(ctx, state.profile.sex, state.time?.birth.year ?? protagonistBirthYear(ctx), { surname: '' });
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
