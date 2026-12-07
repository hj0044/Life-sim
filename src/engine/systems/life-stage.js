// lifeStage: 인생 단계 태그(속도·중후반 구조 보완, DESIGN 12.7). 결혼 적령·육아·중년 위기·은퇴·노년 건강·이별 같은
// 시기를 data/defs/life_stages.json에 조건식으로 정의하고, 이벤트·선택지·직업 요건 어디서나 조건식 life_stage로 쓴다.
//
// state.lifeStage = {
//   active: [단계 id]              지난 턴 끝에 해당하던 단계(정의 순서)
//   since:  { [단계 id]: 나이 }     처음 들어선 나이(소수 1자리, 다시 들어와도 처음 값 유지)
// }
//
// - 조건식 life_stage는 저장값이 아니라 정의(when)를 그 자리에서 평가한다(턴 중간 상태 변화도 바로 반영).
//   "parenting" / ["midlife", "farewell"](하나라도) / { "parenting": true, "retirement": false }
// - 턴 끝(turn_ended, order 190 — events(200)가 이벤트를 뽑기 전)에 active를 갱신하고, 바뀐 단계를
//   로그 { type: 'life_stage', id, entered } · 버스 life_stage_changed { id, entered }로 알린다.
// - 단계 정의의 when에는 chance·life_stage를 쓰지 않는다(난수 없음, 순환 없음 — 스키마로 강제).
const defs = (ctx) => ctx.data['defs/life_stages']?.stages ?? [];
const live = (ctx) => defs(ctx).filter((s) => !s.deprecated);

const defCache = new WeakMap();
function defOf(ctx, id) {
  const list = defs(ctx);
  let m = defCache.get(list);
  if (!m) defCache.set(list, (m = new Map(list.map((s) => [s.id, s]))));
  const d = m.get(id);
  if (!d) throw new Error(`life_stage: 알 수 없는 단계 '${id}'`);
  return d;
}

/** 지금 그 단계인가(정의를 그 자리에서 평가) */
const isIn = (ctx, id) => {
  const d = defOf(ctx, id);
  return !d.deprecated && ctx.check(d.when);
};

function update(state, ctx, { silent = false } = {}) {
  if (!state.time) return;
  const ls = state.lifeStage;
  const now = live(ctx).filter((s) => ctx.check(s.when)).map((s) => s.id);
  const age = Math.round(ctx.select('time.ageExact') * 10) / 10;
  for (const id of now) {
    if (ls.active.includes(id)) continue;
    ls.since[id] ??= age;
    if (!silent) {
      ctx.log({ type: 'life_stage', id, entered: true, name: defOf(ctx, id).name, age: state.time.age });
      ctx.emit('life_stage_changed', { id, entered: true });
    }
  }
  for (const id of ls.active) {
    if (now.includes(id) || silent) continue;
    ctx.log({ type: 'life_stage', id, entered: false, name: defOf(ctx, id).name, age: state.time.age });
    ctx.emit('life_stage_changed', { id, entered: false });
  }
  ls.active = now;
}

const noRngNoSelf = (v) => {
  const s = JSON.stringify(v);
  if (s.includes('"chance"')) return '인생 단계 조건에 chance 금지(난수 미사용)';
  if (s.includes('"life_stage"')) return '인생 단계 조건에 life_stage 금지(순환)';
  return null;
};

export default {
  id: 'lifeStage',
  order: 190,
  schemas: {
    'defs/life_stages': {
      type: 'object',
      required: ['stages'],
      properties: {
        stages: {
          type: 'array',
          items: {
            type: 'object',
            required: ['id', 'name', 'when'],
            properties: {
              id: { type: 'string', id: 'life_stage' },
              name: { type: 'string' },
              when: { type: 'condition', custom: noRngNoSelf },
              note: { type: 'string' },
              deprecated: { type: 'boolean' },
            },
          },
        },
      },
    },
  },

  initState(state, ctx) {
    state.lifeStage ??= {};
    state.lifeStage.active ??= [];
    state.lifeStage.since ??= {};
  },

  on: {
    // 새 게임·불러오기: 지금 단계로 맞추되 '들어섰다' 알림은 하지 않는다
    game_started(state, payload, ctx) {
      update(state, ctx, { silent: true });
    },
    game_loaded(state, payload, ctx) {
      update(state, ctx, { silent: true });
    },
    turn_ended(state, payload, ctx) {
      update(state, ctx);
    },
  },

  selectors: {
    /** 단계 정의 목록 */
    defs: (state, ctx) => defs(ctx),
    /** 지금 해당하는 단계 id(정의 순서, 그 자리에서 평가) */
    active: (state, ctx) => live(ctx).filter((s) => ctx.check(s.when)).map((s) => s.id),
    /** 그 단계인가 */
    is: (state, ctx, id) => isIn(ctx, id),
    /** 처음 들어선 나이 | null */
    since: (state, ctx, id) => state.lifeStage.since[id] ?? null,
  },

  conditions: {
    // { "life_stage": "parenting" } / ["midlife", "farewell"](하나라도) / { "parenting": true, "retirement": false }
    life_stage(state, arg, ctx) {
      if (typeof arg === 'string') return isIn(ctx, arg);
      if (Array.isArray(arg)) return arg.some((id) => isIn(ctx, id));
      return Object.entries(arg).every(([id, want]) => isIn(ctx, id) === want);
    },
  },
};
