// 아르바이트(DESIGN 14.2.3, 세션 7①): 본업(jobs)과 별개인 단기·시간제 일. 여러 개 동시 가능(주당 시간 한도 안에서).
// - 자격: 일 상태 학생(고등학생 이상)·취업 준비·실직·휴직(jobs.status). 고등학생은 한 곳·짧게·부모 동의.
// - 공고(selectors.postings): 달마다 바뀌는 비교 카드(시드 해시 — 상태를 바꾸지 않음). 종류·시급·시간·기간·부담·요건 충족 여부.
// - 기간: semester(상시) / vacation(방학 단기, 방학 끝에 끝남) / one_day(하루, 바로 받음, 초점 칸 안 씀).
// - 근무 시간만큼 초점 칸(balance.focus.fixed의 part_time_n, 조건 part_time_slots) — 공부·시험 준비와 맞바꿈.
// - 결과: 개인 돈(버스 income_earned → economy), 경험 태그 개월(exp — 관련 공고 가점, ②), 부담(status)·연습(stats),
//   같이 일하는 사람·사장님(npc.recruit + relations.addTie 'boss'), 알바 모임(circles kind part_time).
// - 그만두기(action quit, 자동 결정 턴엔 확률로도)·잘림·폐업(risk, 1년 기준 확률).
// - NPC: 같은 자격·종류 요건·시간 한도로, 그 나이에 알바를 하는지 시드 해시로 계산(selectors.npc, 저장 없음 — 지연 계산).
// - 시간형 본업(세션 7④): 배달·택배·아르바이트를 본업으로 하면 이 시스템의 '전업' 기록(main: true)이 된다(jobs가 startMain/endMain).
//   주당 시간 = 기본 + 초점 '시간제 근무·야간 근무' 칸, 소득·비용은 곁일과 같은 jobs/hourly.js, 장시간이면 건강·스트레스·사고(일 못 함·치료비),
//   1년쯤 지나면 경력 제안 이벤트(evt_hourly_bridge — 옮길 일은 jobs.json bridges). 곁일(투잡)은 일 상태 employed 한도 안에서 따로.
import { addDays, cmpDate, daysBetween, daysInMonth } from '../core/dates.js';
import { createRng, normalizeSeed } from '../core/rng.js';
import { checkRequires } from '../jobs/requires.js';
import { compare } from '../core/conditions.js';
import { hourlyMonthly, personalWage, regionGroup, strainMult } from '../jobs/hourly.js';

const HERO = 'hero';
const B = (ctx) => ctx.data.balance.part_time;
const D = (ctx) => ctx.data['defs/part_time'];
const round1 = (v) => Math.round(v * 10) / 10;
const round2 = (v) => Math.round(v * 100) / 100;
const inList = (arg, v) => [].concat(arg).includes(v);
const yearsChance = (p, years) => 1 - (1 - p) ** years;
const ELIGIBLE = ['student', 'job_seeking', 'unemployed', 'leave', 'employed'];

const kindById = new WeakMap();
function kindDef(ctx, id) {
  const list = D(ctx).kinds;
  let m = kindById.get(list);
  if (!m) kindById.set(list, (m = new Map(list.map((k) => [k.id, k]))));
  return m.get(id) ?? null;
}
const periodDef = (ctx, id) => D(ctx).periods.find((p) => p.id === id) ?? null;
const PT = (state) => state.part_time;
function isVacation(ctx, date) {
  return !!date && (periodDef(ctx, 'vacation')?.months ?? []).includes(date.month);
}
function vacationEnd(ctx, date) {
  const p = periodDef(ctx, 'vacation');
  const months = Object.keys(p.ends).map(Number).sort((a, b) => a - b);
  const m = months.find((x) => x >= date.month) ?? months[0];
  const year = m >= date.month ? date.year : date.year + 1;
  return { year, month: m, day: Math.min(p.ends[m], daysInMonth(year, m)) };
}

// ── 한도·칸 ──
function firstRule(rules, ctx) {
  return rules.find((r) => ctx.check(r.when ?? {})) ?? null;
}
const slotsFor = (ctx, hours) => (hours > 0 ? Math.ceil(hours / B(ctx).slot_hours) : 0);
const regular = (state) => PT(state).jobs.filter((j) => j.period !== 'one_day' && !j.main); // 곁일(시간 한도·초점 칸)
const active = (state) => PT(state).jobs.filter((j) => j.period !== 'one_day'); // 본업 전업 포함(알바 모임)
const mainJob = (state) => PT(state).jobs.find((j) => j.main) ?? null;
const totalHours = (state) => regular(state).reduce((s, j) => s + j.hours, 0);

