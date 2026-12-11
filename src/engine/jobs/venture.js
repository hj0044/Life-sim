import { incomeResearch } from './pay.js';

const asNumbers = (values) => Object.fromEntries(Object.entries(values).map(([k, v]) => [k, v.total]));

/** A shifted log distribution calibrated at the published quantiles. The negative tail represents operating losses. */
export function ventureDraw({ p10, p50, p90, p99 }, roll, loss = p10 < 0 ? 0.25 : 0) {
  const floor = p10 < 0 ? p10 * 2 : loss > 0 ? -p10 : Math.max(0, p10 * 0.8);
  const points = [[0, floor], [0.1, p10], [0.5, p50], [0.9, p90], [0.99, p99], [1, p99 * 1.55]];
  if (loss > 0 && loss < 0.5 && loss !== 0.1) points.splice(loss < 0.1 ? 1 : 2, 0, [loss, 0]);
  const index = points.findIndex(([p]) => p >= roll);
  if (index <= 0) return floor;
  const [a, lo] = points[index - 1];
  const [b, hi] = points[index];
  const t = (roll - a) / (b - a);
  if (lo <= 0) return lo + t * (hi - lo);
  return lo * (hi / lo) ** t;
}

export function ventureProfile(data, job) {
  const overrides = data['defs/pay']?.ventures?.[job.id];
  const survey = incomeResearch(data, job.id)?.venture;
  if (overrides) return { ...overrides, survival: overrides.survival ?? survey?.survival_1_3_5_years?.value };
  const values = survey?.annual_net_profit_percentiles?.value;
  return values ? { quantiles: asNumbers(values), loss: survey?.loss_fraction?.value, survival: survey?.survival_1_3_5_years?.value } : null;
}

/** Annual probability in each band from the conditional survival targets. */
export function closureChance(survival, year) {
  if (!survival) return 0;
  if (year < 1) return 1 - survival[1];
  if (year < 3) return 1 - (survival[3] / survival[1]) ** 0.5;
  return 1 - (survival[5] / survival[3]) ** 0.5;
}

export function ventureIncome(data, job, rng) {
  const profile = ventureProfile(data, job);
  if (!profile) return null;
  return Math.round(Math.max(profile.floor ?? -Infinity,
    ventureDraw(profile.quantiles, rng.next(), profile.loss)) / 10) * 10;
}
