// 가구 대차대조표(DESIGN 15.2, 세션 6.1). 구성요소(거주 주택·투자 부동산·사업체 지분·금융자산 / 주담대·전세대출·사업대출·
// 임대보증금·신용대출)를 먼저 만들고 합산한다. 순자산 총액은 뽑지 않는다.
// 계수는 전부 data/defs/family.json household.balance_sheet. 금액 단위 만 원(이 파일 안), state.family 요약은 원.
//
// 입력 hh(가구 바탕): { city, housing, tenure, monthly_income(원, 근로·사업소득 바탕), income_pct, income_decile, asset_pct(자산 성향 백분위),
//   class, type, dual_income, earners: [{ role, employment, job_asset_type? }], head_age }
// 주인공 가구·NPC 가구·리포트가 같은 함수를 쓴다(DESIGN 11.0).
import { clamp, interp } from '../core/curves.js';
import { normInv, cityById, paretoAt, assetPctOfRaw, MANWON } from './household.js';

const H = (data) => data['defs/family'].household;
export const BS = (data) => H(data).balance_sheet;
const round = (x) => Math.round(x);

/** 구성요소 id 목록(데이터 순서) */
export const componentIds = (data) => BS(data).components.map((c) => c.id);
// 구성요소 정의 → { side: { id: 'asset'|'debt' }, real: Set(실물 자산 id) } (데이터 객체마다 한 번)
const compCache = new WeakMap();
const compInfo = (data) => {
  let c = compCache.get(data);
  if (!c) {
    c = { side: {}, real: new Set() };
    for (const x of BS(data).components) {
      c.side[x.id] = x.side;
      if (x.real) c.real.add(x.id);
    }
    compCache.set(data, c);
  }
  return c;
};
const sideOf = (data) => compInfo(data).side;

/** 합계 { assets, debts, net, real, rent(월 임대소득) } */
export function sheetTotals(data, comp) {
  const { side, real: realIds } = compInfo(data);
  let assets = 0;
  let debts = 0;
  let real = 0;
  for (const [id, v] of Object.entries(comp)) {
    if (side[id] === 'asset') {
      assets += v;
      if (realIds.has(id)) real += v;
    } else if (side[id] === 'debt') debts += v;
  }
  return { assets, debts, net: assets - debts, real };
}

/** 가구주 나이 보정 계수(평균 순자산 ÷ 전 연령 평균) */
export const ageCoef = (data, age) => interp(BS(data).age_coef, age);

