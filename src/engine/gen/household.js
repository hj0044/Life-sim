// 가정환경·형편 생성(DESIGN 11.4·11.5). 분포·금액·확률은 전부 data/defs/regions.json, data/defs/family.json household,
// data/balance.json family에 있다. 금액 단위: 데이터는 만 원, state는 원(2027년 기준 고정).
//
// 순서: 출생지(city) → 가족 형태(type) → 계층(class) → 소득분위·구간·월 소득 → 자산 성향 백분위(소득과 가우스 코퓰라 상관)
//       → 주거·점유 형태 → 맞벌이. 순자산·부채는 여기서 뽑지 않는다: 부모 직업까지 정한 뒤 대차대조표 구성요소(gen/balance-sheet.js)를 합산한다(세션 6.1).
// 부모(직업·학력·재능·성격)는 gen/family.js, 부모 성격이 필요한 가정 요소(양육·분위기)는 homeFactors.
// env = 커스텀 생성에서 직접 고른 값(있으면 그대로 쓰고, 나머지만 뽑는다).
import { clamp, interp } from '../core/curves.js';
import { traitMod } from './people.js';

export const MANWON = 10000;
const HD = (data) => data['defs/family'].household;

// ── 정규분포 도구(코퓰라·소득 z) ──
/** 표준정규 누적분포 Φ(z) */
export function normCdf(z) {
  const t = 1 / (1 + 0.2316419 * Math.abs(z));
  const d = 0.3989423 * Math.exp((-z * z) / 2);
  const p = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274))));
  return z > 0 ? 1 - p : p;
}
/** Φ⁻¹(p) (Acklam 근사) */
export function normInv(p) {
  const q = clamp(p, 1e-9, 1 - 1e-9);
  const a = [-39.69683028665376, 220.9460984245205, -275.9285104469687, 138.357751867269, -30.66479806614716, 2.506628277459239];
  const b = [-54.47609879822406, 161.5858368580409, -155.6989798598866, 66.80131188771972, -13.28068155288572];
  const c = [-0.007784894002430293, -0.3223964580411365, -2.400758277161838, -2.549732539343734, 4.374664141464968, 2.938163982698783];
  const d = [0.007784695709041462, 0.3224671290700398, 2.445134137142996, 3.754408661907416];
  const lo = 0.02425;
  if (q < lo) {
    const r = Math.sqrt(-2 * Math.log(q));
    return (((((c[0] * r + c[1]) * r + c[2]) * r + c[3]) * r + c[4]) * r + c[5]) / ((((d[0] * r + d[1]) * r + d[2]) * r + d[3]) * r + 1);
  }
  if (q > 1 - lo) {
    const r = Math.sqrt(-2 * Math.log(1 - q));
    return -(((((c[0] * r + c[1]) * r + c[2]) * r + c[3]) * r + c[4]) * r + c[5]) / ((((d[0] * r + d[1]) * r + d[2]) * r + d[3]) * r + 1);
  }
  const r = q - 0.5;
  const s = r * r;
  return ((((((a[0] * s + a[1]) * s + a[2]) * s + a[3]) * s + a[4]) * s + a[5]) * r) / (((((b[0] * s + b[1]) * s + b[2]) * s + b[3]) * s + b[4]) * s + 1);
}

/** 잘린 파레토의 q분위 값(q 0~1): 위로 갈수록 급격히 커진다 */
export function paretoAt({ min, alpha, max }, q) {
  const tail = 1 - Math.pow(min / max, alpha);
  return min / Math.pow(1 - clamp(q, 0, 1) * tail, 1 / alpha);
}
/** paretoAt의 역(값 → q) */
function paretoQ({ min, alpha, max }, x) {
  const tail = 1 - Math.pow(min / max, alpha);
  return clamp((1 - Math.pow(min / clamp(x, min, max), alpha)) / tail, 0, 1);
}

// ── 조회 ──
export const citiesOf = (data) => data['defs/regions'].cities;
export const cityById = (data, id) => citiesOf(data).find((c) => c.id === id) ?? null;
const byId = (list, id) => list.find((x) => x.id === id) ?? null;

