// economy: 가구·개인 경제(DESIGN 15, 세션 6.1). order 3 — family(2)가 가정환경·부모를 만든 직후 대차대조표를 만든다.
//
// state.economy = {
//   seed,                                  // NPC 가구 독립 RNG 시드의 바탕
//   market: { year, cycle, house, stock },  // 경기 상태·집값 지수·주가 지수(실질, 시작 1)
//   households: { [hid]: 가구 },            // 'hero' = 주인공이 속한 부모 가구, NPC id = 그 NPC의 부모 가구
//   people: { hero: { cash, household, independence, partial } },  // 개인(본인 명의 돈, 만 원)
//   transfers: [{ year, kind, from, to, amount }],                    // 이전 기록(용돈·세뱃돈·등록금·지원·증여…)
//   last: { year, ... } | null,             // 주인공 가구 최근 결산 요약(카드·나 탭)
// }
// 가구 = { id, head_birth_year, earners: [{ role, primary, employment, status, income, last_income, birth_year, job_asset_type, job }],
//          comp: { home, home_deposit, realty, business, financial, mortgage, jeonse_loan, business_loan, rent_deposit, credit, realty_loan },
//          housing, tenure, city, region, pension, members, rng: { a }, settled, history: [{ year, income, net }], summary }
// 금액은 전부 만 원(state.family 요약만 원 — family.setFinances가 받는다).
//
// 연간 결산(15.4, 매년 balance.economy.settle_calendar 일정): 경기·지수 → 커리어(승진·정체·실직·은퇴) → 소득(근로·사업·임대·연금)
//   → 지출(소득분위 소비율·주거비·이자) → 저축(모자라면 금융자산 → 신용대출) → 상환 → 자산 가치 변동 → 요약 재계산(분위·wealth·계층).
// 커리어 한 해(careerStep): 세션 7②[B]부터 직업 시스템 사다리(jobs/career.js — 부모 직업 이름 → 직업·고용처 유형·직급)로 승진·정년을 정한다.
//   인터페이스(earner, age, market, rng) → events는 그대로. 사다리가 없는 직업(무직·은퇴 이름 등)은 6.1 단순 곡선.
import { createRng, normalizeSeed } from '../core/rng.js';
import { clamp, interp } from '../core/curves.js';
import { compare } from '../core/conditions.js';
import { scopeOf } from '../core/scope.js';
import { ensureEarnerCareer, earnerLadderYear } from '../jobs/career.js';
import { incomeFromMonthly, cityById, wealthOf, wealthIncomePct, MANWON } from '../gen/household.js';
import {
  BS, componentIds, sheetTotals, assetPctFor, assetTypeOf, householdInput, rollFinances, earnersOf, headAgeOf, capDebt, generateSheet, jobAssetType, netForPct,
} from '../gen/balance-sheet.js';

const E = (ctx) => ctx.data.balance.economy;
const round = (x) => Math.round(x);
const HERO = 'hero';
const DEBTS = ['mortgage', 'jeonse_loan', 'business_loan', 'credit'];

// ── 가구 만들기 ──
/** 결산용 소득자 목록: 생성 때 연 근로·사업소득을 주 소득자 몫(primary_share)으로 나눈다 */
function makeEarners(data, base, earnings, birthYearOf) {
  const working = base.filter((e) => e.employment && e.employment !== 'none');
  const share = BS(data).primary_share;
  return base.map((e) => {
    const w = !working.includes(e) ? 0 : working.length === 1 ? 1 : e.primary ? share : (1 - share) / Math.max(1, working.length - 1);
    const income = round(earnings * w);
    return {
      role: e.role, primary: !!e.primary, employment: e.employment ?? 'none', status: e.employment && e.employment !== 'none' ? 'working' : 'none',
      income, last_income: income, birth_year: birthYearOf(e), job_asset_type: e.job_asset_type ?? null, job: e.job ?? null,
    };
  });
}

function newHousehold(ctx, id, fam, sheet, hh, { birthYearOf, rngState, year }) {
  return {
    id,
    head_birth_year: year - Math.round(hh.head_age),
    earners: makeEarners(ctx.data, hh.earners, sheet.earnings, birthYearOf),
    comp: sheet.comp,
    housing: fam.housing,
    tenure: fam.tenure,
    city: fam.city,
    region: fam.region,
    class: fam.class ?? 'normal',
    members: 1 + (fam.siblings ? (fam.siblings.older ?? 0) + (fam.siblings.younger ?? 0) : 0) + hh.earners.length,
    pension: 0,
    // 일하는 소득자가 없는 가구(무직·전업)의 생성 소득 = 이전소득(기초생활·친척 지원 등). 결산에서 그대로 유지
    transfer_income: hh.earners.some((e) => e.employment && e.employment !== 'none') ? 0 : sheet.earnings,
    rng: rngState,
    settled: 0,
    history: [],
    summary: null,
  };
}

/** 가구 연 소득(만 원): 근로·사업 + 임대 + 연금 */
export function householdIncome(data, h) {
  const labor = h.earners.reduce((s, e) => s + (e.status === 'working' ? e.income : 0), 0);
  const rent = (h.comp.realty ?? 0) * BS(data).realty.yield;
  const transfer = h.transfer_income ?? 0;
  return { labor: round(labor), rent: round(rent), pension: round(h.pension ?? 0), transfer: round(transfer), total: round(labor + rent + (h.pension ?? 0) + transfer) };
}

