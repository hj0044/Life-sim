// milestones: 인생 기록(앨범) 전용 시스템. 게임 규칙·RNG에 영향을 주지 않는다.
//
// state.milestones = {
//   achieved: [{ id, turn, date, age }]          data/milestones.json의 이정표 달성 기록(한 번씩)
//   years: [{ age, date, stats, status, height, focus }]  생일마다 찍는 스냅샷(앨범 연도 카드). stats는 소수 1자리
//   tally: { [activityId]: 칸 수 }                 이번 해 초점 누적(스냅샷 때 years[].focus로 옮김)
// }
const r1 = (n) => Math.round(n * 10) / 10;

function snapshot(state, ctx) {
  const stats = {};
  for (const [id, s] of Object.entries(state.stats)) stats[id] = r1(s.value);
  const status = {};
  for (const [id, v] of Object.entries(state.status)) status[id] = r1(v);
  return {
    age: state.time.age,
    date: { ...state.time.date },
    stats,
    status,
    height: r1(ctx.select('body.height')),
    focus: { ...(state.milestones.tally ?? {}) },
  };
}

function check(state, ctx) {
  const m = state.milestones;
  for (const def of ctx.data.milestones.milestones) {
    if (def.deprecated || m.achieved.some((a) => a.id === def.id)) continue;
    if (!ctx.check(def.when)) continue;
    const rec = { id: def.id, turn: state.turn, date: { ...state.time.date }, age: state.time.age };
    m.achieved.push(rec);
    ctx.log({ type: 'milestone', id: def.id, name: def.name, age: state.time.age });
    ctx.emit('milestone_achieved', rec);
  }
}

const schemas = {
  milestones: {
    type: 'object',
    required: ['milestones'],
    properties: {
      milestones: {
        type: 'array',
        items: {
          type: 'object',
          required: ['id', 'name', 'when'],
          properties: {
            id: { type: 'string', id: 'milestone' },
            name: { type: 'string' },
            icon: { type: 'string' },
            desc: { type: 'string' },
            when: { type: 'condition', custom: (v) => (JSON.stringify(v).includes('"chance"') ? '이정표 조건에 chance 금지(RNG 미사용)' : null) },
            deprecated: { type: 'boolean' },
          },
        },
      },
    },
  },
};

export default {
  id: 'milestones',
  order: 950,
  schemas,

  initState(state) {
    state.milestones ??= {};
    state.milestones.achieved ??= [];
    state.milestones.years ??= [];
    state.milestones.tally ??= {};
  },

  on: {
    game_started(state, payload, ctx) {
      if (!state.milestones.years.length) state.milestones.years.push(snapshot(state, ctx));
      check(state, ctx);
    },
    focus_committed(state, { slots }) {
      for (const s of slots) if (s?.kind === 'activity') state.milestones.tally[s.id] = (state.milestones.tally[s.id] ?? 0) + 1;
    },
    age_changed(state, payload, ctx) {
      state.milestones.years.push(snapshot(state, ctx));
      state.milestones.tally = {};
    },
    turn_ended(state, payload, ctx) {
      check(state, ctx);
    },
  },

  selectors: {
    achieved: (state) => state.milestones.achieved,
    years: (state) => state.milestones.years,
    defs: (state, ctx) => ctx.data.milestones.milestones,
  },
};
