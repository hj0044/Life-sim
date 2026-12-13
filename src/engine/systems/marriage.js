// marriage: 결혼·동거·부부·외도·이혼·재혼·가벼운 관계(DESIGN 15A.11·15A.12, 세션 8-1). order 416 — romance(415)가 연인·바람을 정한 뒤.
// 정의: data/defs/marriage.json, 수치: balance.marriage, 규칙(순수 함수, NPC와 공통): engine/family/marriage-rules.js.
//
// state.marriage = {
//   partner: id | null, stage: null | 'cohabit' | 'engaged' | 'married',   지금 함께하는 사람(동거·약혼·배우자). 관계 단계·플래그는 relations가 단일 출처
//   since: 날짜(결혼일) | null, cohabit_since, engaged_since,
//   approval: { score, verdict: 'ok'|'persuaded'|'forced'|'postponed' } | null,     상견례
//   prep: { due, cost: { items, total, guests }, split: { hero, partner, hero_parents, partner_parents }, gifts, guests } | null   결혼 준비
//   spouse: { college, working, pre, hero_pre } | null,     배우자 경제(결혼 전 몫 — 이혼 분할)
//   income_mode: 'dual' | 'single', chores(내 가사 분담 0~100),
//   conflict: { [tag]: 0~100 },                            갈등 누적(사유 태그 — defs conflict_tags)
//   cool: { proposal, fight, divorce, cohabit, casual }    쿨다운(날짜)
//   pending: null | { kind, id, auto, ... },                선택을 기다리는 결정(이벤트 효과 { "marriage": 선택 }이 받는다)
//   history: [{ kind, id, name, age, date, reason }], count: { marriages, divorces }, hooks: { pregnancy: [] }, acc
// }
// 흐름(달마다): 연인 → (동거 제안) → 청혼(나 먼저 / 상대 먼저, 수락·보류·거절) → 약혼 → 상견례(점수, 반대면 한 번의 선택)
//   → 결혼 준비(비용·분담·축의금 — prep_months) → 결혼식(양가 지원 이전·배우자 몫 합침·신혼집 housing.offer 'marriage') → 부부 생활.
// 부부: 가구 합침(배우자 실수령 − 배우자 생활비를 달마다 가구 현금으로), 맞벌이·외벌이, 가사 분담, 갈등 누적 → 싸움(한 번의 선택) → 이혼 제안.
// 외도: 배우자 바람 발각(romance → marriage_cheating_discovered) → 용서 / 협의 / 재판, 주인공 바람이 들키면 배우자가 떠날 수 있다.
// 이혼: 재산 분할(결혼 전 각자 몫 + 혼인 중 순자산 × 비율) + 외도 위자료 띠 → relations divorce_filed(단절 '이혼'이 married를 뗀다).
// 비혼은 따로 만들지 않는다(청혼이 없거나 거절·미룬 결과). 재혼은 같은 흐름에 위험률 × remarry.
// 로그(scenes.life): family_proposal { by, answer } · family_cohabit · family_approval { id: verdict, score } · family_wedding · family_home
//   family_divorced { id: kind, to_spouse_won, alimony_won, years } · family_affair · family_fight · family_casual { id: outcome } · family_reconciled
// 버스: marriage_changed { stage, id, kind }
import { compare, inList } from '../core/conditions.js';
import { addMonths, cmpDate, daysBetween } from '../core/dates.js';
import { clamp, interp } from '../core/curves.js';
import { scopeOf } from '../core/scope.js';
import { marryHazard, npcDivorceHazard, quality, approvalScore, weddingCost, giftMoney, spouseGross, spouseSavings, division, alimony } from '../family/marriage-rules.js';

const HERO = 'hero';
const B = (ctx) => ctx.data.balance.marriage;
const D = (ctx) => ctx.data['defs/marriage'];
const S = (state) => state.marriage;
const YEAR = 365.2425;
const yearsChance = (perYear, years) => 1 - Math.exp(-Math.max(0, perYear) * years);
const rel = (ctx, id) => (id ? ctx.select('relations.get', id) : null);
const sel = (ctx, k, ...a) => (ctx.has(k) ? ctx.select(k, ...a) : null);
const today = (state) => state.time.date;
const yearsSince = (state, d) => (d ? daysBetween(d, today(state)) / YEAR : 0);
const due = (state, d) => !d || cmpDate(today(state), d) >= 0;
const round = (x) => Math.round(x);
const tagIds = (ctx) => D(ctx).conflict_tags.map((t) => t.id);
const PARTNER_FLAGS = ['dating', 'engaged', 'married'];
const isPartner = (r) => !!r && PARTNER_FLAGS.some((f) => r.flags.includes(f));

function big5Of(ctx, id) {
  if (id === HERO) return sel(ctx, 'personality.big5') ?? {};
  return sel(ctx, 'npc.big5', id) ?? {};
}
/** Big5 배율: Π(1 + coef × (v − 50) / 50) */
function traitMod(ctx, id, mods) {
  const b = big5Of(ctx, id);
  let m = 1;
  for (const [k, c] of Object.entries(mods ?? {})) m *= Math.max(0.05, 1 + c * (((b[k] ?? 50) - 50) / 50));
  return m;
}
const z = (ctx, id, k) => ((big5Of(ctx, id)[k] ?? 50) - 50) / 50;

function partnerInfo(ctx, id) {
  const p = sel(ctx, 'npc.brief', id);
  const a = sel(ctx, 'npc.affiliationInput', id) ?? {};
  return { age: p?.age ?? 30, sex: p?.gender, college: a.college === 'yes', working: a.working !== false && !a.retired, name: p?.name ?? '' };
}
const heroSex = (ctx) => ctx.select('profile.sex');
const heroCollege = (ctx) => {
  const r = sel(ctx, 'education.record');
  return !!(r?.university || r?.college || r?.track || r?.grad);
};

