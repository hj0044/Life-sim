// money: 개인 돈(DESIGN 14.12-3·5·7, 15.1·15.5, 세션 7③). order 188 — jobs(185)·partTime(186)이 같은 날짜 변화에서 월급을 준 뒤 생활비를 뺀다(현금은 economy people.hero.cash).
//
// state.money = {
//   savings, stocks,                          // 예적금·주식(만 원). 현금은 economy people.hero.cash(economy.adjustCash로만 바꾼다)
//   ratio: { cash, savings, stock } | null,    // 투자 비율(null = 아직 안 정함 → 기본값). 해마다 새해 결산 때 맞춘다
//   loans: { credit, jeonse, mortgage, business }, // 개인 대출(만 원). 금리는 balance.economy.rates. business = 창업 사업대출(원리금 균등 business_years)
//   subscription: { since: 날짜 | null },     // 청약 통장(납입 시작)
//   benefit: { until: 날짜, monthly } | null, // 실업급여
//   lower_offered: 구직 기간 키 | null,        // 기준 낮추기 제안을 한 구직 기간(한 번만)
//   year: { gross, net, tax, living, rent, interest, benefit, support, contrib, rental },  // 올해 누적(나 탭 돈 카드)
//   last_year: 같은 모양 | null, history: [{ year, net_worth }], first: { support_age, credit_age },
// }
// - 세금: 연봉(세전) → 실수령 = 세전 × (1 − 실효율 tax(세전)). jobs가 월급을 줄 때 money.takeHome으로 계산한다(14.12-5).
// - 생활비(달마다): 일하는(또는 실업급여) 성인만. 부모님 집이면 with_parents(+ 가구에 생활비 contrib_share — economy.transfer),
//   독립이면 alone(도시 집값 수준) + 월세(housing.residence). 복무 중(집 밖)엔 없다.
// - 모자라면(현금 < 0): 예적금 → 주식 → 부모 가구 지원(가구 금융자산이 넉넉하면, economy.transfer support) → 신용대출(한도) 순서.
// - 실업급여(14.12-7): 비자발 퇴사(eligible)면 근속연수만큼 달마다. 구직이 lower_after_months 넘게 길면 evt_money_lower_bar(공고 기준 낮추기).
// - 해마다(economy_settled): 예적금 이자·주가 수익 → 투자 비율 맞추기(현금은 생활비 cash_min_months치 이상).
// - 대출 한도(15.5 단순): 신용 = 세전 × credit_income_mult(최소 credit_min), 전세 = min(보증금 × jeonse_ratio, jeonse_max, 세전 × jeonse_income_mult),
//   주담대 = min(시세 × LTV(첫 집·그 외), DSR × 실수령 ÷ 원리금 계수(mortgage_years, 금리)).
// - 청약(단순 가점): housing이 공고 이벤트를 띄우고 money.subscriptionScore·subscriptionChance를 읽는다.
import { compare, inList } from '../core/conditions.js';
import { interp, clamp } from '../core/curves.js';
import { addMonths, cmpDate, daysBetween } from '../core/dates.js';

const BM = (ctx) => ctx.data.balance.money;
const RATES = (ctx) => ctx.data.balance.economy.rates;
const round1 = (x) => Math.round(x * 10) / 10;
const round = (x) => Math.round(x);
const money = (state) => state.money;
const emptyYear = () => ({ gross: 0, net: 0, tax: 0, living: 0, rent: 0, interest: 0, benefit: 0, support: 0, contrib: 0, rental: 0, credit: 0 });

const cash = (ctx) => (ctx.has('economy.person') ? ctx.select('economy.person')?.cash ?? 0 : 0);
const addCash = (ctx, amount) => amount && ctx.dispatch('economy.adjustCash', { amount: round1(amount) });

/** 실효세율(세금 + 4대 보험) */
export const taxRate = (M, gross) => clamp(interp(M.tax, gross), 0, 0.9);
export const takeHome = (M, gross) => round1(gross * (1 - taxRate(M, gross)));
/** 원리금 계수(연): 대출 1당 해마다 갚는 돈 */
export const annuity = (rate, years) => (rate <= 0 ? 1 / years : rate / (1 - (1 + rate) ** -years));

function grossNow(state, ctx) {
  const job = ctx.has('jobs.job') ? ctx.select('jobs.job') : null;
  if (!job || job.leave) return 0;
  return Math.max(0, ctx.select('jobs.card')?.salary ?? job.pay ?? 0);
}

