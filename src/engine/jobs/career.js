// 연간 인사 사이클(DESIGN 14.6, 세션 7②[B]) — 주인공·NPC·부모가 같은 순수 함수를 쓴다(상태는 rec만 고친다).
//   1. 모듈(onYear) → 2. 인사평가 S~D(핵심 능력 + 일 비중 + 성실성 + 상사 관계 + 운) → 3. 승진(사다리: 자동·연차 창·시험·정원)
//   4. 연봉 = 직급 밴드(연차 위치) × 고용처 배수 × 평가 → 5. 구조조정(경기 × 고용처 안정성) · 정년
// 수치는 balance.jobs.career, 사다리는 defs/ladders, 모듈은 jobs/modules.
import { runModules, moduleOf } from './modules/index.js';

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const round10 = (v) => Math.round(v / 10) * 10;
const CC = (data) => data.balance.jobs.career;

export const ladderOf = (data, job) => data['defs/ladders'].ladders[job.ladder];
export const typeOf = (data, id) => data['defs/employers'].types[id] ?? {};

/** 세전 연봉(만 원): 직급 밴드 안 연차 위치 × 고용처 배수 */
export function bandPay(data, job, employerType, rankId, years = 0) {
  const lad = ladderOf(data, job);
  const r = lad?.ranks.find((x) => x.id === rankId) ?? lad?.ranks[0];
  if (!r) return 0;
  const t = clamp(years / data.balance.jobs.band_years, 0, 1);
  return round10((r.pay_band[0] + (r.pay_band[1] - r.pay_band[0]) * t) * (typeOf(data, employerType).pay_mult ?? 1));
}

/** 인사평가 → { grade, z }. 입력은 모두 z 척도(0 = 보통) */
export function evaluate(data, { coreZ = 0, workZ = 0, conscZ = 0, bossZ = 0, bonus = 0 }, rng) {
  const E = CC(data).eval;
  const z = E.w.core * coreZ + E.w.work * workZ + E.w.consc * conscZ + E.w.boss * bossZ + bonus + rng.normal(0, E.sd);
  const i = E.cuts.findIndex((c) => z >= c);
  return { grade: E.grades[i < 0 ? E.grades.length - 1 : i], z: Math.round(z * 100) / 100 };
}

/** 최근 평가 점수 평균(승진·이직 제안) */
export function meritOf(data, evals = []) {
  const P = CC(data).eval.points;
  const last = evals.slice(-3);
  return last.length ? last.reduce((s, e) => s + (P[e.grade] ?? 0), 0) / last.length : 0;
}

/** 다음 직급으로 오를지 → 새 직급 id | null */
export function promoteStep(data, { job, rec, years, merit, eduZ = 0, netZ = 0 }, rng) {
  const P = CC(data).promotion;
  const lad = ladderOf(data, job);
  const i = lad.ranks.findIndex((r) => r.id === rec.rank);
  const next = lad.ranks[i + 1];
  if (!next || next.decline) return null;
  if (years < next.min_years) return null;
  const inRank = rec.rank_years ?? 0;
  const cur = lad.ranks[i];
  const upperIdx = lad.promotion.upper_from ? lad.ranks.findIndex((r) => r.id === lad.promotion.upper_from) : -1;
  const W = upperIdx >= 0 && i + 1 >= upperIdx ? lad.promotion.upper_weights : lad.promotion.weights;
  // 점수: 평가(merit) · 학력 · 인맥 · 운은 사다리 가중
  const score = (W.merit ?? 0.3) * merit + (W.education ?? 0) * eduZ + (W.network ?? 0) * netZ;
  // 시험 승진(exam_track 모듈)
  const exam = (job.modules ?? []).find((m) => m.id === 'exam_track');
  const ex = exam ? moduleOf('exam_track').examChance(exam.params, next.id, merit) : null;
  if (ex != null || next.exam) return rng.chance(ex ?? P.exam_base * Math.exp(P.merit_k * score)) ? next.id : null;
  if (next.auto) return next.id;
  const win = cur.years_in_rank ?? next.years_in_rank;
  if (next.quota != null) {
    if (win && inRank < win[0]) return null;
    const p = clamp((next.quota / P.quota_years) * Math.exp(P.upper_k * score / Math.max(0.05, W.merit ?? 0.3)), 0, P.max);
    return rng.chance(p) ? next.id : null;
  }
  if (win) {
    if (inRank < win[0]) return null;
    if (inRank >= win[1]) return rng.chance(merit <= -1.5 ? P.force_low : P.force) ? next.id : null;
    const span = Math.max(1, win[1] - win[0]);
    return rng.chance(clamp((1 / span) * Math.exp(P.merit_k * score / Math.max(0.05, W.merit ?? 0.3)), 0, P.max)) ? next.id : null;
  }
  return rng.chance(clamp(P.base * Math.exp(P.merit_k * score), 0, P.max)) ? next.id : null;
}

/** 정년(사다리 retire_age, tenure 모듈이 있으면 그 값) */
export function retireAgeOf(data, job) {
  const t = (job.modules ?? []).find((m) => m.id === 'tenure');
  return t?.params?.retire_age ?? ladderOf(data, job).retire_age;
}

/**
 * 한 해 사이클(rec를 고친다). io = { job, rec, age, years, cycle, rng, coreZ, workZ, conscZ, bossZ, eduZ, netZ, employer, hero }
 * → { grade, promoted(새 직급 id|null), pay, quit(이유|null), out(모듈 결과) }
 */