function limit(state, ctx) {
  const r = firstRule(B(ctx).hours_limit, ctx);
  const used = totalHours(state);
  return { hours: r?.hours ?? 0, max_jobs: r?.max_jobs ?? B(ctx).max_jobs, used, jobs: regular(state).length };
}

const homeRegion = (ctx) => regionGroup(ctx.data, ctx.has('family.city') ? ctx.select('family.city')?.id : null);
/** 월 소득 { hours, night, rate, gross, costs, net } — 곁일·본업 같은 계산(jobs/hourly.js) */
const monthOf = (ctx, job) => hourlyMonthly(ctx.data, kindDef(ctx, job.kind), job, { region: homeRegion(ctx) });
const monthlyPay = (ctx, kindId, wage, hours) => monthOf(ctx, { kind: kindId, wage, hours }).net;

// ── 자격 ──
function eligible(state, ctx) {
  const status = ctx.select('jobs.status');
  if (!ELIGIBLE.includes(status)) return { ok: false, reason: 'status', status };
  if (status === 'student' && !ctx.check({ school_stage: ['high', 'adult'] })) return { ok: false, reason: 'too_young', status };
  return { ok: true, status };
}
function parentConsent(state, ctx) {
  if (!ctx.check({ school_stage: 'high' })) return true;
  const w = ctx.has('focus.parentStyle') ? ctx.select('focus.parentStyle')?.study ?? 1 : 1;
  return w <= B(ctx).parent_consent.refuse_study_weight;
}

/** 공고 하나를 지금 잡을 수 있나 → { ok, reasons: [{ key, … }] } */
function checkPosting(state, ctx, post) {
  const reasons = [];
  const k = kindDef(ctx, post.kind);
  const el = eligible(state, ctx);
  if (!el.ok) reasons.push({ key: el.reason, status: el.status });
  const high = ctx.check({ school_stage: 'high' });
  if (high && !k.high_ok) reasons.push({ key: 'high_school' });
  if (high && !parentConsent(state, ctx)) reasons.push({ key: 'parent' });
  const req = ctx.select('jobs.meets', k.requires);
  for (const f of req.fails) reasons.push(f);
  if (post.period === 'vacation' && !isVacation(ctx, state.time.date)) reasons.push({ key: 'not_vacation' });
  if (post.period !== 'one_day') {
    const L = limit(state, ctx);
    if (L.jobs >= L.max_jobs) reasons.push({ key: 'max_jobs', max: L.max_jobs });
    if (L.used + post.hours > L.hours) reasons.push({ key: 'hours', max: L.hours, used: L.used });
    const extra = slotsFor(ctx, L.used + post.hours) - slotsFor(ctx, L.used);
    const free = ctx.select('focus.time').free;
    if (free - extra < B(ctx).min_free_slots) reasons.push({ key: 'slots', need: extra, free });
    if (PT(state).jobs.some((j) => j.posting === post.id)) reasons.push({ key: 'taken' });
  } else {
    const last = PT(state).last_one_day;
    if (last && daysBetween(last, state.time.date) < B(ctx).one_day.rest_days) reasons.push({ key: 'rest', days: B(ctx).one_day.rest_days });
  }
  return { ok: !reasons.length, reasons };
}

// ── 공고(달마다, 시드 해시) ──
function monthKey(date) {
  return `${date.year}-${date.month}`;
}
function makePosting(ctx, rng, id, kind, period, date) {
  const b = B(ctx);
  const k = kind;
  const hours = period === 'one_day' ? b.one_day.hours : 2 * Math.round(rng.int(k.hours[0], k.hours[1]) / 2);
  const wage = round2(b.min_wage * k.wage_mult * (1 + rng.float(-b.postings.wage_noise, b.postings.wage_noise)));
  return {
    id, kind: k.id, name: k.name, icon: k.icon, shop: rng.pick(k.shops), period, hours,
    wage: Math.max(b.min_wage, wage),
    burden: k.burden, exp: k.exp,
    until: period === 'vacation' ? vacationEnd(ctx, date) : null,
  };
}
const postingsCache = new WeakMap();
function rawPostings(state, ctx) {
  const date = state.time.date;
  const key = `${state.meta?.seed}:${monthKey(date)}`;
  const hit = postingsCache.get(state.part_time);
  if (hit?.key === key) return hit.list;
  const rng = createRng({ a: normalizeSeed(`${state.meta?.seed}:part_time:${key}`) });
  const kinds = D(ctx).kinds.filter((k) => !k.deprecated && !k.main_only);
  const vac = isVacation(ctx, date);
  const out = [];
  for (let i = 0; i < B(ctx).postings.count; i++) {
    const k = rng.pick(kinds);
    const periods = k.periods.filter((p) => p !== 'one_day' && (p !== 'vacation' || vac));
    if (!periods.length) { i--; if (out.length > 50) break; continue; }
    const period = vac && periods.includes('vacation') && rng.chance(0.6) ? 'vacation' : periods.includes('semester') ? 'semester' : periods[0];
    out.push(makePosting(ctx, rng, `${monthKey(date)}:${i}`, k, period, date));
  }
  const oneDay = kinds.filter((k) => k.periods.includes('one_day'));
  for (let i = 0; i < B(ctx).postings.one_day_count && oneDay.length; i++) out.push(makePosting(ctx, rng, `${monthKey(date)}:d${i}`, rng.pick(oneDay), 'one_day', date));
  postingsCache.set(state.part_time, { key, list: out });
  return out;
}
function postings(state, ctx) {
  if (!state.time) return [];
  return rawPostings(state, ctx).map((p) => {
    const c = checkPosting(state, ctx, p);
    return { ...p, monthly: p.period === 'one_day' ? null : monthlyPay(ctx, p.kind, p.wage, p.hours), pay: p.period === 'one_day' ? round1(p.wage * p.hours) : null, slots: p.period === 'one_day' ? 0 : slotsFor(ctx, p.hours), ok: c.ok, reasons: c.reasons };
  });
}