/** 가구 요약: 월 소득(원)·분위·순자산·부채·백분위·자산 형태 */
export function summarize(data, h, year) {
  const t = sheetTotals(data, h.comp);
  const inc = householdIncome(data, h);
  const age = year - h.head_birth_year;
  const monthly = Math.round(inc.total / 12) * MANWON;
  return {
    year,
    monthly_income: monthly,
    ...incomeFromMonthly(data, monthly),
    net: round(t.net),
    assets: round(t.assets),
    debts: round(t.debts),
    asset_pct: Math.round(assetPctFor(data, t.net, age) * 10000) / 10000,
    asset_type: assetTypeOf(data, h.comp),
    head_age: age,
    wealth_income_pct: wealthIncomePct(data, monthly, age),
  };
}

// ── 경기·지수 ──
export function stepMarket(data, market, rng) {
  const M = data.balance.economy.market;
  const cur = M.cycles.find((c) => c.id === market.cycle) ?? M.cycles[0];
  const next = rng.weighted(Object.entries(cur.next).map(([id, weight]) => ({ id, weight }))).id;
  const c = M.cycles.find((x) => x.id === next);
  const house = c.house + rng.normal(0, M.house_sd);
  const stock = c.stock + rng.normal(0, M.stock_sd);
  return {
    year: market.year + 1,
    cycle: next,
    house: Math.round(market.house * (1 + house) * 10000) / 10000,
    stock: Math.round(market.stock * (1 + stock) * 10000) / 10000,
    house_return: house,
    stock_return: stock,
  };
}

// ── 커리어(세션 7이 교체) ──
/** 소득자 한 명의 한 해. 반환: 사건 id 배열(job_loss · reemployed · promotion · retired · business_fail) */
export function careerStep(data, earner, age, market, rng) {
  const C = data.balance.economy.career;
  const cyc = data.balance.economy.market.cycles.find((c) => c.id === market.cycle) ?? {};
  const out = [];
  if (earner.status === 'retired' || earner.status === 'none') return out;
  // 직업 사다리(부모 직업 이름 → 직업 시스템): 처음 한 번 연차·직급을 만들고, 일하는 해마다 평가·승진·정년
  const career = earner.status === 'working' ? ensureEarnerCareer(data, earner, age, rng) : earner.career ?? null;
  const ladder = career && earner.status === 'working' ? earnerLadderYear(data, earner, age, market.cycle, rng) : null;
  if (ladder?.retire || rng.chance(interp(C.retire, age))) {
    earner.last_income = earner.status === 'working' ? earner.income : earner.last_income;
    earner.status = 'retired';
    earner.income = 0;
    out.push('retired');
    return out;
  }
  if (earner.status === 'unemployed') {
    if (rng.chance(clamp(C.reemploy.p * (cyc.reemploy_mult ?? 1), 0, 1))) {
      earner.status = 'working';
      earner.income = round(earner.last_income * C.reemploy.income);
      out.push('reemployed');
    }
    return out;
  }
  const lossP = (C.job_loss[earner.employment] ?? C.job_loss.regular) * (cyc.job_loss_mult ?? 1);
  if (rng.chance(lossP)) {
    if (earner.employment === 'self') {
      out.push('business_fail');
      earner.income = round(earner.income * C.business_fail_income);
    } else {
      earner.last_income = earner.income;
      earner.income = 0;
      earner.status = 'unemployed';
      out.push('job_loss');
    }
    return out;
  }
  let g = interp(C.raise_by_age, age) + rng.normal(0, C.noise);
  if (earner.employment === 'self') g += (cyc.business ?? 0) + rng.normal(0, data.balance.economy.market.business_sd);
  if (ladder ? ladder.promoted : rng.chance(interp(C.promotion.p, age))) {
    g += C.promotion.mult;
    out.push('promotion');
  }
  earner.income = Math.max(0, round(earner.income * (1 + g)));
  return out;
}

// ── 결산 ──
/**
 * 가구 한 해 결산(순수: data·market·rng만). heroAge는 지출의 아이 수 대신 쓰지 않는다(가구원 수는 members).
 * 반환 { events: [{ role, id }], income, spend, saved }
 */
