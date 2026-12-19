// housing: 주거·이사·독립(DESIGN 15B·14.12-2·14.12-8, 세션 7③). order 187 — jobs(185)가 직장(근무 도시)을 정한 뒤, money(188)가 생활비를 빼기 전.
//
// state.housing = {
//   home: null(부모님 집) | { city, type, tenure: 'monthly'|'jeonse'|'own', deposit, rent, price, start, end(계약 만기 | null), renewals, index },
//   rented_out: null | { city, type, deposit, price, index },   // 세놓은 내 집(발령 ③)
//   independent, independent_age, first_own_age, weekend(주말 부부),
//   pending: null | { kind: 'independence'|'move'|'renew'|'subscription', reason, city, options: { id: 시세 }, auto },
//   cooldown: 날짜 | null(독립 제안 거절 뒤), acc(점검 일수), sub_year(청약 공고 본 해),
//   history: [{ date, kind, reason, choice, city, type, tenure, age }],
// }
// - 거주 상태: 부모님 집이면 family(city·housing)를 그대로 쓴다. 복무 중(집 밖 복무)이면 away.
// - 통근: 거주 도시 ↔ 근무 도시(jobs.job.city), defs/housing commute 거리표. 길수록 스트레스(balance.housing.commute_stress_week)·초점 칸(조건 commute_minutes).
// - 이사는 늘 선택지로만(자동 이사 없음): 독립 제안(evt_home_independence), 근무지가 멀어짐(입사·발령 housing_choice_hook → evt_home_move:
//   ① 먼 통근 ② 이사 ③ 세놓고 세 들기(자가) ④ 주말 부부(기혼) ⑤ 발령 거절·이직), 계약 만기(evt_home_renew), 청약 공고(evt_home_subscription).
//   선택지 if = home_option(지금 열린 선택지), auto_if = home_option.plan(자동 결정 — 형편·성향 근사).
// - 돈: 보증금·매매는 money.pay(현금 → 예적금 → 주식), 모자라면 전세대출·주담대(한도 money.loanLimit)·신용대출. 월세·생활비는 money가 달마다.
// - 첫 독립: economy.independence({ kind: 'move_out' }) — 개인 가구(15.1)·사회적 배경(15.6) 전환.
// - 세션 8(신혼집·부모 모시기)은 같은 offer(kind, reason, city)·choose를 쓴다. NPC는 결과만(아직 없음).
// 로그: home_moved { reason, type, tenure, city, deposit, rent, price, first } · home_renewed · home_kept { reason, choice } · home_subscription { won, score, chance }
// 버스: home_moved { tenure, city, independent }
import { compare, inList } from '../core/conditions.js';
import { interp, clamp } from '../core/curves.js';
import { addYears, cmpDate, daysBetween } from '../core/dates.js';
import { quote, commuteMinutes, levelOf, cityDef, typeDef } from '../housing/quotes.js';
import { kindDef } from '../military/rules.js';

const BH = (ctx) => ctx.data.balance.housing;
const DH = (ctx) => ctx.data['defs/housing'];
const HS = (state) => state.housing;
const round = (x) => Math.round(x);
const index = (ctx) => (ctx.has('economy.market') ? ctx.select('economy.market')?.house ?? 1 : 1);
const fam = (ctx) => ctx.select('family.info') ?? {};
const job = (ctx) => (ctx.has('jobs.job') ? ctx.select('jobs.job') : null);
const sel = (ctx, k, ...a) => (ctx.has(k) ? ctx.select(k, ...a) : null);

/** 지금 사는 곳 { tenure, city, type, level, rent, deposit, away, family_housing } */
function residence(state, ctx) {
  const S = HS(state);
  const mil = sel(ctx, 'military.summary');
  const away = !!mil?.serving && !kindDef(ctx.data['defs/military'], mil.kind)?.lives_home;
  if (!S.home) {
    const f = fam(ctx);
    return { tenure: 'parents', city: f.city, type: DH(ctx).parents_type[f.housing] ?? 'apt', level: levelOf(ctx.data, f.city), rent: 0, deposit: 0, away, family_housing: f.housing };
  }
  const h = S.home;
  return { tenure: h.tenure, city: h.city, type: h.type, level: levelOf(ctx.data, h.city), rent: h.rent, deposit: h.deposit, away, family_housing: h.tenure === 'own' ? 'own_apt' : h.tenure === 'jeonse' ? 'jeonse_apt' : 'monthly_rent' };
}