/** 대출 한도 { kind: 'credit'|'jeonse'|'mortgage', deposit?, price?, first? } → 만 원(이미 빌린 것 빼지 않음 — credit만 뺀다) */
function loanLimit(state, ctx, { kind, deposit = 0, price = 0, first = true, gross = grossNow(state, ctx) }) {
  const L = BM(ctx).loans;
  // 부부 합산 소득(세션 8-1): 전세대출·주담대는 맞벌이(동거 중 일하는) 배우자 세전 연봉을 더한다. 신용대출은 개인
  if (kind !== 'credit' && ctx.has('marriage.spouseGross')) gross += ctx.select('marriage.spouseGross');
  if (kind === 'credit') return Math.max(0, Math.max(L.credit_min, gross * L.credit_income_mult) * ratingOf(state, ctx).limit - money(state).loans.credit);
  if (kind === 'jeonse') return gross > 0 ? round(Math.min(deposit * L.jeonse_ratio, L.jeonse_max, gross * L.jeonse_income_mult)) : 0;
  if (kind === 'mortgage') {
    const net = takeHome(BM(ctx), gross);
    const dsr = (L.dsr * net) / annuity(RATES(ctx).mortgage, L.mortgage_years);
    return gross > 0 ? round(Math.min(price * (first ? L.ltv.first : L.ltv.other), dsr)) : 0;
  }
  return 0;
}

// ── 빚 위기(DESIGN 14.17-8, 세션 7④): 신용 한도까지 빌려도 모자라면 연체 → 신용 하락 → 선택(주거 하향·개인회생·부모 지원·버티기) ──
const DEBT = (ctx) => BM(ctx).debt ?? null;
const newDebt = () => ({ months: 0, since: null, rating: 'normal', rating_since: null, clean_months: 0, offered: null, offered_at: 0, penalty: 0, rehab: null });
/** 지금 신용 등급 정의 { id, limit(신용대출 한도 배율), rate_add(금리 가산) } */
function ratingOf(state, ctx) {
  const D = DEBT(ctx);
  const id = money(state).debt?.rating ?? 'normal';
  return { id, limit: 1, rate_add: 0, ...(D?.ratings?.[id] ?? {}) };
}
/** 메우지 못한 부족분(만 원) — 현금이 음수인 만큼 */
const shortOf = (ctx) => Math.max(0, -cash(ctx));
function setRating(state, ctx, id) {
  const d = money(state).debt;
  if (d.rating === id) return;
  ctx.log({ type: 'money_credit', id, from: d.rating });
  d.rating = id;
  d.rating_since = { ...state.time.date };
  d.clean_months = 0;
}
/** 연체 기간 끝(부족분이 기준 아래로 — 달 정산이든 위기 선택 직후든 같은 곳에서) */
function endOverdue(ctx, d) {
  if (!d.months) return;
  ctx.log({ type: 'money_overdue', id: 'end', months: Math.round(d.months) });
  Object.assign(d, { months: 0, since: null, offered: null, offered_at: 0, penalty: 0 });
}
/**
 * 달마다(flow 끝): 개인회생 변제 → 연체 누적·연체 이자 → 신용 하락 → 위기 선택(crisis_months에, 연체가 이어지면 reoffer_months마다 다시) → 연체 없이 지나면 신용 회복.
 * 연체 이자는 단리: 부족분 중 이미 붙은 연체 이자(penalty)를 뺀 원금에만 붙는다(세션 7④ 검수 74-02 — 복리로 수십 년 불어나던 것)
 */
