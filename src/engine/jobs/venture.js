// 창업형(venture) 순이익(DESIGN 14.17): 분위점(P10·P50·P90·P99) 사이 로그 보간(로그정규 계열) + 손실 꼬리, 조건부 생존율로 폐업.
// 사업마다 고정 실력 분위(mem.z)가 있고 해마다 운이 섞인다(persistence ρ) — 매년 독립 추첨이면 잘되는 가게·안되는 가게가 없다.
// 수치: defs/pay.json ventures(손으로 정한 값) > derived.ventures(연구 자료), 꼴: balance.jobs.venture.
import { payKey } from './pay.js';

const V = (data) => data.balance.jobs.venture;

/** 분위 roll(0~1) → 순이익(만 원). 분위점 사이는 양수면 로그, 0을 지나면 선형 보간. */
export function ventureDraw({ p10, p50, p90, p99 }, roll, loss = p10 < 0 ? 0.25 : 0, tail = { top: 1.55, loss: 2, floor: 0.8 }) {
  const floor = p10 < 0 ? p10 * tail.loss : loss > 0 ? -p10 : Math.max(0, p10 * tail.floor);
  const points = [[0, floor], [0.1, p10], [0.5, p50], [0.9, p90], [0.99, p99], [1, p99 * tail.top]];
  if (loss > 0 && loss < 0.5 && loss !== 0.1) points.splice(loss < 0.1 ? 1 : 2, 0, [loss, 0]);
  const index = points.findIndex(([p]) => p >= roll);
  if (index <= 0) return floor;
  const [a, lo] = points[index - 1];
  const [b, hi] = points[index];
  const t = (roll - a) / (b - a);
  if (lo <= 0) return lo + t * (hi - lo);
  return lo * (hi / lo) ** t;
}

/** { quantiles, loss, survival, floor } | null */
export function ventureProfile(data, job) {
  const P = data['defs/pay'] ?? {};
  const key = payKey(data, job);
  const manual = P.ventures?.[key];
  const derived = P.derived?.ventures?.[key];
  if (!manual && !derived) return null;
  return {
    quantiles: manual?.quantiles ?? derived.quantiles,
    loss: manual?.loss ?? derived?.loss ?? undefined,
    survival: manual?.survival ?? derived?.survival ?? null,
    floor: manual?.floor ?? null,
  };
}

/** 조건부 생존율(1·3·5년)에서 그 해 폐업 확률 */
export function closureChance(survival, year) {
  if (!survival) return 0;
  if (year < 1) return 1 - survival[1];
  if (year < 3) return 1 - (survival[3] / survival[1]) ** 0.5;
  return 1 - (survival[5] / survival[3]) ** 0.5;
}

/** 표준정규 누적분포(Abramowitz–Stegun 7.1.26) */
export function normalCdf(z) {
  const t = 1 / (1 + 0.3275911 * Math.abs(z) / Math.SQRT2);
  const y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-(z * z) / 2);
  return z >= 0 ? (1 + y) / 2 : (1 - y) / 2;
}

/** 올해 분위: mem.z(사업 고정 실력, 처음 한 번) × ρ + 올해 운. shift = 실력 가점(z 단위) */
export function ventureRoll(data, rng, mem = {}, shift = 0) {
  const rho = V(data).persistence;
  mem.z ??= Math.round(rng.normal(0, 1) * 1000) / 1000;
  const z = rho * mem.z + Math.sqrt(1 - rho * rho) * rng.normal(0, 1) + shift;
  return Math.min(0.9999, Math.max(0.0001, normalCdf(z)));
}

/** 올해 순이익(만 원, 10 단위) | null(분위 자료 없음) */
export function ventureIncome(data, job, rng, mem = {}, shift = 0) {
  const profile = ventureProfile(data, job);
  if (!profile) return null;
  const v = ventureDraw(profile.quantiles, ventureRoll(data, rng, mem, shift), profile.loss, V(data).tail);
  return Math.round(Math.max(profile.floor ?? -Infinity, v) / 10) * 10;
}