// ── 잡기·그만두기 ──
function take(state, ctx, { id }) {
  const post = postings(state, ctx).find((p) => p.id === id);
  if (!post) return { ok: false, reason: 'no_posting' };
  if (!post.ok) return { ok: false, reason: post.reasons[0]?.key ?? 'no', reasons: post.reasons };
  const P = PT(state);
  const k = kindDef(ctx, post.kind);
  if (post.period === 'one_day') return oneDay(state, ctx, post, k);
  const uid = `pt${++P.seq}`;
  const job = {
    uid, posting: post.id, kind: post.kind, shop: post.shop, period: post.period, hours: post.hours, wage: post.wage,
    start: { ...state.time.date }, until: post.until, earned: 0, months: 0, people: [], boss: null,
  };
  P.jobs.push(job);
  meetCoworkers(state, ctx, job, k);
  ctx.log({ type: 'part_time_started', id: post.kind, uid, name: k.name, shop: post.shop, hours: post.hours, wage: post.wage, monthly: post.monthly, period: post.period, period_name: periodDef(ctx, post.period)?.name ?? '' });
  ctx.emit('part_time_started', { uid, kind: post.kind, period: post.period });
  return { ok: true, uid };
}

function meetCoworkers(state, ctx, job, k) {
  if (!ctx.has('npc.recruit')) return;
  const max = B(ctx).coworkers_max_recruit;
  const n = Math.min(max, ctx.rng.int(k.coworkers[0], k.coworkers[1]));
  for (let i = 0; i < n; i++) {
    const r = ctx.dispatch('npc.recruit', { role: 'coworker' });
    if (r?.ok && r.id && !job.people.includes(r.id)) job.people.push(r.id);
  }
  if (k.boss && job.people.length < max + 1) {
    const r = ctx.dispatch('npc.recruit', { role: 'coworker', generation: 'elder' });
    if (r?.ok && r.id) {
      job.boss = r.id;
      if (ctx.has('relations.addTie')) ctx.dispatch('relations.addTie', { id: r.id, tie: 'boss' });
    }
  }
}

function oneDay(state, ctx, post, k) {
  const P = PT(state);
  const pay = round1(post.wage * post.hours);
  P.last_one_day = { ...state.time.date };
  P.earned_total = round1(P.earned_total + pay);
  P.exp[k.exp] = round2((P.exp[k.exp] ?? 0) + post.hours / (B(ctx).slot_hours * 4));
  // 하루 알바: 그 주 하루치(칸 × 1주)만큼
  burden(ctx, k, (post.hours / B(ctx).slot_hours) / 52.18);
  ctx.emit('income_earned', { kind: 'part_time', amount: pay, source: post.kind });
  remember(state, ctx, { kind: post.kind, shop: post.shop, period: 'one_day', start: { ...state.time.date }, end: { ...state.time.date }, earned: pay, months: 0, reason: 'done' });
  ctx.log({ type: 'part_time_one_day', id: post.kind, name: k.name, shop: post.shop, hours: post.hours, pay });
  return { ok: true, pay };
}

function remember(state, ctx, rec) {
  const P = PT(state);
  P.history.push(rec);
  if (P.history.length > B(ctx).history_max) P.history.splice(0, P.history.length - B(ctx).history_max);
}