function debtTick(state, ctx, m) {
  const D = DEBT(ctx);
  if (!D) return;
  const S = money(state);
  const d = (S.debt ??= newDebt());
  if (d.rehab) {
    const p = Math.min(d.rehab.left, d.rehab.monthly * m);
    addCash(ctx, -p);
    d.rehab.left = round1(d.rehab.left - p);
    if (d.rehab.left <= 0.05) {
      d.rehab = null;
      ctx.log({ type: 'money_rehab', id: 'done' });
    }
  }
  const short = shortOf(ctx);
  if (short > D.min_short) {
    if (!d.months) {
      d.since = { ...state.time.date };
      ctx.log({ type: 'money_overdue', id: 'start', amount: round(short) });
    }
    d.months = round1(d.months + m);
    d.clean_months = 0;
    const pen = Math.max(0, short - (d.penalty ?? 0)) * D.overdue_rate / 12 * m;
    addCash(ctx, -pen);
    d.penalty = round1((d.penalty ?? 0) + pen);
    S.year.interest += pen;
    if (d.months >= D.drop_months && d.rating === 'normal') setRating(state, ctx, 'low');
    const key = `${d.since.year}-${d.since.month}`;
    const again = d.offered === key && D.reoffer_months && d.months >= (d.offered_at ?? 0) + D.reoffer_months;
    if (d.months >= D.crisis_months && (d.offered !== key || again)) {
      d.offered = key;
      d.offered_at = d.months;
      const vars = { short_won: round(shortOf(ctx) + S.loans.credit + (d.rehab?.left ?? 0)) };
      if (!(ctx.has('events.pending') && ctx.dispatch('events.trigger', { id: D.event, vars })?.ok)) debtChoose(state, ctx, debtAuto(state, ctx));
    }
    return;
  }
  endOverdue(ctx, d);
  if (d.rating !== 'normal' && !d.rehab) {
    d.clean_months = round1(d.clean_months + m);
    const back = D.ratings[d.rating]?.recover_months;
    if (back != null && d.clean_months >= back) setRating(state, ctx, 'normal');
  }
}
/** 위기 선택지 중 지금 열린 것 */
function debtOptions(state, ctx) {
  const D = DEBT(ctx);
  const out = { endure: true, rehab: true };
  if (ctx.has('housing.downgradeOption') && ctx.select('housing.downgradeOption')) out.downgrade = true;
  const parents = ctx.has('economy.household') ? ctx.select('economy.household', 'hero') : null;
  if (parents && parents.comp.financial * D.parents.share >= D.min_short) out.parents = true;
  return out;
}
/** 자동 결정: 부모 지원 → 주거 하향 → 개인회생(빚이 연 소득의 rehab.auto_ratio배 이상) → 버티기 */
function debtAuto(state, ctx) {
  const D = DEBT(ctx);
  const o = debtOptions(state, ctx);
  const total = shortOf(ctx) + money(state).loans.credit + (money(state).debt?.rehab?.left ?? 0);
  if (o.parents) return 'parents';
  if (o.downgrade) return 'downgrade';
  if (total >= Math.max(grossNow(state, ctx), D.rehab.min_income) * D.rehab.auto_ratio) return 'rehab';
  return 'endure';
}
/** 선택 반영 { "money": { "debt": "downgrade" | "rehab" | "parents" | "endure" } } */
function debtChoose(state, ctx, choice) {
  const D = DEBT(ctx);
  const S = money(state);
  const d = (S.debt ??= newDebt());
  if (choice === 'downgrade' && ctx.has('housing.downgrade')) {
    ctx.dispatch('housing.downgrade', { reason: 'debt' });
    cover(state, ctx);
  } else if (choice === 'parents') {
    const parents = ctx.has('economy.household') ? ctx.select('economy.household', 'hero') : null;
    const amount = Math.ceil(Math.min(shortOf(ctx) + S.loans.credit, (parents?.comp.financial ?? 0) * D.parents.share));
    if (amount > 0) {
      ctx.dispatch('economy.transfer', { kind: 'support', amount, to: 'person' });
      S.year.support += amount;
      S.first.support_age ??= state.time.age;
      const toCredit = Math.min(S.loans.credit, Math.max(0, cash(ctx)));
      if (toCredit > 0) {
        addCash(ctx, -toCredit);
        S.loans.credit = round1(S.loans.credit - toCredit);
      }
    }
    if (D.parents.status && ctx.has('status.change')) ctx.dispatch('status.change', D.parents.status);
  } else if (choice === 'rehab') {
    // 재신청(변제 중)은 남은 변제금까지 합쳐 다시 조정한다(74-03): 채무 합계 = 새 변제 잔액 + 탕감액
    const prev = d.rehab?.left ?? 0;
    const total = round1(shortOf(ctx) + S.loans.credit + prev);
    addCash(ctx, shortOf(ctx));
    S.loans.credit = 0;
    const left = round1(total * (1 - D.rehab.writeoff));
    d.rehab = { left, monthly: round1(left / D.rehab.months), total, writeoff: round1(total - left) };
    setRating(state, ctx, 'rehab');
    ctx.log({ type: 'money_rehab', id: prev ? 'restart' : 'start', amount: round(total), left: round(left), months: D.rehab.months, prev: round(prev) });
  }
  // 선택으로 부족분이 메워졌으면 그 연체는 끝(다음 부족은 새 연체 — 위기 선택도 다시 열린다, 74-02)
  if (shortOf(ctx) <= D.min_short) endOverdue(ctx, d);
  if (D[choice]?.status && choice !== 'parents' && ctx.has('status.change')) ctx.dispatch('status.change', D[choice].status);
  ctx.emit('debt_choice', { choice });
  return { ok: true };
}