const workCity = (ctx) => {
  const j = job(ctx);
  return j && !j.leave ? j.city ?? null : null;
};
function commuteNow(state, ctx) {
  const w = workCity(ctx);
  if (!w || !state.time) return 0;
  return commuteMinutes(ctx.data, residence(state, ctx).city, w);
}

/** 지금 집의 현재 시세(자가·세놓은 집): 산 값 × 집값 지수 변화 */
const valueOf = (h, ctx) => (h ? round(h.price * (index(ctx) / (h.index || 1))) : 0);

/** 개인 대차대조표의 주거 몫(money.sheet가 읽는다) */
function assets(state, ctx) {
  const S = HS(state);
  const h = S.home;
  return {
    home: h?.tenure === 'own' ? valueOf(h, ctx) : 0,
    home_deposit: h && h.tenure !== 'own' ? h.deposit : 0,
    realty: S.rented_out ? valueOf(S.rented_out, ctx) : 0,
    rent_deposit: S.rented_out?.deposit ?? 0,
  };
}

/** 지금 집을 정리하면 손에 들어오는 돈(보증금 − 전세대출, 매매가 − 수수료 − 주담대) */
function releaseValue(state, ctx) {
  const h = HS(state).home;
  const loans = sel(ctx, 'money.loans') ?? { jeonse: 0, mortgage: 0 };
  if (!h) return 0;
  if (h.tenure === 'own') return Math.max(0, valueOf(h, ctx) * (1 - BH(ctx).sell_cost) - loans.mortgage);
  return Math.max(0, h.deposit - (h.tenure === 'jeonse' ? loans.jeonse : 0));
}

/** 이 시세로 옮길 수 있나(지금 집 정리분 포함) → { ok, loan, kind } */
function afford(state, ctx, q, { keepOwn = false } = {}) {
  const liquid = (sel(ctx, 'money.liquid') ?? 0) + (keepOwn ? 0 : releaseValue(state, ctx));
  const gross = sel(ctx, 'money.gross') ?? 0;
  const net = sel(ctx, 'money.takeHome', gross) ?? gross;
  if (q.tenure === 'monthly') {
    const credit = sel(ctx, 'money.loanLimit', { kind: 'credit' }) ?? 0;
    const ok = q.rent * 12 <= Math.max(net, 1) * 0.45 && q.deposit <= liquid + credit * 0.5;
    return { ok, loan: Math.max(0, q.deposit - liquid), kind: 'credit' };
  }
  if (q.tenure === 'jeonse') {
    const lim = sel(ctx, 'money.loanLimit', { kind: 'jeonse', deposit: q.deposit }) ?? 0;
    return { ok: q.deposit <= liquid * 0.95 + lim, loan: clamp(q.deposit - liquid * 0.9, 0, lim), kind: 'jeonse' };
  }
  const first = !HS(state).first_own_age;
  const lim = sel(ctx, 'money.loanLimit', { kind: 'mortgage', price: q.price, first }) ?? 0;
  return { ok: q.price <= liquid * 0.95 + lim, loan: clamp(q.price - liquid * 0.9, 0, lim), kind: 'mortgage' };
}

/** 열 수 있는 집 후보: oneroom·officetel(월세) · jeonse(가장 싼 형태부터 감당되는 것) · buy(아파트 → 빌라 → 오피스텔) */
function homeOptions(state, ctx, city, { keepOwn = false } = {}) {
  const idx = index(ctx);
  const out = {};
  for (const t of ['oneroom', 'officetel']) {
    const q = quote(ctx.data, { type: t, tenure: 'monthly', city, index: idx });
    if (q && afford(state, ctx, q, { keepOwn }).ok) out[t] = q;
  }
  for (const t of ['villa', 'officetel', 'oneroom']) {
    const q = quote(ctx.data, { type: t, tenure: 'jeonse', city, index: idx });
    if (q && afford(state, ctx, q, { keepOwn }).ok) {
      out.jeonse = q;
      break;
    }
  }
  for (const t of ['apt', 'villa', 'officetel']) {
    const q = quote(ctx.data, { type: t, tenure: 'own', city, index: idx });
    if (q && afford(state, ctx, q, { keepOwn }).ok) {
      out.buy = q;
      break;
    }
  }
  return out;
}