function end(state, ctx, job, reason) {
  const P = PT(state);
  P.jobs = P.jobs.filter((j) => j !== job);
  const k = kindDef(ctx, job.kind);
  remember(state, ctx, { kind: job.kind, shop: job.shop, period: job.period, start: job.start, end: { ...state.time.date }, earned: round1(job.earned), months: round1(job.months), reason });
  if (!job.main) ctx.log({ type: 'part_time_ended', id: job.kind, uid: job.uid, name: k?.name ?? '', shop: job.shop, reason, earned: round1(job.earned), months: round1(job.months) }); // 본업은 jobs가 남긴다
  ctx.emit('part_time_ended', { uid: job.uid, kind: job.kind, reason });
}

function quit(state, ctx, { uid }) {
  const job = PT(state).jobs.find((j) => j.uid === uid);
  if (!job) return { ok: false, reason: 'no_job' };
  end(state, ctx, job, 'quit');
  return { ok: true };
}

// ── 시간 흐름: 급여·부담·경험·위험 ──
// burden·practice는 초점 활동과 같은 단위(1칸당 1년 변화율) — scale = 칸 수 × 경과년수
function burden(ctx, k, scale, mult = {}) {
  const st = {};
  for (const [id, v] of Object.entries(k.burden ?? {})) if (v) st[id] = round2(v * scale * (mult[id] ?? 1));
  if (Object.keys(st).length && ctx.has('status.change')) ctx.dispatch('status.change', st);
  const pr = {};
  for (const [id, v] of Object.entries(k.practice ?? {})) if (v) pr[id] = round2(v * scale);
  if (Object.keys(pr).length && ctx.has('stats.add')) ctx.dispatch('stats.add', pr);
}

function work(state, ctx, from, to) {
  const P = PT(state);
  if (!P.jobs.length) return;
  let paid = 0;
  for (const job of [...P.jobs]) {
    if (job.main) { workMain(state, ctx, job, from, to); continue; }
    const start = cmpDate(job.start, from) > 0 ? job.start : from;
    const stop = job.until && cmpDate(job.until, to) < 0 ? job.until : to;
    const days = Math.max(0, daysBetween(start, stop));
    if (days > 0) {
      const k = kindDef(ctx, job.kind);
      const pay = monthOf(ctx, job).net * (days / 30.437);
      job.earned += pay;
      paid += pay;
      const months = days / 30.437;
      job.months += months;
      P.exp[k.exp] = round2((P.exp[k.exp] ?? 0) + months);
      burden(ctx, k, (job.hours / B(ctx).slot_hours) * (days / 365.2425));
    }
    if (job.until && cmpDate(job.until, to) <= 0) { end(state, ctx, job, 'season_end'); continue; }
    // 위험: 잘림·폐업(항상), 그만둠(자동 결정 턴에서만 — 직접 할 땐 내가 정한다)
    const k = kindDef(ctx, job.kind);
    const years = days / 365.2425;
    if (years > 0) {
      if (ctx.rng.chance(yearsChance(k.risk.closure, years))) { end(state, ctx, job, 'closure'); continue; }
      if (ctx.rng.chance(yearsChance(k.risk.fire, years))) { end(state, ctx, job, 'fired'); continue; }
      if (ctx.turnOptions?.auto && ctx.rng.chance(yearsChance(k.risk.quit, years))) { end(state, ctx, job, 'quit'); continue; }
    }
  }
  if (paid > 0) {
    P.earned_total = round1(P.earned_total + paid);
    ctx.emit('income_earned', { kind: 'part_time', amount: round1(paid), source: 'part_time' });
  }
}

