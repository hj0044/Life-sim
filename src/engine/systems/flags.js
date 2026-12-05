// flags: 게임 전역 플래그(state.flags: 문자열 배열).
// 조건식 flag / flags_any / flags_none, 효과식 flags_add / flags_remove 를 제공한다.
const list = (v) => (Array.isArray(v) ? v : [v]);

export default {
  id: 'flags',
  order: 0,

  initState(state) {
    if (!Array.isArray(state.flags)) state.flags = [];
  },

  selectors: {
    has: (state, ctx, flag) => state.flags.includes(flag),
    all: (state) => [...state.flags],
  },

  actions: {
    add(state, flags, ctx) {
      for (const f of list(flags)) {
        if (!state.flags.includes(f)) {
          state.flags.push(f);
          ctx.emit('flag_added', { flag: f });
        }
      }
    },
    remove(state, flags, ctx) {
      for (const f of list(flags)) {
        const i = state.flags.indexOf(f);
        if (i >= 0) {
          state.flags.splice(i, 1);
          ctx.emit('flag_removed', { flag: f });
        }
      }
    },
  },

  conditions: {
    // 모두 있어야 참
    flag: (state, arg) => list(arg).every((f) => state.flags.includes(f)),
    flags_any: (state, arg) => list(arg).some((f) => state.flags.includes(f)),
    flags_none: (state, arg) => !list(arg).some((f) => state.flags.includes(f)),
  },

  effects: {
    flags_add: (state, arg, ctx) => ctx.dispatch('flags.add', arg),
    flags_remove: (state, arg, ctx) => ctx.dispatch('flags.remove', arg),
  },
};