/** 분위 구간 [d1, d2] 규칙 목록에서 decile에 맞는 첫 항목 */
const decileRule = (rules, d) => rules.find((r) => d >= r.decile[0] && d <= r.decile[1]) ?? rules[rules.length - 1];

/** 백분위(0~1) → 소득 구간 id */
export function tierOfPct(data, pct) {
  const t = HD(data).income.tiers;
  const p1 = byId(t, 'top1').p;
  const p01 = byId(t, 'top01').p;
  if (pct < 0.9) return 'normal';
  if (pct >= 1 - 0.1 * p01) return 'top01';
  if (pct >= 1 - 0.1 * p1) return 'top1';
  return 'top10';
}

/** 구간 안의 위치 → 백분위 */
function tierPct(data, tier, u) {
  const t = HD(data).income.tiers;
  const p1 = 0.1 * byId(t, 'top1').p;
  const p01 = 0.1 * byId(t, 'top01').p;
  if (tier === 'top01') return 1 - p01 + u * p01 * 0.999;
  if (tier === 'top1') return 1 - p1 + u * (p1 - p01);
  return 0.9 + u * (0.1 - p1);
}

/** 백분위 → 금액(만 원). table = income 또는 assets 설정(deciles + tiers) */
function amountAt(data, table, key, pct) {
  const d = Math.floor(pct * 10) + 1;
  if (d <= 9) {
    const [lo, hi] = table.deciles[d - 1][key];
    return lo + (hi - lo) * (pct * 10 - (d - 1));
  }
  const tier = tierOfPct(data, pct);
  const spec = byId(table.tiers, tier).pareto;
  const t = HD(data).income.tiers;
  const p1 = 0.1 * byId(t, 'top1').p;
  const p01 = 0.1 * byId(t, 'top01').p;
  const [lo, hi] = tier === 'top01' ? [1 - p01, 1] : tier === 'top1' ? [1 - p1, 1 - p01] : [0.9, 1 - p1];
  return paretoAt(spec, (pct - lo) / (hi - lo));
}

/** 금액(만 원) → 백분위(amountAt의 역, 가정 변화 후 재계산) */
function pctOf(data, table, key, x) {
  const ds = table.deciles;
  if (x < ds[0][key][0]) return 0;
  for (let i = 0; i < ds.length; i++) {
    const [lo, hi] = ds[i][key];
    if (x < hi) return (i + (x - lo) / (hi - lo)) / 10;
  }
  const t = HD(data).income.tiers;
  const p1 = 0.1 * byId(t, 'top1').p;
  const p01 = 0.1 * byId(t, 'top01').p;
  const spec = (id) => byId(table.tiers, id).pareto;
  if (x >= spec('top01').min) return 1 - p01 + paretoQ(spec('top01'), x) * p01 * 0.999;
  if (x >= spec('top1').min) return 1 - p1 + paretoQ(spec('top1'), x) * (p1 - p01);
  return 0.9 + paretoQ(spec('top10'), x) * (0.1 - p1);
}

// ── 계층 확률: 전국 평균 rate가 되도록 지역 배수를 인구 가중 평균으로 나눈다 ──
const classNorm = new WeakMap();
function classProb(data, cls, region) {
  if (!cls.rate) return 0;
  let cache = classNorm.get(cls);
  if (cache == null) {
    const cities = citiesOf(data);
    const tot = cities.reduce((s, c) => s + c.pop, 0);
    cache = cities.reduce((s, c) => s + c.pop * (cls.region_mult?.[c.region] ?? 1), 0) / tot;
    classNorm.set(cls, cache);
  }
  return (cls.rate * (cls.region_mult?.[region] ?? 1)) / cache;
}

/**
 * wealth(1~5) 요약값. prev(지난 결산의 wealth)를 주면 경계 근처 흔들림을 막는다:
 * 경계를 hysteresis만큼 넘어서야 단계가 바뀐다(연간 결산의 재계산 — 생성 때는 prev 없음)
 */
