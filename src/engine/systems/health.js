// health: 건강 모델 최소판(DESIGN 9.1, 세션 7③ [B]). order 315 — status(310)가 상태값을 바꾼 뒤 같은 날짜 변화에서 요약을 다시 본다.
//
// state.health = {
//   habits: { exercise, rest, overtime, shift },   // 생활 습관(0~1, 지수 이동 평균)
//   conditions: [{ id, kind: 'acute'|'chronic', since, until | null }],   // 질병 목록(9.1)
//   stress_avg, happy_avg, burnout, depression,    // 정신 건강: 장기 평균 → 단계(0 = 없음)
//   acc, burnout_peak, history: [{ age, burnout, depression, chronic }],
// }
// - 건강 숫자(status health)는 요약값: status 드리프트 목표(balance.status.drift.health.target_selector)가 health.target을 읽는다.
//   목표 = 나이 기준선(age_curves.health_baseline) + 체질 + 생활 습관 + 질병 + 정신 건강(계수는 data/defs/health.json).
// - 질병: check_days마다 정의별 확률(나이 곡선 × 위험 요인 exp(Σ 계수 × 값) × 체질 급성 배수). 급성은 기간이 지나면 낫고, 만성은 남는다.
//   급성 중엔 초점 칸 1개(balance.focus.fixed sick — 조건 health_condition), 병원비는 성인이면 개인 돈(money_spent medical).
// - 정신 건강: 번아웃(스트레스 장기 평균)·우울감(행복 장기 평균) 단계. 번아웃은 인사평가(jobs eval_bonus)·번아웃 퇴사 확률에 쓰인다(jobs가 health.burnout을 읽는다).
// - 건강 z(health.z): 병역 판정(14.12-4)이 쓴다. NPC는 요약값 위주(체력 재능·가정 체질만).
// 로그: health_condition { id, kind, on: true } · health_recovered { id } · health_burnout { stage, from } · health_depression { stage, from }. 버스: health_changed { kind, id, stage }
import { compare, inList } from '../core/conditions.js';
import { interp, clamp } from '../core/curves.js';
import { addDays, cmpDate, daysBetween } from '../core/dates.js';

const D = (ctx) => ctx.data['defs/health'];
const HB = (ctx) => ctx.data.balance.health;
const HS = (state) => state.health;
const sel = (ctx, k, ...a) => (ctx.has(k) ? ctx.select(k, ...a) : null);
const r2 = (x) => Math.round(x * 100) / 100;

const constitutionOf = (ctx, id = null) => {
  const c = id ? sel(ctx, 'npc.home', id)?.constitution : sel(ctx, 'family.info')?.constitution;
  return D(ctx).constitution[c] ?? D(ctx).constitution.normal;
};

function healthZ(state, ctx, id = null) {
  const Z = D(ctx).z;
  if (id) {
    const t = sel(ctx, 'npc.person', id)?.talents?.stamina;
    return constitutionOf(ctx, id).z + (t == null ? 0 : ((t - Z.stamina_talent[0]) / Z.stamina_talent[1]) * Z.stamina);
  }
  const S = HS(state);
  const t = sel(ctx, 'stats.talent', 'stamina') ?? Z.stamina_talent[0];
  const chronic = S.conditions.filter((c) => c.kind === 'chronic').length;
  return r2(constitutionOf(ctx).z + ((t - Z.stamina_talent[0]) / Z.stamina_talent[1]) * Z.stamina + chronic * Z.chronic + S.burnout * Z.burnout);
}