function trigger(ctx, id, vars) {
  return ctx.has('events.pending') && !!ctx.dispatch('events.trigger', { id, vars })?.ok;
}

/** 화면 치환값(엔진은 숫자만 — '_won'은 서술이 금액으로) */
function varsOf(state, ctx, P) {
  const v = { city_name: cityDef(ctx.data, P.city)?.name ?? '', commute_min: P.minutes ?? 0 };
  for (const [id, q] of Object.entries(P.options)) {
    if (!q || typeof q !== 'object') continue;
    v[`${id}_type`] = typeDef(ctx.data, q.type)?.name ?? '';
    v[`${id}_deposit_won`] = q.deposit;
    v[`${id}_rent_won`] = q.rent;
    v[`${id}_price_won`] = q.price;
    const a = afford(state, ctx, q, { keepOwn: id === 'rent_out' });
    v[`${id}_loan_won`] = round(a.loan);
  }
  return v;
}

/** 자동 결정(형편·성향 근사) — 선택지 auto_if가 이것을 고른다 */
function autoPick(state, ctx, P) {
  const A = BH(ctx).auto;
  const o = P.options;
  const big5 = sel(ctx, 'personality.big5') ?? {};
  const z = (k) => ((big5[k] ?? 50) - 50) / 50;
  const age = state.time.age;
  const gross = sel(ctx, 'money.gross') ?? 0;
  const rentPick = () => (o.jeonse && (sel(ctx, 'money.liquid') ?? 0) >= o.jeonse.deposit * A.jeonse_cover ? 'jeonse' : o.officetel && gross >= A.officetel_income ? 'officetel' : o.oneroom ? 'oneroom' : o.officetel ? 'officetel' : o.jeonse ? 'jeonse' : null);
  const buyPick = () => (o.buy && age >= A.buy_age && ctx.rng.chance(A.buy_p + 0.2 * z('conscientiousness')) ? 'buy' : null);
  if (P.kind === 'independence') return ctx.rng.chance(clamp(A.accept_p + 0.2 * z('openness') + 0.15 * z('extraversion'), 0.1, 0.95)) ? buyPick() ?? rentPick() ?? 'stay' : 'stay';
  if (P.kind === 'renew') return buyPick() ?? (o.renew && ctx.rng.chance(A.renew_p) ? 'renew' : o.jeonse && HS(state).home?.tenure === 'monthly' ? 'jeonse' : o.renew ? 'renew' : rentPick() ?? 'renew');
  if (P.kind === 'subscription') return o.apply ? 'apply' : 'skip';
  if (P.kind === 'marriage') return (o.buy && ctx.rng.chance(A.buy_p + 0.25 + 0.2 * z('conscientiousness')) ? 'buy' : null) ?? (o.jeonse ? 'jeonse' : null) ?? (o.keep ? 'keep' : null) ?? rentPick() ?? 'keep';
  // move(근무지가 멀어짐)
  if (o.refuse && ctx.rng.chance(A.refuse_p)) return 'refuse';
  if (o.commute && P.minutes <= A.commute_ok) return 'commute';
  if (o.rent_out && ctx.rng.chance(A.rent_out_p)) return 'rent_out';
  if (o.weekend) return 'weekend';
  return buyPick() ?? rentPick() ?? (o.commute ? 'commute' : o.refuse ? 'refuse' : 'commute');
}