// ── 시간형 본업(전업) ──
const FT = (ctx) => B(ctx).full_time;
/** 본업 기록을 만든다(jobs.employ) { job, kind? } → uid */
function startMain(state, ctx, { job, kind }) {
  const P = PT(state);
  endMain(state, ctx, { reason: 'move' });
  const def = ctx.select('jobs.jobDef', job);
  const kinds = [].concat(kind ?? def?.part_time ?? []).filter((id) => kindDef(ctx, id));
  if (!kinds.length) return { ok: false, reason: 'no_kind' };
  const k = kindDef(ctx, ctx.rng.pick(kinds));
  const uid = `pt${++P.seq}`;
  const rec = {
    uid, kind: k.id, main: true, job, shop: ctx.rng.pick(k.shops), period: 'semester', hours: FT(ctx).base_hours, night: 0,
    wage: personalWage(ctx.data, k, ctx.rng.normal(0, 1)), start: { ...state.time.date }, until: null,
    earned: 0, months: 0, people: [], boss: null, off_until: null, offered: false,
  };
  P.jobs.push(rec);
  meetCoworkers(state, ctx, rec, k);
  return { ok: true, uid };
}
function endMain(state, ctx, { reason = 'quit' } = {}) {
  const m = mainJob(state);
  if (m) end(state, ctx, m, reason);
  return { ok: !!m };
}
/** 이번 턴 초점 배분 → 주당 시간(기본 + 칸 × slot_hours, 야간 칸은 야간 시간) */
function setMainHours(state, ctx, slots) {
  const m = mainJob(state);
  if (!m) return;
  // 활동 정의의 hours 표시(shift 주간·night 야간 — defs/focus.json)로 센다
  const acts = ctx.data['defs/focus'].activities;
  const kind = (x) => (x?.kind === 'activity' ? acts.find((a) => a.id === x.id)?.hours ?? null : null);
  const shift = (slots ?? []).filter((x) => kind(x));
  const night = shift.filter((x) => kind(x) === 'night').length;
  m.hours = Math.min(FT(ctx).max_hours, FT(ctx).base_hours + B(ctx).slot_hours * shift.length);
  m.night = Math.min(m.hours, B(ctx).slot_hours * night);
}
function workMain(state, ctx, job, from, to) {
  const P = PT(state);
  const k = kindDef(ctx, job.kind);
  const start = job.off_until && cmpDate(job.off_until, from) > 0 ? job.off_until : cmpDate(job.start, from) > 0 ? job.start : from;
  const days = Math.max(0, daysBetween(start, to));
  if (!days) return;
  const years = days / 365.2425;
  const months = days / 30.437;
  const m = monthOf(ctx, job);
  const gross = round1(m.gross * months);
  const costs = round1(m.costs * months);
  const before = round1(gross - costs);
  // 세전(비용 뺀) → 실수령: 본업 연 소득 기준 실효세율(money.takeHome)
  const annual = m.net * 12;
  const amount = round1(annual > 0 && ctx.has('money.takeHome') ? before * ctx.select('money.takeHome', annual) / annual : before);
  job.earned += amount;
  job.months += months;
  P.earned_total = round1(P.earned_total + amount);
  P.exp[k.exp] = round2((P.exp[k.exp] ?? 0) + months);
  if (amount > 0) ctx.emit('income_earned', { kind: 'salary', amount, gross: before, receipts: gross, costs, source: job.job });
  // 종류 기본 부담(시간 비례) — 건강 쪽은 장시간 배수(≤48시간 약하게, ≥55시간 크게, 사이 매끄럽게 — DESIGN 14.18-3)
  burden(ctx, k, (job.hours / B(ctx).slot_hours) * years, { health: strainMult(ctx.data, job.hours) });
  // 장시간: 연장 시간 건강·스트레스, 사고(일 못 하는 기간 + 치료비)
  const F = FT(ctx);
  const over = Math.max(0, job.hours - F.week_hours);
  const oh = F.overwork.health ?? 0;
  if (over && ctx.has('status.change')) ctx.dispatch('status.change', { health: round2(oh * over * years), stress: round2(F.overwork.stress * over * years) });
  const I = F.injury;
  if ((k.injury ?? 0) > 0 && ctx.rng.chance(yearsChance(Math.min(I.cap, (I.base + I.k * over * over) * k.injury), years))) {
    const off = ctx.rng.int(I.days[0], I.days[1]);
    const cost = ctx.rng.int(I.cost[0], I.cost[1]);
    job.off_until = addDays(to, off);
    if (ctx.has('health.addCondition')) ctx.dispatch('health.addCondition', { id: 'injury', days: off });
    ctx.emit('money_spent', { kind: 'treatment', amount: cost, source: 'work_injury' });
    ctx.log({ type: 'hourly_injury', job: job.job, days: off, cost });
  }
  // 경력 제안(한 번): 옮길 수 있는 일이 하나라도 있으면 이벤트
  const bridge = D(ctx).entry?.bridge;
  if (bridge && !job.offered && job.months >= bridge.months && ctx.has('events.trigger')
      && ['regular', 'manager', 'startup'].some((option) => ctx.check({ job_bridge: option }))) {
    const offer = ctx.dispatch('events.trigger', { id: 'evt_hourly_bridge' });
    if (offer?.ok) {
      job.offered = true;
      P.exp[k.exp] = round2((P.exp[k.exp] ?? 0) + bridge.series_bonus_months);
    }
  }
}