export function settleHousehold(data, h, market, rng) {
  const Ecfg = data.balance.economy;
  const year = market.year;
  const events = [];
  // 1. 커리어
  for (const e of h.earners) {
    const age = year - e.birth_year;
    for (const id of careerStep(data, e, age, market, rng)) {
      events.push({ role: e.role, id });
      if (id === 'retired') h.pension = round((h.pension ?? 0) + e.last_income * Ecfg.career.pension);
      if (id === 'business_fail') {
        h.comp.business = round(h.comp.business * Ecfg.career.business_fail_equity);
        if (h.comp.business_loan > h.comp.business) h.comp.credit += round((h.comp.business_loan - h.comp.business) * 0.5);
      }
    }
  }
  // 2. 소득
  const inc = householdIncome(data, h);
  // 3. 지출: 소득분위 소비율 + 주거비(월세) + 이자
  const S = Ecfg.spending;
  const { income_decile } = incomeFromMonthly(data, (inc.total / 12) * MANWON);
  const city = cityById(data, h.city);
  const level = clamp((city?.housing ?? 3) - 1, 0, S.monthly_rent_by_level.length - 1);
  // 최저 생활비는 소득의 floor_cap배까지만(그 이상 적자가 해마다 쌓이지 않게 — 이전소득·소비 조정), 월세는 소비율 밖 몫(rent_extra)만 더한다
  const floor = Math.min(S.min_base + S.min_member * h.members, inc.total * (S.floor_cap ?? Infinity));
  // 은퇴 가구(일하는 사람 없음·연금 있음): 은퇴 전 소득의 retired_spend배를 계속 쓴다 → 모은 자산을 헐어 쓴다(나이 들며 순자산이 줄어드는 곡선)
  //   헐어 쓰는 몫은 금융자산의 retired_draw까지만(가난한 은퇴 가구가 빚으로 쓰지 않게)
  const working = h.earners.some((e) => e.status === 'working');
  let living = Math.max(floor, inc.total * interp(S.rate, income_decile));
  if (!working && h.pension && S.retired_spend) {
    const want = (h.pension / Ecfg.career.pension) * S.retired_spend;
    living += Math.min(Math.max(0, want - living), Math.max(0, h.comp.financial) * (S.retired_draw ?? 0));
  }
  const rentCost = h.tenure === 'monthly' ? S.monthly_rent_by_level[level] * 12 * (S.rent_extra ?? 1) : 0;
  const interest = DEBTS.reduce((s, k) => s + (h.comp[k] ?? 0) * (Ecfg.rates[k] ?? 0), 0);
  const spend = living + rentCost + interest;
  // 4. 저축 → 금융자산(모자라면 신용대출)
  const saved = inc.total - spend;
  h.comp.financial += round(saved);
  if (h.comp.financial < 0) {
    h.comp.credit += -h.comp.financial;
    h.comp.financial = 0;
  }
  // 신용대출 한도: 연 소득 × credit_cap_years(최소 credit_cap_min)를 넘는 몫은 채무 조정으로 정리(이자가 끝없이 불지 않게)
  const cap = Math.max(Ecfg.rates.credit_cap_min ?? Infinity, inc.total * (Ecfg.rates.credit_cap_years ?? Infinity));
  if (h.comp.credit > cap) h.comp.credit = round(cap);
  // 5. 상환: 원금 = 잔액 × 상환율(금융자산 안에서)
  for (const k of DEBTS) {
    const pay = Math.min(h.comp.financial, round((h.comp[k] ?? 0) * (Ecfg.repay[k] ?? 0)));
    if (pay <= 0) continue;
    h.comp[k] -= pay;
    h.comp.financial -= pay;
    if (k === 'mortgage' && h.comp.realty_loan) h.comp.realty_loan = Math.max(0, Math.min(h.comp.realty_loan, h.comp.mortgage));
  }
  // 6. 자산 가치 변동(실질): 집값 지수 × 지역 베타, 주가, 예금 이자, 사업
  const M = Ecfg.market;
  const beta = M.region_beta[h.region] ?? 1;
  const houseR = (market.house_return ?? 0) * beta;
  for (const k of ['home', 'realty']) if (h.comp[k]) h.comp[k] = Math.max(0, round(h.comp[k] * (1 + houseR + rng.normal(0, M.item_sd))));
  if (h.comp.realty) h.comp.rent_deposit = round(h.comp.rent_deposit * (1 + houseR));
  if (h.comp.financial > 0) {
    const share = interp(Ecfg.stock_share, income_decile / 10);
    h.comp.financial = round(h.comp.financial * (1 + share * (market.stock_return ?? 0) + (1 - share) * Ecfg.rates.deposit));
  }
  if (h.comp.business) {
    const cyc = M.cycles.find((c) => c.id === market.cycle) ?? {};
    h.comp.business = Math.max(0, round(h.comp.business * (1 + (cyc.business ?? 0) + rng.normal(0, M.business_sd))));
  }
  h.settled += 1;
  return { events, income: inc.total, spend: round(spend), saved: round(saved) };
}

// ── 시스템 내부 ──
const econ = (state) => state.economy;
const heroAgeAt = (ctx, date) => (ctx.has('time.ageExact') ? ctx.select('time.ageExact', date) : 0);
const curYear = (state, ctx) => state.time?.date?.year ?? ctx.data.balance.time.start_date.year;

function pushTransfer(state, ctx, t) {
  const list = econ(state).transfers;
  list.push(t);
  const max = E(ctx).transfers_max;
  if (list.length > max) list.splice(0, list.length - max);
  ctx.emit('transfer_made', t);
}

/** 주인공 가구 요약 → family(소득분위·wealth·계층 재계산은 family가 한다) */
function pushFinances(state, ctx, extra = {}, { hysteresis = true } = {}) {
  const h = econ(state).households[HERO];
  if (!h || !ctx.has('family.setFinances')) return;
  const s = summarize(ctx.data, h, econ(state).market.year ?? curYear(state, ctx));
  h.summary = s;
  ctx.dispatch('family.setFinances', {
    monthly_income: s.monthly_income, net_assets: s.net * MANWON, debt: s.debts * MANWON, asset_pct: s.asset_pct, asset_type: s.asset_type,
    wealth_income_pct: s.wealth_income_pct, hysteresis,
    ...(econ(state).people[HERO]?.social ? { social: econ(state).people[HERO].social } : {}), ...extra,
  });
}

/** 사회적 배경(social_affinity가 보는 wealth·계층·자산 백분위·주거·인맥) 스냅숏 */
const socialOf = (home, extra = {}) => ({ wealth: home.wealth, class: home.class ?? 'normal', asset_pct: home.asset_pct, tenure: home.tenure, network: home.network ?? 0, ...extra });