/** 건강 목표(요약값이 돌아갈 값) — 구성요소별 몫도 돌려준다 */
function parts(state, ctx) {
  const S = HS(state);
  const d = D(ctx);
  const age = state.time?.ageExact ?? state.time?.age ?? 0;
  const base = interp(ctx.data.age_curves.health_baseline, age);
  const H = d.habits;
  const adult = age >= 15;
  const habits = adult
    ? H.target.exercise * (S.habits.exercise - H.exercise_ref) / H.exercise_ref * 0.5 + H.target.rest * (S.habits.rest - H.rest_ref) / H.rest_ref * 0.5 + H.target.overtime * S.habits.overtime + H.target.shift * S.habits.shift
    : 0;
  const now = state.time?.date;
  const disease = S.conditions.reduce((s, c) => s + (d.conditions.find((x) => x.id === c.id)?.target ?? 0), 0);
  const mental = d.mental.target.burnout * S.burnout + d.mental.target.depression * S.depression;
  const constitution = constitutionOf(ctx).target;
  const target = clamp(base + constitution + clamp(habits, -12, 8) + disease + mental, 5, 100);
  return { base: Math.round(base), constitution, habits: Math.round(habits * 10) / 10, disease, mental, target: Math.round(target * 10) / 10, at: now };
}

function ewma(prev, value, days, half) {
  const k = 1 - 0.5 ** (days / half);
  return prev + (value - prev) * k;
}

/** 생활 습관: 이번 기간 초점 칸(운동·휴식·일 더 하기)과 근무 형태 */
function updateHabits(state, ctx, days) {
  const S = HS(state);
  const H = D(ctx).habits;
  const slots = sel(ctx, 'focus.plan')?.slots ?? [];
  const total = Math.max(1, sel(ctx, 'focus.time')?.total ?? slots.length ?? 1);
  const share = (id) => slots.filter((s) => s === id).length / total;
  const job = sel(ctx, 'jobs.job');
  const style = job && !job.leave ? sel(ctx, 'jobs.card')?.work_style ?? null : null;
  const overtime = clamp((H.overtime_styles.includes(style) ? 0.7 : 0) + share('work_more') * 2, 0, 1);
  const shift = H.shift_styles.includes(style) ? 1 : 0;
  const v = { exercise: share('exercise'), rest: share('rest'), overtime, shift };
  for (const k of Object.keys(v)) S.habits[k] = r2(ewma(S.habits[k], v[k], days, H.half_life_days));
}

function stage(list, value, prev, recover, lower) {
  // lower = true: 값이 문턱 아래일수록 단계(우울감)
  const hit = (t, off) => (lower ? value <= t.at + off : value >= t.at - off);
  let s = 0;
  list.forEach((t, i) => {
    // 이미 그 단계 이상이면 recover만큼 더 지나야 내려온다
    if (hit(t, i < prev ? recover : 0)) s = i + 1;
  });
  return s;
}

function updateMental(state, ctx, days) {
  const S = HS(state);
  const Mn = D(ctx).mental;
  if ((state.time?.age ?? 0) < Mn.min_age) return;
  S.stress_avg = r2(ewma(S.stress_avg, state.status?.stress ?? 30, days, Mn.half_life_days));
  S.happy_avg = r2(ewma(S.happy_avg, state.status?.happiness ?? 60, days, Mn.half_life_days));
  const b = stage(Mn.burnout, S.stress_avg, S.burnout, Mn.recover, false);
  if (b !== S.burnout) {
    ctx.log({ type: 'health_burnout', id: b > S.burnout ? 'up' : 'down', stage: b, from: S.burnout, name: b ? Mn.burnout[b - 1].name : '' });
    ctx.emit('health_changed', { kind: 'burnout', stage: b, from: S.burnout });
    S.burnout = b;
    S.burnout_peak = Math.max(S.burnout_peak, b);
  }
  const dep = stage(Mn.depression, S.happy_avg, S.depression, Mn.recover, true);
  if (dep !== S.depression) {
    ctx.log({ type: 'health_depression', id: dep > S.depression ? 'up' : 'down', stage: dep, from: S.depression, name: dep ? Mn.depression[dep - 1].name : '' });
    ctx.emit('health_changed', { kind: 'depression', stage: dep, from: S.depression });
    S.depression = dep;
  }
}

