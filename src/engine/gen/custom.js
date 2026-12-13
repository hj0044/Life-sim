// 캐릭터 커스텀 생성 규칙(DESIGN 11.5). 순수 함수(data만 받는다) — 게임 시작 전 화면(UI)과 엔진(family.initState) 모두 이걸 쓴다.
//
// setup = {
//   mode: 'points' | 'free',
//   sex?, talents?: { [statId]: 값 }, personality?: { big5: { [id]: 0~100 } }, adult_height?,
//   env?: { city, income_decile, income_tier, assets, housing, type, siblings: { older, younger }, parenting, mood, care,
//           dual_income, grandparents_live_with, constitution, pet, family_class, net_assets(만 원, 자유 모드 전용) }
// }
// 고르지 않은 항목은 랜덤(무료). 포인트는 재능(talent_points)·환경(env.points) 두 가지, 서로 전환 불가.
// 자유 모드는 제한 없음(세이브 family.setup.mode = 'free'로 표시). free_only 항목은 자유 모드에서만.
import { createRng, initRngState } from '../core/rng.js';
import { rollSex } from './protagonist.js';
import { generateName, protagonistBirthYear } from './names.js';

export function creationIdentity(data, { seed, sex, salt = 0 }) {
  const ctx = { data, rng: createRng(initRngState(`create-sex:${seed}`)) };
  const resolvedSex = sex ?? rollSex(ctx);
  ctx.rng = createRng(initRngState(`create-name:${seed}:${salt}`));
  const name = generateName(ctx, resolvedSex, protagonistBirthYear(ctx), { surname: '' });
  return { sex: resolvedSex, name };
}

const C = (data) => data.balance.custom;
const HD = (data) => data['defs/family'].household;

export const ENV_KEYS = [
  'city', 'province', 'income_decile', 'income_tier', 'assets', 'housing', 'type', 'siblings', 'parenting', 'mood', 'care',
  'dual_income', 'grandparents_live_with', 'constitution', 'pet', 'family_class', 'net_assets',
];

/** 분위 → 알기 쉬운 이름: 1 = 하위 10%, 6 = 상위 50%, 10 = 상위 10% */
export function decileLabel(d) {
  return d <= 5 ? `하위 ${d * 10}%` : `상위 ${(11 - d) * 10}%`;
}

/** 금액(만 원) → '약 4억 5천만 원' 같은 대략값 */
export function roughWon(manwon) {
  const neg = manwon < 0;
  let v = Math.abs(manwon);
  let s;
  if (v >= 10000) {
    const eok = v / 10000;
    if (eok >= 10000) s = `${Math.round(eok / 1000) / 10}조`;
    else if (eok >= 100) s = `${Math.round(eok).toLocaleString('ko-KR')}억`;
    else if (eok >= 10) s = `${Math.round(eok)}억`;
    else {
      const e = Math.floor(eok);
      const rest = Math.round((v - e * 10000) / 1000);
      s = rest === 10 ? `${e + 1}억` : rest ? `${e}억 ${rest}천만` : `${e}억`;
    }
  } else if (v >= 1000) s = `${(Math.round(v / 100) * 100).toLocaleString('ko-KR')}만`; // 3,200만
  else if (Math.round(v) === 0) return '0원'; // '0만 원' 대신(대출 없음 등)
  else s = `${Math.round(v)}만`;
  return `${neg ? '-' : ''}${s} 원`;
}

/** 재능 하나의 비용(base에서 v까지) */
export function talentPointCost(data, v) {
  const T = C(data).talent;
  if (v <= T.base) return -(T.base - v) * T.refund;
  let cost = 0;
  for (let x = T.base + 1; x <= v; x++) cost += (T.brackets.find((b) => x <= b.upto) ?? T.brackets[T.brackets.length - 1]).cost;
  return cost;
}

export function talentCost(data, talents = {}) {
  return Object.values(talents).reduce((s, v) => s + (v == null ? 0 : talentPointCost(data, v)), 0);
}

/** 환경 항목별 비용 { key: cost } */
export function envCosts(data, env = {}) {
  const E = C(data).env;
  const out = {};
  for (const [k, v] of Object.entries(env)) {
    if (v === undefined) continue;
    let c = 0;
    if (k === 'income_decile') c = E.income_decile[v - 1] ?? 0;
    else if (k === 'income_tier') c = E.income_tier[v] ?? 0;
    else if (k === 'city') {
      const city = data['defs/regions'].cities.find((x) => x.id === v);
      c = city ? (E.city_school[city.school - 1] ?? 0) + (E.city_housing[city.housing - 1] ?? 0) : 0;
    } else if (E[k] && typeof E[k] === 'object' && !Array.isArray(E[k]) && v != null) c = E[k][v] ?? 0;
    out[k] = c;
  }
  return out;
}