/** 사회적 배경 고정(social_rank_age, 0 = 출신 계층): 그 나이가 되면 그때의 가구 값을 family.social에 고정 */
function freezeSocial(state, ctx, heroAge) {
  const p = econ(state).people[HERO];
  if (!p || p.social || heroAge < E(ctx).social_rank_age) return;
  p.social = socialOf(ctx.select('family.info'));
  pushFinances(state, ctx, {}, { hysteresis: false });
}

function heroHousehold(state, ctx) {
  const fam = ctx.select('family.info');
  const members = Object.values(state.family?.members ?? {});
  const record = { ...fam, members: state.family.members, setup: state.family.setup };
  const r = rollFinances(ctx.data, ctx.rng, record, { heroAge: 0 });
  const year = curYear(state, ctx);
  const birthOf = (e) => year - (members.find((m) => m.role === e.role)?.age_at_birth ?? 33);
  const hh = { ...r.hh, earners: r.hh.earners.map((e) => ({ ...e, job: members.find((m) => m.role === e.role)?.job ?? null })) };
  const h = newHousehold(ctx, HERO, fam, r.sheet, hh, { birthYearOf: birthOf, rngState: { a: normalizeSeed(`${econ(state).seed}:hero`) }, year });
  h.members = 1 + members.filter((m) => !m.away && !m.apart).length;
  h.required = r.sheet.required;
  return h;
}

/** NPC 부모 가구(같은 생성 함수). home = npc.home(가정환경 필드 + 기본값) */
function npcHousehold(state, ctx, id) {
  const home = ctx.has('npc.home') ? ctx.select('npc.home', id) : null;
  const person = ctx.has('npc.brief') ? ctx.select('npc.brief', id) : null;
  if (!home || !person) return null;
  const B = BS(ctx.data);
  const year = curYear(state, ctx);
  const npcAge = person.age ?? 0;
  const head_age = Math.max(22, npcAge + B.npc_head_age_offset);
  const primaryType = typeof home.parents_employment === 'string' ? home.parents_employment : 'regular';
  // 부모 직업이 데이터에 있으면(parents_job_field·parents_job: 역할 → 값) 주인공과 같은 asset_type 규칙(건물주 → 투자 부동산)
  const jobOf = (role) => {
    const field = typeof home.parents_job_field === 'string' ? home.parents_job_field : home.parents_job_field?.[role];
    const name = typeof home.parents_job === 'string' ? home.parents_job : home.parents_job?.[role];
    return field && name ? jobAssetType(ctx.data, field, name) : null;
  };
  const earners = [{ role: 'father', primary: true, employment: primaryType, job_asset_type: jobOf('father') }];
  if (home.dual_income) earners.push({ role: 'mother', primary: false, employment: 'regular', job_asset_type: jobOf('mother') });
  const rngState = { a: normalizeSeed(`${econ(state).seed}:${id}`) };
  const rng = createRng(rngState);
  const hh = householdInput(ctx.data, { ...home, type: home.type ?? '양부모' }, { head_age, earners });
  // 데이터가 정한 계층(wealth → 자산 백분위)을 생성 때 지키도록 그 백분위의 순자산으로 맞춘다 — 주인공의 '자산 수준 지정'과 같은 경로
  const sheet = generateSheet(ctx.data, rng, hh, { target_net: netForPct(ctx.data, hh.asset_pct ?? 0.5, head_age) });
  const h = newHousehold(ctx, id, home, sheet, hh, { birthYearOf: () => year - Math.round(head_age), rngState, year });
  h.summary = summarize(ctx.data, h, year);
  h.base = { income_decile: h.summary.income_decile, asset_pct: h.summary.asset_pct };
  return h;
}

function registerNpc(state, ctx, id) {
  const E2 = econ(state);
  if (E2.households[id] || !state.npc?.people?.[id]) return;
  const h = npcHousehold(state, ctx, id);
  if (!h) return;
  const age = ctx.has('npc.brief') ? ctx.select('npc.brief', id)?.age : null; // 정수 나이(npc.person과 같은 값, 능력치 계산 없이)
  if (age != null && age >= E(ctx).social_rank_age) h.social = socialOf(ctx.select('npc.home', id) ?? {});
  E2.households[id] = h;
}

/** NPC 가구 결산 요약(npc.home이 겹쳐 쓴다 — 결산 때만 새로 만들어 같은 객체를 돌려준다) */
function npcView(data, h, prev = null) {
  const s = h.summary;
  return { income_decile: s.income_decile, income_tier: s.income_tier, income_pct: s.income_pct, asset_pct: s.asset_pct, wealth: wealthOf(data, { ...s, income_pct: s.wealth_income_pct ?? s.income_pct, class: h.class }, prev) };
}