/** 본업 화면 값(월) { kind, name, icon, shop, hours, night, rate, gross, costs, net, off_until, months } */
function mainView(state, ctx) {
  const m = mainJob(state);
  if (!m) return null;
  const k = kindDef(ctx, m.kind);
  const v = monthOf(ctx, m);
  const off = m.off_until && state.time && cmpDate(m.off_until, state.time.date) > 0 ? m.off_until : null;
  return { uid: m.uid, kind: m.kind, name: k?.name ?? '', icon: k?.icon ?? '🧾', shop: m.shop, ...v, wage: m.wage, off_until: off, months: round1(m.months) };
}

// 자격·시간 한도가 바뀌면(졸업·입대·취업·개학) 맞춘다
function enforce(state, ctx) {
  const P = PT(state);
  if (!P.jobs.length) return;
  const el = eligible(state, ctx);
  if (!el.ok) {
    for (const j of [...regular(state)]) end(state, ctx, j, 'status');
    return;
  }
  const L = limit(state, ctx);
  let used = L.used;
  const jobs = regular(state);
  while ((used > L.hours || jobs.length > L.max_jobs) && jobs.length) {
    const j = jobs.pop();
    used -= j.hours;
    end(state, ctx, j, 'hours');
  }
}

function autoTake(state, ctx) {
  if (!ctx.turnOptions?.auto || regular(state).length) return;
  const A = B(ctx).auto;
  const rule = firstRule(A.monthly, ctx);
  if (!rule?.p) return;
  const decile = ctx.select('family.info')?.income_decile ?? 5;
  const p = rule.p * (A.decile_mult[decile - 1] ?? 1);
  if (!ctx.rng.chance(p)) return;
  const ok = postings(state, ctx).filter((x) => x.ok && x.period !== 'one_day');
  if (!ok.length) return;
  const pick = ctx.rng.weighted(ok, (x) => x.monthly);
  take(state, ctx, { id: pick.id });
}

// ── NPC(지연 계산) ──
function npcStatus(ctx, person, aff) {
  if (aff === 'high') return 'high';
  if (aff === 'university') return 'university';
  if (aff === 'unemployed' && person.age >= 19 && person.age < 35) return 'job_seeking';
  return null;
}
function npcPartTime(state, ctx, id) {
  if (!state.time || !ctx.has('npc.person')) return null;
  const p = ctx.select('npc.person', id);
  if (!p) return null;
  const person = ctx.select('jobs.person', id);
  const status = npcStatus(ctx, person, p.affiliation?.type);
  if (!status) return null;
  const N = B(ctx).npc;
  const decile = (ctx.has('npc.home') ? ctx.select('npc.home', id)?.income_decile : null) ?? 5;
  const share = (N.share[status] ?? 0) * (N.decile_mult[decile - 1] ?? 1);
  const h = normalizeSeed(`${state.meta?.seed}:pt_npc:${id}:${p.age}`) / 4294967296;
  if (h >= share) return null;
  const rng = createRng({ a: normalizeSeed(`${state.meta?.seed}:pt_npc_kind:${id}:${p.age}`) });
  const kinds = D(ctx).kinds.filter((k) => !k.deprecated && !k.main_only && k.periods.includes('semester') && (status !== 'high' || k.high_ok) && checkRequires(ctx.data, k.requires, person).ok);
  if (!kinds.length) return null;
  const k = rng.pick(kinds);
  const cap = status === 'high' ? B(ctx).hours_limit.find((r) => r.when?.school_stage === 'high')?.hours ?? 12 : status === 'university' ? 24 : 40;
  const hours = Math.min(cap, 2 * Math.round(rng.int(k.hours[0], k.hours[1]) / 2));
  const wage = round2(B(ctx).min_wage * k.wage_mult);
  return { kind: k.id, name: k.name, icon: k.icon, shop: rng.pick(k.shops), hours, wage, monthly: monthlyPay(ctx, k.id, wage, hours), exp: k.exp, status };
}