/** 환경 포인트 사용량(환불 합은 max_refund까지) */
export function envCost(data, env = {}) {
  const costs = Object.values(envCosts(data, env));
  const plus = costs.filter((c) => c > 0).reduce((s, c) => s + c, 0);
  const refund = Math.min(C(data).env.max_refund, -costs.filter((c) => c < 0).reduce((s, c) => s + c, 0));
  return plus - refund;
}

/** 자유 모드 전용 값인가 */
export function isFreeOnly(data, key, value) {
  const H = HD(data);
  if (key === 'income_tier') return !!H.income.tiers.find((t) => t.id === value)?.free_only;
  if (key === 'family_class') return !!H.classes.find((c) => c.id === value)?.free_only;
  if (key === 'net_assets') return true; // 순자산 직접 지정은 자유 모드 전용(세션 6.1)
  return false;
}

/** 성별별 키 범위 [min, max] */
export function heightRange(data, sex, mode) {
  if (mode === 'free') return C(data).free_height;
  const h = data.balance.gen.adult_height[sex ?? 'M'];
  const r = C(data).height_sd_range;
  return [Math.ceil((h.mean - r * h.sd) * 2) / 2, Math.floor((h.mean + r * h.sd) * 2) / 2]; // 0.5cm 단위(슬라이더 눈금)
}

/** 값이 데이터에 있는 id인지 */
function envValueError(data, k, v) {
  const F = data['defs/family'];
  const H = F.household;
  const has = (list, id) => list.some((x) => x.id === id);
  switch (k) {
    case 'province': return has(data['defs/regions'].provinces, v) ? null : `없는 시·도 ${v}`;
    case 'city': return data['defs/regions'].cities.some((c) => c.id === v) ? null : `없는 지역 ${v}`;
    case 'income_decile': return Number.isInteger(v) && v >= 1 && v <= 10 ? null : '소득분위는 1~10';
    case 'income_tier': return has(H.income.tiers, v) ? null : `없는 소득 구간 ${v}`;
    case 'assets': return has(H.assets.levels, v) ? null : `없는 자산 수준 ${v}`;
    case 'housing': return has(H.housing.types, v) ? null : `없는 주거 ${v}`;
    case 'type': return has(F.types, v) ? null : `없는 가족 형태 ${v}`;
    case 'parenting': return has(H.parenting, v) ? null : `없는 양육 방식 ${v}`;
    case 'mood': return has(H.mood, v) ? null : `없는 분위기 ${v}`;
    case 'care': return has(H.care, v) ? null : `없는 돌봄 ${v}`;
    case 'constitution': return has(H.constitution, v) ? null : `없는 체질 ${v}`;
    case 'pet': return v === null || H.pets.list.some((p) => p.id === v) ? null : `없는 반려동물 ${v}`;
    case 'family_class': return has(H.classes, v) ? null : `없는 계층 ${v}`;
    case 'net_assets': return typeof v === 'number' && Number.isFinite(v) && v >= C(data).free_net_assets[0] && v <= C(data).free_net_assets.at(-1) ? null : '순자산은 정해진 범위 안(만 원)';
    case 'dual_income':
    case 'grandparents_live_with': return typeof v === 'boolean' ? null : `${k}는 true/false`;
    case 'siblings': {
      const max = Math.max(...H.siblings.count.map((c) => c.n));
      const { older = 0, younger = 0 } = v ?? {};
      return Number.isInteger(older) && Number.isInteger(younger) && older >= 0 && younger >= 0 && older + younger <= max ? null : `형제는 합 ${max}명까지`;
    }
    default: return `알 수 없는 항목 ${k}`;
  }
}

/** 서로 안 맞는 조합(어느 모드든) */
function comboErrors(data, env) {
  const errs = [];
  if (env.province && env.city && !data['defs/regions'].cities.some((city) => city.id === env.city && city.province === env.province)) {
    errs.push('시·군·구가 선택한 시·도에 속하지 않아요');
  }
  if (env.income_tier && env.income_tier !== 'normal' && env.income_decile != null && env.income_decile !== 10) errs.push('상위 구간은 소득 상위 10%(10분위)에서만');
  if (env.income_tier === 'normal' && env.income_decile === 10) errs.push('10분위는 상위 10%·1%·0.1% 중 하나');
  if (env.dual_income && env.type && env.type !== '양부모') errs.push('맞벌이는 양부모일 때만');
  if (env.family_class === 'chaebol' && env.income_tier && env.income_tier !== 'top01') errs.push('재벌급은 소득 상위 0.1%');
  return errs;
}