/** 연령 보정 순자산 백분위(0~1): 순자산 ÷ 나이 보정 계수를 전 연령 기준표로 */
export function assetPctFor(data, net, age) {
  return assetPctOfRaw(data, net / ageCoef(data, age));
}
/** 연령 보정 백분위 p가 되는 순자산(만 원) */
export function netForPct(data, pct, age) {
  return netAtPct(data, pct) * ageCoef(data, age);
}
function netAtPct(data, pct) {
  // assetPctOfRaw의 역: 이분 탐색(표는 단조)
  let lo = -5000;
  let hi = 40000000;
  for (let i = 0; i < 60; i++) {
    const mid = (lo + hi) / 2;
    if (assetPctOfRaw(data, mid) < pct) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

/** 자산 형태(구성 요약): composition 규칙에서 처음 맞는 것, 총자산이 작으면 'none' */
export function assetTypeOf(data, comp) {
  const B = BS(data);
  const { assets } = sheetTotals(data, comp);
  if (assets < B.small) return 'none';
  const homeLike = (id) => (id === 'home' ? (comp.home ?? 0) + (comp.home_deposit ?? 0) : comp[id] ?? 0);
  return B.composition.find((r) => homeLike(r.id) >= r.share * assets)?.id ?? 'financial';
}

/** 직업·계층이 요구하는 규칙(rules) */
export function requiredRules(data, hh) {
  const B = BS(data);
  const types = new Set((hh.earners ?? []).map((e) => e.job_asset_type).filter(Boolean));
  const cls = H(data).classes.find((c) => c.id === hh.class);
  if (cls?.asset_type) types.add(cls.asset_type);
  return B.rules.filter((r) => types.has(r.asset_type));
}

/** 부채 상환 능력 한도: 이자 있는 부채 합 ≤ 연 소득 × debt_cap_years (넘으면 비례 축소) */
export function capDebt(data, comp, annual) {
  const loan = comp.realty_loan ?? 0;
  const cap = Math.max(0, annual) * BS(data).debt_cap_years;
  const parts = { mortgage: comp.mortgage - loan, jeonse_loan: comp.jeonse_loan, business_loan: comp.business_loan, credit: comp.credit };
  const sum = Object.values(parts).reduce((s, v) => s + v, 0);
  if (sum <= cap || sum <= 0) return;
  const k = cap / sum;
  for (const [key, v] of Object.entries(parts)) comp[key] = round(v * k) + (key === 'mortgage' ? loan : 0);
}

/**
 * 구성요소 생성. rng = ctx.rng 또는 독립 rng. 반환 { comp, rent(월 임대소득 만 원), earnings(연 근로·사업소득 만 원), business_income(연), required }
 * opts.target_net(만 원): 직접 정한 순자산(자유 모드·자산 수준) → 구성요소로 역분배
 */
export function generateSheet(data, rng, hh, opts = {}) {
  const B = BS(data);
  const city = cityById(data, hh.city);
  const A = hh.head_age ?? 33;
  const zi = clamp(normInv(hh.income_pct ?? 0.5), -2.5, 2.5);
  const zl = clamp(normInv(hh.asset_pct ?? 0.5), -2.5, 3);
  const totalMonthly = (hh.monthly_income ?? 0) / MANWON;
  const annualTotal = totalMonthly * 12;
  const comp = Object.fromEntries(componentIds(data).map((id) => [id, 0]));
  comp.realty_loan = 0; // 주택담보대출 중 투자 부동산 몫(구성요소 아님, 상환 능력 한도에서 뺀다)
  const rules = requiredRules(data, hh);
  const realtyRule = rules.find((r) => r.realty_required);

  // 거주 주택
  const level = clamp((city?.housing ?? 3) - 1, 0, B.home.price_by_level.length - 1);
  const hm = B.home;
  const rawHome = hm.price_by_level[level] * (hm.type_mult[hh.housing] ?? 1) * interp(hm.age, A) * clamp(Math.exp(hm.zi * zi + hm.zl * zl + rng.normal(0, hm.sd)), ...hm.clamp);
  // 자가 주택 가치 하한(지역 집값 수준별 × 주택 유형) — 집값보다 큰 빚으로 '자가인데 순자산 마이너스'가 흔해지지 않게
  const homeValue = hh.tenure === 'own' ? Math.max(rawHome, (hm.min_by_level?.[level] ?? 0) * (hm.type_mult[hh.housing] ?? 1)) : rawHome;
  if (hh.tenure === 'own') {
    comp.home = round(homeValue);
    if (rng.chance(interp(B.mortgage.p_by_age, A))) comp.mortgage = round(homeValue * rng.float(...B.mortgage.ltv) * interp(B.mortgage.left_by_age, A));
  } else if (hh.tenure === 'jeonse') {
    comp.home_deposit = round(homeValue * hm.jeonse_ratio);
    if (rng.chance(B.jeonse_loan.p)) comp.jeonse_loan = round(comp.home_deposit * rng.float(...B.jeonse_loan.ratio));
  } else {
    comp.home_deposit = round(rng.float(...hm.monthly_deposit) * (hm.monthly_deposit_level[level] ?? 1));
  }

  // 투자 부동산(임대소득은 가구 소득의 일부)
  const R = B.realty;
  const cls = H(data).classes.find((c) => c.id === hh.class);
  let realty = 0;
  let rentShare = 0;
  if (cls?.realty) realty = paretoAt(cls.realty, rng.float());
  else if (realtyRule) {
    rentShare = rng.float(...realtyRule.rent_share);
    realty = (totalMonthly * rentShare * 12) / R.yield;
  } else if (rng.chance(clamp(interp(R.p_luck, hh.asset_pct ?? 0.5) * interp(R.p_age, A), 0, 1))) {
    realty = R.base * interp(R.age, A) * Math.exp(R.zl * zl + R.zi * zi + rng.normal(0, R.sd));
    const maxRealty = (totalMonthly * R.max_rent_share * 12) / R.yield;
    realty = Math.min(realty, maxRealty);
  }
  // 사업체 지분: 자영업 소득자
  const selfShare = selfIncomeShare(data, hh);
  let rent = (realty * R.yield) / 12;
  if (!cls?.realty) rent = Math.min(rent, totalMonthly * Math.max(R.max_rent_share, rentShare));
  const earningsMonthly = Math.max(0, totalMonthly - rent);
  const businessIncome = earningsMonthly * 12 * selfShare;
  if (cls?.asset_type === 'business' && cls.assets) comp.business = round(paretoAt(cls.assets, rng.float()));
  else if (businessIncome > 0) comp.business = round(businessIncome * rng.float(...B.business.multiple) * Math.exp(B.business.zl * zl));
  if (comp.business && rng.chance(B.business.loan_p)) comp.business_loan = round(comp.business * rng.float(...B.business.loan_ratio) * (cls?.assets ? 0.05 : 1));

  // 금융자산: 연 소득 × 저축률(소득 백분위) × 저축 기간(나이) × 자산 성향
  const F = B.financial;
  const incomeEff = F.ref_income * Math.pow(Math.max(1, annualTotal) / F.ref_income, F.income_elasticity); // 소득 탄력성 < 1: 소득과 자산이 너무 붙지 않게
  comp.financial = round(Math.max(F.min, incomeEff * interp(F.save_rate, hh.income_pct ?? 0.5) * interp(F.years, A) * Math.exp(F.zl * zl + rng.normal(0, F.sd))));

  setRealty(data, rng, comp, realty);

  // 신용대출: 하위 분위·무직
  const C = B.credit;
  const unemployed = (hh.earners ?? []).some((e) => e.primary && e.employment === 'none');
  if (rng.chance(Math.min(1, interp(C.p, hh.income_decile ?? 5) * (unemployed ? C.unemployed_mult : 1) * (C.tenure_mult?.[hh.tenure] ?? 1)))) comp.credit = round(annualTotal * rng.float(...C.income_years));
  if (C.max_income_years != null) comp.credit = Math.min(comp.credit, round(Math.max(0, annualTotal) * C.max_income_years)); // 신용대출 한도 = 연 소득 배수
  capDebt(data, comp, annualTotal);

  // 규칙: 순자산 하한(연령 보정 백분위) — 모자라면 투자 부동산을 늘린다
  if (realtyRule?.min_asset_pct != null) {
    const need = netForPct(data, realtyRule.min_asset_pct, A) * 1.02;
    // 늘린 만큼 임대보증금·대출도 같은 비율로 붙으므로(반올림 포함) 닿을 때까지 몇 번 반복
    for (let i = 0; i < 6; i++) {
      const net = sheetTotals(data, comp).net;
      if (net >= need) break;
      const keep = comp.realty ? 1 - (comp.rent_deposit + comp.realty_loan) / comp.realty : 0.78;
      setRealty(data, null, comp, comp.realty + (need - net) / Math.max(0.3, keep) + 1);
    }
  }
  if (opts.target_net != null) fitNet(data, comp, opts.target_net, annualTotal);
  rent = comp.realty ? (comp.realty * R.yield) / 12 : 0;
  return {
    comp,
    rent: round(rent),
    earnings: round(earningsMonthly * 12),
    business_income: round(businessIncome),
    required: rules.map((r) => r.id),
  };
}

/** 소득 중 자영업 몫(주 소득자·배우자 중 self 비율, primary_share로 가중) */
export function selfIncomeShare(data, hh) {
  const share = BS(data).primary_share;
  const es = hh.earners ?? [];
  const working = es.filter((e) => e.employment && e.employment !== 'none');
  if (!working.length) return 0;
  if (working.length === 1) return working[0].employment === 'self' ? 1 : 0;
  return working.reduce((s, e) => s + (e.employment === 'self' ? (e.primary ? share : 1 - share) : 0), 0);
}

/** 투자 부동산 값을 정하고 임대보증금·부동산 담보대출을 같이 맞춘다(rng 없으면 비율 유지) */
function setRealty(data, rng, comp, value) {
  const R = BS(data).realty;
  const old = comp.realty || 0;
  const v = round(Math.max(0, value));
  if (!v) {
    comp.realty = 0;
    comp.rent_deposit = 0;
    return;
  }
  if (rng) {
    comp.rent_deposit = round(v * rng.float(...R.deposit_ratio));
    comp.realty_loan = rng.chance(R.loan_p) ? round(v * rng.float(...R.loan_ratio)) : 0;
    comp.mortgage += comp.realty_loan;
  } else if (old) {
    const k = v / old;
    comp.rent_deposit = round(comp.rent_deposit * k);
    const loan = comp.realty_loan ?? 0;
    comp.mortgage += round(loan * (k - 1));
    comp.realty_loan = round(loan * k);
  } else comp.rent_deposit = round(v * (R.deposit_ratio[0] + R.deposit_ratio[1]) / 2);
  comp.realty = v;
}

/**
 * 순자산을 target(만 원)에 맞춘다(자유 모드 직접 지정·자산 수준 선택). 거주 주택은 그대로 두고
 * 늘릴 때: 금융자산 → (크면) 투자 부동산, 줄일 때: 금융자산 → 투자 부동산 → 신용대출.
 */
export function fitNet(data, comp, target, annual) {
  let gap = target - sheetTotals(data, comp).net;
  if (Math.abs(gap) < 1) return comp;
  if (gap > 0) {
    const fin = gap > 30000 ? gap * 0.35 : gap;
    comp.financial += round(fin);
    gap -= round(fin);
    if (gap > 0) {
      const keep = comp.realty ? 1 - (comp.rent_deposit + comp.realty_loan) / comp.realty : 0.78;
      setRealty(data, null, comp, comp.realty + gap / Math.max(0.3, keep));
    }
  } else {
    let need = -gap;
    const fromFin = Math.min(comp.financial, need);
    comp.financial -= round(fromFin);
    need -= round(fromFin);
    if (need > 0 && comp.realty) {
      const netRealty = comp.realty - comp.rent_deposit - (comp.realty_loan ?? 0);
      if (netRealty <= need) {
        comp.mortgage -= comp.realty_loan ?? 0;
        comp.realty_loan = 0;
        comp.realty = 0;
        comp.rent_deposit = 0;
        need -= netRealty;
      } else {
        setRealty(data, null, comp, comp.realty * (1 - need / netRealty));
        need = 0;
      }
    }
    if (need > 0) comp.credit += round(need);
  }
  // 반올림 잔차는 금융자산(음수 금지)·신용대출로
  const rest = target - sheetTotals(data, comp).net;
  if (rest > 0) comp.financial += round(rest);
  else if (rest < 0) {
    const f = Math.min(comp.financial, -rest);
    comp.financial -= round(f);
    comp.credit += round(-rest - f);
  }
  return comp;
}


/**
 * 정합성 검사(DESIGN 15.2) — 위반 문구 배열. 리포트·테스트가 돌린다.
 * h: { comp, rent, head_age, required }, hh: 가구 바탕(city, housing, tenure, monthly_income)
 */
export function sheetErrors(data, hh, h) {
  const B = BS(data);
  const errs = [];
  const c = h.comp;
  const t = sheetTotals(data, c);
  for (const id of h.required ?? []) {
    const r = B.rules.find((x) => x.id === id);
    if (r?.realty_required) {
      if (!(c.realty > 0)) errs.push(`${id}: 투자 부동산 없음`);
      if (!(h.rent > 0)) errs.push(`${id}: 임대소득 없음`);
      if (r.min_asset_pct != null && assetPctFor(data, t.net, h.head_age) < r.min_asset_pct) errs.push(`${id}: 순자산 백분위 ${assetPctFor(data, t.net, h.head_age).toFixed(2)} < ${r.min_asset_pct}`);
    }
  }
  if (hh.tenure === 'own') {
    const city = cityById(data, hh.city);
    const level = clamp((city?.housing ?? 3) - 1, 0, B.home.price_by_level.length - 1);
    const base = B.home.price_by_level[level] * (B.home.type_mult[hh.housing] ?? 1) * interp(B.home.age, h.head_age ?? 33);
    if (!(c.home >= base * B.home.clamp[0] * 0.99 && c.home <= base * B.home.clamp[1] * 1.01)) errs.push(`자가 주택 ${c.home}만 원이 시세 ${round(base)}만 원과 동떨어짐`);
  } else if (c.home) errs.push('자가가 아닌데 거주 주택 보유');
  if (hh.tenure === 'monthly' && c.home_deposit > B.home.monthly_deposit[1] * Math.max(...B.home.monthly_deposit_level)) errs.push('월세 보증금이 큼');
  const annual = (hh.monthly_income ?? 0) / MANWON * 12;
  const interest = (c.mortgage ?? 0) + (c.jeonse_loan ?? 0) + (c.business_loan ?? 0) + (c.credit ?? 0) - (c.realty_loan ?? 0);
  if (interest > annual * B.debt_cap_years * 1.01 + 1 && !h.fitted) errs.push(`부채 ${round(interest)}만 원 > 상환 능력 ${round(annual * B.debt_cap_years)}만 원`);
  return errs;
}

// ── 가족 기록 ↔ 가구 바탕 ──
/** 직업 이름 → 데이터의 asset_type(건물주 → realty) */
export function jobAssetType(data, fieldId, jobName) {
  const field = H(data).job_fields.find((f) => f.id === fieldId);
  return field?.jobs.find((j) => j.name === jobName)?.asset_type ?? null;
}

/** 가구 소득자 목록: 같이 사는 부모(주 소득자 표시). 조손이면 조부모 대신 친부모 기록을 바탕으로 */
export function earnersOf(data, fam) {
  const parents = Object.values(fam.members ?? {}).filter((m) => (m.role === 'father' || m.role === 'mother') && (!m.away || fam.type === '조손'));
  return parents.map((m) => ({
    role: m.role,
    primary: m.role === fam.primary_earner || parents.length === 1,
    employment: m.employment ?? 'regular',
    job_asset_type: jobAssetType(data, m.job_field, m.job),
    age_at_birth: m.age_at_birth,
  }));
}

/** 가구주 나이(주인공 나이 heroAge일 때): 주 소득자 나이, 조손이면 조부모 나이 */
export function headAgeOf(fam, heroAge = 0) {
  const ms = Object.values(fam.members ?? {});
  if (fam.type === '조손') {
    const g = ms.filter((m) => m.role === 'grandparent').map((m) => m.age_at_birth);
    if (g.length) return Math.max(...g) + heroAge;
  }
  const p = ms.find((m) => m.role === fam.primary_earner) ?? ms.find((m) => m.role === 'father' || m.role === 'mother');
  return (p?.age_at_birth ?? 33) + heroAge;
}

/** 가족 기록(state.family 또는 NPC home) → generateSheet 입력 */
export function householdInput(data, fam, { heroAge = 0, head_age, earners } = {}) {
  return {
    city: fam.city,
    housing: fam.housing,
    tenure: fam.tenure,
    monthly_income: fam.monthly_income,
    income_pct: fam.income_pct,
    income_decile: fam.income_decile,
    asset_pct: fam.asset_pct,
    class: fam.class,
    type: fam.type,
    dual_income: fam.dual_income,
    earners: earners ?? earnersOf(data, fam),
    head_age: head_age ?? headAgeOf(fam, heroAge),
  };
}

/** 커스텀 생성의 직접 지정 → 목표 순자산(만 원) | null. 자유 모드 net_assets(만 원) > 자산 수준(asset_pct 띠 안에서 이미 뽑힌 성향 백분위) */
export function targetNetOf(data, env, hh) {
  if (!env) return null;
  if (typeof env.net_assets === 'number') return env.net_assets;
  if (env.assets) return netForPct(data, hh.asset_pct, hh.head_age);
  return null;
}

/** 대차대조표 → state.family 요약(원 단위) */
export function financesOf(data, sheet, hh) {
  const t = sheetTotals(data, sheet.comp);
  const monthly = sheet.earnings / 12 + sheet.rent;
  return {
    monthly_income: Math.round(monthly) * MANWON,
    net_assets: Math.round(t.net) * MANWON,
    debt: Math.round(t.debts) * MANWON,
    asset_pct: Math.round(assetPctFor(data, t.net, hh.head_age) * 10000) / 10000,
    asset_type: assetTypeOf(data, sheet.comp),
  };
}

/** 가족 기록 하나로 대차대조표·요약을 한 번에(리포트·생성 공용) */
export function rollFinances(data, rng, fam, opts = {}) {
  const hh = householdInput(data, fam, opts);
  const target = targetNetOf(data, fam.setup?.env ?? opts.env, hh);
  const sheet = generateSheet(data, rng, hh, { target_net: target });
  if (target != null) sheet.fitted = true;
  sheet.head_age = hh.head_age;
  return { hh, sheet, summary: financesOf(data, sheet, hh) };
}