// ── 스키마 ──
const schemas = (data) => {
  const expTags = new Set((data['defs/work']?.tags?.exp ?? []).map((t) => t.id));
  const statIds = new Set((data['defs/stats']?.stats ?? []).map((s) => s.id));
  const statusIds = new Set((data['defs/status']?.status ?? []).map((s) => s.id));
  return {
    'defs/part_time': {
      type: 'object', required: ['periods', 'kinds'],
      properties: {
        periods: { type: 'array', items: { type: 'object', required: ['id', 'name'], properties: { id: { type: 'string', id: 'pt_period', enum: ['semester', 'vacation', 'one_day'] } } },
          custom: (v) => (v.some((p) => p.id === 'vacation' && p.months && p.ends) ? null : 'vacation 기간에 months·ends 필요') },
        kinds: { type: 'array', items: { type: 'object', required: ['id', 'name', 'wage_mult', 'hours', 'periods', 'burden', 'requires', 'exp', 'risk', 'coworkers', 'shops'], properties: {
          id: { type: 'string', id: 'pt_kind', custom: (v) => (/^pt_[a-z0-9_]+$/.test(v) ? null : 'id는 pt_로 시작') },
          name: { type: 'string' }, icon: { type: 'string' }, deprecated: { type: 'boolean' }, high_ok: { type: 'boolean' }, boss: { type: 'boolean' },
          wage_mult: { type: 'number', min: 1, max: 10 },
          rates: { type: 'string', custom: (v) => (data['defs/pay']?.derived?.hourly?.[v] ? null : `defs/pay derived.hourly에 없는 rates '${v}'`) },
          injury: { type: 'number', min: 0, max: 3 }, main_only: { type: 'boolean' },
          hours: { type: 'array', items: { type: 'integer', min: 1, max: 52 }, custom: (v) => (v.length === 2 && v[0] <= v[1] ? null : '[최소, 최대] 주당 시간') },
          periods: { type: 'array', items: { type: 'string', ref: 'pt_period' } },
          burden: { type: 'object', values: { type: 'number' }, custom: (v) => { const bad = Object.keys(v).filter((k) => statusIds.size && !statusIds.has(k)); return bad.length ? `모르는 상태 ${bad.join(', ')}` : null; } },
          practice: { type: 'object', keyRef: 'stat', values: { type: 'number', min: 0, max: 2 } },
          requires: { type: 'object', custom: (v) => { const bad = Object.keys(v).filter((k) => !['age', 'education_min', 'stats', 'enrolled', 'majors'].includes(k)); if (bad.length) return `모르는 요건 키 ${bad.join(', ')}`; const s = Object.keys(v.stats ?? {}).filter((k) => !statIds.has(k)); return s.length ? `모르는 능력치 ${s.join(', ')}` : null; } },
          exp: { type: 'string', custom: (v) => (expTags.has(v) ? null : `defs/work tags.exp에 없는 경험 태그 '${v}'`) },
          risk: { type: 'object', required: ['quit', 'fire', 'closure'], values: { type: 'number', min: 0, max: 1 } },
          coworkers: { type: 'array', items: { type: 'integer', min: 0, max: 10 }, custom: (v) => (v.length === 2 && v[0] <= v[1] ? null : '[최소, 최대]') },
          shops: { type: 'array', items: { type: 'string' }, custom: (v) => (v.length ? null : '가게 이름 하나 이상') },
        } } },
      },
    },
    'balance.part_time': {
      type: 'object',
      required: ['min_wage', 'weeks_per_month', 'holiday', 'slot_hours', 'min_free_slots', 'max_jobs', 'hours_limit', 'parent_consent', 'postings', 'one_day', 'auto', 'npc', 'exp_bonus', 'coworkers_max_recruit', 'history_max', 'legal', 'region_groups', 'full_time'],
      properties: {
        min_wage: { type: 'number', min: 0.5, max: 5 },
        slot_hours: { type: 'number', min: 1 },
        hours_limit: { type: 'array', items: { type: 'object', required: ['when', 'hours'], properties: { when: { type: 'condition' }, hours: { type: 'number', min: 0, max: 60 } } } },
        auto: { type: 'object', required: ['monthly', 'decile_mult'], properties: { monthly: { type: 'array', items: { type: 'object', required: ['when', 'p'], properties: { when: { type: 'condition' }, p: { type: 'number', min: 0, max: 1 } } } }, decile_mult: { type: 'array', items: { type: 'number', min: 0 }, custom: (v) => (v.length === 10 ? null : '10분위 10개') } } },
      },
    },
  };
};