export function careerYear(data, io) {
  const { job, rec, rng } = io;
  const C = CC(data);
  const out = runModules({ ...io, data });
  for (const [k, v] of Object.entries(out.rec)) (rec.mod ??= {})[k] = v;
  if (out.transfer) {
    rec.dept = out.transfer.dept;
    if (out.transfer.city) rec.city = out.transfer.city;
  }
  // 평가
  const ev = evaluate(data, { coreZ: io.coreZ, workZ: io.workZ, conscZ: io.conscZ, bossZ: io.bossZ, bonus: out.evalBonus + (io.bonus ?? 0) }, rng);
  rec.evals = [...(rec.evals ?? []), { year: io.year, grade: ev.grade }].slice(-C.eval.keep);
  // 승진
  rec.rank_years = (rec.rank_years ?? 0) + 1;
  let promoted = null;
  if (!out.quit) {
    promoted = promoteStep(data, { job, rec, years: io.years, merit: meritOf(data, rec.evals), eduZ: io.eduZ, netZ: io.netZ }, rng);
    if (promoted) {
      rec.rank = promoted;
      rec.rank_years = 0;
    }
  }
  // 연봉
  const etype = rec.employer_type ?? job.employer_types[0];
  const base = out.payOverride ?? bandPay(data, job, etype, rec.rank, io.years);
  rec.pay = round10(base * (out.payOverride != null ? 1 : 1 + (C.eval.pay[ev.grade] ?? 0)) * out.payMult);
  // 구조조정·정년
  let quit = out.quit;
  if (!quit) {
    const T = typeOf(data, etype);
    const p = C.restructure.base * (T.restructure ?? 0.5) * (C.restructure.cycle[io.cycle] ?? 1) * (out.restructureMult ?? 1) * (ev.grade === 'D' ? C.restructure.low_mult : 1);
    if (rng.chance(p)) quit = 'fired';
  }
  if (!quit && io.age >= retireAgeOf(data, job)) quit = 'retire';
  return { grade: ev.grade, z: ev.z, promoted, pay: rec.pay, quit, out };
}

/** 퇴직금(만 원): 근속 1년마다 월급 severance_months개월 */
export const severance = (data, pay, years) => Math.round((pay / 12) * CC(data).severance_months * Math.max(0, Math.floor(years)));

/** 연차에 맞는 직급(사다리 min_years 기준 — NPC·부모 지연 계산 출발점), merit로 앞뒤 */
export function rankForYears(data, job, years, merit = 0) {
  const lad = ladderOf(data, job);
  const eff = years + merit * CC(data).npc.merit_years;
  let r = lad.ranks[0];
  for (const x of lad.ranks) {
    if (x.decline) continue;
    if (x.min_years <= eff && (x.quota == null || x.quota >= CC(data).npc.quota_cut || merit > CC(data).npc.quota_merit)) r = x;
  }
  return r.id;
}

// ── 부모(가구 earner)·NPC: 직업 이름 → 사다리 직업(DESIGN 14.8) ──
/** 부모 직업 이름의 직업 시스템 정의 { job(jobs.json 항목 | 사다리만 있는 가상 직업), employer_type, min_rank } | null */
export function parentJobDef(data, name) {
  const m = data['defs/work'].parent_jobs?.[name];
  if (!m) return null;
  const real = m.job ? data.jobs.jobs.find((j) => j.id === m.job) : null;
  const job = real ?? { id: null, name, ladder: m.ladder, employer_types: [m.type], modules: [] };
  if (!ladderOf(data, job)) return null;
  return { job, employer_type: m.type ?? job.employer_types[0], min_rank: m.min_rank ?? null };
}

/** 부모 earner의 직업 기록을 만든다(처음 한 번): 연차 = 나이 − 시작 나이, 직급 = 연차 + 개인 merit */
export function ensureEarnerCareer(data, earner, age, rng) {
  if (earner.career !== undefined) return earner.career;
  const d = earner.job ? parentJobDef(data, earner.job) : null;
  if (!d) return (earner.career = null);
  const N = CC(data).npc;
  const merit = Math.round(rng.normal(0, 1) * 100) / 100;
  const years = Math.max(0, age - N.start_age);
  const lad = ladderOf(data, d.job);
  let rank = rankForYears(data, d.job, years, merit);
  const minIdx = d.min_rank ? lad.ranks.findIndex((r) => r.id === d.min_rank) : -1;
  if (minIdx > lad.ranks.findIndex((r) => r.id === rank)) rank = d.min_rank;
  earner.career = { job: d.job.id, ladder: d.job.ladder, employer_type: d.employer_type, rank, rank_years: 0, years, merit, evals: [] };
  return earner.career;
}

/** 부모 한 해(economy careerStep 안에서): 평가·사다리 승진·정년 → { promoted, retire } */
export function earnerLadderYear(data, earner, age, cycle, rng) {
  const c = earner.career;
  if (!c) return null;
  const job = c.job ? data.jobs.jobs.find((j) => j.id === c.job) : { id: null, ladder: c.ladder, employer_types: [c.employer_type], modules: [] };
  c.years += 1;
  c.rank_years = (c.rank_years ?? 0) + 1;
  const ev = evaluate(data, { coreZ: c.merit }, rng);
  c.evals = [...c.evals, { year: null, grade: ev.grade }].slice(-3);
  const promoted = promoteStep(data, { job, rec: c, years: c.years, merit: meritOf(data, c.evals) }, rng);
  if (promoted) {
    c.rank = promoted;
    c.rank_years = 0;
  }
  return { promoted, retire: age >= retireAgeOf(data, job) };
}

/** 직급 표시 이름 */
export function rankName(data, ladder, rank) {
  return data['defs/ladders'].ladders[ladder]?.ranks.find((r) => r.id === rank)?.name ?? '';
}