export function wealthOf(data, { income_pct, asset_pct, income_tier, class: cls }, prev = null) {
  if (income_tier === 'top01' || cls === 'chaebol') return 5;
  const ws = HD(data).wealth_summary;
  const score = income_pct * ws.income_weight + asset_pct * (1 - ws.income_weight);
  const level = 1 + ws.cuts.filter((c) => score >= c).length;
  if (prev == null || level === prev || !ws.hysteresis) return level;
  const m = ws.hysteresis;
  return 1 + ws.cuts.filter((c, i) => (i + 1 < prev ? score >= c - m : score >= c + m)).length;
}

/** wealth용 소득 백분위: 가구주 나이로 보정(은퇴 뒤 연금 소득만으로 계층이 떨어지지 않게 — 자산 백분위의 연령 보정과 같은 생각) */
export function wealthIncomePct(data, monthlyWon, headAge) {
  const curve = HD(data).wealth_summary.income_age;
  return curve ? incomeFromMonthly(data, monthlyWon / interp(curve, headAge)).income_pct : incomeFromMonthly(data, monthlyWon).income_pct;
}

/** 부모 지원 가능액(원) */
export function supportOf(data, { net_assets, monthly_income }) {
  const out = {};
  for (const [k, s] of Object.entries(HD(data).support)) {
    if (k.startsWith('_')) continue;
    const v = Math.max(0, net_assets / MANWON) * s.asset_share + (monthly_income / MANWON) * s.income_months;
    out[k] = Math.round(Math.min(s.max, v)) * MANWON;
  }
  return out;
}

const tenureOf = (ctx, type) => ctx.rng.weighted(Object.entries(type.tenure).map(([id, weight]) => ({ id, weight }))).id;

/** 주거 형태 가중치 */
export function housingWeights(data, assetPct, region) {
  return HD(data).housing.types.map((t) => ({ id: t.id, weight: t.base * interp(t.asset, assetPct) * (t.region?.[region] ?? 1) }));
}

/**
 * 출생지·형편·주거(부모 생성 전 단계). env: 직접 고른 값.
 * 반환은 순수 데이터(state.family에 그대로 펼친다)
 */