/**
 * 설정 검사. 반환 { ok, errors, free, talent: { used, budget }, env: { used, budget } }
 * 포인트 모드: 예산 초과·범위 밖·자유 모드 전용 값이면 오류. 자유 모드: id·범위만.
 */
export function checkSetup(data, setup = {}) {
  const free = setup.mode === 'free';
  const errors = [];
  const T = free ? { ...C(data).talent, ...C(data).free_talent } : C(data).talent;
  const statIds = new Set(data['defs/stats'].stats.map((d) => d.id));
  for (const [id, v] of Object.entries(setup.talents ?? {})) {
    if (!statIds.has(id)) errors.push(`없는 재능 ${id}`);
    else if (v != null && (!Number.isInteger(v) || v < T.min || v > T.max)) errors.push(`재능 ${id}는 ${T.min}~${T.max}`);
  }
  for (const [id, v] of Object.entries(setup.personality?.big5 ?? {})) {
    if (v != null && (typeof v !== 'number' || v < 0 || v > 100)) errors.push(`성격 ${id}는 0~100`);
  }
  if (setup.adult_height != null) {
    const [lo, hi] = heightRange(data, setup.sex, setup.mode);
    if (setup.adult_height < lo || setup.adult_height > hi) errors.push(`키는 ${lo}~${hi}cm`);
  }
  const env = setup.env ?? {};
  for (const [k, v] of Object.entries(env)) {
    if (v === undefined) continue;
    const e = envValueError(data, k, v);
    if (e) errors.push(e);
    else if (!free && isFreeOnly(data, k, v)) errors.push(`'${k}: ${v}'는 자유 모드 전용`);
  }
  errors.push(...comboErrors(data, env));
  const talent = { used: talentCost(data, setup.talents), budget: C(data).talent_points };
  const envUse = { used: envCost(data, env), budget: C(data).env.points };
  if (!free && talent.used > talent.budget) errors.push(`재능 포인트 초과(${talent.used}/${talent.budget})`);
  if (!free && envUse.used > envUse.budget) errors.push(`환경 포인트 초과(${envUse.used}/${envUse.budget})`);
  return { ok: errors.length === 0, errors, free, talent, env: envUse };
}

/** UI용 선택지 목록(이름·비용·자유 모드 전용 여부). 값 목록은 전부 데이터에서 */
export function customOptions(data) {
  const F = data['defs/family'];
  const H = F.household;
  const E = C(data).env;
  const cost = (k, v) => envCosts(data, { [k]: v })[k];
  const R = data['defs/regions'];
  const list = (items, key) => items.map((x) => ({ id: x.id, name: x.name, cost: cost(key, x.id), free_only: isFreeOnly(data, key, x.id) }));
  return {
    provinces: R.provinces.map((p) => ({
      ...p,
      cities: R.cities.filter((c) => c.province === p.id).map((c) => ({ id: c.id, name: c.name, region: c.region, school: c.school, housing: c.housing, jobs: c.jobs, cost: cost('city', c.id) })),
    })),
    deciles: H.income.deciles
      .map((d) => ({ decile: d.decile, label: decileLabel(d.decile), monthly: d.monthly, cost: E.income_decile[d.decile - 1] ?? 0 }))
      .concat([{ decile: 10, label: decileLabel(10), monthly: [H.income.tiers.find((t) => t.id === 'top10').pareto.min, null], cost: E.income_decile[9] ?? 0 }]),
    tiers: H.income.tiers.filter((t) => t.id !== 'normal').map((t) => ({ id: t.id, name: t.name, monthly: [t.pareto.min, t.pareto.max], cost: cost('income_tier', t.id), free_only: !!t.free_only })),
    assets: H.assets.levels.map((l) => ({ id: l.id, name: l.name, cost: cost('assets', l.id) })),
    housing: list(H.housing.types, 'housing'),
    types: list(F.types, 'type'),
    parenting: list(H.parenting, 'parenting'),
    mood: list(H.mood, 'mood'),
    care: list(H.care, 'care'),
    constitution: list(H.constitution, 'constitution'),
    pets: H.pets.list.map((p) => ({ id: p.id, name: p.name, cost: 0 })),
    classes: list(H.classes, 'family_class'),
    siblingsMax: Math.max(...H.siblings.count.map((c) => c.n)),
    netAssets: C(data).free_net_assets,
  };
}