/** 이사 계기 → 선택지 이벤트(자동 결정 턴이면 바로 고른다). kind: independence | move | renew | subscription */
function offer(state, ctx, { kind, reason, city, extra = {}, ask = true }) {
  const S = HS(state);
  if (S.pending) return false;
  const res = residence(state, ctx);
  const minutes = city ? commuteMinutes(ctx.data, res.city, city) : 0;
  let options = {};
  if (kind === 'independence') options = { ...homeOptions(state, ctx, city), stay: true };
  // 신혼집·동거(세션 8-1): 부부 합산 소득(대출 한도 — money.loanLimit)·합친 돈으로 고른다. 이미 사는 집이 있으면 그대로(keep)
  else if (kind === 'marriage') options = { ...homeOptions(state, ctx, city), ...(S.home ? { keep: true } : {}) };
  else if (kind === 'move') {
    options = homeOptions(state, ctx, city);
    if (minutes <= DH(ctx).commute.max_daily) options.commute = true;
    if (S.home?.tenure === 'own') {
      const near = homeOptions(state, ctx, city, { keepOwn: true });
      const pick = near.jeonse ?? near.officetel ?? near.oneroom;
      if (pick) options.rent_out = pick;
    }
    if (ctx.has('marriage.status') && ctx.select('marriage.status')?.stage === 'married') options.weekend = true;
    if (reason === 'job_transfer') options.refuse = true;
    if (!Object.keys(options).length) options.commute = true;
  } else if (kind === 'renew') {
    const h = S.home;
    const inc = 1 + BH(ctx).rent_increase;
    options = { renew: { ...h, rent: round(h.rent * inc), deposit: h.tenure === 'jeonse' ? round(h.deposit * inc / 10) * 10 : h.deposit }, ...homeOptions(state, ctx, h.city) };
  } else if (kind === 'subscription') options = { apply: extra.quote, skip: true };
  const P = { kind, reason, city, minutes, options, auto: null, at: { ...state.time.date } };
  P.auto = ask ? autoPick(state, ctx, P) : 'renew';
  S.pending = P;
  if (!ask) return choose(state, ctx, 'renew'), true;
  if (kind === 'marriage' && !Object.keys(options).length) options.keep = true;
  const id = { independence: 'evt_home_independence', move: 'evt_home_move', renew: 'evt_home_renew', subscription: 'evt_home_subscription', marriage: 'evt_home_marriage' }[kind];
  const vars = { ...varsOf(state, ctx, P), ...extra.vars };
  if (!trigger(ctx, id, vars)) choose(state, ctx, P.auto);
  return true;
}

/** 지금 집 정리(보증금 돌려받기·전세대출 갚기 / 팔기·주담대 갚기) */
function release(state, ctx) {
  const S = HS(state);
  const h = S.home;
  if (!h) return;
  if (h.tenure === 'own') {
    ctx.dispatch('money.receive', { amount: round(valueOf(h, ctx) * (1 - BH(ctx).sell_cost)) });
    ctx.dispatch('money.repay', { kind: 'mortgage' });
  } else {
    ctx.dispatch('money.receive', { amount: h.deposit });
    if (h.tenure === 'jeonse') ctx.dispatch('money.repay', { kind: 'jeonse' });
  }
  S.home = null;
}

/** 새 집으로(시세 q). 보증금·매매는 money로, 모자라면 대출 */
function moveTo(state, ctx, q, reason, { keepOwn = false } = {}) {
  const S = HS(state);
  if (!keepOwn) release(state, ctx);
  const a = afford(state, ctx, q, { keepOwn: true });
  const cost = q.tenure === 'own' ? q.price : q.deposit;
  if (a.loan > 0) ctx.dispatch('money.borrow', { kind: a.kind, amount: round(a.loan) });
  ctx.dispatch('money.charge', { amount: cost }); // 모자라면 신용 한도 안에서, 그래도 남으면 연체
  const start = { ...state.time.date };
  S.home = {
    city: q.city, type: q.type, tenure: q.tenure, deposit: q.deposit, rent: q.rent, price: q.price, index: index(ctx),
    start, end: q.tenure === 'own' ? null : addYears(start, DH(ctx).contract_years), renewals: 0,
  };
  const first = !S.independent;
  if (first) {
    S.independent = true;
    S.independent_age = state.time.age;
    ctx.dispatch('economy.independence', { kind: reason === 'marriage' || reason === 'cohabit' ? 'marriage' : 'move_out' });
  }
  if (q.tenure === 'own' && S.first_own_age == null) S.first_own_age = state.time.age;
  ctx.log({ type: 'home_moved', id: q.tenure, reason, home_type: q.type, city: q.city, deposit: q.deposit, rent: q.rent, price: q.price, first });
  ctx.emit('home_moved', { tenure: q.tenure, city: q.city, independent: S.independent, first });
  ctx.dispatch('money.cover');
}

