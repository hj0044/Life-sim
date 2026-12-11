// 진로 활동(초점 '진로' 묶음, 세션 7④ — DESIGN 14.12-1): 탐색·자격증/시험 준비·인턴/대외활동·구직 활동.
// 칸 × 기간을 칸-년으로 쌓고(state.jobs.act), 취업 판정 숫자에 연결한다. 수치는 balance.jobs.career_act.
//   explore: 희망 직업(같은 직군)에 지원할 때 지원자 점수 z + min(cap, 칸-년) × z
//   cert:    시험 준비 중이면 준비 개월이 칸마다 prep_mult만큼 빨리 쌓이고, 아니면 per_cert 칸-년마다 자격증 1개(최대 max) → 합격 가능성 + chance씩
//   intern:  공채 지원 점수 z + min(cap, 칸-년) × z
//   hunt:    이번 턴 칸마다 합격 가능성 + chance, 공채 지원 한도 + extra_apply, 오랜 구직 스트레스 × (1 − stress_relief)
import { daysBetween } from '../core/dates.js';

const A = (ctx) => ctx.data.balance.jobs.career_act;

export const newAct = () => ({ explore: 0, cert: 0, intern: 0, certs: 0 });

/** 이번 턴 확정 배분의 진로 칸 수 { explore, cert, intern, hunt } */
export const actSlots = (ctx) => (ctx.has('focus.countBy') ? ctx.select('focus.countBy', 'career') : {});

/** 기간이 지나면 칸-년을 쌓는다(jobs date_changed) */
export function accumulate(state, ctx, from, to) {
  const slots = actSlots(ctx);
  if (!Object.keys(slots).length) return;
  const act = (state.jobs.act ??= newAct());
  const years = Math.max(0, daysBetween(from, to)) / 365.2425;
  for (const k of ['explore', 'intern']) if (slots[k]) act[k] += slots[k] * years;
  // 시험 준비 중이 아닐 때의 자격증 공부만 자격증으로 쌓인다(준비 중이면 준비 속도로 — tick)
  if (slots.cert && !state.jobs.seek?.prep) {
    act.cert += slots.cert * years;
    const C = A(ctx).cert;
    const got = Math.min(C.max, Math.floor(act.cert / C.per_cert));
    if (got > act.certs) {
      act.certs = got;
      ctx.log({ type: 'career_cert', n: got });
    }
  }
}

/** 지원자 점수 가점(z) — route: open_recruit | license | exam | … */
export function actZ(state, ctx, job, route) {
  const act = state.jobs.act;
  if (!act) return 0;
  const C = A(ctx);
  let z = 0;
  const wish = state.jobs.wish ? ctx.data.jobs.jobs.find((j) => j.id === state.jobs.wish) : null;
  if (wish && (wish.id === job.id || wish.family === job.family)) z += Math.min(C.explore.cap, act.explore) * C.explore.z;
  if (route === 'open_recruit') z += Math.min(C.intern.cap, act.intern) * C.intern.z;
  return z;
}

/** 합격 가능성 가점(확률, 더하기) — 자격증 + 이번 턴 구직 활동 */
export function actChance(state, ctx) {
  const C = A(ctx);
  return (state.jobs.act?.certs ?? 0) * C.cert.chance + (actSlots(ctx).hunt ?? 0) * C.hunt.chance;
}

/** 공채 지원 한도 추가 */
export const actApplyExtra = (ctx) => ((actSlots(ctx).hunt ?? 0) > 0 ? A(ctx).hunt.extra_apply : 0);

/** 시험 준비 속도 배수(이번 턴 자격증·시험 준비 칸) */
export const actPrepMult = (ctx) => 1 + (actSlots(ctx).cert ?? 0) * A(ctx).cert.prep_mult;

/** 오랜 구직 스트레스 배수 */
export const actSeekStress = (ctx) => ((actSlots(ctx).hunt ?? 0) > 0 ? 1 - A(ctx).hunt.stress_relief : 1);
