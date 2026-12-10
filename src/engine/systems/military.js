// military: 군 복무(DESIGN 14.12-4, 세션 7③). order 182 — education(180)이 학적을 정한 뒤, jobs(185)가 일 상태를 읽기 전.
//
// state.military = {
//   grade: 등급 id | null, kind: 'active'|'supplementary'|'alternative'|'exempt'|'none'|null(아직 판정 전),
//   judged: 날짜 | null, plan: 입대 시기 id | null, auto_plan: 자동 결정용 시기 id | null, offered: bool,
//   window: { start, end, kind } | null, started: bool, done: bool, leaves: 0,
// }
// - 판정: judge_age(19)살 judge_month에 건강 z(9.1 — health 시스템이 있으면 health.z, 없으면 체질·체력 재능 대체식) + 잡음 → 등급·복무 형태.
// - 입대 시기: 대학생은 1학년 offer.month에 evt_mil_timing(1학년 뒤·2학년 뒤 휴학·졸업 후), 학생이 아니면 plans 'age'(20살 3월).
//   정해지면 education.setMilitary({ window }) — 학년 계산(복무 학년도 빼기)·소속(military)은 교육이 한다. NPC는 education이 rules.militaryFor로 같은 규칙.
// - 복무 중: 초점 고정 칸(balance.focus.fixed military_* — 조건 military_kind), 휴가(로그 mil_leave), 연애는 romance 이별 사유 service(장거리),
//   직장이 있으면 입대 때 퇴사(reason military). 전역: 능력치·성실성 변화(discharge_effect), 로그 mil_discharged, 버스 military_discharged.
// 로그: mil_judged { grade, name, kind } · mil_scheduled { plan, kind, start } · mil_leave · mil_discharged { kind }. 버스: military_judged · military_scheduled · military_started · military_discharged.
import { compare, inList } from '../core/conditions.js';
import { cmpDate, addMonths } from '../core/dates.js';
import { judge, windowFor, startYear, drawPlan, kindDef, planDef } from '../military/rules.js';
import { academicYear } from './time.js';

const M = (ctx) => ctx.data['defs/military'];
const mil = (state) => state.military;
const crossed = (from, to, d) => d && cmpDate(d, from) > 0 && cmpDate(d, to) <= 0;
const male = (ctx) => ctx.select('profile.sex') === M(ctx).sex;
const eduRec = (ctx) => (ctx.has('education.record') ? ctx.select('education.record') : null);

/** 건강 z(평균 0·표준편차 1 근처): health 시스템(9.1)이 있으면 그것, 없으면 체질·체력 재능 대체식 */
function healthZ(state, ctx, id = null) {
  if (ctx.has('health.z')) return ctx.select('health.z', id);
  const F = M(ctx).health_fallback;
  if (id) {
    const t = ctx.select('npc.person', id)?.talents?.stamina;
    return t == null ? 0 : ((t - F.stamina_talent[0]) / F.stamina_talent[1]) * F.stamina_weight;
  }
  const c = F.constitution[ctx.select('family.info')?.constitution] ?? 0;
  const t = ctx.has('stats.talent') ? ctx.select('stats.talent', 'stamina') : F.stamina_talent[0];
  return c + ((t - F.stamina_talent[0]) / F.stamina_talent[1]) * F.stamina_weight;
}

function judgeHero(state, ctx) {
  const S = mil(state);
  const g = judge(M(ctx), healthZ(state, ctx), ctx.rng.normal());
  S.grade = g.id;
  S.kind = g.kind;
  S.judged = { ...state.time.date };
  ctx.log({ type: 'mil_judged', grade: g.grade, name: g.name, kind: g.kind });
  ctx.emit('military_judged', { grade: g.grade, kind: g.kind });
  if (g.kind === 'exempt') ctx.dispatch('education.setMilitary', { window: 'exempt' });
}

