// 연간 인사 사이클(DESIGN 14.6, 세션 7②[B]) — 주인공·NPC·부모가 같은 순수 함수를 쓴다(상태는 rec만 고친다).
//   1. 모듈(onYear) → 2. 인사평가 S~D(핵심 능력 + 일 비중 + 성실성 + 상사 관계 + 운) → 3. 승진(사다리: 자동·연차 창·시험·정원)
//   4. 연봉 = 직급 밴드(연차 위치) × 고용처 배수 × 평가 → 5. 구조조정(경기 × 고용처 안정성) · 정년
// 수치는 balance.jobs.career, 사다리는 defs/ladders, 모듈은 jobs/modules.
import { runModules, moduleOf, newOut } from './modules/index.js';
import { bandAmount, compensationBand, payModel, rankDrift } from './pay.js';
import { employerById } from './employers.js';

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const round10 = (v) => Math.round(v / 10) * 10;
const CC = (data) => data.balance.jobs.career;

export const ladderOf = (data, job) => data['defs/ladders'].ladders[job.ladder];
export const typeOf = (data, id) => data['defs/employers'].types[id] ?? {};

/** 세전 연봉(만 원): 직급 밴드 안 연차 위치 × 고용처 배수 */
export function bandPay(data, job, employer, rankId, years = 0) {
  const lad = ladderOf(data, job);
  const rank = lad?.ranks.find((x) => x.id === rankId) ?? lad?.ranks[0];
  if (!rank) return 0;
  const band = compensationBand(data, job, employer, rank, years);
  // 같은 직급 안의 숙련 차이(defs/pay rank_drift). 근속 곡선은 밴드 중심에 이미 반영한다.
  return bandAmount(band, band.calibrated ? rankDrift(data, job, years) : 0);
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
  if (!lad) return null;
  const i = lad.ranks.findIndex((r) => r.id === rec.rank);
  const next = lad.ranks[i + 1];
  if (!next || next.decline) return null;
  if (next.entry_only) return null; // 개업 등 별도 진입 경로로만 닿는 직급
  if (next.tiers && !next.tiers.includes(employerById(data, rec.employer)?.tier)) return null; // 그 등급 고용처에만 있는 직급(대형 법인 파트너)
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
  return t?.params?.retire_age ?? job.retire_age ?? ladderOf(data, job)?.retire_age;
}

/**
 * 한 해 사이클(rec를 고친다). io = { job, rec, age, years, cycle, rng, coreZ, workZ, conscZ, bossZ, eduZ, netZ, employer, hero }
 * → { grade, promoted(새 직급 id|null), pay, quit(이유|null), out(모듈 결과) }
 */
export function careerYear(data, io) {
  const { job, rec, rng } = io;
  if (payModel(job, rec) === 'hourly') return { grade: null, z: 0, promoted: null, pay: null, quit: io.age >= retireAgeOf(data, job) ? 'retire' : null, out: newOut() };
  const C = CC(data);
  const venture = payModel(job, rec) === 'venture';
  // 창업 경로로 시작한 일(개원·개업 등)은 소득 모듈이 없으면 매출형으로 돈다
  const out = runModules({ ...io, data, job: venture && !job.modules?.some((m) => moduleOf(m.id)?.income)
    ? { ...job, modules: [{ id: 'revenue', params: {} }] } : job });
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
  if (!out.quit && (!venture || !rec.capital || job.pay_model === 'venture')) {
    promoted = promoteStep(data, { job, rec, years: io.years, merit: meritOf(data, rec.evals), eduZ: io.eduZ, netZ: io.netZ }, rng);
    if (promoted) {
      rec.rank = promoted;
      rec.rank_years = 0;
    }
  }
  // 연봉
  const etype = rec.employer_type ?? job.employer_types[0];
  const rank = ladderOf(data, job).ranks.find((r) => r.id === rec.rank) ?? ladderOf(data, job).ranks[0];
  const band = compensationBand(data, job, io.employer ?? etype, rank, io.years, ev.grade);
  const evalPay = C.eval.pay[ev.grade] ?? 0;
  const position = (C.eval.band_position[ev.grade] ?? 0) + rankDrift(data, job, io.years);
  const prevPay = rec.pay;
  const salary = band.calibrated ? bandAmount(band, position) : band.mid * (1 + evalPay);
  rec.pay = round10((out.payOverride ?? salary) * out.payMult);
  // 승진한 해엔 연봉이 줄지 않는다(사다리 급여만 — 조회수·매출형 변동 소득은 모듈 몫). 이직 때 받은 제안 연봉이 새 고용처 밴드보다 높아도 승진으로 깎이지 않게(S7-16)
  if (promoted && out.payOverride == null && prevPay != null) rec.pay = Math.max(rec.pay, prevPay);
  // 구조조정·정년
  let quit = out.quit;
  // 구조조정은 고용 계약이 있는 일만(balance restructure.employments — 자영업·플랫폼 노동은 폐업·이탈 모듈로 끝난다, S7-10)
  if (!quit && payModel(job, rec) === 'ladder' && (C.restructure.employments ?? ['regular', 'contract']).includes(job.employment ?? 'regular')) {
    const T = typeOf(data, etype);
    const p = C.restructure.base * (T.restructure ?? 0.5) * (C.restructure.cycle[io.cycle] ?? 1) * (out.restructureMult ?? 1) * (ev.grade === 'D' ? C.restructure.low_mult : 1);
    if (rng.chance(p)) quit = 'fired';
  }
  if (!quit && io.age >= retireAgeOf(data, job)) quit = 'retire';
  return { grade: ev.grade, z: ev.z, promoted, pay: rec.pay, quit, out };
}