/** 현금으로 내기: 현금 → 예적금 → 주식. 반환: 못 낸 몫(만 원) */
function pay(state, ctx, amount) {
  const S = money(state);
  let need = round1(amount);
  const c = Math.max(0, cash(ctx));
  const fromCash = Math.min(c, need);
  addCash(ctx, -fromCash);
  need = round1(need - fromCash);
  for (const k of ['savings', 'stocks']) {
    const d = Math.min(S[k], need);
    S[k] = round1(S[k] - d);
    need = round1(need - d);
  }
  return Math.max(0, need);
}

/** 개인 대차대조표(economy 개인 가구 comp와 같은 구성요소, 만 원) */
function sheet(state, ctx) {
  const S = money(state);
  const h = ctx.has('housing.assets') ? ctx.select('housing.assets') : { home: 0, home_deposit: 0, realty: 0, rent_deposit: 0 };
  return {
    home: h.home, home_deposit: h.home_deposit, realty: h.realty, business: 0,
    financial: round(Math.max(0, cash(ctx)) + S.savings + S.stocks),
    mortgage: round(S.loans.mortgage), jeonse_loan: round(S.loans.jeonse), business_loan: round(S.loans.business ?? 0), rent_deposit: h.rent_deposit,
    credit: round(S.loans.credit + Math.max(0, -cash(ctx)) + (S.debt?.rehab?.left ?? 0)), realty_loan: 0,
  };
}

function netWorth(state, ctx) {
  const c = sheet(state, ctx);
  return round(c.home + c.home_deposit + c.realty + c.financial - c.mortgage - c.jeonse_loan - c.business_loan - c.rent_deposit - c.credit);
}

/** 부족분 메우기: 예적금 → 주식 → 부모 가구 지원 → 신용대출 */
function cover(state, ctx) {
  const S = money(state);
  let need = -cash(ctx);
  if (need <= 0.05) return;
  for (const k of ['savings', 'stocks']) {
    const d = Math.min(S[k], need);
    if (d > 0) {
      S[k] = round1(S[k] - d);
      addCash(ctx, d);
      need = round1(need - d);
    }
  }
  if (need <= 0.05) return;
  const parents = ctx.has('economy.household') ? ctx.select('economy.household', 'hero') : null;
  if (parents && parents.comp.financial >= need * BM(ctx).support.min_cover) {
    ctx.dispatch('economy.transfer', { kind: 'support', amount: Math.ceil(need), to: 'person' });
    S.year.support += Math.ceil(need);
    S.first.support_age ??= state.time.age;
    return;
  }
  const lim = loanLimit(state, ctx, { kind: 'credit' });
  const d = Math.min(lim, Math.ceil(need));
  if (d > 0) {
    S.loans.credit = round1(S.loans.credit + d);
    addCash(ctx, d);
    S.year.credit += d;
    S.first.credit_age ??= state.time.age;
  }
}