function log(ctx, entry) {
  ctx.log({ ...entry, type: entry.type });
}
function history(state, ctx, kind, id, reason = null) {
  const M = S(state);
  M.history.push({ kind, id, name: partnerInfo(ctx, id).name, age: state.time.age, date: { ...today(state) }, reason });
  if (M.history.length > 40) M.history.shift();
}
function trigger(ctx, id, npc, vars) {
  return ctx.has('events.pending') && !!ctx.dispatch('events.trigger', { id, npc, vars })?.ok;
}
/** 결정 띄우기: 이벤트가 뜨면 pending(효과가 받는다), 못 띄우면 자동 결정을 바로 반영 */
function ask(state, ctx, kind, id, eventId, auto, vars = {}, extra = {}) {
  const M = S(state);
  M.pending = { kind, id, auto, ...extra };
  if (!trigger(ctx, eventId, id, vars)) decide(state, ctx, auto);
}

// ── 연인 → 동거·청혼 ──
function mainLover(ctx) {
  const ids = ctx.select('relations.ids').filter((id) => {
    const r = rel(ctx, id);
    return r?.flags.includes('dating') && !r.flags.includes('engaged') && !r.flags.includes('married');
  });
  return ids.sort((a, b) => (rel(ctx, b).romance - rel(ctx, a).romance))[0] ?? null;
}

function hazardNow(state, ctx, id) {
  const M = S(state);
  const r = rel(ctx, id);
  const together = yearsSince(state, sel(ctx, 'romance.mood', id)?.since ?? today(state));
  const base = marryHazard(B(ctx), { age: state.time.age, sex: heroSex(ctx), remarry: M.count.marriages > 0 });
  const cohab = M.stage === 'cohabit' && M.partner === id ? B(ctx).cohabit.hazard_mult : 1;
  return base * Math.min(1, together / B(ctx).hazard.full_years) * quality(B(ctx), r) * cohab;
}

function considerLover(state, ctx, years) {
  const M = S(state);
  const id = M.stage === 'cohabit' ? M.partner : mainLover(ctx);
  if (!id || state.time.age < B(ctx).hazard.min_age) return;
  const r = rel(ctx, id);
  const C = B(ctx).cohabit;
  // 동거 제안
  if (!M.stage && due(state, M.cool.cohabit) && state.time.age >= C.min_age && yearsSince(state, sel(ctx, 'romance.mood', id)?.since) >= C.min_years
    && ctx.rng.chance(yearsChance(C.per_year * traitMod(ctx, HERO, C.trait) * traitMod(ctx, id, C.trait), years))) {
    M.cool.cohabit = addMonths(today(state), 24);
    const auto = ctx.rng.chance(clamp(C.accept + 0.2 * z(ctx, HERO, 'openness'), 0.05, 0.95) * quality(B(ctx), r)) ? 'cohabit_yes' : 'cohabit_no';
    ask(state, ctx, 'cohabit', id, 'evt_family_cohabit', auto);
    return;
  }
  if (!due(state, M.cool.proposal)) return;
  if (!ctx.rng.chance(yearsChance(hazardNow(state, ctx, id), years))) return;
  const P = B(ctx).proposal;
  const together = yearsSince(state, sel(ctx, 'romance.mood', id)?.since);
  const partnerFirst = ctx.rng.chance(Math.min(P.max, ((P.partner_first[partnerInfo(ctx, id).sex] ?? 0.45) + P.per_year * together) * traitMod(ctx, id, P.partner_trait)));
  const q = quality(B(ctx), r);
  const yes = interp(P.accept, q);
  if (partnerFirst) {
    const auto = ctx.rng.chance(yes) ? 'accept' : ctx.rng.chance(0.5) ? 'defer' : 'refuse';
    ask(state, ctx, 'proposed', id, 'evt_family_proposed', auto, { years_n: Math.max(1, round(together)) });
  } else {
    const auto = ctx.rng.chance(clamp(0.6 + 0.25 * z(ctx, HERO, 'conscientiousness') - 0.2 * z(ctx, HERO, 'openness') + (q - 1) * 0.5, 0.15, 0.95)) ? 'propose' : 'later';
    ask(state, ctx, 'propose', id, 'evt_family_propose', auto, { years_n: Math.max(1, round(together)) });
  }
}

/** 청혼 대답(상대가 받는 쪽일 때): 수락 확률 = accept(관계 질) */
function partnerAnswer(state, ctx, id) {
  const P = B(ctx).proposal;
  const q = quality(B(ctx), rel(ctx, id));
  const yes = interp(P.accept, q);
  const u = ctx.rng.float();
  return u < yes ? 'yes' : u < yes + (1 - yes) * 0.55 ? 'later' : 'no';
}

function answered(state, ctx, id, by, answer) {
  const M = S(state);
  const P = B(ctx).proposal;
  log(ctx, { type: 'family_proposal', id: answer, by, npc: id, name: partnerInfo(ctx, id).name });
  if (answer === 'yes') return engage(state, ctx, id);
  if (answer === 'later') {
    M.cool.proposal = addMonths(today(state), P.defer_months);
    return;
  }
  M.cool.proposal = addMonths(today(state), P.cooldown_months);
  ctx.dispatch('relations.change', { id, romance: P.refuse_romance, trust: P.refuse_trust, cause: 'event', ref: 'proposal_refused' });
}

// ── 약혼 → 상견례 → 준비 ──
function wealthOf(ctx, id) {
  if (id === HERO) return ctx.select('family.info')?.wealth ?? 3;
  return sel(ctx, 'npc.home', id)?.wealth ?? 3;
}
function approval(state, ctx, id) {
  const pi = partnerInfo(ctx, id);
  const parents = sel(ctx, 'family.parents') ?? [];
  const agree = parents.length ? parents.reduce((s, m) => s + ((m.personality?.big5?.agreeableness ?? 50) - 50) / 50, 0) / parents.length : 0;
  return approvalScore(B(ctx), {
    classGap: wealthOf(ctx, HERO) - wealthOf(ctx, id),
    ageGap: state.time.age - pi.age,
    jobless: !pi.working,
    eduGap: (heroCollege(ctx) ? 1 : 0) - (pi.college ? 1 : 0),
    agreeable: agree,
  });
}