/** 선택 반영(이벤트 효과 { home: { choose } } 또는 자동) */
function choose(state, ctx, id) {
  const S = HS(state);
  const P = S.pending;
  if (!P) return { ok: false };
  S.pending = null;
  const q = P.options[id];
  S.history.push({ date: { ...state.time.date }, kind: P.kind, reason: P.reason, choice: id, age: state.time.age, city: P.city });
  if (S.history.length > 60) S.history.shift();
  ctx.emit('home_choice', { kind: P.kind, reason: P.reason, choice: id });
  if (id === 'stay' || id === 'commute' || id === 'skip' || id === 'keep') {
    if (P.kind === 'independence') S.cooldown = { ...state.time.date };
    ctx.log({ type: 'home_kept', id, reason: P.reason ?? P.kind, minutes: P.minutes });
    return { ok: true };
  }
  if (id === 'weekend') {
    S.weekend = true;
    ctx.log({ type: 'home_kept', id, reason: P.reason });
    return { ok: true };
  }
  if (id === 'refuse') {
    ctx.log({ type: 'home_kept', id, reason: P.reason });
    if (job(ctx)) ctx.dispatch('jobs.quit', { reason: 'transfer_refused' });
    return { ok: true };
  }
  if (id === 'renew') {
    const h = S.home;
    const extra = q.deposit - h.deposit;
    if (extra > 0) {
      // 전세 증액분은 전세대출로, 월세 보증금 증액은 꼭 내야 하는 돈(신용 한도 안에서)
      if (h.tenure === 'jeonse') {
        const r = ctx.dispatch('money.pay', { amount: extra });
        if (r?.short > 0) ctx.dispatch('money.borrow', { kind: 'jeonse', amount: Math.ceil(r.short) });
      } else ctx.dispatch('money.charge', { amount: extra });
    }
    Object.assign(h, { rent: q.rent, deposit: q.deposit, end: addYears(h.end ?? state.time.date, DH(ctx).contract_years), renewals: h.renewals + 1 });
    ctx.log({ type: 'home_renewed', id: h.tenure, rent: h.rent, deposit: h.deposit });
    return { ok: true };
  }
  if (id === 'rent_out') {
    const own = S.home;
    const value = valueOf(own, ctx);
    const deposit = round(value * BH(ctx).rent_out.deposit_ratio);
    S.rented_out = { city: own.city, type: own.type, price: own.price, index: own.index, deposit };
    S.home = null;
    ctx.dispatch('money.receive', { amount: deposit });
    moveTo(state, ctx, q, P.reason, { keepOwn: true });
    return { ok: true };
  }
  if (id === 'apply') return subscriptionDraw(state, ctx, P);
  if (q && typeof q === 'object') {
    moveTo(state, ctx, q, P.reason ?? P.kind);
    return { ok: true };
  }
  return { ok: false };
}

// ── 주거 하향(빚 위기 — DESIGN 14.17-8, 세션 7④): 같은 도시의 가장 싼 월세(원룸)로, 이미 원룸 월세면 부모님 집으로 ──
/** 'cheaper'(원룸 월세로) | 'parents'(부모님 집으로) | null */
function downgradeOption(state, ctx) {
  const h = HS(state).home;
  if (!h || HS(state).pending) return null;
  if (h.tenure !== 'monthly' || h.type !== 'oneroom') return quote(ctx.data, { type: 'oneroom', tenure: 'monthly', city: h.city, index: index(ctx) }) ? 'cheaper' : null;
  const married = ctx.has('marriage.status') && ctx.select('marriage.status')?.stage === 'married';
  return !married && fam(ctx).city ? 'parents' : null;
}
function downgrade(state, ctx, { reason = 'debt' } = {}) {
  const S = HS(state);
  const kind = downgradeOption(state, ctx);
  if (!kind) return { ok: false };
  S.history.push({ date: { ...state.time.date }, kind: 'downgrade', reason, choice: kind, age: state.time.age, city: S.home.city });
  if (S.history.length > 60) S.history.shift();
  if (kind === 'cheaper') {
    const q = quote(ctx.data, { type: 'oneroom', tenure: 'monthly', city: S.home.city, index: index(ctx) });
    moveTo(state, ctx, q, reason);
  } else {
    release(state, ctx);
    ctx.log({ type: 'home_moved', id: 'parents', reason, home_type: 'parents', city: fam(ctx).city, first: false });
    ctx.emit('home_moved', { tenure: 'parents', city: fam(ctx).city, independent: S.independent, first: false });
    ctx.dispatch('money.cover');
  }
  return { ok: true, kind };
}