export default {
  id: 'partTime',
  order: 186,
  schemas,

  initState(state) {
    state.part_time ??= {};
    const P = state.part_time;
    P.jobs ??= [];
    P.exp ??= {};
    P.history ??= [];
    P.seq ??= 0;
    P.earned_total ??= 0;
    P.last_one_day ??= null;
  },

  on: {
    focus_committed(state, { slots }, ctx) {
      setMainHours(state, ctx, slots);
    },
    date_changed(state, { from, to }, ctx) {
      work(state, ctx, from, to);
      if (from.month !== to.month || from.year !== to.year) {
        enforce(state, ctx);
        autoTake(state, ctx);
      }
    },
    work_status_changed(state, payload, ctx) {
      enforce(state, ctx);
    },
  },

  selectors: {
    /** 시간형 본업(전업) 화면 값 | null */
    main: (state, ctx) => mainView(state, ctx),
    /** 지금 하는 알바(곁일) [{ uid, kind, name, icon, shop, period, period_name, hours, wage, monthly, slots, start, until, earned, months, people, boss }] */
    list: (state, ctx) => PT(state).jobs.filter((j) => !j.main).map((j) => {
      const k = kindDef(ctx, j.kind);
      return { ...j, name: k?.name ?? '', icon: k?.icon ?? '🧾', period_name: periodDef(ctx, j.period)?.name ?? '', monthly: monthOf(ctx, j).net, slots: slotsFor(ctx, j.hours), earned: round1(j.earned), months: round1(j.months) };
    }),
    /** 주당 시간 한도 { hours, max_jobs, used, jobs } */
    limit: (state, ctx) => limit(state, ctx),
    /** 알바가 차지하는 초점 칸 수 */
    slots: (state, ctx) => slotsFor(ctx, totalHours(state)),
    /** 지금 알바를 할 수 있는 상태인가 { ok, reason, status } */
    eligible: (state, ctx) => eligible(state, ctx),
    /** 이달의 공고(비교 카드) [{ id, kind, name, icon, shop, period, hours, wage, monthly|pay, slots, burden, exp, until, ok, reasons }] */
    postings: (state, ctx) => postings(state, ctx),
    /** 경험 태그별 개월 { service: 7.5, … } */
    exp: (state) => PT(state).exp,
    /** 관련 공고 가점(② 직업 공고가 쓴다): 태그 목록의 경험 개월 합 × per_month, ≤ max */
    expBonus: (state, ctx, tags = []) => {
      const E = B(ctx).exp_bonus;
      const months = [].concat(tags).reduce((s, t) => s + (PT(state).exp[t] ?? 0), 0);
      return Math.min(E.max, round2(months * E.per_month));
    },
    history: (state) => PT(state).history,
    earned: (state) => PT(state).earned_total,
    vacation: (state, ctx) => isVacation(ctx, state.time?.date),
    /** 알바 모임(circles kind part_time): 지금 하는 가장 오래된 알바 uid | null */
    circleKey: (state) => active(state)[0]?.uid ?? null,
    /** 그 알바에서 만난 사람(동료·사장님) */
    circleMembers: (state) => {
      const j = active(state)[0];
      return j ? [...j.people, ...(j.boss ? [j.boss] : [])] : [];
    },
    /** 그 알바 가게 이름 */
    circleName: (state) => active(state)[0]?.shop ?? null,
    /** NPC의 지금 알바(지연 계산) { kind, name, shop, hours, wage, monthly, exp, status } | null */
    npc: (state, ctx, id) => npcPartTime(state, ctx, id),
  },

  actions: {
    /** 시간형 본업 시작 { job, kind? } → { ok, uid } (jobs.employ가 부른다) */
    startMain: (state, payload, ctx) => startMain(state, ctx, payload),
    /** 시간형 본업 끝 { reason } (jobs.quit·이직) */
    endMain: (state, payload, ctx) => endMain(state, ctx, payload),
    /** 공고 잡기 { id } → { ok, uid } | { ok: true, pay }(하루짜리) | { ok: false, reason, reasons } */
    take: (state, payload, ctx) => take(state, ctx, payload),
    /** 그만두기 { uid } */
    quit: (state, payload, ctx) => quit(state, ctx, payload),
  },

  conditions: {
    // { "part_time_slots": ">=1" } 알바가 차지하는 초점 칸(초점 고정 칸 규칙용)
    part_time_slots: (state, arg, ctx) => {
      const n = slotsFor(ctx, totalHours(state));
      return compare(n, arg);
    },
    // { "part_time": true } 알바 중 · "pt_cafe" / ["pt_cafe", "pt_serving"] 그 종류 하는 중
    part_time: (state, arg) => {
      const jobs = regular(state);
      if (typeof arg === 'boolean') return !!jobs.length === arg;
      return jobs.some((j) => inList(arg, j.kind));
    },
    // { "part_time_exp": { "service": ">=6" } } 경험 개월
    part_time_exp: (state, arg) => Object.entries(arg).every(([t, spec]) => compare(PT(state).exp[t] ?? 0, spec)),
    // { "vacation": true } 방학(1~2월·7~8월)
    vacation: (state, arg, ctx) => isVacation(ctx, state.time?.date) === arg,
  },

  effects: {
    // { "part_time_quit": true } 지금 하는 알바 전부 그만둠(이벤트 — 임금 체불 등) · "pt_cafe" 그 종류만
    part_time_quit: (state, arg, ctx) => {
      for (const j of [...regular(state)]) if (arg === true || inList(arg, j.kind)) end(state, ctx, j, 'event');
    },
  },
};