/** 연간 결산: 경기 → 모든 계산 대상 가구 */
function settleYear(state, ctx) {
  const E2 = econ(state);
  const data = ctx.data;
  const mrng = createRng(E2.market.rng);
  const prevMarket = { ...E2.market };
  const m = stepMarket(data, E2.market, mrng);
  E2.market = { ...m, rng: E2.market.rng };
  const heroAge = heroAgeAt(ctx);
  let heroResult = null;
  for (const [id, h] of Object.entries(E2.households)) {
    if (h.personal) {
      // 개인 가구(세션 7③): 돈 흐름은 money가 달마다 계산했다 — 대차대조표를 옮겨 적고 요약만
      syncPersonal(state, ctx, h);
      h.history.push({ year: m.year, income: h.earners[0].income, net: h.summary.net });
      if (h.history.length > 100) h.history.shift();
      continue;
    }
    const before = h.summary ?? summarize(data, h, m.year - 1);
    const r = settleHousehold(data, h, m, createRng(h.rng));
    h.summary = summarize(data, h, m.year);
    if (id !== HERO && ctx.has('npc.setEconomy')) {
      const view = npcView(data, h, h.view_wealth ?? ctx.select('npc.home', id)?.wealth ?? null);
      h.view_wealth = view.wealth;
      // 주인공과 같은 규칙: 사회적 배경은 social_rank_age 때의 부모 가구 값으로 고정
      if (!h.social) {
        const age = ctx.has('npc.brief') ? ctx.select('npc.brief', id)?.age : null; // 정수 나이(npc.person과 같은 값, 능력치 계산 없이)
        if (age != null && age >= E(ctx).social_rank_age) h.social = socialOf(ctx.select('npc.home', id) ?? {}, { wealth: view.wealth, asset_pct: view.asset_pct, tenure: h.tenure });
      }
      if (h.social) view.social = h.social;
      ctx.dispatch('npc.setEconomy', { id, view });
    }
    h.history.push({ year: m.year, income: r.income, net: h.summary.net });
    if (h.history.length > 100) h.history.shift();
    if (id === HERO) heroResult = { before, r };
  }
  if (heroResult) heroSettled(state, ctx, heroResult, prevMarket, heroAge);
  ctx.emit('economy_settled', { year: m.year, cycle: m.cycle });
}

/** 주인공 가구 결산 뒤: 개인 돈(용돈·세뱃돈), family 요약, 결산 로그(큰 변화면 카드) */
function heroSettled(state, ctx, { before, r }, prevMarket, heroAge) {
  const data = ctx.data;
  const E2 = econ(state);
  const h = E2.households[HERO];
  const year = E2.market.year;
  const cfg = E(ctx);
  // 개인 돈: 용돈·세뱃돈(가구 → 개인 이전). 쓰고 남은 몫만 저축
  const person = E2.people[HERO];
  if (person && person.household === HERO) {
    const d = ctx.select('family.info').income_decile ?? 5;
    const allowance = round(interp(cfg.allowance.monthly, heroAge) * 12 * interp(cfg.allowance.decile_mult, d));
    const gift = round(interp(cfg.new_year_money.by_age, heroAge) * interp(cfg.new_year_money.decile_mult, d));
    if (gift > 0) {
      person.cash += round(gift * cfg.new_year_money.save);
      pushTransfer(state, ctx, { year, kind: 'new_year_money', from: HERO, to: 'hero', amount: gift });
    }
    if (allowance > 0) {
      person.cash += round(allowance * cfg.allowance.save);
      pushTransfer(state, ctx, { year, kind: 'allowance', from: HERO, to: 'hero', amount: allowance });
    }
  }
  // 부모 고용 변화 → family(직업 이름)
  const jobs = {};
  const none = data['defs/family'].household.none_job;
  for (const ev of r.events) {
    const e = h.earners.find((x) => x.role === ev.role);
    if (ev.id === 'job_loss') jobs[ev.role] = { employment: 'none', job: none.unemployed };
    else if (ev.id === 'retired') jobs[ev.role] = { employment: 'none', job: cfg.career.retired_job };
    else if (ev.id === 'reemployed') jobs[ev.role] = { employment: e.employment, job: e.job };
  }
  const famBefore = { income_decile: ctx.select('family.info').income_decile, wealth: ctx.select('family.info').wealth, class: ctx.select('family.info').class };
  pushFinances(state, ctx, Object.keys(jobs).length ? { jobs } : {});
  freezeSocial(state, ctx, heroAge);
  const f = ctx.select('family.info');
  const s = h.summary;
  const netChange = s.net - before.net;
  const big =
    (Math.abs(netChange) >= cfg.summary.min_net_change && Math.abs(netChange) >= Math.abs(before.net) * cfg.summary.net_change) ||
    Math.abs(f.income_decile - famBefore.income_decile) >= cfg.summary.decile_change ||
    f.wealth !== famBefore.wealth ||
    f.class !== famBefore.class ||
    r.events.some((e) => cfg.summary.big_events.includes(e.id));
  E2.last = {
    year, income: r.income, income_before: before.monthly_income ? round((before.monthly_income / MANWON) * 12) : null, net: s.net, net_before: before.net,
    decile_from: famBefore.income_decile, decile_to: f.income_decile, wealth_from: famBefore.wealth, wealth_to: f.wealth,
    class_from: famBefore.class, class_to: f.class, events: r.events, cycle: E2.market.cycle, cycle_from: prevMarket.cycle, big,
  };
  ctx.log({ type: 'economy_settlement', id: big ? 'big' : 'quiet', ...E2.last });
}