function engage(state, ctx, id) {
  const M = S(state);
  M.partner = id;
  M.stage = 'engaged';
  M.engaged_since = { ...today(state) };
  ctx.dispatch('relations.change', { id, romance_stage: 'engaged', romance: 6, trust: 6, cause: 'event', ref: 'engaged' });
  history(state, ctx, 'engaged', id);
  ctx.emit('marriage_changed', { stage: 'engaged', id, kind: 'engaged' });
  const score = approval(state, ctx, id);
  M.approval = { score, verdict: null };
  if (score >= B(ctx).approval.pass) {
    M.approval.verdict = 'ok';
    log(ctx, { type: 'family_approval', id: 'ok', score, npc: id, name: partnerInfo(ctx, id).name });
    startPrep(state, ctx, id);
    return;
  }
  const A = B(ctx).approval;
  const persuadeP = interp(A.persuade.chance, score);
  const auto = ctx.rng.chance(0.15 + 0.2 * z(ctx, HERO, 'agreeableness')) ? 'postpone' : persuadeP >= 0.45 || ctx.rng.chance(0.6) ? 'persuade' : ctx.rng.chance(0.5) ? 'force' : 'give_up';
  ask(state, ctx, 'opposed', id, 'evt_family_opposed', auto, { score_n: score, chance_pct: round(persuadeP * 100) });
}

/** 결혼 준비: 비용·분담·축의금 추정 */
function prepPlan(state, ctx, id) {
  const W = B(ctx).wedding;
  const fam = ctx.select('family.info') ?? {};
  const wealth = (wealthOf(ctx, HERO) + wealthOf(ctx, id)) / 2;
  const mine = myPeople(state, ctx);
  const gifts = giftMoney(B(ctx), mine);
  const parentsGuests = W.parents_guests[clamp(Math.floor(wealth), 1, 5) - 1] * 2;
  const guests = round(gifts.guests * (1 + B(ctx).gifts.partner_ratio) + parentsGuests);
  const cost = weddingCost(B(ctx), { wealth: Math.floor(wealth), region: fam.region, guests });
  const heroParents = Math.min(round((fam.support?.marriage ?? 0) / 10000), round(cost.total * W.share_hero));
  const partnerHome = sel(ctx, 'npc.home', id) ?? {};
  const partnerParents = Math.min(round(Math.max(0, (partnerHome.net_assets ?? 0) / 10000) * 0.08), round(cost.total * (1 - W.share_hero)));
  return {
    cost, guests,
    gifts: round(gifts.amount * (1 + B(ctx).gifts.partner_ratio)),
    split: { hero: round(cost.total * W.share_hero) - heroParents, partner: round(cost.total * (1 - W.share_hero)) - partnerParents, hero_parents: heroParents, partner_parents: partnerParents },
    home_support: round((fam.support?.housing ?? 0) / 10000),
  };
}
function myPeople(state, ctx) {
  return ctx.select('relations.ids').map((x) => rel(ctx, x)).filter((r) => r && r.recall === 'active').map((r) => ({ intimacy: r.intimacy, favor: r.favor ?? 0 }));
}
function startPrep(state, ctx, id) {
  const M = S(state);
  M.prep = { due: addMonths(today(state), B(ctx).wedding.prep_months), ...prepPlan(state, ctx, id) };
}

// ── 결혼식 ──
function wedding(state, ctx) {
  const M = S(state);
  const id = M.partner;
  const P = M.prep ?? { ...prepPlan(state, ctx, id) };
  const pi = partnerInfo(ctx, id);
  // 양가 지원(부모 가구 → 개인 이전), 내 몫 결혼 비용, 축의금
  if (P.split.hero_parents + P.home_support > 0) ctx.dispatch('economy.transfer', { kind: 'marriage', amount: P.split.hero_parents + P.home_support, to: 'person' });
  ctx.dispatch('money.receive', { amount: P.gifts });
  // 모자라면 신용대출로(대출 증액) — 신혼집은 housing이 형편대로 낮춘다
  const paid = ctx.dispatch('money.pay', { amount: P.split.hero + P.split.hero_parents });
  if (paid?.short > 0) ctx.dispatch('money.borrow', { kind: 'credit', amount: Math.ceil(paid.short) });
  const heroPre = round(sel(ctx, 'money.netWorth') ?? 0);
  // 배우자 결혼 전 몫(저축 − 상대 쪽 결혼 비용)을 가구로 합친다
  const spousePre = Math.max(0, spouseSavings(B(ctx), { age: pi.age, working: pi.working }) - P.split.partner);
  if (spousePre > 0) ctx.dispatch('money.receive', { amount: spousePre });
  const dualP = B(ctx).spouse.dual[pi.sex] ?? 0.7;
  M.spouse = { college: pi.college, working: pi.working, pre: spousePre, hero_pre: heroPre };
  M.income_mode = pi.working && ctx.rng.chance(dualP) ? 'dual' : 'single';
  M.stage = 'married';
  M.since = { ...today(state) };
  M.prep = null;
  M.count.marriages++;
  M.chores = 50;
  for (const k of tagIds(ctx)) M.conflict[k] = 0;
  if (M.approval?.verdict === 'forced') M.conflict.inlaws = B(ctx).approval.force.inlaws;
  else if (M.approval?.verdict === 'persuaded') M.conflict.inlaws = B(ctx).approval.persuade.inlaws;
  ctx.dispatch('relations.change', { id, romance_stage: 'spouse', intimacy: 6, trust: 6, cause: 'event', ref: 'wedding' });
  history(state, ctx, 'married', id);
  log(ctx, { type: 'family_wedding', id: M.count.marriages > 1 ? 'remarry' : 'first', npc: id, name: pi.name, total_won: P.cost.total, gifts_won: P.gifts, guests: P.guests });
  ctx.emit('marriage_changed', { stage: 'married', id, kind: 'married' });
  trigger(ctx, 'evt_family_wedding', id, { total_won: P.cost.total, gifts_won: P.gifts, guests_n: P.guests });
  newlywedHome(state, ctx, 'marriage');
}