export function generateHousehold(ctx, env = {}, opts = {}) {
  const data = ctx.data;
  const F = data['defs/family'];
  const H = HD(data);
  const rng = ctx.rng;

  const availableCities = env.province ? citiesOf(data).filter((city) => city.province === env.province) : citiesOf(data);
  const city = env.city ? cityById(data, env.city) : rng.weighted(availableCities, (c) => c.pop);
  if (!city) throw new Error(`없는 city '${env.city}'`);
  const typeDef = env.type ? byId(F.types, env.type) : rng.weighted(F.types);
  if (!typeDef) throw new Error(`없는 가족 형태 '${env.type}'`);

  // 계층
  let cls = env.family_class ?? null;
  if (!cls) {
    cls = 'normal';
    for (const c of H.classes) if (c.rate && rng.chance(classProb(data, c, city.region))) cls = c.id;
  }
  const clsDef = byId(H.classes, cls);
  if (!clsDef) throw new Error(`없는 계층 '${cls}'`);

  // 소득분위·구간
  let tier = env.income_tier ?? (clsDef.tier ?? null);
  let decile = env.income_decile ?? (tier && tier !== 'normal' ? 10 : null);
  if (decile == null) {
    const minD = clsDef.min_decile ?? 1;
    decile = rng.weighted(
      city.income_weights.map((w, i) => ({ d: i + 1, weight: i + 1 >= minD ? w * (typeDef.income_mult ? interp(typeDef.income_mult, i + 1) : 1) : 0 })),
    ).d;
  }
  if (decile < 10) tier = 'normal';
  else if (!tier || tier === 'normal') {
    const t = H.income.tiers;
    tier = 'top10';
    if (rng.chance(byId(t, 'top1').p)) tier = rng.chance(byId(t, 'top01').p / byId(t, 'top1').p) ? 'top01' : 'top1';
  }
  const income_pct = decile < 10 ? (decile - 1 + rng.float()) / 10 : tierPct(data, tier, rng.float());
  const monthly_income = Math.round(amountAt(data, H.income, 'monthly', income_pct)) * MANWON;

  // 자산: 직접 고른 수준 > 계층 > 소득과 상관
  let asset_pct;
  const level = env.assets ? byId(H.assets.levels, env.assets) : null;
  if (env.assets && !level) throw new Error(`없는 자산 수준 '${env.assets}'`);
  if (typeof env.net_assets === 'number') asset_pct = clamp(pctOf(data, H.assets, 'net', env.net_assets / interp(H.balance_sheet.age_coef, data.balance.family.parent_age_at_birth.M.mean)), 0.001, 0.9995); // 직접 지정한 순자산에 맞는 성향
  else if (level) asset_pct = rng.float(level.pct[0], level.pct[1]);
  else if (clsDef.asset_pct) asset_pct = rng.float(clsDef.asset_pct[0], clsDef.asset_pct[1]);
  else {
    const rho = H.assets.corr;
    asset_pct = normCdf(rho * normInv(income_pct) + Math.sqrt(1 - rho * rho) * rng.normal(0, 1));
  }
  if (cls === 'chaebol') asset_pct = Math.max(asset_pct, 0.9995);

  // 주거: 자산 성향 + 가구주 나이 보정(전 연령 리포트용, 게임 시작 부모는 0)
  const shift = opts.head_age != null ? interp(HD(data).balance_sheet.luck_age_shift, opts.head_age) : 0;
  const housingPct = shift ? normCdf(normInv(asset_pct) + shift) : asset_pct;
  const housing = env.housing ?? rng.weighted(housingWeights(data, housingPct, city.region)).id;
  const hType = byId(H.housing.types, housing);
  if (!hType) throw new Error(`없는 주거 '${housing}'`);
  const tenure = tenureOf(ctx, hType);

  const couple = typeDef.id === '양부모';
  const dual_income = couple ? env.dual_income ?? rng.chance(interp(H.dual_income.p, decile)) : false;

  const out = {
    city: city.id,
    province: city.province,
    region: city.region,
    type: typeDef.id,
    class: cls,
    network: clsDef.network ?? 0,
    income_decile: decile,
    income_tier: tier,
    income_pct: Math.round(income_pct * 10000) / 10000,
    monthly_income,
    asset_pct: Math.round(asset_pct * 10000) / 10000,
    net_assets: 0, // 구성요소 합산 전(economy가 대차대조표를 만든 뒤 family.setFinances로 채운다)
    debt: 0,
    housing,
    tenure,
    dual_income,
  };
  out.wealth = wealthOf(data, out);
  out.support = supportOf(data, out);
  return out;
}

/** 부모 평균 성격 → 양육 방식·가정 분위기, 맞벌이 → 돌봄, 그 밖의 가정 요소 */
export function homeFactors(ctx, hh, parentBig5, env = {}) {
  const H = HD(ctx.data);
  const rng = ctx.rng;
  const pickTraits = (list) =>
    rng.weighted(list.map((x) => ({ id: x.id, weight: x.weight * traitMod(parentBig5, x.traits) * (x.decile ? interp(x.decile, hh.income_decile) : 1) }))).id;
  const parenting = env.parenting ?? pickTraits(H.parenting);
  const mood = env.mood ?? pickTraits(H.mood);
  const careKey = hh.type === '양부모' ? (hh.dual_income ? 'dual' : 'single') : 'alone';
  const care = env.care ?? (hh.type === '조손' ? 'grandparents' : rng.weighted(H.care.map((c) => ({ id: c.id, weight: c.weight[careKey] }))).id);
  const G = H.grandparents;
  const grandparents_live_with = env.grandparents_live_with ?? (hh.type === '조손' ? true : rng.chance(care === 'grandparents' ? G.p_care : G.p));
  const constitution = env.constitution ?? rng.weighted(H.constitution).id;
  const pet = env.pet !== undefined ? env.pet : rng.weighted(H.pets.list.map((p) => ({ id: p.id, weight: p.weight * (p.id ? H.pets.housing_mult[hh.housing] ?? 1 : 1) }))).id;
  return { parenting, mood, care, grandparents_live_with, constitution, pet };
}