/** 날짜가 지날 때: 생활비·월세·이자·상환·실업급여·임대소득 */
function flow(state, ctx, from, to) {
  const S = money(state);
  const days = daysBetween(from, to);
  if (days <= 0 || !state.time || (state.time.age ?? 0) < 18) return;
  const m = days / 30.44;
  const M = BM(ctx);
  const gross = grossNow(state, ctx);
  // 실업급여
  // 받는 날만: 이 기간 중 시작했으면 시작일부터, 끝났으면 끝난 날까지(세션 7 검수 S7-10 — 전환일 앞뒤를 나눠 계산)
  let benefit = 0;
  const bFrom = S.benefit?.since && cmpDate(S.benefit.since, from) > 0 ? S.benefit.since : from;
  const bTo = S.benefit && cmpDate(S.benefit.until, to) < 0 ? S.benefit.until : to;
  const bDays = S.benefit ? Math.max(0, daysBetween(bFrom, bTo)) : 0;
  if (S.benefit && bDays > 0) {
    benefit = round1(S.benefit.monthly * bDays / 30.44);
    ctx.emit('income_earned', { kind: 'unemployment', amount: benefit, source: 'benefit' });
    S.year.benefit += benefit;
  }
  if (S.benefit && cmpDate(to, S.benefit.until) >= 0) S.benefit = null;
  const netMonthly = takeHome(M, gross) / 12 + (benefit ? S.benefit?.monthly ?? 0 : 0);
  const res = ctx.has('housing.residence') ? ctx.select('housing.residence') : { tenure: 'parents', level: 3, rent: 0, away: false };
  if (!res.away) {
    if (res.tenure === 'parents') {
      if (netMonthly > 0) {
        const W = M.living.with_parents;
        const living = (W.base + W.share * netMonthly) * m;
        addCash(ctx, -living);
        S.year.living += living;
        const contrib = round1(W.contrib_share * netMonthly * m);
        if (contrib > 0 && cash(ctx) >= contrib) {
          ctx.dispatch('economy.transfer', { kind: 'living_contrib', amount: contrib, to: 'household' });
          S.year.contrib += contrib;
        }
      }
    } else {
      const A = M.living.alone;
      const living = (A.base_by_level[clamp(res.level - 1, 0, A.base_by_level.length - 1)] + A.share * netMonthly) * m;
      const rent = (res.rent ?? 0) * m;
      addCash(ctx, -(living + rent));
      S.year.living += living;
      S.year.rent += rent;
    }
  }
  // 세놓은 집 임대소득
  const rental = ctx.has('housing.rentalIncome') ? ctx.select('housing.rentalIncome') : 0;
  if (rental) {
    addCash(ctx, rental * m);
    S.year.rental += rental * m;
  }
  // 이자·상환(원금: 주담대 원리금 균등 근사, 신용대출은 여유 현금이 있으면 repay 비율)
  const R = RATES(ctx);
  const interest = (S.loans.credit * (R.credit + ratingOf(state, ctx).rate_add) + S.loans.jeonse * R.jeonse_loan + S.loans.mortgage * R.mortgage + (S.loans.business ?? 0) * R.business_loan) / 12 * m;
  if (interest > 0) {
    addCash(ctx, -interest);
    S.year.interest += interest;
  }
  if (S.loans.mortgage > 0) {
    const yearly = S.loans.mortgage * (annuity(R.mortgage, M.loans.mortgage_years) - R.mortgage);
    const p = Math.min(S.loans.mortgage, yearly / 12 * m);
    addCash(ctx, -p);
    S.loans.mortgage = round1(S.loans.mortgage - p);
  }
  // 사업대출: 폐업해도 남은 원리금은 계속 갚는다(세션 7 검수 S7-04)
  if (S.loans.business > 0) {
    const yearly = S.loans.business * (annuity(R.business_loan, M.loans.business_years) - R.business_loan);
    const p = Math.min(S.loans.business, yearly / 12 * m);
    addCash(ctx, -p);
    S.loans.business = round1(S.loans.business - p);
  }
  if (S.loans.credit > 0 && cash(ctx) > S.loans.credit) {
    const p = Math.min(S.loans.credit, S.loans.credit * ctx.data.balance.economy.repay.credit / 12 * m * 4);
    addCash(ctx, -p);
    S.loans.credit = round1(S.loans.credit - p);
  }
  cover(state, ctx);
  debtTick(state, ctx, m);
  lowerBarCheck(state, ctx);
}

/** 구직이 길어지면 기준 낮추기 제안(한 구직 기간에 한 번) */
function lowerBarCheck(state, ctx) {
  const S = money(state);
  if (!ctx.has('jobs.seek')) return;
  const st = ctx.select('jobs.status');
  if (!['unemployed', 'job_seeking'].includes(st)) return;
  const seek = ctx.select('jobs.seek');
  if (seek.lower || (seek.months ?? 0) < BM(ctx).unemployment.lower_after_months) return;
  const key = seek.since ? `${seek.since.year}-${seek.since.month}` : 'x';
  if (S.lower_offered === key) return;
  S.lower_offered = key;
  if (!(ctx.has('events.pending') && ctx.dispatch('events.trigger', { id: 'evt_money_lower_bar', vars: { months_n: seek.months } })?.ok)) {
    ctx.dispatch('jobs.lowerBar', { on: true });
  }
}

/** 해마다: 이자·주가 → 투자 비율 맞추기 → 올해 요약 */
function yearly(state, ctx) {
  const S = money(state);
  const R = RATES(ctx);
  const mk = ctx.has('economy.market') ? ctx.select('economy.market') : {};
  S.savings = round1(S.savings * (1 + R.deposit));
  S.stocks = round1(Math.max(0, S.stocks * (1 + (mk.stock_return ?? 0))));
  rebalance(state, ctx);
  S.last_year = { ...S.year, year: (state.time?.date?.year ?? 0) - 1 };
  S.year = emptyYear();
  S.history.push({ year: state.time?.date?.year ?? 0, net_worth: netWorth(state, ctx) });
  if (S.history.length > 100) S.history.shift();
}