function newlywedHome(state, ctx, reason) {
  if (!ctx.has('housing.offer')) return;
  const job = sel(ctx, 'jobs.job');
  const city = job?.city ?? sel(ctx, 'housing.residence')?.city;
  ctx.dispatch('housing.offer', { kind: 'marriage', reason, city });
}

// ── 부부 생활(달마다) ──
function spouseGrossNow(state, ctx) {
  const M = S(state);
  if (M.stage !== 'married' && M.stage !== 'cohabit') return 0;
  if (M.stage === 'married' && M.income_mode !== 'dual') return 0;
  const pi = partnerInfo(ctx, M.partner);
  if (M.stage === 'cohabit' && !pi.working) return 0;
  return spouseGross(B(ctx), { age: pi.age, college: pi.college });
}

function householdFlow(state, ctx, years) {
  const M = S(state);
  const Sp = B(ctx).spouse;
  const gross = spouseGrossNow(state, ctx);
  const net = gross ? (sel(ctx, 'money.takeHome', gross) ?? gross) / 12 : 0;
  const res = sel(ctx, 'housing.residence');
  const A = ctx.data.balance.money.living.alone;
  const level = clamp((res?.level ?? 3) - 1, 0, A.base_by_level.length - 1);
  const living = A.base_by_level[level] * Sp.living_scale + Sp.share * net;
  const m = years * 12;
  const delta = (net - living) * m;
  if (delta > 0) ctx.dispatch('money.receive', { amount: Math.round(delta * 10) / 10 });
  else if (delta < 0) ctx.dispatch('economy.adjustCash', { amount: Math.round(delta * 10) / 10 });
}

function conflictTick(state, ctx, years) {
  const M = S(state);
  const C = B(ctx).conflict;
  const id = M.partner;
  const r = rel(ctx, id);
  // 마찰(성격 차이): 상대 성향 × 나의 신경성 × 궁합(relations compat — 맞는 점은 줄이고 부딪히는 점은 키운다)
  const affinity = (sel(ctx, 'relations.compat', id) ?? []).reduce((a, x) => a + (x.affinity ?? 0), 0);
  const tm = traitMod(ctx, id, C.spouse_trait) * traitMod(ctx, HERO, C.hero_trait) * clamp(1 - affinity * C.compat_weight, C.friction_min, C.friction_max);
  const cash = sel(ctx, 'economy.person')?.cash ?? 0;
  const debt = state.money?.debt?.months > 0;
  const add = (k, v) => { M.conflict[k] = clamp((M.conflict[k] ?? 0) + v, 0, 100); };
  if (cash < 0 || debt) add('money', C.money * tm * years);
  // 가사: 공정 분담(소득 방식)보다 덜 하면 상대 불만
  const job = sel(ctx, 'jobs.job');
  const heroWorks = !!job && !job.leave;
  const fair = M.income_mode === 'dual' ? C.chores_fair.dual : heroWorks ? C.chores_fair.single_hero_works : C.chores_fair.single_spouse_works;
  const focused = r?.last_focus != null && (state.turn ?? 0) - r.last_focus <= ctx.data.balance.romance_life.focus_turns;
  const target = clamp(fair + z(ctx, HERO, 'conscientiousness') * 15 + z(ctx, HERO, 'agreeableness') * 10 - ((job?.hours ?? 40) > 48 ? 12 : 0) + (focused ? 8 : 0), 0, 100);
  M.chores = Math.round(clamp(M.chores + (target - M.chores) * Math.min(1, C.chores_drift / 10 * years), 0, 100) * 10) / 10;
  add('chores', C.chores * (C.chores_base + Math.max(0, fair - M.chores) / 25) * tm * years);
  if (M.income_mode === 'single' && !heroWorks) add('money', C.money * C.money_idle * tm * years);
  if ((job?.hours ?? 0) >= 52) add('career', C.career * tm * years);
  if ((sel(ctx, 'romance.mood', id)?.boredom ?? 0) > 50) add('boredom', B(ctx).boredom.boredom_conflict * years);
  // 줄어듦: 사유마다 decay 비율(양가는 inlaws_decay, 외도는 절반), 배우자 초점이면 focus_relief를 비례로
  const total0 = total(M);
  for (const k of tagIds(ctx)) {
    const rate = k === 'inlaws' ? C.inlaws_decay : k === 'affair' ? C.decay / 2 : C.decay;
    let v = (M.conflict[k] ?? 0) * Math.max(0, 1 - rate * years);
    if (focused && total0 > 0) v -= C.focus_relief * years * ((M.conflict[k] ?? 0) / total0);
    M.conflict[k] = Math.round(clamp(v, 0, 100) * 10) / 10;
  }
  const t = total(M);
  if (due(state, M.cool.divorce) && interp(C.divorce_curve, t) > 0 && ctx.rng.chance(yearsChance(interp(C.divorce_curve, t), years))) {
    M.cool.divorce = addMonths(today(state), 12);
    divorceTalk(state, ctx, 'conflict');
  } else if (t >= C.fight && due(state, M.cool.fight)) {
    M.cool.fight = addMonths(today(state), C.fight_cooldown_months);
    const top = topTag(state, ctx);
    const auto = ctx.rng.weighted([{ id: 'talk', weight: 1 + z(ctx, HERO, 'agreeableness') + 0.5 }, { id: 'apologize', weight: 0.6 + z(ctx, HERO, 'agreeableness') * 0.5 }, { id: 'ignore', weight: 0.4 + z(ctx, HERO, 'neuroticism') * 0.3 }].map((x) => ({ ...x, weight: Math.max(0.05, x.weight) }))).id;
    log(ctx, { type: 'family_fight', id: top, npc: id, name: partnerInfo(ctx, id).name, tag: D(ctx).conflict_tags.find((x) => x.id === top)?.name ?? '' });
    ask(state, ctx, 'fight', id, 'evt_family_fight', auto, { tag_name: D(ctx).conflict_tags.find((x) => x.id === top)?.name ?? '' }, { tag: top });
  }
}
const total = (M) => Math.min(100, Object.values(M.conflict).reduce((a, b) => a + b, 0));
function topTag(state, ctx) {
  const M = S(state);
  return tagIds(ctx).reduce((best, k) => ((M.conflict[k] ?? 0) > (M.conflict[best] ?? 0) ? k : best), tagIds(ctx)[0]);
}
function scaleConflict(state, ctx, factor, only = null) {
  const M = S(state);
  for (const k of only ? [only] : tagIds(ctx)) M.conflict[k] = Math.round(clamp((M.conflict[k] ?? 0) * factor, 0, 100) * 10) / 10;
}