/** 형제 수·손위/손아래·나이 차이. 반환 [{ older, gap }] (gap = 주인공과의 나이 차, 년) */
export function rollSiblings(ctx, env) {
  const S = HD(ctx.data).siblings;
  const rng = ctx.rng;
  let older;
  let younger;
  if (env?.siblings) ({ older = 0, younger = 0 } = env.siblings);
  else {
    const n = rng.weighted(S.count).n;
    older = 0;
    for (let i = 0; i < n; i++) if (rng.chance(S.older_p)) older++;
    younger = n - older;
  }
  const out = [];
  const gap = () => Math.round(clamp(rng.normal(S.gap.mean, S.gap.sd), S.gap.min, S.gap.max));
  for (let i = 0, g = 0; i < older; i++) out.push({ older: true, gap: (g += gap()) });
  for (let i = 0, g = 0; i < younger; i++) out.push({ older: false, gap: (g += gap()) });
  return out;
}

// ── 가정 변화 후 재계산·기본값 ──
/** 월 소득(원) → 분위·구간·백분위 */
export function incomeFromMonthly(data, monthly) {
  const pct = pctOf(data, HD(data).income, 'monthly', monthly / MANWON);
  return { income_pct: Math.round(pct * 10000) / 10000, income_decile: Math.min(10, Math.floor(pct * 10) + 1), income_tier: tierOfPct(data, pct) };
}
/** 순자산(만 원) → 전 연령 기준표 백분위(반올림 없음) */
export function assetPctOfRaw(data, netManwon) {
  return pctOf(data, HD(data).assets, 'net', netManwon);
}
/** 순자산(원) → 자산 백분위 */
export function assetPctOf(data, net) {
  return Math.round(pctOf(data, HD(data).assets, 'net', net / MANWON) * 10000) / 10000;
}

/**
 * 새 필드가 없는 가족 기록(옛 세이브·NPC 데이터)의 기본값. 랜덤 없음(같은 입력 → 같은 값).
 * 기존 wealth·region·type에서 household.defaults 표로 유도한다.
 */
export function householdDefaults(data, { wealth = 3, region, type = '양부모' } = {}) {
  const D = HD(data).defaults;
  const decile = D.income_decile_by_wealth[String(wealth)] ?? 5;
  const cities = citiesOf(data).filter((c) => !region || c.region === region);
  const city = (cities.length ? cities : citiesOf(data)).reduce((a, b) => (b.pop > a.pop ? b : a));
  const income_pct = (decile - 0.5) / 10;
  const asset_pct = income_pct;
  const monthly_income = Math.round(amountAt(data, HD(data).income, 'monthly', income_pct)) * MANWON;
  const net_assets = Math.round(amountAt(data, HD(data).assets, 'net', asset_pct)) * MANWON;
  const out = {
    city: city.id,
    province: city.province,
    region: region ?? city.region,
    type,
    class: 'normal',
    network: 0,
    income_decile: decile,
    income_tier: tierOfPct(data, income_pct),
    income_pct,
    monthly_income,
    asset_pct,
    net_assets,
    debt: 0,
    housing: D.housing_by_wealth[String(wealth)] ?? 'villa',
    tenure: null,
    dual_income: false,
    parenting: D.parenting,
    mood: D.mood,
    care: D.care,
    grandparents_live_with: false,
    constitution: D.constitution,
    pet: null,
    siblings: { older: 0, younger: 0 },
  };
  out.tenure = Object.keys(byId(HD(data).housing.types, out.housing)?.tenure ?? { own: 1 })[0];
  out.support = supportOf(data, out);
  return out;
}