/** 입대 시기 정하기 { plan } → 기간 계산·교육에 알림 */
function setPlan(state, ctx, planId) {
  const S = mil(state);
  const plan = planDef(M(ctx), planId);
  if (!plan || !['active', 'supplementary', 'alternative'].includes(S.kind) || S.started) return { ok: false };
  const rec = eduRec(ctx);
  const birthYear = state.time.birth.year;
  const date = state.time.date;
  // 이미 지난 3월이면 다음 해
  const minYear = date.month >= M(ctx).start_month ? date.year + 1 : date.year;
  const year = startYear(plan, { birthYear, entry: plan.student ? rec?.entry : null, years: rec?.years ?? 4, minYear });
  S.plan = plan.id;
  S.window = windowFor(M(ctx), S.kind, year);
  ctx.dispatch('education.setMilitary', { window: S.window });
  ctx.log({ type: 'mil_scheduled', plan: plan.id, name: plan.name, kind: S.kind, start: S.window.start });
  ctx.emit('military_scheduled', { plan: plan.id, start: S.window.start });
  return { ok: true };
}

function isStudent(rec) {
  return rec?.decision === 'enroll' && rec.entry != null && !rec.graduated;
}

function trigger(ctx, id) {
  return ctx.has('events.pending') && !!ctx.dispatch('events.trigger', { id })?.ok;
}

/** 판정·시기 결정(날짜가 바뀔 때) */
function plan(state, ctx) {
  const S = mil(state);
  const D = M(ctx);
  const age = state.time.age ?? 0;
  if (S.kind == null) {
    if (!male(ctx)) {
      S.kind = 'none';
      return;
    }
    if (age >= D.judge_age && (age > D.judge_age || state.time.date.month >= D.judge_month)) judgeHero(state, ctx);
    return;
  }
  if (S.plan || S.window || !['active', 'supplementary', 'alternative'].includes(S.kind)) return;
  const rec = eduRec(ctx);
  if (isStudent(rec)) {
    const ay = academicYear(ctx.data.calendar.school, state.time.date);
    if (S.offered || ay < rec.entry || (ay === rec.entry && state.time.date.month < D.offer.month)) return;
    S.offered = true;
    S.auto_plan = drawPlan(D, true, ctx.rng.float()).id;
    if (!trigger(ctx, 'evt_mil_timing')) setPlan(state, ctx, S.auto_plan);
    return;
  }
  // 학생이 아님: 진학 결정이 끝났거나(취업·미진학) 정해진 나이가 되면 나이 기준
  const decided = rec?.decision === 'work' || (rec?.decision === 'enroll' && rec.graduated) || age >= D.plans.find((p) => !p.student).age;
  if (decided && !(rec?.exam_state === 'deciding') && !(rec?.retake_ay != null && rec.retake_ay >= academicYear(ctx.data.calendar.school, state.time.date))) {
    setPlan(state, ctx, rec?.decision === 'enroll' && rec.graduated ? 'after_grad' : drawPlan(D, false, 0).id);
  }
}

/** 복무 시작·휴가·전역 */
function serve(state, ctx, from, to) {
  const S = mil(state);
  const w = S.window;
  if (!w || S.done) return;
  const D = M(ctx);
  const kd = kindDef(D, w.kind);
  if (!S.started && crossed(from, to, w.start)) {
    S.started = true;
    if (ctx.has('jobs.job') && ctx.select('jobs.job')) ctx.dispatch('jobs.quit', { reason: 'military' });
    ctx.emit('military_started', { kind: w.kind });
  }
  if (S.started && cmpDate(to, w.end) < 0 && kd.leave_every_months) {
    const next = addMonths(w.start, kd.leave_every_months * (S.leaves + 1));
    if (crossed(from, to, next)) {
      S.leaves++;
      ctx.applyEffect(D.leave_effect);
      ctx.log({ type: 'mil_leave', n: S.leaves });
    }
  }
  if (S.started && crossed(from, to, w.end)) {
    S.done = true;
    const eff = D.discharge_effect[w.kind];
    if (eff) ctx.applyEffect(eff);
    ctx.log({ type: 'mil_discharged', kind: w.kind });
    ctx.emit('military_discharged', { kind: w.kind });
  }
}

const serving = (state) => {
  const S = mil(state);
  return !!S?.started && !S.done;
};