function ratioOf(state, ctx) {
  return money(state).ratio ?? BM(ctx).invest.default;
}

function rebalance(state, ctx) {
  const S = money(state);
  const c = cash(ctx);
  const total = Math.max(0, c) + S.savings + S.stocks;
  if (total <= 0 || (state.time?.age ?? 0) < 18) return;
  const r = ratioOf(state, ctx);
  const res = ctx.has('housing.residence') ? ctx.select('housing.residence') : { tenure: 'parents', level: 3, rent: 0 };
  const minCash = res.tenure === 'parents' ? 0 : (BM(ctx).living.alone.base_by_level[clamp(res.level - 1, 0, 4)] + (res.rent ?? 0)) * BM(ctx).invest.cash_min_months;
  const wantCash = Math.min(total, Math.max(total * r.cash, minCash));
  const rest = total - wantCash;
  const sv = r.savings + r.stock > 0 ? r.savings / (r.savings + r.stock) : 1;
  S.savings = round1(rest * sv);
  S.stocks = round1(rest - S.savings);
  addCash(ctx, wantCash - Math.max(0, c));
}

/** 자동 결정: 첫 월급 때 성향으로 투자 비율·청약 통장 */
function autoSetup(state, ctx) {
  const S = money(state);
  if (S.ratio || !ctx.turnOptions?.auto) return;
  const A = BM(ctx).invest.auto_stock;
  const big5 = ctx.has('personality.big5') ? ctx.select('personality.big5') : {};
  const z = (k) => ((big5[k] ?? 50) - 50) / 50;
  const stock = clamp(A.base + A.openness * z('openness') + A.neuroticism * z('neuroticism'), A.min, A.max);
  const d = BM(ctx).invest.default;
  const sv = Math.round((1 - stock - d.cash) * 100) / 100;
  S.ratio = { cash: d.cash, savings: Math.max(0, sv), stock: Math.round(stock * 100) / 100 };
}

/** 청약 가점(단순) */
function subScore(state, ctx) {
  const S = money(state);
  const C = BM(ctx).subscription;
  const age = state.time?.age ?? 0;
  const homeless = ctx.has('housing.ownsHome') && ctx.select('housing.ownsHome') ? 0 : Math.min(C.homeless_max, Math.max(0, age - C.homeless_from_age) * C.homeless_per_year);
  const deps = ctx.has('housing.dependents') ? ctx.select('housing.dependents') : 0;
  const dependents = Math.min(C.dependents_max, C.dependents_base + C.dependents_per * deps);
  const months = S.subscription.since ? Math.max(0, (state.time.date.year - S.subscription.since.year) * 12 + state.time.date.month - S.subscription.since.month) : 0;
  const paid = Math.min(C.months_max, months ? Math.floor(months / 12) + 1 : 0);
  return { score: homeless + dependents + paid, homeless, dependents, paid, months };
}
function subChance(state, ctx, region) {
  const C = BM(ctx).subscription;
  const { score } = subScore(state, ctx);
  const cut = C.cutoff[region] ?? C.cutoff['수도권'];
  return round1((C.floor + (C.top - C.floor) / (1 + Math.exp(-(score - cut) / C.scale))) * 1000) / 1000;
}

function startBenefit(state, ctx, reason) {
  const U = BM(ctx).unemployment;
  if (!U.eligible.includes(reason)) return;
  const past = ctx.select('jobs.past').at(-1);
  if (!past) return;
  const years = daysBetween(past.start, past.end ?? state.time.date) / 365.2425;
  if (years < 0.5) return;
  const months = Math.round(interp(U.months_by_years, years));
  const monthly = round(clamp(((past.pay ?? 0) / 12) * U.replace, U.monthly_min, U.monthly_max));
  money(state).benefit = { since: { ...state.time.date }, until: addMonths(state.time.date, months), monthly, months };
  ctx.log({ type: 'money_benefit', months, monthly });
}