function divorceTalk(state, ctx, cause, fault = null) {
  const M = S(state);
  const id = M.partner;
  const r = rel(ctx, id);
  const R = B(ctx).divorce.reconcile;
  const rec = interp(R.chance, r?.trust ?? 0);
  const auto = ctx.rng.chance(rec * (0.7 + 0.3 * z(ctx, HERO, 'agreeableness') + 0.3)) ? 'reconcile' : ctx.rng.chance(0.8) ? 'agreement' : 'lawsuit';
  ask(state, ctx, 'divorce', id, cause === 'affair' ? 'evt_family_affair' : 'evt_family_divorce_talk', auto, { chance_pct: round(rec * 100) }, { cause, fault });
}

/** 이혼 집행: 재산 분할 + 위자료 → relations divorce_filed */
function divorce(state, ctx, kind, fault = null) {
  const M = S(state);
  const id = M.partner;
  if (M.stage !== 'married' || !id) return;
  const years = yearsSince(state, M.since);
  const heroGross = sel(ctx, 'money.gross') ?? 0;
  const sg = spouseGross(B(ctx), { age: partnerInfo(ctx, id).age, college: M.spouse?.college });
  const share = heroGross + (M.income_mode === 'dual' ? sg : 0) > 0 ? heroGross / (heroGross + (M.income_mode === 'dual' ? sg : 0)) : 0.5;
  const net = round(sel(ctx, 'money.netWorth') ?? 0);
  const d = division(B(ctx), { net, heroPre: M.spouse?.hero_pre ?? 0, spousePre: M.spouse?.pre ?? 0, heroShare: share });
  const ali = fault ? alimony(B(ctx), years) : 0;
  const pay = d.toSpouse + (fault === 'hero' ? ali : 0) + (kind === 'lawsuit' ? B(ctx).divorce.lawsuit_cost : 0);
  if (pay > 0) {
    const res = ctx.dispatch('money.pay', { amount: pay });
    if (res?.short > 0) ctx.dispatch('money.borrow', { kind: 'credit', amount: Math.ceil(res.short) });
  }
  if (fault === 'spouse' && ali > 0) ctx.dispatch('money.receive', { amount: ali });
  ctx.dispatch('relations.change', { id, flags_add: ['divorce_filed'], romance: -30, trust: -20, cause: 'event', ref: `divorce_${kind}` });
  history(state, ctx, 'divorced', id, fault ? 'affair' : 'conflict');
  M.count.divorces++;
  log(ctx, { type: 'family_divorced', id: kind, npc: id, name: partnerInfo(ctx, id).name, to_spouse_won: d.toSpouse, alimony_won: ali, fault: fault ?? '', years: round(years) });
  clearCouple(state);
  ctx.emit('marriage_changed', { stage: null, id, kind: 'divorced' });
  ctx.dispatch('money.cover');
}

function clearCouple(state) {
  const M = S(state);
  Object.assign(M, { partner: null, stage: null, since: null, cohabit_since: null, engaged_since: null, approval: null, prep: null, spouse: null, pending: null });
  for (const k of Object.keys(M.conflict)) M.conflict[k] = 0;
}

// ── 가벼운 관계 ──
function casualCandidates(state, ctx) {
  const sex = heroSex(ctx);
  return ctx.select('relations.ids').filter((x) => {
    const r = rel(ctx, x);
    if (!r || r.recall !== 'active' || isPartner(r) || r.conflict) return false;
    const b = sel(ctx, 'npc.brief', x);
    return b && b.gender !== sex && b.age >= 20 && sel(ctx, 'npc.role', x)?.group !== 'family' && (sel(ctx, 'npc.role', x)?.axes ?? []).includes('romance');
  });
}
function considerCasual(state, ctx, years) {
  const M = S(state);
  const C = B(ctx).casual;
  const age = state.time.age;
  if (age < C.min_age || age > C.max_age || !due(state, M.cool.casual) || M.pending) return;
  const partnered = !!mainLover(ctx) || !!M.stage;
  if (!ctx.rng.chance(yearsChance(C.per_year * traitMod(ctx, HERO, C.trait) * (M.stage === 'married' ? C.married : partnered ? C.partnered : 1), years))) return;
  const list = casualCandidates(state, ctx);
  if (!list.length) return;
  const id = ctx.rng.pick(list);
  M.cool.casual = addMonths(today(state), 18);
  const auto = ctx.rng.chance(clamp(0.4 + 0.25 * z(ctx, HERO, 'openness') - (partnered ? 0.25 : 0) - 0.2 * z(ctx, HERO, 'conscientiousness'), 0.05, 0.9)) ? 'casual_yes' : 'casual_no';
  ask(state, ctx, 'casual', id, 'evt_family_casual', auto);
}
function casual(state, ctx, id) {
  const C = B(ctx).casual;
  const partner = state.marriage.stage ? state.marriage.partner : mainLover(ctx);
  if (partner && partner !== id && ctx.has('romance.cheat')) ctx.dispatch('romance.cheat', { with: id, partner });
  const outcome = ctx.rng.weighted(Object.entries(C.outcomes).map(([k, weight]) => ({ id: k, weight }))).id;
  if (outcome === 'develop') ctx.dispatch('relations.change', { id, romance: C.develop_romance, attraction: 0.3, intimacy: 8, cause: 'event', ref: 'casual' });
  else if (outcome === 'awkward') ctx.dispatch('relations.change', { id, intimacy: -10, cause: 'event', ref: 'casual' });
  else if (outcome === 'one_sided') ctx.dispatch('relations.change', { id, romance: 15, their_romance: -5, cause: 'event', ref: 'casual' });
  log(ctx, { type: 'family_casual', id: outcome, npc: id, name: partnerInfo(ctx, id).name });
  // 낮은 확률의 임신 — 8-2(자녀)가 받는 갈고리만
  if (ctx.rng.chance(C.pregnancy)) {
    state.marriage.hooks.pregnancy.push({ with: id, date: { ...today(state) } });
    ctx.emit('pregnancy_hook', { with: id, kind: 'casual' });
  }
}