function subscriptionDraw(state, ctx, P) {
  const q = P.options.apply;
  const region = cityDef(ctx.data, q.city)?.region;
  const chance = sel(ctx, 'money.subscriptionChance', region) ?? 0;
  const won = ctx.rng.chance(chance);
  const score = sel(ctx, 'money.subscriptionScore')?.score ?? 0;
  const ok = won && afford(state, ctx, q).ok;
  ctx.log({ type: 'home_subscription', id: won ? (ok ? 'won' : 'gave_up') : 'lost', score, chance: Math.round(chance * 100) });
  if (ok) moveTo(state, ctx, q, 'subscription');
  return { ok: true, won };
}

// ── 계기 점검 ──
function monthsSince(a, b) {
  return (b.year - a.year) * 12 + b.month - a.month;
}

function checkIndependence(state, ctx) {
  const S = HS(state);
  const I = BH(ctx).independence;
  const j = job(ctx);
  const age = state.time.age;
  if (S.home || S.pending || !j || j.leave || age < I.min_age || monthsSince(j.start, state.time.date) < I.min_months) return;
  if (S.cooldown && monthsSince(S.cooldown, state.time.date) < I.cooldown_months) return;
  if (residence(state, ctx).away) return;
  const city = j.city ?? fam(ctx).city;
  const minutes = commuteNow(state, ctx);
  const big5 = sel(ctx, 'personality.big5') ?? {};
  const trait = Object.entries(I.traits).reduce((s, [k, c]) => s + c * ((big5[k] ?? 50) - 50) / 50, 0);
  const p = I.p_month * (BH(ctx).check_days / 30.44) * interp(I.age, age) * interp(I.commute, minutes) * Math.exp(trait) * interp(I.decile, fam(ctx).income_decile ?? 5);
  if (!ctx.rng.chance(clamp(p, 0, 0.9))) return;
  const opts = homeOptions(state, ctx, minutes >= BH(ctx).relocate_min ? city : fam(ctx).city);
  if (!opts.oneroom && !opts.officetel && !opts.jeonse) return;
  offer(state, ctx, { kind: 'independence', reason: 'independence', city: minutes >= BH(ctx).relocate_min ? city : fam(ctx).city });
}

function checkContract(state, ctx) {
  const S = HS(state);
  const h = S.home;
  if (!h || h.tenure === 'own' || S.pending || !h.end || cmpDate(state.time.date, h.end) < 0) return;
  // 만기마다 묻지 않는다: 형편이 나아져 더 나은 선택(매매·월세→전세)이 열렸고 마지막으로 물은 지 renew_prompt_years가 지났을 때만 선택지,
  // 아니면 조건대로 갱신하고 알림 한 줄(home_renewed)
  const opts = homeOptions(state, ctx, h.city);
  const better = !!opts.buy || (h.tenure === 'monthly' && !!opts.jeonse);
  const asked = S.renew_asked_year ?? -Infinity;
  const ask = better && state.time.date.year - asked >= BH(ctx).renew_prompt_years;
  if (ask) S.renew_asked_year = state.time.date.year;
  offer(state, ctx, { kind: 'renew', reason: 'contract_end', city: h.city, ask });
}