// ── 가정 변화(family_change) → 대차대조표 ──
const LADDER_TENURE = { own: 'own', jeonse: 'jeonse', monthly: 'monthly' };
function rehouse(data, h, housing, tenure, city) {
  const B = BS(data);
  const c = h.comp;
  const lvl = (cid) => clamp((cityById(data, cid)?.housing ?? 3) - 1, 0, B.home.price_by_level.length - 1);
  const price = (cid, type) => B.home.price_by_level[lvl(cid)] * (B.home.type_mult[type] ?? 1);
  // 지금 집 정리: 자가면 팔고(주담대 중 투자 부동산 몫 빼고 상환), 보증금은 돌려받는다
  const homeLoan = Math.max(0, c.mortgage - (c.realty_loan ?? 0));
  let cash = c.home + c.home_deposit - homeLoan - c.jeonse_loan;
  const ratio = h.tenure === 'own' && c.home ? c.home / price(h.city, h.housing) : 1;
  c.home = 0;
  c.home_deposit = 0;
  c.mortgage -= homeLoan;
  c.jeonse_loan = 0;
  const value = price(city, housing) * clamp(ratio, 0.5, 2);
  if (tenure === 'own') {
    c.home = round(value);
    cash -= value;
  } else if (tenure === 'jeonse') {
    c.home_deposit = round(Math.min(value * B.home.jeonse_ratio, Math.max(0, cash) + value * B.home.jeonse_ratio * 0.6));
    cash -= c.home_deposit;
  } else {
    c.home_deposit = round(Math.min(Math.max(0, cash), B.home.monthly_deposit[1]));
    cash -= c.home_deposit;
  }
  // 남으면 금융자산, 모자라면 주담대(자가)·전세대출·신용대출
  if (cash >= 0) c.financial += round(cash);
  else if (tenure === 'own') c.mortgage += round(-cash);
  else if (tenure === 'jeonse') c.jeonse_loan += round(-cash);
  else c.credit += round(-cash);
  Object.assign(h, { housing, tenure, city, region: cityById(data, city)?.region ?? h.region });
}

function change(state, op, ctx) {
  const h = econ(state).households[HERO];
  if (!h) return;
  const data = ctx.data;
  const c = h.comp;
  if (op.left) h.earners = h.earners.filter((e) => e.role !== op.left);
  if (op.employment) {
    const map = typeof op.employment === 'object' ? op.employment : { [h.earners.find((e) => e.primary)?.role ?? 'father']: op.employment };
    for (const [role, type] of Object.entries(map)) {
      const e = h.earners.find((x) => x.role === role);
      if (!e) continue;
      if (type === 'none') {
        if (e.status === 'working') e.last_income = e.income;
        e.income = 0;
        e.status = 'unemployed';
      } else {
        e.employment = type;
        if (e.status !== 'working') {
          e.status = 'working';
          e.income = e.last_income;
        }
      }
    }
  } else if (op.income_mult != null) for (const e of h.earners) if (e.status === 'working') e.income = round(e.income * op.income_mult);
  if (op.assets_mult != null) for (const k of componentIds(data).concat('realty_loan')) c[k] = round((c[k] ?? 0) * op.assets_mult);
  if (op.assets_add != null) {
    c.financial += op.assets_add;
    if (c.financial < 0) {
      c.credit += -c.financial;
      c.financial = 0;
    }
  }
  if (op.debt_add != null) c.credit = Math.max(0, c.credit + op.debt_add);
  const fam = ctx.select('family.info');
  if (fam.housing !== h.housing || fam.tenure !== h.tenure || fam.city !== h.city) rehouse(data, h, fam.housing, LADDER_TENURE[fam.tenure] ?? 'monthly', fam.city);
  h.members = 1 + (ctx.has('family.members') ? ctx.select('family.members').length : 0);
  pushFinances(state, ctx);
}

/** 이전: 부모 가구 ↔ 주인공 개인 돈. amount(만 원) > 0. 독립한 뒤에도 부모 가구(hero)와 주고받는다 */
function transfer(state, { kind = 'gift', amount = 0, to = 'person' }, ctx) {
  const E2 = econ(state);
  const h = E2.households[HERO];
  const p = E2.people[HERO];
  if (!h || !p || !amount) return;
  const toPerson = to === 'person';
  const amt = round(amount);
  if (toPerson) {
    h.comp.financial -= amt;
    if (h.comp.financial < 0) {
      h.comp.credit += -h.comp.financial;
      h.comp.financial = 0;
    }
    p.cash += amt;
  } else {
    const pay = Math.min(p.cash, amt);
    p.cash -= pay;
    h.comp.financial += pay;
  }
  pushTransfer(state, ctx, { year: curYear(state, ctx), kind, from: toPerson ? h.id : 'hero', to: toPerson ? 'hero' : h.id, amount: amt });
  pushFinances(state, ctx);
}

/** 독립 훅(분가·결혼·자취). 세션 7③: 분가하면 개인 가구(personal — 결산 대신 money 시스템의 개인 대차대조표를 옮겨 적는다)를 만들고,
 *  사회적 배경(15.6 social)을 그 가구 기준으로 바꾼다. 개인 현금은 그대로 people.hero.cash(money가 쓴다) */
function independence(state, { kind }, ctx) {
  const E2 = econ(state);
  const p = E2.people[HERO];
  if (!p) return;
  const year = curYear(state, ctx);
  p.independence = { kind, year };
  if (kind === 'dorm') p.partial = true;
  else if (!E2.households.hero_own) {
    const id = 'hero_own';
    const comp = Object.fromEntries(componentIds(ctx.data).map((k) => [k, 0]));
    comp.realty_loan = 0;
    E2.households[id] = {
      id, personal: true, since_year: year, head_birth_year: year - Math.round(heroAgeAt(ctx)), earners: [{ role: 'self', primary: true, employment: 'regular', status: 'working', income: 0, last_income: 0, birth_year: year - Math.round(heroAgeAt(ctx)), job_asset_type: null, job: null }],
      comp, housing: 'monthly_rent', tenure: 'monthly', city: state.family.city, region: state.family.region, class: 'normal',
      members: 1, pension: 0, transfer_income: 0, rng: { a: normalizeSeed(`${E2.seed}:${id}`) }, settled: 0, history: [], summary: null,
    };
    p.household = id;
    syncPersonal(state, ctx, E2.households[id]);
    pushFinances(state, ctx);
  }
  ctx.emit('household_split', { kind, household: p.household });
}