/** 퇴직금(만 원): 근속 1년마다 월급 severance_months개월 */
export const severance = (data, pay, years) => Math.round((pay / 12) * CC(data).severance_months * Math.max(0, Math.floor(years)));

/** 표준정규 분위수(Acklam 근사): P(Z ≤ z) = p */
export function normalQuantile(p) {
  const a = [-39.6968302866538, 220.946098424521, -275.928510446969, 138.357751867269, -30.6647980661472, 2.50662827745924];
  const b = [-54.4760987982241, 161.585836858041, -155.698979859887, 66.8013118877197, -13.2806815528857];
  const c = [-0.00778489400243029, -0.322396458041136, -2.40075827716184, -2.54973253934373, 4.37466414146497, 2.93816398269878];
  const d = [0.00778469570904146, 0.32246712907004, 2.445134137143, 3.75440866190742];
  const q = Math.min(1 - 1e-12, Math.max(1e-12, p));
  if (q < 0.02425) {
    const t = Math.sqrt(-2 * Math.log(q));
    return (((((c[0] * t + c[1]) * t + c[2]) * t + c[3]) * t + c[4]) * t + c[5]) / ((((d[0] * t + d[1]) * t + d[2]) * t + d[3]) * t + 1);
  }
  if (q > 1 - 0.02425) return -normalQuantile(1 - q);
  const t = q - 0.5;
  const r = t * t;
  return (((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * t / (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1);
}

/**
 * 연차에 맞는 직급(사다리 min_years 기준 — NPC·부모 지연 계산 출발점), merit로 앞뒤.
 * 정원 직급(quota = 동기 중 그 직급까지 오르는 비율)은 직급마다 따로: merit(표준정규)가 상위 quota 안일 때만(세션 7 검수 S7-05 —
 * 예전엔 문턱 하나로 은행장(0.05%)까지 merit 1이면 누구나 닿았다)
 */
export function rankForYears(data, job, years, merit = 0, tier = null) {
  const lad = ladderOf(data, job);
  if (!lad) return null;
  const eff = years + merit * CC(data).npc.merit_years;
  let r = lad.ranks[0];
  for (const x of lad.ranks) {
    if (x.decline || x.entry_only || x.min_years > eff || (x.tiers && !x.tiers.includes(tier))) continue;
    if (x.quota != null && merit < normalQuantile(1 - x.quota)) break; // 위 직급은 정원이 더 좁다
    r = x;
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

/** 직업별 직급 표시 이름(jobs.json rank_names — 같은 사다리를 쓰는 요리사·미용사가 자기 직함을 쓴다) */
export function rankLabel(data, job, rank) {
  return job?.rank_names?.[rank] ?? rankName(data, job?.ladder, rank);
}