function checkSubscription(state, ctx) {
  const S = HS(state);
  const C = ctx.data.balance.money.subscription;
  const date = state.time.date;
  if (S.pending || S.sub_year === date.year || date.month !== C.month || S.home?.tenure === 'own' || S.rented_out) return;
  if (!sel(ctx, 'money.subscribed') || state.time.age < C.min_age) return;
  const sc = sel(ctx, 'money.subscriptionScore');
  if (!sc || sc.months < C.min_months) return;
  S.sub_year = date.year;
  const city = residence(state, ctx).away ? fam(ctx).city : workCity(ctx) ?? residence(state, ctx).city;
  const base = quote(ctx.data, { type: 'apt', tenure: 'own', city, index: index(ctx) });
  if (!base) return;
  const q = { ...base, price: round(base.price * C.discount / 10) * 10 };
  const region = cityDef(ctx.data, city)?.region;
  const chance = sel(ctx, 'money.subscriptionChance', region) ?? 0;
  // 해마다 묻지 않는다: 당첨 가능성이 offer_min_chance 이상이고 마지막으로 물은 지 offer_every_years가 지났을 때만
  if (chance < (C.offer_min_chance ?? 0) || date.year - (S.sub_asked_year ?? -Infinity) < (C.offer_every_years ?? 1)) return;
  S.sub_asked_year = date.year;
  offer(state, ctx, { kind: 'subscription', reason: 'subscription', city, extra: { quote: q, vars: { chance_pct: Math.round(chance * 100), score_n: sc.score } } });
}

/** 근무지가 바뀌면(입사·발령): 통근이 relocate_min 이상이면 선택지 */
function workplaceChanged(state, ctx, reason, city) {
  if (!state.time || !city) return;
  const res = residence(state, ctx);
  if (res.away) return;
  const minutes = commuteMinutes(ctx.data, res.city, city);
  if (minutes < BH(ctx).relocate_min) return;
  offer(state, ctx, { kind: 'move', reason, city });
}

const schemas = {
  'defs/housing': {
    type: 'object',
    required: ['types', 'tenures', 'parents_type', 'contract_years', 'commute'],
    properties: {
      types: { type: 'array', items: { type: 'object', required: ['id', 'name', 'tenures', 'deposit', 'rent', 'jeonse'], properties: {
        id: { type: 'string', id: 'home_type' }, tenures: { type: 'array', items: { type: 'string', ref: 'home_tenure' } },
        deposit: { type: 'array', items: { type: 'number', min: 0 } }, rent: { type: 'array', items: { type: 'number', min: 0 } }, jeonse: { type: 'array', items: { type: 'number', min: 0 } },
      }, custom: (t) => (['deposit', 'rent', 'jeonse'].some((k) => t[k].length !== 5) || (t.price && t.price.length !== 5) ? '집값 수준 1~5 값 5개' : null) } },
      tenures: { type: 'array', items: { type: 'object', required: ['id', 'name'], properties: { id: { type: 'string', id: 'home_tenure' } } } },
      parents_type: { type: 'object', values: { type: 'string', ref: 'home_type' } },
      contract_years: { type: 'integer', min: 1 },
      commute: { type: 'object', required: ['same_city', 'same_province', 'same_province_default', 'pairs', 'far', 'max_daily'], properties: {
        pairs: { type: 'object', values: { type: 'number', min: 0 } },
      } },
    },
  },
  'balance.housing': {
    type: 'object',
    required: ['check_days', 'commute_stress_week', 'relocate_min', 'independence', 'auto', 'rent_increase', 'rent_out', 'sell_cost'],
  },
};