/** 개인 가구: money·housing이 가진 개인 대차대조표·소득·주거를 옮겨 적고 요약·사회적 배경(15.6)을 다시 계산 */
function syncPersonal(state, ctx, h) {
  const data = ctx.data;
  if (ctx.has('money.sheet')) h.comp = { ...h.comp, ...ctx.select('money.sheet') };
  const gross = ctx.has('money.gross') ? ctx.select('money.gross') : 0;
  h.earners[0].income = Math.round(gross);
  h.earners[0].status = gross > 0 ? 'working' : 'unemployed';
  if (ctx.has('housing.residence')) {
    const r = ctx.select('housing.residence');
    h.tenure = r.tenure === 'parents' ? 'monthly' : r.tenure;
    h.housing = r.family_housing ?? h.housing;
    if (r.city) {
      h.city = r.city;
      h.region = cityById(data, r.city)?.region ?? h.region;
    }
  }
  h.summary = summarize(data, h, econ(state).market.year ?? curYear(state, ctx));
  const view = npcView(data, h, h.view_wealth ?? null);
  h.view_wealth = view.wealth;
  const p = econ(state).people[HERO];
  // 15.6 전환: 본인 가구 배경으로 바꾸되, 독립 직후엔 출신 배경 비중이 크다(독립 연수에 따라 balance.economy.personal_social.origin_weight).
  // NPC는 아직 본인 가구가 없어 출신 배경 고정 → 주인공만 즉시 바꾸면 성인 동질성(11.7)이 비대칭으로 무너진다.
  p.social_origin ??= p.social ?? socialOf(ctx.select('family.info'));
  const O = p.social_origin;
  const PS = E(ctx).personal_social;
  const years = Math.max(0, (curYear(state, ctx) ?? 0) - (h.since_year ?? curYear(state, ctx)));
  const ow = PS ? interp(PS.origin_weight, years) : 0;
  const own = socialOf({ wealth: view.wealth, class: h.class, asset_pct: view.asset_pct, tenure: h.tenure, network: state.family?.network ?? 0 });
  p.social = ow <= 0 ? own : {
    ...own,
    wealth: Math.round(ow * O.wealth + (1 - ow) * own.wealth),
    asset_pct: O.asset_pct == null || own.asset_pct == null ? own.asset_pct : ow * O.asset_pct + (1 - ow) * own.asset_pct,
    class: ow >= 0.5 ? O.class : own.class,
  };
}

/** 조건식 대상 가구: 스코프가 NPC면 그 NPC 가구, 아니면 주인공이 속한 가구 */
function scopedHousehold(state, ctx) {
  const E2 = econ(state);
  const id = scopeOf(ctx);
  if (id && E2.households[id]) return E2.households[id];
  if (id && state.npc?.people?.[id]) return null;
  return E2.households[E2.people[HERO]?.household ?? HERO] ?? null;
}

// ── 스키마 ──
const curve = { type: 'array', items: { type: 'array', items: { type: 'number' } } };
const schemas = () => ({
  'balance.economy': {
    type: 'object',
    required: ['settle_calendar', 'social_rank_age', 'market', 'career', 'spending', 'rates', 'repay', 'stock_share', 'allowance', 'new_year_money', 'summary', 'transfers_max'],
    properties: {
      settle_calendar: { type: 'string' },
      market: {
        type: 'object',
        required: ['start', 'cycles', 'house_sd', 'stock_sd', 'item_sd', 'business_sd', 'region_beta'],
        properties: {
          cycles: {
            type: 'array',
            items: { type: 'object', required: ['id', 'name', 'next', 'house', 'stock'], properties: { id: { type: 'string', id: 'economy_cycle' }, next: { type: 'object', values: { type: 'number', min: 0 } } } },
          },
          region_beta: { type: 'object', values: { type: 'number' } },
        },
      },
      career: { type: 'object', required: ['raise_by_age', 'noise', 'promotion', 'job_loss', 'business_fail_equity', 'business_fail_income', 'reemploy', 'retire', 'pension', 'retired_job'], properties: { raise_by_age: curve, retire: curve } },
      spending: { type: 'object', required: ['rate', 'min_base', 'min_member', 'monthly_rent_by_level'], properties: { rate: curve } },
      rates: { type: 'object', values: { type: 'number' } },
      repay: { type: 'object', values: { type: 'number', min: 0, max: 1 } },
      stock_share: curve,
      allowance: { type: 'object', required: ['monthly', 'decile_mult', 'save'] },
      new_year_money: { type: 'object', required: ['by_age', 'decile_mult', 'save'] },
      summary: { type: 'object', required: ['net_change', 'min_net_change', 'decile_change', 'big_events'] },
      transfers_max: { type: 'integer', min: 1 },
    },
  },
});