const schemas = {
  'balance.money': {
    type: 'object',
    required: ['tax', 'living', 'invest', 'unemployment', 'support', 'loans', 'subscription'],
    properties: {
      tax: { type: 'array', items: { type: 'array', items: { type: 'number' } } },
      living: { type: 'object', required: ['with_parents', 'alone'] },
      invest: { type: 'object', required: ['default', 'auto_stock', 'cash_min_months'] },
      unemployment: { type: 'object', required: ['eligible', 'replace', 'monthly_min', 'monthly_max', 'months_by_years', 'lower_after_months'] },
      loans: { type: 'object', required: ['credit_income_mult', 'credit_min', 'jeonse_ratio', 'jeonse_max', 'jeonse_income_mult', 'ltv', 'dsr', 'mortgage_years', 'business_years'] },
      subscription: { type: 'object', required: ['cutoff', 'scale', 'floor', 'top', 'discount', 'min_months', 'min_age'] },
      debt: {
        type: 'object', required: ['min_short', 'overdue_rate', 'drop_months', 'crisis_months', 'event', 'ratings', 'rehab', 'parents'],
        properties: {
          ratings: { type: 'object', required: ['low', 'rehab'], values: { type: 'object' } },
          rehab: { type: 'object', required: ['writeoff', 'months', 'auto_ratio', 'min_income'] },
          parents: { type: 'object', required: ['share'] },
        },
      },
    },
  },
};