export default {
  id: 'housing',
  order: 187,
  schemas,

  initState(state) {
    state.housing ??= {};
    const S = state.housing;
    S.home ??= null;
    S.rented_out ??= null;
    S.independent ??= false;
    S.independent_age ??= null;
    S.first_own_age ??= null;
    S.weekend ??= false;
    S.pending ??= null;
    S.cooldown ??= null;
    S.acc ??= 0;
    S.sub_year ??= null;
    S.history ??= [];
  },

  on: {
    date_changed(state, { from, to }, ctx) {
      const S = HS(state);
      if (!state.time || (state.time.age ?? 0) < 18) return;
      const days = daysBetween(from, to);
      // 통근 스트레스(일하는 날, 집 밖 복무 제외)
      const minutes = commuteNow(state, ctx);
      if (minutes && !residence(state, ctx).away && !S.weekend) {
        const st = interp(BH(ctx).commute_stress_week, minutes) * (days / 7);
        if (st > 0.05 && ctx.has('status.change')) ctx.dispatch('status.change', { stress: Math.round(st * 10) / 10 });
      }
      checkContract(state, ctx);
      checkSubscription(state, ctx);
      S.acc += days;
      if (S.acc < BH(ctx).check_days) return;
      S.acc = 0;
      checkIndependence(state, ctx);
    },
    job_started(state, payload, ctx) {
      workplaceChanged(state, ctx, 'new_job', workCity(ctx));
    },
    housing_choice_hook(state, { reason, city }, ctx) {
      workplaceChanged(state, ctx, reason, city);
    },
  },

  selectors: {
    residence: (state, ctx) => residence(state, ctx),
    assets: (state, ctx) => assets(state, ctx),
    /** 세놓은 집 월 임대소득(만 원) */
    rentalIncome: (state, ctx) => (HS(state).rented_out ? valueOf(HS(state).rented_out, ctx) * BH(ctx).rent_out.yield / 12 : 0),
    ownsHome: (state) => HS(state).home?.tenure === 'own' || !!HS(state).rented_out,
    /** 부양가족 수(청약 가점) — 세션 8 결혼·자녀가 채운다 */
    dependents: () => 0,
    /** 편도 통근 시간(분) — 일하지 않으면 0 */
    commute: (state, ctx) => commuteNow(state, ctx),
    /** 집 카드 { residence, home, rented_out, value, commute, independent, independent_age, first_own_age, pending, history } */
    summary(state, ctx) {
      const S = HS(state);
      return {
        residence: residence(state, ctx), home: S.home, rented_out: S.rented_out, value: S.home ? valueOf(S.home, ctx) : 0, rented_value: valueOf(S.rented_out, ctx),
        commute: commuteNow(state, ctx), work_city: workCity(ctx), independent: S.independent, independent_age: S.independent_age, first_own_age: S.first_own_age,
        weekend: S.weekend, pending: S.pending, history: S.history,
      };
    },
    /** 시세(화면·테스트) { type, tenure, city } */
    quote: (state, ctx, arg) => quote(ctx.data, { ...arg, index: index(ctx) }),
    commuteBetween: (state, ctx, a, b) => commuteMinutes(ctx.data, a, b),
    options: (state, ctx, city) => homeOptions(state, ctx, city),
    pending: (state) => HS(state).pending,
    history: (state) => HS(state).history,
    /** 주거 하향 가능 'cheaper' | 'parents' | null (빚 위기 선택지) */
    downgradeOption: (state, ctx) => downgradeOption(state, ctx),
  },

  actions: {
    /** 이사 계기 열기 { kind, reason, city } — 세션 8(신혼집·부모 모시기)도 이것을 쓴다 */
    offer: (state, payload, ctx) => offer(state, ctx, payload),
    /** 선택 { choice } */
    choose: (state, { choice }, ctx) => choose(state, ctx, choice),
    /** 주거 하향 { reason } — 같은 도시 원룸 월세로, 이미 원룸이면 부모님 집으로(빚 위기 14.17-8) */
    downgrade: (state, payload, ctx) => downgrade(state, ctx, payload),
  },

  conditions: {
    // { "home_option": "rent_out" } 지금 열린 이사 선택지 · { "home_option": { "plan": "jeonse" } } 자동 결정이면 이것
    home_option(state, arg) {
      const P = HS(state)?.pending;
      if (!P) return false;
      if (typeof arg === 'object' && !Array.isArray(arg)) return inList(arg.plan, P.auto);
      return [].concat(arg).some((x) => P.options[x] != null);
    },
    // { "home_tenure": "parents" } / ["monthly", "jeonse"] 지금 점유
    home_tenure: (state, arg, ctx) => inList(arg, residence(state, ctx).tenure),
    // { "commute_minutes": ">=90" } 편도 통근(분)
    commute_minutes: (state, arg, ctx) => compare(commuteNow(state, ctx), arg),
    // { "independent": true } 부모님 집에서 나와 산 적 있음
    independent: (state, arg) => !!HS(state)?.independent === !!arg,
  },

  effects: {
    // { "home": { "choose": "oneroom" } } 대기 중인 이사 선택 반영
    home(state, arg, ctx) {
      if (arg.choose) choose(state, ctx, arg.choose);
    },
  },
};