const schemas = {
  'defs/military': {
    type: 'object',
    required: ['sex', 'judge_age', 'judge_month', 'health_weight', 'health_fallback', 'grades', 'kinds', 'plans', 'start_month', 'offer', 'discharge_effect', 'leave_effect'],
    properties: {
      sex: { type: 'string', enum: ['M', 'F'] },
      judge_age: { type: 'integer', min: 15 },
      judge_month: { type: 'integer', min: 1, max: 12 },
      health_weight: { type: 'number', min: 0, max: 1 },
      grades: { type: 'array', items: { type: 'object', required: ['id', 'grade', 'name', 'z_max', 'kind'], properties: { id: { type: 'string', id: 'military_grade' }, kind: { type: 'string', ref: 'military_kind' } } } },
      kinds: { type: 'array', items: { type: 'object', required: ['id', 'name', 'months', 'fixed_slots', 'leave_every_months'], properties: { id: { type: 'string', id: 'military_kind' }, months: { type: 'integer', min: 0 } } } },
      plans: { type: 'array', items: { type: 'object', required: ['id', 'name', 'weight'], properties: { id: { type: 'string', id: 'military_plan' }, weight: { type: 'number', min: 0 } } } },
      start_month: { type: 'integer', min: 1, max: 12 },
      discharge_effect: { type: 'object', values: { type: 'effect' } },
      leave_effect: { type: 'effect' },
    },
  },
};

export default {
  id: 'military',
  order: 182,
  schemas,

  initState(state) {
    state.military ??= {};
    const S = state.military;
    S.grade ??= null;
    S.kind ??= null;
    S.judged ??= null;
    S.plan ??= null;
    S.auto_plan ??= null;
    S.offered ??= false;
    S.window ??= null;
    S.started ??= false;
    S.done ??= false;
    S.leaves ??= 0;
  },

  on: {
    date_changed(state, { from, to }, ctx) {
      if (!state.time) return;
      plan(state, ctx);
      serve(state, ctx, from, to);
    },
  },

  selectors: {
    /** { grade, grade_name, kind, kind_name, plan, plan_name, window, started, done, serving, leaves } */
    summary(state, ctx) {
      const S = mil(state);
      const g = M(ctx).grades.find((x) => x.id === S.grade);
      return {
        grade: g?.grade ?? null, grade_name: g?.name ?? null, kind: S.kind, kind_name: kindDef(M(ctx), S.kind)?.name ?? null,
        plan: S.plan, plan_name: planDef(M(ctx), S.plan)?.name ?? null, window: S.window, started: S.started, done: S.done, serving: serving(state), leaves: S.leaves,
      };
    },
    serving: (state) => serving(state),
    /** 건강 z(판정용). id 생략 = 주인공 */
    healthZ: (state, ctx, id) => healthZ(state, ctx, id ?? null),
    plans: (state, ctx) => M(ctx).plans,
  },

  actions: {
    /** 입대 시기 { plan: 'year1'|'year2'|'after_grad'|'age' } */
    plan: (state, { plan: p }, ctx) => setPlan(state, ctx, p),
    /** 판정 한 번(테스트) */
    judge: (state, payload, ctx) => judgeHero(state, ctx),
  },

  conditions: {
    // { "military_kind": "active" } / ["active", "supplementary"] — 판정된 복무 형태(판정 전 null은 거짓)
    military_kind: (state, arg) => !!mil(state)?.kind && inList(arg, mil(state).kind),
    // { "military_option": "year2" } 지금 고를 수 있는 입대 시기 · { "military_option": { "plan": "year1" } } 자동 결정이면 이것
    military_option(state, arg) {
      const S = mil(state);
      if (!S || S.plan || !S.offered) return false;
      if (typeof arg === 'object' && !Array.isArray(arg)) return inList(arg.plan, S.auto_plan);
      return true;
    },
    // { "military_grade": "<=3" } 판정 등급(숫자)
    military_grade(state, arg, ctx) {
      const g = M(ctx).grades.find((x) => x.id === mil(state)?.grade);
      return !!g && compare(g.grade, arg);
    },
  },

  effects: {
    // { "military": { "plan": "year1" } }
    military(state, arg, ctx) {
      if (arg.plan) setPlan(state, ctx, arg.plan);
    },
  },
};