function updateConditions(state, ctx, days) {
  const S = HS(state);
  const d = D(ctx);
  const date = state.time.date;
  const age = state.time.age ?? 0;
  // 나은 급성 질병
  for (const c of S.conditions.filter((x) => x.until && cmpDate(date, x.until) >= 0)) {
    ctx.log({ type: 'health_recovered', id: c.id, kind: c.kind, name: d.conditions.find((x) => x.id === c.id)?.name ?? '' });
  }
  S.conditions = S.conditions.filter((x) => !x.until || cmpDate(date, x.until) < 0);
  const build = ((sel(ctx, 'body.build') ?? 50) - 50) / 50;
  const stress = ((state.status?.stress ?? 30) - 30) / 50;
  const risk = { exercise: S.habits.exercise / d.habits.exercise_ref - 1, overtime: S.habits.overtime, build: Math.max(0, build), stress: Math.max(0, stress) };
  for (const def of d.conditions) {
    if (S.conditions.some((c) => c.id === def.id)) continue;
    const r = Object.entries(def.risk ?? {}).reduce((s, [k, w]) => s + w * (risk[k] ?? 0), 0);
    const mult = def.kind === 'acute' ? constitutionOf(ctx).acute_mult : 1;
    const p = def.p_year * (days / 365.2425) * interp(def.age, age) * Math.exp(r) * mult;
    if (!ctx.rng.chance(clamp(p, 0, 0.9))) continue;
    const until = def.kind === 'acute' ? addDays(date, ctx.rng.int(def.days[0], def.days[1])) : null;
    S.conditions.push({ id: def.id, kind: def.kind, since: { ...date }, until });
    ctx.log({ type: 'health_condition', id: def.id, kind: def.kind, on: true, name: def.name });
    ctx.emit('health_changed', { kind: 'condition', id: def.id });
    if (age >= 19 && def.cost) ctx.emit('money_spent', { kind: 'medical', amount: def.cost });
  }
  // 만성 질환 관리비(성인, 해마다 나눠서)
  if (age >= 19) {
    const yearly = S.conditions.reduce((s, c) => s + (d.conditions.find((x) => x.id === c.id)?.cost_year ?? 0), 0);
    if (yearly) ctx.emit('money_spent', { kind: 'medical', amount: Math.round(yearly * (days / 365.2425) * 10) / 10 });
  }
}

function check(state, ctx, days) {
  updateHabits(state, ctx, days);
  updateMental(state, ctx, days);
  updateConditions(state, ctx, days);
  const S = HS(state);
  const age = state.time.age ?? 0;
  const last = S.history.at(-1);
  if (!last || last.age !== age) {
    S.history.push({ age, burnout: S.burnout, depression: S.depression, chronic: S.conditions.filter((c) => c.kind === 'chronic').map((c) => c.id) });
    if (S.history.length > 100) S.history.shift();
  }
}

const schemas = {
  'defs/health': {
    type: 'object',
    required: ['constitution', 'z', 'habits', 'conditions', 'mental'],
    properties: {
      conditions: { type: 'array', items: { type: 'object', required: ['id', 'name', 'kind', 'p_year', 'age', 'target'], properties: {
        id: { type: 'string', id: 'health_condition' }, kind: { type: 'string', enum: ['acute', 'chronic'] }, p_year: { type: 'number', min: 0 },
        days: { type: 'array', items: { type: 'integer', min: 1 } }, risk: { type: 'object', values: { type: 'number' } },
      }, custom: (c) => (c.kind === 'acute' && !c.days ? '급성 질병은 days [최소, 최대]가 필요' : null) } },
      mental: { type: 'object', required: ['half_life_days', 'burnout', 'depression', 'recover', 'target', 'min_age'] },
    },
  },
  'balance.health': { type: 'object', required: ['check_days', 'burnout_eval', 'burnout_quit'] },
};