// ── 결정 반영(이벤트 효과 { "marriage": 선택 } 또는 자동) ──
function decide(state, ctx, choice) {
  const M = S(state);
  const P = M.pending;
  if (!P) return { ok: false };
  M.pending = null;
  const id = P.id;
  const A = B(ctx).approval;
  switch (choice) {
    case 'propose': return answered(state, ctx, id, 'hero', partnerAnswer(state, ctx, id)), { ok: true };
    case 'later': M.cool.proposal = addMonths(today(state), B(ctx).proposal.defer_months); return { ok: true };
    case 'not_marry': M.cool.proposal = addMonths(today(state), 36); return { ok: true };
    case 'accept': answered(state, ctx, id, 'partner', 'yes'); return { ok: true };
    case 'defer': answered(state, ctx, id, 'partner', 'later'); return { ok: true };
    case 'refuse': answered(state, ctx, id, 'partner', 'no'); return { ok: true };
    case 'cohabit_yes':
      M.partner = id;
      M.stage = 'cohabit';
      M.cohabit_since = { ...today(state) };
      ctx.dispatch('relations.change', { id, flags_add: ['cohabit'], intimacy: 4, cause: 'event', ref: 'cohabit' });
      history(state, ctx, 'cohabit', id);
      log(ctx, { type: 'family_cohabit', id: 'start', npc: id, name: partnerInfo(ctx, id).name });
      ctx.emit('marriage_changed', { stage: 'cohabit', id, kind: 'cohabit' });
      if (!sel(ctx, 'housing.residence') || sel(ctx, 'housing.residence').tenure === 'parents') newlywedHome(state, ctx, 'cohabit');
      return { ok: true };
    case 'cohabit_no': return { ok: true };
    case 'persuade': {
      const ok = ctx.rng.chance(interp(A.persuade.chance, M.approval?.score ?? 0));
      M.approval.verdict = ok ? 'persuaded' : 'postponed';
      log(ctx, { type: 'family_approval', id: ok ? 'persuaded' : 'failed', score: M.approval.score, npc: id, name: partnerInfo(ctx, id).name });
      if (ok) startPrep(state, ctx, id);
      else M.prep = null, M.cool.approval = addMonths(today(state), A.postpone_months);
      return { ok: true };
    }
    case 'force':
      M.approval.verdict = 'forced';
      for (const p of sel(ctx, 'family.parents') ?? []) ctx.dispatch('relations.change', { id: p.id, trust: A.force.parents_trust, intimacy: A.force.parents_intimacy, cause: 'event', ref: 'marriage_forced' });
      log(ctx, { type: 'family_approval', id: 'forced', score: M.approval.score, npc: id, name: partnerInfo(ctx, id).name });
      startPrep(state, ctx, id);
      return { ok: true };
    case 'postpone':
      M.approval.verdict = 'postponed';
      M.cool.approval = addMonths(today(state), A.postpone_months);
      log(ctx, { type: 'family_approval', id: 'postponed', score: M.approval.score, npc: id, name: partnerInfo(ctx, id).name });
      return { ok: true };
    case 'give_up':
      ctx.dispatch('romance.breakUp', { id, reason: ctx.select('romance.reasons').includes('family') ? 'family' : ctx.data['defs/romance'].default_reason, by: 'hero' });
      history(state, ctx, 'broke_off', id, 'family');
      log(ctx, { type: 'family_approval', id: 'gave_up', score: M.approval?.score ?? 0, npc: id, name: partnerInfo(ctx, id).name });
      clearCouple(state);
      return { ok: true };
    case 'talk': case 'apologize': case 'ignore': {
      const tag = P.tag ?? topTag(state, ctx);
      if (choice === 'talk') scaleConflict(state, ctx, ctx.rng.chance(0.5 + 0.3 * z(ctx, HERO, 'agreeableness')) ? 0.45 : 0.85, tag);
      else if (choice === 'apologize') scaleConflict(state, ctx, 0.75);
      else {
        scaleConflict(state, ctx, 1.1, tag);
        ctx.dispatch('relations.change', { id, romance: -5, trust: -3, cause: 'event', ref: 'fight_ignored' });
      }
      return { ok: true };
    }
    case 'reconcile': {
      const R = B(ctx).divorce.reconcile;
      if (ctx.rng.chance(interp(R.chance, rel(ctx, id)?.trust ?? 0))) {
        for (const k of tagIds(ctx)) M.conflict[k] = Math.max(0, (M.conflict[k] ?? 0) + R.conflict * ((M.conflict[k] ?? 0) / Math.max(1, total(M))));
        ctx.dispatch('relations.change', { id, trust: 8, romance: 5, cause: 'event', ref: 'reconciled' });
        log(ctx, { type: 'family_reconciled', id: 'ok', npc: id, name: partnerInfo(ctx, id).name });
      } else {
        log(ctx, { type: 'family_reconciled', id: 'failed', npc: id, name: partnerInfo(ctx, id).name });
        divorce(state, ctx, 'agreement', P.fault);
      }
      return { ok: true };
    }
    case 'agreement': divorce(state, ctx, 'agreement', P.fault); return { ok: true };
    case 'lawsuit': divorce(state, ctx, 'lawsuit', P.fault); return { ok: true };
    case 'forgive':
      scaleConflict(state, ctx, 0.7, 'affair');
      ctx.dispatch('relations.change', { id, trust: 5, cause: 'event', ref: 'forgive' });
      return { ok: true };
    case 'casual_yes': casual(state, ctx, id); return { ok: true };
    case 'casual_no': case 'match_no': return { ok: true };
    case 'match_yes': match(state, ctx, id); return { ok: true };
    default: return { ok: false };
  }
}

