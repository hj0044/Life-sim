// 세전 연간 총보수(원천징수 전, 상여 포함). 단위 만 원. 공고·입사·인사 사이클의 공통 계산(DESIGN 14.17).
// 데이터: defs/pay.json — 손으로 정한 표(bands·tenure·ventures·extras·rank_drift)와 연구 자료에서 도출한 값(derived: scripts/derive-pay.mjs).
// 엔진은 data/real/*을 읽지 않는다.
//   사다리형(ladder) = 직급 밴드(또는 근속 곡선, 고용처 등급별 — 표가 없는 등급은 tiers 기준 등급 × 배수) × 고용처 개별 배수 × 개인 위치(평가)
//   법정형(statutory 목록) = 기준 경로 총보수(근속) + 직급 차 + 성과상여금(직전 평가) + 초과근무 수당(extras)
//   시간형(hourly)·창업형(venture)은 part-time.js·venture.js
const PAY = (data) => data['defs/pay'] ?? {};

/** 소득 구조: 기록(창업 경로면 venture) > 직업 정의 > ladder */
export const payModel = (job, rec) => rec?.pay_model ?? (rec?.route === 'startup' ? 'venture' : job?.pay_model ?? 'ladder');

/** 같은 밴드를 쓰는 직업(영업직 → 사무직 밴드) */
export const payKey = (data, job) => PAY(data).aliases?.[job?.id] ?? job?.id;

/** [[x, y], …] 선형 보간(양끝은 고정) */
export function interpolate(points, x) {
  const hi = points.findIndex(([step]) => step >= x);
  if (hi === 0) return points[0][1];
  if (hi < 0) return points.at(-1)[1];
  const [a, low] = points[hi - 1];
  const [b, high] = points[hi];
  return low + (high - low) * (x - a) / (b - a);
}
const stepAt = (points, x) => points.filter(([step]) => step <= x).at(-1)?.[1] ?? points[0]?.[1];

/** 법정 급여(만 원). grade: 직전 인사평가(S~D, 없으면 첫해 — 성과상여금 없음) */
export function statutoryPay(data, key, rankId, years = 0, grade = null) {
  const P = PAY(data);
  const S = P.derived?.statutory?.[key];
  if (!S) return null;
  const tenure = years + 1;
  const pathRank = stepAt(S.path_rank, tenure);
  // 기준 경로보다 높은 직급(7·5급 직접 임용, 빠른 승진)은 직급 차를 처음엔 일부만(호봉이 낮다) — above_path { start, years }
  const gap = (S.rank_entry[rankId] ?? 0) - (S.rank_entry[pathRank] ?? 0);
  const A = P.above_path;
  const offset = gap > 0 && A ? gap * (A.start + (1 - A.start) * Math.min(1, years / A.years)) : gap;
  const bonusTable = S.perf_bonus?.[rankId] ?? S.perf_bonus?.[pathRank];
  const g = grade && bonusTable ? (bonusTable[grade] ?? bonusTable[P.grade_map?.[grade]] ?? 0) : 0;
  return interpolate(S.path, tenure) + offset + g + (P.extras?.[key] ?? 0);
}

/**
 * 등급 표 고르기: 그 등급 표 → (없으면) tiers[등급].base 등급 표 × mult(중견 = 일반 대기업 × 0.75) → default.
 * table = { [tier]: 값 }, pick(값) → 쓸 값|null. → { value, mult } | null
 */
function byTier(P, table, tier, pick) {
  let mult = 1;
  for (let t = tier, guard = 0; t && guard < 4; guard++) {
    const v = table?.[t] != null ? pick(table[t]) : null;
    if (v != null) return { value: v, mult };
    const rule = P.tiers?.[t];
    if (!rule) break;
    mult *= rule.mult;
    t = rule.base;
  }
  const v = table?.default != null ? pick(table.default) : null;
  return v != null ? { value: v, mult } : null;
}

/** 근속 곡선(손으로 정한 tenure — ranks로 적용 직급 제한) */
function tenureCurve(P, key, tier, rankId) {
  const t = P.tenure?.[key];
  if (!t || (t.ranks && !t.ranks.includes(rankId))) return null;
  return byTier(P, t.curves, tier, (c) => c);
}

/**
 * 직급·연차의 보수 범위 { low(P10), mid(P50), high(P90), calibrated, statutory }. 고용처 배수 반영.
 * employer: 고용처 정의(tier·pay_mult) 또는 고용처 유형 id
 */
export function compensationBand(data, job, employer, rank, years = 0, grade = null) {
  const P = PAY(data);
  const key = payKey(data, job);
  if ((P.statutory ?? []).includes(key)) {
    const mid = statutoryPay(data, key, rank.id, years, grade);
    if (mid != null) return { low: mid, mid, high: mid, calibrated: true, statutory: true };
  }
  const tier = typeof employer === 'object' ? employer?.tier : null;
  const type = typeof employer === 'string' ? employer : employer?.type ?? job.employer_types?.[0];
  const mult = (typeof employer === 'object' ? employer?.pay_mult : null) ?? data['defs/employers'].types[type]?.pay_mult ?? 1;
  const bands = P.bands?.[key];
  const band = byTier(P, bands, tier, (t) => t[rank.id] ?? null);
  const curve = tenureCurve(P, key, tier, rank.id);
  const [lo, hi] = P.curve_band ?? [0.85, 1.18];
  let out = null;
  let tierMult = 1;
  if (curve) {
    const mid = interpolate(curve.value, years + 1);
    out = { low: mid * lo, mid, high: mid * hi };
    tierMult = curve.mult;
  } else if (band) {
    const b = band.value;
    out = { low: b[0], mid: b[2] ?? (b[0] + b[1]) / 2, high: b[1] };
    tierMult = band.mult;
  } else if (P.derived?.seniority?.[key] && !bands) {
    const mid = interpolate(P.derived.seniority[key], years + 1);
    out = { low: mid * lo, mid, high: mid * hi };
  }
  const m = mult * tierMult;
  if (out) return { low: out.low * m, mid: out.mid * m, high: out.high * m, calibrated: true };
  // 표가 없는 사다리(자영업 사다리 등): 사다리 pay_band 안 연차 위치
  const [low, high] = rank.pay_band;
  const share = Math.min(1, Math.max(0, years / data.balance.jobs.band_years));
  return { low: low * mult, mid: (low + (high - low) * share) * mult, high: high * mult, calibrated: false };
}

/** 밴드 안 위치(position: −1 = P10, 0 = P50, +1 = P90, ±2까지) → 만 원(10 단위) */
export function bandAmount(band, position = 0) {
  const scale = Math.max(-2, Math.min(2, position));
  const spread = scale < 0 ? band.mid - band.low : band.high - band.mid;
  return Math.round((band.mid + scale * spread) / 10) * 10;
}

/** 같은 직급 안에서 연차가 쌓이며 오르는 폭(rank_drift: 밴드 안 −d → +d) */
export function rankDrift(data, job, years) {
  const d = PAY(data).rank_drift?.[payKey(data, job)] ?? 0;
  return d ? Math.min(1, Math.max(0, years / data.balance.jobs.band_years)) * 2 * d - d : 0;
}