export default {
  id: 'health',
  order: 315,
  schemas,

  initState(state) {
    state.health ??= {};
    const S = state.health;
    S.habits ??= { exercise: 0.17, rest: 0.17, overtime: 0, shift: 0 };
    S.conditions ??= [];
    S.stress_avg ??= state.status?.stress ?? 30;
    S.happy_avg ??= state.status?.happiness ?? 60;
    S.burnout ??= 0;
    S.burnout_peak ??= 0;
    S.depression ??= 0;
    S.acc ??= 0;
    S.history ??= [];
  },

  on: {
    date_changed(state, { from, to }, ctx) {
      if (!state.time) return;
      const S = HS(state);
      S.acc += daysBetween(from, to);
      if (S.acc < HB(ctx).check_days) return;
      const days = S.acc;
      S.acc = 0;
      check(state, ctx, days);
    },
  },

  selectors: {
    /** 건강 목표값(status 드리프트가 읽는다) */
    target: (state, ctx) => parts(state, ctx).target,
    /** 구성요소 { base, constitution, habits, disease, mental, target } */
    parts: (state, ctx) => parts(state, ctx),
    /** 건강 z(병역 판정). id = NPC */
    z: (state, ctx, id) => healthZ(state, ctx, id ?? null),
    burnout: (state) => HS(state).burnout,
    depression: (state) => HS(state).depression,
    conditions: (state) => HS(state).conditions,
    /** 건강 카드 { value, parts, conditions:[{ id, name, kind, since, until }], burnout:{ stage, name }, depression, habits } */
    summary(state, ctx) {
      const S = HS(state);
      const d = D(ctx);
      return {
        value: Math.round(state.status?.health ?? 0), parts: parts(state, ctx), habits: S.habits,
        conditions: S.conditions.map((c) => ({ ...c, name: d.conditions.find((x) => x.id === c.id)?.name ?? c.id })),
        burnout: { stage: S.burnout, name: S.burnout ? d.mental.burnout[S.burnout - 1].name : null, avg: S.stress_avg },
        depression: { stage: S.depression, name: S.depression ? d.mental.depression[S.depression - 1].name : null, avg: S.happy_avg },
        history: S.history,
      };
    },
    burnoutPeak: (state) => HS(state).burnout_peak,
  },

  actions: {
    /** 질병 추가 { id, days? }(이벤트·테스트) */
    addCondition(state, { id, days }, ctx) {
      const def = D(ctx).conditions.find((x) => x.id === id);
      if (!def || HS(state).conditions.some((c) => c.id === id)) return { ok: false };
      const date = state.time.date;
      HS(state).conditions.push({ id, kind: def.kind, since: { ...date }, until: def.kind === 'acute' ? addDays(date, days ?? def.days[0]) : null });
      ctx.log({ type: 'health_condition', id, kind: def.kind, on: true, name: def.name });
      return { ok: true };
    },
    /** 질병 낫기 { id } */
    cure(state, { id }, ctx) {
      HS(state).conditions = HS(state).conditions.filter((c) => c.id !== id);
      return { ok: true };
    },
    /** 점검 한 번(테스트) { days } */
    check: (state, { days = 28 } = {}, ctx) => check(state, ctx, days),
  },

  conditions: {
    // { "health_condition": "hypertension" } / "acute" / "chronic" / ["cold", "injury"] — 지금 앓는 질병(id 또는 종류)
    health_condition: (state, arg) => HS(state).conditions.some((c) => inList(arg, c.id) || inList(arg, c.kind)),
    // { "burnout": ">=2" } 번아웃 단계
    burnout: (state, arg) => compare(HS(state).burnout, arg),
    // { "depression": ">=1" } 우울감 단계
    depression: (state, arg) => compare(HS(state).depression, arg),
  },

  effects: {
    // { "health": { "add": "injury" } } / { "health": { "cure": "cold" } }
    health(state, arg, ctx) {
      if (arg.add) ctx.dispatch('health.addCondition', { id: arg.add });
      if (arg.cure) ctx.dispatch('health.cure', { id: arg.cure });
    },
  },
};