// ── 한 달 ──
function sync(state, ctx) {
  const M = S(state);
  if (!M.stage) return;
  const r = rel(ctx, M.partner);
  // 관계가 끝났으면(이별·약혼 파혼) 정리 — 배우자는 이혼 결정으로만 끝난다
  if (!isPartner(r) && M.stage !== 'married') {
    history(state, ctx, 'broke_off', M.partner, M.stage);
    clearCouple(state);
  }
}

function tick(state, ctx, years) {
  const M = S(state);
  sync(state, ctx);
  if (M.pending) return;
  if (M.stage === 'married' || M.stage === 'cohabit') {
    householdFlow(state, ctx, years);
    // 함께 사는 사람은 날마다 본다(무접촉으로 잊히지 않는다)
    ctx.dispatch('relations.touch', { id: M.partner });
  }
  if (!M.stage || M.stage === 'cohabit') considerLover(state, ctx, years);
  if (M.stage === 'engaged') {
    if (!M.prep && M.approval?.verdict === 'postponed' && due(state, M.cool.approval)) engageRetry(state, ctx);
    else if (M.prep && due(state, M.prep.due)) wedding(state, ctx);
  }
  if (!M.stage && !M.pending) matchmaking(state, ctx, years);
  if (M.stage === 'married') conflictTick(state, ctx, years);
  if (!M.pending) considerCasual(state, ctx, years);
}
/** 소개·선: 혼자인(연인 없는) 결혼 적령 주인공에게 소개팅 이벤트 */
function matchmaking(state, ctx, years) {
  const M = S(state);
  const K = B(ctx).matchmaking;
  const age = state.time.age;
  const range = M.count.marriages > 0 ? K.remarry_age ?? K.age : K.age; // 재혼 소개는 더 늦게까지(평균 재혼 연령 남 50 · 여 47)
  if (!K || age < range[0] || age > range[1] || !due(state, M.cool.proposal) || mainLover(ctx)) return;
  if (!ctx.rng.chance(yearsChance(K.per_year * traitMod(ctx, HERO, K.trait) * (M.count.marriages > 0 ? K.remarry : 1), years))) return;
  const auto = ctx.rng.chance(clamp(0.7 + 0.2 * z(ctx, HERO, 'agreeableness') - 0.2 * z(ctx, HERO, 'openness'), 0.2, 0.95)) ? 'match_yes' : 'match_no';
  // 상대는 이벤트가 새로 데려온다(npc.from new) — 선택 효과가 그 사람 스코프에서 받는다
  ask(state, ctx, 'match', null, K.event, auto);
}
/** 맞선에서 만나 보기: 성향·확률로 결혼을 전제로 한 연인 */
function match(state, ctx, id) {
  const K = B(ctx).matchmaking;
  const ok = !!id && ctx.rng.chance(clamp(K.success * traitMod(ctx, HERO, K.success_trait), 0.05, 0.9));
  if (ok) ctx.dispatch('relations.change', { id, romance: K.romance, trust: K.trust, intimacy: K.intimacy, attraction: 0.5, romance_stage: 'lover', cause: 'event', ref: 'matchmaking' });
  log(ctx, { type: 'family_match', id: ok ? 'ok' : 'no', npc: id, name: id ? partnerInfo(ctx, id).name : '' });
}
function engageRetry(state, ctx) {
  const M = S(state);
  const score = Math.min(100, (M.approval?.score ?? 0) + B(ctx).approval.persuade.score);
  M.approval = { score, verdict: score >= B(ctx).approval.pass ? 'ok' : null };
  if (M.approval.verdict === 'ok') {
    log(ctx, { type: 'family_approval', id: 'ok', score, npc: M.partner, name: partnerInfo(ctx, M.partner).name });
    startPrep(state, ctx, M.partner);
  } else ask(state, ctx, 'opposed', M.partner, 'evt_family_opposed', ctx.rng.chance(0.6) ? 'persuade' : 'force', { score_n: score, chance_pct: round(interp(B(ctx).approval.persuade.chance, score) * 100) });
}

const schemas = {
  'defs/marriage': {
    type: 'object', required: ['conflict_tags', 'income_modes', 'divorce_kinds', 'casual_outcomes', 'cost_items', 'history_kinds'],
    properties: {
      _note: { type: 'string' },
      conflict_tags: { type: 'array', items: { type: 'object', required: ['id', 'name'], properties: { id: { type: 'string', id: 'conflict_tag' }, name: { type: 'string' } } } },
      income_modes: { type: 'array', items: { type: 'object', required: ['id', 'name'] } },
      divorce_kinds: { type: 'array', items: { type: 'object', required: ['id', 'name'] } },
      casual_outcomes: { type: 'array', items: { type: 'object', required: ['id', 'name'] } },
      cost_items: { type: 'array', items: { type: 'object', required: ['id', 'name'] } },
      history_kinds: { type: 'array', items: { type: 'string' } },
    },
  },
  'balance.marriage': {
    type: 'object', required: ['check_days', 'hazard', 'proposal', 'cohabit', 'approval', 'wedding', 'gifts', 'spouse', 'conflict', 'divorce', 'npc_divorce', 'casual'],
  },
};