export default {
  id: 'economy',
  order: 3,
  schemas,

  initState(state, ctx) {
    if (!state.economy) {
      const cfg = E(ctx);
      const year = curYear(state, ctx);
      state.economy = {
        seed: ctx.rng.int(0, 2 ** 31),
        market: { year, cycle: cfg.market.start, house: 1, stock: 1, rng: null },
        households: {},
        people: { [HERO]: { cash: 0, household: HERO, independence: null, partial: false } },
        transfers: [],
        last: null,
      };
      state.economy.market.rng = { a: normalizeSeed(`${state.economy.seed}:market`) };
      if (state.family?.members) {
        state.economy.households[HERO] = heroHousehold(state, ctx);
        pushFinances(state, ctx, {}, { hysteresis: false });
        freezeSocial(state, ctx, 0);
      }
    }
    const E2 = state.economy;
    E2.people ??= { [HERO]: { cash: 0, household: HERO, independence: null, partial: false } };
    E2.transfers ??= [];
    E2.households ??= {};
  },

  on: {
    game_started(state, payload, ctx) {
      for (const id of Object.keys(state.npc?.people ?? {})) if (state.npc.people[id].met) registerNpc(state, ctx, id);
    },
    npc_met(state, { id }, ctx) {
      registerNpc(state, ctx, id);
    },
    calendar_event(state, { id }, ctx) {
      if (id === E(ctx).settle_calendar) settleYear(state, ctx);
    },
    // 주인공이 번 돈(아르바이트 등, 세션 7①): 개인 돈에 더한다(만 원)
    income_earned(state, { amount }, ctx) {
      const me = econ(state).people[HERO];
      if (me && amount) me.cash = Math.round((me.cash + amount) * 10) / 10;
    },
    // 주인공 개인 돈 지출(창업 자본 등, 세션 7②). 생활비·소비 세부는 세션 7③
    money_spent(state, { amount }, ctx) {
      const me = econ(state).people[HERO];
      if (me && amount) me.cash = Math.round((me.cash - amount) * 10) / 10;
    },
  },

  selectors: {
    /** 가구 { id, comp, totals, income: { labor, rent, pension, total }, summary, earners, tenure, housing } | null. id 생략 = 주인공이 속한 가구 */
    household(state, ctx, id) {
      const E2 = econ(state);
      const h = E2.households[id ?? E2.people[HERO]?.household ?? HERO];
      if (!h) return null;
      return { id: h.id, comp: h.comp, totals: sheetTotals(ctx.data, h.comp), income: householdIncome(ctx.data, h), summary: h.summary, earners: h.earners, tenure: h.tenure, housing: h.housing, history: h.history };
    },
    /** 개인 돈 { cash(만 원), household, independence, partial } */
    person: (state) => econ(state).people[HERO] ?? null,
    /** 이전 기록(최근 n개, 기본 전부) */
    transfers: (state, ctx, n) => (n ? econ(state).transfers.slice(-n) : econ(state).transfers),
    market: (state) => econ(state).market,
    /** 최근 주인공 가구 결산 요약 */
    last: (state) => econ(state).last,
    /** NPC 가구 결산 요약(한 번 이상 결산된 뒤에만) — npc.home이 겹쳐 쓴다 */
    npcSummary(state, ctx, id) {
      const h = econ(state).households[id];
      return h?.settled ? npcView(ctx.data, h) : null;
    },
  },

  actions: {
    /** family_change의 돈 부분: { income_mult, employment, assets_add, assets_mult, debt_add, left } (만 원). 주거·도시는 family 값을 따라간다 */
    change: (state, op, ctx) => change(state, op, ctx),
    /** 이전 { kind, amount(만 원), to: 'person'|'household' } */
    transfer: (state, payload, ctx) => transfer(state, payload, ctx),
    /** 독립 훅 { kind: 'move_out'|'marriage'|'dorm' } — housing 시스템이 첫 독립 때 부른다 */
    independence: (state, payload, ctx) => independence(state, payload, ctx),
    /** 개인 현금 더하기·빼기 { amount }(만 원) — money 시스템이 생활비·투자·대출로 쓴다(세션 7③) */
    adjustCash(state, { amount }) {
      const me = econ(state).people[HERO];
      if (me && amount) me.cash = Math.round((me.cash + amount) * 10) / 10;
    },
    /** 결산 한 번(디버그·테스트) */
    settle: (state, payload, ctx) => settleYear(state, ctx),
  },

  conditions: {
    // { "household_net_worth": ">=100000" } 가구 순자산(만 원). NPC 스코프면 그 사람의 부모 가구
    household_net_worth(state, arg, ctx) {
      const h = scopedHousehold(state, ctx);
      return !!h && compare(round(sheetTotals(ctx.data, h.comp).net), arg);
    },
    // { "personal_money": ">=100" } 주인공 개인 돈(만 원)
    personal_money: (state, arg) => compare(round(econ(state).people[HERO]?.cash ?? 0), arg),
    // { "asset_component": "realty" } / ["realty", "business"](하나라도) / { "realty": true, "mortgage": false }
    asset_component(state, arg, ctx) {
      const h = scopedHousehold(state, ctx);
      if (!h) return false;
      if (typeof arg === 'string' || Array.isArray(arg)) return [].concat(arg).some((k) => (h.comp[k] ?? 0) > 0);
      return Object.entries(arg).every(([k, v]) => ((h.comp[k] ?? 0) > 0) === !!v);
    },
    // { "economy_cycle": "recession" } / ["boom", "normal"]
    economy_cycle: (state, arg) => [].concat(arg).includes(econ(state).market.cycle),
  },

  effects: {
    // { "transfer": { "kind": "tuition", "amount": 400 } } 가구 → 주인공 개인(만 원). to: "household"면 반대
    transfer: (state, arg, ctx) => transfer(state, arg, ctx),
  },
};
