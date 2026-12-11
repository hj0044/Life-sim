// 세전 연간 총보수. 단위 만 원. 공고·입사·인사 사이클의 공통 계산.
const researchCache = new WeakMap();

export function incomeResearch(data, id) {
  const research = data['real/income'];
  if (!research) return null;
  if (!researchCache.has(research)) researchCache.set(research, new Map(research.jobs.map((j) => [j.id, j])));
  return researchCache.get(research).get(id) ?? null;
}

export const payModel = (job, rec) => rec?.pay_model ?? (rec?.route === 'startup' ? 'venture' : job?.pay_model ?? 'ladder');
const interpolate = (points, x) => {
  const hi = points.findIndex(([step]) => step >= x);
  if (hi === 0) return points[0][1];
  if (hi < 0) return points.at(-1)[1];
  const [a, low] = points[hi - 1];
  const [b, high] = points[hi];
  return low + (high - low) * (x - a) / (b - a);
};

function researchPay(data, job, rank, years, statutory) {
  const research = incomeResearch(data, job.id)?.ladder;
  if (statutory && research?.path_details) {
    // 동일 근속에서 실제 직급에 가장 가까운 법정 진급 경로를 사용한다.
    const paths = research.path_details.value;
    const tenure = years + 1;
    const [chosen] = ['reference', 'slow', 'fast'].map((key) => {
      const path = Object.values(paths[key]);
      const point = path.reduce((best, p) =>
        Math.abs(p.elapsed_years - years) < Math.abs(best.elapsed_years - years) ? p : best);
      return { path, point };
    }).sort((a, b) => Number(b.point.rank === rank.name) - Number(a.point.rank === rank.name));
    const total = interpolate(chosen.path.map((p) => [p.elapsed_years + 1, p.compensation.total]), tenure);
    if (job.id === 'job_civil9' && years < 1 && rank.id === 'grade9') return total + (3428 - 3274.9) * (1 - years);
    if (chosen.point.rank === rank.name) return total;
    const centers = research.rank_bands;
    const target = centers.find((r) => r.rank_id === rank.id)?.annual_pay_percentiles.value.p50?.total;
    const reference = centers.find((r) => r.rank === chosen.point.rank)?.annual_pay_percentiles.value.p50?.total;
    if (target && reference && years === 0) return target;
    return target && reference ? total + (target - reference) : total;
  }
  if (job.id === 'job_public_corp' && research?.seniority_annual_pay?.value) {
    const points = Object.entries(research.seniority_annual_pay.value).map(([year, comp]) => [Number(year), comp.total]);
    const total = interpolate([...points, [15.92, 9637.9]].sort((a, b) => a[0] - b[0]), years + 1);
    return total;
  }
  return null;
}

export function compensationBand(data, job, employer, rank, years = 0) {
  const defs = data['defs/pay'];
  const id = defs?.aliases?.[job.id] ?? job.id;
  const tier = employer?.tier;
  const type = typeof employer === 'string' ? employer : employer?.type ?? job.employer_types[0];
  const mult = employer?.pay_mult ?? data['defs/employers'].types[type]?.pay_mult ?? 1;
  const bands = defs?.bands?.[id];
  const tenure = defs?.tenure?.[id];
  const statutory = defs?.statutory?.includes(id);
  const band = bands?.[tier]?.[rank.id] ?? bands?.default?.[rank.id];
  const curve = tenure?.[tier] ?? tenure?.default;
  const useCurve = curve && (id !== 'job_nurse' || ['staff_nurse', 'charge_nurse'].includes(rank.id))
    && (id !== 'job_lawyer' || rank.id !== 'partner');
  const curvePay = useCurve ? interpolate(curve, years + 1) : null;
  const researched = researchPay(data, job, rank, years, statutory);
  const typeMultiplier = statutory ? 1 : mult;
  if (band || curvePay !== null || researched !== null) {
    const mid = curvePay ?? researched ?? band[2] ?? (band[0] + band[1]) / 2;
    const low = statutory ? mid * 0.96 : band && curvePay === null ? band[0] : mid * 0.85;
    const high = statutory ? mid * 1.04 : band && curvePay === null ? band[1] : mid * 1.18;
    return { low: low * typeMultiplier, mid: mid * typeMultiplier, high: high * typeMultiplier, calibrated: true };
  }
  const [low, high] = rank.pay_band;
  const share = Math.min(1, Math.max(0, years / data.balance.jobs.band_years));
  return { low: low * mult, mid: (low + (high - low) * share) * mult, high: high * mult, calibrated: false };
}

export function bandAmount(band, position = 0) {
  const scale = Math.max(-2, Math.min(2, position));
  const spread = scale < 0 ? band.mid - band.low : band.high - band.mid;
  return Math.round((band.mid + scale * spread) / 10) * 10;
}