export default {
  id: 'money',
  order: 188,
  schemas,

  initState(state) {
    state.money ??= {};
    const S = state.money;
    S.savings ??= 0;
    S.stocks ??= 0;
    S.ratio ??= null;
    S.loans ??= { credit: 0, jeonse: 0, mortgage: 0, business: 0 };
    S.loans.business ??= 0;
    S.subscription ??= { since: null };
    S.benefit ??= null;
    S.lower_offered ??= null;
    S.year ??= emptyYear();
    S.last_year ??= null;
    S.history ??= [];
    S.first ??= { support_age: null, credit_age: null };
    S.debt ??= newDebt();
  },

  on: {
    date_changed(state, { from, to }, ctx) {
      flow(state, ctx, from, to);
    },
    economy_settled(state, payload, ctx) {
      yearly(state, ctx);
    },
    income_earned(state, { kind, amount, gross }, ctx) {
      if (kind !== 'salary') return;
      const S = money(state);
      S.year.net += amount;
      S.year.gross += gross ?? amount;
      S.year.tax += (gross ?? amount) - amount;
    },
    job_started(state, payload, ctx) {
      const S = money(state);
      S.benefit = null;
      autoSetup(state, ctx);
      if (!S.subscription.since && ctx.turnOptions?.auto) S.subscription.since = { ...state.time.date };
    },
    job_ended(state, { reason }, ctx) {
      startBenefit(state, ctx, reason);
    },
  },

  selectors: {
    /** 빚 위기 상태 { months(연체 개월), rating, rating_name, rehab: { left, monthly } | null, options } (14.17-8) */
    debt: (state, ctx) => {
      const d = money(state).debt ?? newDebt();
      return { months: d.months, rating: d.rating, rating_name: DEBT(ctx)?.ratings?.[d.rating]?.name ?? '', rehab: d.rehab, options: debtOptions(state, ctx) };
    },
    /** 실수령 연봉(만 원) — 세전 연봉에서 */
    takeHome: (state, ctx, gross) => takeHome(BM(ctx), gross),
    taxRate: (state, ctx, gross) => taxRate(BM(ctx), gross),
    /** 돈 카드 { cash, savings, stocks, liquid, loans, net_worth, ratio, gross, net, benefit, year, last_year } */
    summary(state, ctx) {
      const S = money(state);
      const c = cash(ctx);
      const gross = grossNow(state, ctx);
      return {
        cash: round(c), savings: round(S.savings), stocks: round(S.stocks), liquid: round(Math.max(0, c) + S.savings + S.stocks),
        loans: { credit: round(S.loans.credit), jeonse: round(S.loans.jeonse), mortgage: round(S.loans.mortgage), business: round(S.loans.business ?? 0) },
        net_worth: netWorth(state, ctx), ratio: ratioOf(state, ctx), ratio_set: !!S.ratio,
        gross, net: takeHome(BM(ctx), gross), tax_rate: taxRate(BM(ctx), gross),
        benefit: S.benefit, year: S.year, last_year: S.last_year, subscription: S.subscription.since ? subScore(state, ctx) : null,
      };
    },
    liquid: (state, ctx) => Math.max(0, cash(ctx)) + money(state).savings + money(state).stocks,
    netWorth: (state, ctx) => netWorth(state, ctx),
    sheet: (state, ctx) => sheet(state, ctx),
    gross: (state, ctx) => grossNow(state, ctx),
    loans: (state) => money(state).loans,
    loanLimit: (state, ctx, arg) => loanLimit(state, ctx, arg),
    subscriptionScore: (state, ctx) => subScore(state, ctx),
    subscriptionChance: (state, ctx, region) => subChance(state, ctx, region),
    subscribed: (state) => !!money(state).subscription.since,
    history: (state) => money(state).history,
    first: (state) => money(state).first,
  },

  actions: {
    /** 투자 비율 { cash, savings, stock }(합 1로 맞춘다) — 바로 맞춘다 */
    setRatio(state, r, ctx) {
      const sum = (r.cash ?? 0) + (r.savings ?? 0) + (r.stock ?? 0);
      if (sum <= 0) return { ok: false };
      money(state).ratio = { cash: (r.cash ?? 0) / sum, savings: (r.savings ?? 0) / sum, stock: (r.stock ?? 0) / sum };
      rebalance(state, ctx);
      return { ok: true };
    },
    /** 청약 통장 만들기 */
    openSubscription(state, payload, ctx) {
      money(state).subscription.since ??= { ...state.time.date };
      return { ok: true };
    },
    /** 내기 { amount } → { ok, short } (현금 → 예적금 → 주식) */
    pay(state, { amount }, ctx) {
      const short = pay(state, ctx, amount);
      return { ok: short <= 0, short };
    },
    /**
     * 꼭 내야 하는 돈 { amount }: 현금 → 예적금 → 주식으로 내고, 못 낸 몫은 현금 음수 → 부족분 메우기(부모 지원·신용대출 한도·등급 안에서).
     * 그래도 남으면 연체로 넘어간다(빚 위기). 신용 한도·등급을 건너뛰는 직접 대출 대신 쓴다(세션 7④ 검수 74-02, 결혼·이혼·주거 정산).
     * 반환 { ok, short(못 낸 몫), borrowed(새 신용대출), left(메우고도 남은 부족분) }
     */
    charge(state, { amount }, ctx) {
      const short = pay(state, ctx, amount);
      if (short <= 0) return { ok: true, short: 0, borrowed: 0, left: 0 };
      const before = money(state).loans.credit;
      addCash(ctx, -short);
      cover(state, ctx);
      return { ok: false, short, borrowed: round1(money(state).loans.credit - before), left: shortOf(ctx) };
    },
    /** 받기 { amount } → 현금 */
    receive(state, { amount }, ctx) {
      addCash(ctx, amount);
      return { ok: true };
    },
    /** 빌리기 { kind: 'credit'|'jeonse'|'mortgage'|'business', amount } → 현금 */
    borrow(state, { kind, amount }, ctx) {
      if (amount <= 0) return { ok: true };
      money(state).loans[kind] = round1(money(state).loans[kind] + amount);
      addCash(ctx, amount);
      return { ok: true };
    },
    /** 갚기 { kind, amount } (현금에서, 모자라면 예적금·주식) → 실제로 갚은 몫 */
    repay(state, { kind, amount }, ctx) {
      const S = money(state);
      const a = Math.min(S.loans[kind], amount ?? S.loans[kind]);
      if (a <= 0) return { ok: true, paid: 0 };
      const short = pay(state, ctx, a);
      S.loans[kind] = round1(S.loans[kind] - (a - short));
      return { ok: short <= 0, paid: a - short };
    },
    /** 부족분 메우기 한 번(집을 옮긴 뒤 등) */
    cover: (state, payload, ctx) => cover(state, ctx),
  },

  conditions: {
    // { "net_worth": ">=10000" } 주인공 개인 순자산(만 원)
    net_worth: (state, arg, ctx) => compare(netWorth(state, ctx), arg),
    // { "unemployment_benefit": true } 실업급여 받는 중
    unemployment_benefit: (state, arg) => !!money(state)?.benefit === !!arg,
    // { "debt_option": "rehab" } 빚 위기 선택지가 지금 열려 있나(downgrade·parents는 형편에 따라) · { "credit_rating": "low" } 신용 등급
    debt_option: (state, arg, ctx) => [].concat(arg).some((x) => !!debtOptions(state, ctx)[x]),
    debt_auto: (state, arg, ctx) => inList(arg, debtAuto(state, ctx)),
    credit_rating: (state, arg) => inList(arg, money(state).debt?.rating ?? 'normal'),
    // { "personal_debt": ">=1000" } 개인 대출 합(만 원)
    personal_debt: (state, arg) => compare(round(Object.values(money(state).loans).reduce((a, b) => a + b, 0)), arg),
  },

  effects: {
    // { "money": { "lower_bar": true } } 구직 기준 낮추기(jobs.lowerBar)
    money(state, arg, ctx) {
      if (arg.lower_bar != null) ctx.dispatch('jobs.lowerBar', { on: !!arg.lower_bar });
      if (arg.debt) debtChoose(state, ctx, arg.debt);
    },
  },
};