export default {
  id: 'marriage',
  order: 416,
  schemas,

  initState(state) {
    state.marriage ??= {};
    const M = state.marriage;
    M.partner ??= null;
    M.stage ??= null;
    M.since ??= null;
    M.approval ??= null;
    M.prep ??= null;
    M.spouse ??= null;
    M.income_mode ??= 'dual';
    M.chores ??= 50;
    M.conflict ??= {};
    M.cool ??= {};
    M.pending ??= null;
    M.history ??= [];
    M.count ??= { marriages: 0, divorces: 0 };
    M.hooks ??= { pregnancy: [] };
    M.acc ??= 0;
  },

  on: {
    date_changed(state, { from, to }, ctx) {
      const M = S(state);
      M.acc += daysBetween(from, to);
      if (M.acc < B(ctx).check_days) return;
      const years = M.acc / YEAR;
      M.acc = 0;
      tick(state, ctx, years);
    },
    // 결혼 뒤 외도(romance가 발각 때 낸다): 배우자 바람 → 갈등 + 선택(용서·협의·재판), 주인공 바람 → 배우자가 떠날 수 있다
    marriage_cheating_discovered(state, { by }, ctx) {
      const M = S(state);
      if (M.stage !== 'married') return;
      const C = B(ctx).conflict;
      if (by === HERO) {
        M.conflict.affair = clamp((M.conflict.affair ?? 0) + C.hero_affair, 0, 100);
        log(ctx, { type: 'family_affair', id: 'hero', npc: M.partner, name: partnerInfo(ctx, M.partner).name });
        if (ctx.rng.chance(B(ctx).divorce.spouse_leaves_p.hero_affair * traitMod(ctx, M.partner, { agreeableness: -0.4, neuroticism: 0.3 }))) divorce(state, ctx, 'lawsuit', 'hero');
        return;
      }
      M.conflict.affair = clamp((M.conflict.affair ?? 0) + C.affair, 0, 100);
      log(ctx, { type: 'family_affair', id: 'spouse', npc: M.partner, name: partnerInfo(ctx, M.partner).name });
      if (!M.pending) divorceTalk(state, ctx, 'affair', 'spouse');
    },
  },

  selectors: {
    /** 지금 가족 형성 상태 { partner, stage, since, years, income_mode, chores, conflict_total, top_tag } */
    status(state, ctx) {
      const M = S(state);
      return {
        partner: M.partner, stage: M.stage, since: M.since, years: M.since ? Math.floor(yearsSince(state, M.since)) : 0,
        income_mode: M.income_mode, chores: round(M.chores), conflict_total: round(total(M)), top_tag: total(M) > 0 ? topTag(state, ctx) : null,
        conflict: { ...M.conflict }, approval: M.approval, count: { ...M.count },
      };
    },
    /** 결혼 준비(약혼 중) { due, cost, split, gifts, guests, home_support } | null */
    prep: (state) => S(state).prep,
    /** 약혼 전 미리 보기(결혼 준비 화면): 지금 연인과의 계획 */
    preview: (state, ctx, id) => (id ? prepPlan(state, ctx, id) : null),
    history: (state) => S(state).history,
    pending: (state) => S(state).pending,
    /** 대출 한도용 배우자 세전 연봉(맞벌이·동거 중 일하면) */
    spouseGross: (state, ctx) => spouseGrossNow(state, ctx),
    /** 결혼 규칙 연 위험률(NPC 자율 사건 hazard): { kind: 'marry'|'divorce', age, sex, remarry, years } */
    hazard: (state, ctx, { kind, age, sex, remarry, years }) => (kind === 'divorce' ? npcDivorceHazard(B(ctx), years) : marryHazard(B(ctx), { age, sex, remarry })),
    tagName: (state, ctx, id) => D(ctx).conflict_tags.find((t) => t.id === id)?.name ?? id,
  },

  actions: {
    /** 선택 반영 { choice } */
    decide: (state, { choice }, ctx) => decide(state, ctx, choice),
    /** 맞벌이·외벌이 { mode } (배우자가 일할 수 있을 때만 맞벌이) */
    setIncomeMode(state, { mode }, ctx) {
      const M = S(state);
      if (M.stage !== 'married' || !['dual', 'single'].includes(mode)) return { ok: false };
      if (mode === 'dual' && !partnerInfo(ctx, M.partner).working) return { ok: false, reason: 'not_working' };
      M.income_mode = mode;
      return { ok: true };
    },
    /** 테스트·디버그: 바로 약혼·결혼·이혼 */
    engage: (state, { id }, ctx) => (engage(state, ctx, id), { ok: true }),
    wedding: (state, payload, ctx) => (S(state).stage === 'engaged' ? (wedding(state, ctx), { ok: true }) : { ok: false }),
    divorce: (state, { kind = 'agreement', fault = null } = {}, ctx) => (divorce(state, ctx, kind, fault), { ok: true }),
  },

  conditions: {
    // { "marriage_plan": "accept" } 자동 결정이 고를 선택(이벤트 auto_if)
    marriage_plan: (state, arg) => !!S(state).pending && inList(arg, S(state).pending.auto),
    // { "marriage_stage": "married" } / ["cohabit", "engaged"] / null(혼자)
    marriage_stage: (state, arg) => (arg === null ? !S(state).stage : inList(arg, S(state).stage)),
    // { "marriage_conflict": ">=40" } 갈등 합 / { "marriage_conflict": { "money": ">=20" } }
    marriage_conflict(state, arg) {
      const M = S(state);
      if (typeof arg !== 'object') return compare(total(M), arg);
      return Object.entries(arg).every(([k, spec]) => compare(M.conflict[k] ?? 0, spec));
    },
    // { "marriage_count": { "marriages": ">=2" } } / { "marriage_count": { "divorces": ">=1" } }
    marriage_count: (state, arg) => Object.entries(arg).every(([k, spec]) => compare(S(state).count[k] ?? 0, spec)),
  },

  effects: {
    // { "marriage": "accept" } 지금 기다리는 결정에 그 선택
    marriage(state, choice, ctx) {
      const P = S(state).pending;
      if (P && !P.id) P.id = scopeOf(ctx); // 이벤트가 데려온 사람(맞선)
      decide(state, ctx, choice);
    },
  },
};

