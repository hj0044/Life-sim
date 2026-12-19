// 주인공 취업 활동(DESIGN 14.5·14.12-1, 세션 7②) — jobs 시스템이 부른다. state.jobs.seek / wish만 쓴다.
// 공고(postings): 경로별 비교 카드. 상태를 바꾸지 않는 시드 해시(같은 달·시즌이면 같은 공고).
//   open_recruit: 공채 시즌(balance.jobs.entry.seasons의 달)에만 — 지원(최대 apply_max) → results_days 뒤 결과 → 합격(offers)
//   license: 면허(트랙 국가시험 합격)가 있으면 언제나 · instant: 바로 시작(배달·계약직·크리에이터)
//   exam: 시험 준비(초점 고정 칸) → 해마다 entry_exam.month 1일 시험 · startup: 창업(자본 = 개인 돈 + 가구 지원 + 사업대출)
// 합격·시험 합격은 offers에 들어가고, 입사(accept)·거절(decline). 기한이 지나면 가장 나은 곳에 자동 입사(그냥 두면 놓치지 않게).
// 학생(졸업 예정)이 입사하면 졸업 뒤 3월 1일 시작(pending).
import { createRng, normalizeSeed } from '../core/rng.js';
import { addDays, addMonths, cmpDate, daysBetween } from '../core/dates.js';
import { bandAmount, compensationBand, payModel } from './pay.js';
import { applicantZ, offerChance, examChance, firstSalary, distanceOf, chanceLevel } from './entry.js';
import { checkRequires } from './requires.js';
import { retireAgeOf } from './career.js';
import { employerById } from './employers.js';
import { entriesOf, entryOf, entryRequires, entryEmployers, entryName, examOf, hasRoute } from './entries.js';
import { ventureProfile } from './venture.js';
import { actZ, actChance, actApplyExtra, actPrepMult, actSeekStress } from './activity.js';

const HERO = 'hero';
const EN = (ctx) => ctx.data.balance.jobs.entry;
const JOBS = (ctx) => ctx.data.jobs.jobs.filter((j) => !j.deprecated);
const jobDef = (ctx, id) => ctx.data.jobs.jobs.find((j) => j.id === id) ?? null;
const empDef = (ctx, id) => employerById(ctx.data, id);
const types = (ctx) => ctx.data['defs/employers'].types;
const round10 = (v) => Math.round(v / 10) * 10;

export function newSeek() {
  return { since: null, months: 0, applied: {}, resolved: [], results: [], offers: [], prep: null, fails: 0, referral: null, pending: null, startups: 0 };
}

// ── 누가 지금 지원할 수 있나 ──
/** 주인공 취업 활동 자격 { ok, kind: 'seeker'|'graduating'|'employed', reason } */
export function seekStatus(state, ctx) {
  const status = ctx.select('jobs.status');
  if (['job_seeking', 'unemployed'].includes(status)) return { ok: true, kind: 'seeker', status };
  if (status === 'employed' || status === 'leave') return { ok: true, kind: 'employed', status };
  if (status === 'student') {
    const st = ctx.has('education.standing') ? ctx.select('education.standing') : undefined;
    const rec = state.education?.hero;
    if (st?.type === 'university') {
      const years = st.track === rec?.grad?.track && rec?.grad ? rec.grad.years : rec?.years ?? 4;
      if (st.grade >= years) return { ok: true, kind: 'graduating', status };
    }
    if (st?.type === 'high' && st.grade >= 3 && rec?.decision === 'work') return { ok: true, kind: 'graduating', status };
    return { ok: false, reason: 'student', status };
  }
  return { ok: false, reason: status ?? 'young', status };
}

// ── 공고 ──
const seasonOf = (ctx, date) => EN(ctx).seasons.find((s) => s.month === date.month) ?? null;
const seasonKey = (date) => `${date.year}-${date.month}`;
const resultsDate = (ctx, key) => {
  const [y, m] = key.split('-').map(Number);
  return addDays({ year: y, month: m, day: 1 }, EN(ctx).results_days);
};

// 갈래(entries.js)가 고용처·시작 직급·시험·추가 요건을 정한다
function pickEmployer(ctx, job, entry, rng) {
  const list = entryEmployers(ctx.data, job, entry);
  return list.length ? rng.pick(list) : null;
}

function heroCity(ctx) {
  return ctx.has('family.city') ? ctx.select('family.city')?.id ?? null : null;
}

function makePosting(state, ctx, rng, { id, job, route, key, entry = entryOf(job, null, route) }) {
  const emp = pickEmployer(ctx, job, entry, rng);
  const etype = emp?.type ?? job.employer_types[0];
  const T = types(ctx)[etype] ?? {};
  // 창업형(창업 갈래·크리에이터·선수)은 그 업의 순이익 중앙값(venture), 그 밖은 시작 직급 첫 연봉
  const vp = route === 'startup' || payModel(job) === 'venture' ? ventureProfile(ctx.data, job) : null;
  const salary = vp ? vp.quantiles.p50 : firstSalary(ctx.data, job, emp ?? etype, entry?.rank);
  const exam = route === 'exam' ? examOf(job, entry) : null;
  return {
    id, key, route, job: job.id, name: entryName(job, entry), icon: job.icon ?? '💼', family: job.family,
    entry: entry?.id ?? route, start_rank: entry?.rank ?? null, exam_name: exam?.name ?? null,
    employer: emp?.id ?? null, employer_name: emp?.name ?? T.name ?? '', employer_type: etype,
    city: emp?.city ?? null, dept: emp?.depts?.length ? rng.pick(emp.depts) : null,
    salary: round10(salary * (1 + rng.float(-EN(ctx).salary_noise, EN(ctx).salary_noise))),
    work_style: job.work_style, overtime: T.overtime ?? 0.5, stability: T.stability ?? 0.8, employment: job.employment,
  };
}

const postCache = new WeakMap();
/** 이달의 원본 공고(시드 해시) */
function rawPostings(state, ctx) {
  const date = state.time.date;
  const mk = seasonKey(date);
  const season = seasonOf(ctx, date);
  const hit = postCache.get(state.jobs);
  if (hit?.key === mk) return hit.list;
  const rng = createRng({ a: normalizeSeed(`${state.meta?.seed}:jobs:${mk}`) });
  const out = [];
  const jobs = JOBS(ctx);
  if (season) {
    const pool = jobs.filter((j) => hasRoute(j, 'open_recruit'));
    const weights = pool.map((j) => ({ id: j.id, weight: j.openings ?? 1 }));
    const seen = new Set();
    for (let tries = 0, i = 0; i < EN(ctx).postings.count && tries < EN(ctx).postings.count * 4; tries++) {
      const j = jobDef(ctx, rng.weighted(weights).id);
      const ways = entriesOf(j).filter((e) => e.route === 'open_recruit');
      const entry = ways.length > 1 ? ways.find((e) => e.id === rng.weighted(ways.map((x) => ({ id: x.id, weight: x.openings ?? 1 }))).id) : ways[0];
      const p = makePosting(state, ctx, rng, { id: `or:${mk}:${i}`, job: j, route: 'open_recruit', key: mk, entry });
      const dup = `${p.job}:${p.employer}`;
      if (seen.has(dup)) continue;
      seen.add(dup);
      out.push(p);
      i++;
    }
  }
  // 상시 경로: 직업 × 갈래마다 한 장(갈래 id가 경로와 같으면 예전 공고 id 그대로)
  const always = { license: (j) => `li:${mk}:${j}`, instant: (j) => `in:${mk}:${j}`, exam: (j) => `ex:${j}`, startup: (j) => `st:${j}` };
  for (const [route, idOf] of Object.entries(always)) {
    for (const j of jobs) {
      for (const entry of entriesOf(j).filter((e) => e.route === route)) {
        const id = idOf(j.id) + (entry.id === route ? '' : `:${entry.id}`);
        out.push(makePosting(state, ctx, rng, { id, job: j, route, key: ['exam', 'startup'].includes(route) ? route : mk, entry }));
      }
    }
  }
  postCache.set(state.jobs, { key: mk, list: out });
  return out;
}

/** 지원 판정용 사람(주인공) — 졸업 예정이면 학력을 이번 학교 등급으로 본다(heroPerson이 이미 재학 등급) */
const heroPersonOf = (ctx) => ctx.select('jobs.person');

function bonusFor(state, ctx, job) {
  const exp = ctx.has('partTime.expBonus') ? ctx.select('partTime.expBonus', job.exp_tags ?? []) : 0;
  const ref = state.jobs.seek.referral;
  const favor = ref && cmpDate(state.time.date, ref.until) <= 0 ? EN(ctx).referral_bonus : 0;
  // 기준 낮추기(세션 7③ 실업 14.12-7): 작은 고용처·눈높이를 낮춘 지원은 붙을 가능성이 조금 오른다(lower_bar.bonus)
  const lower = state.jobs.seek.lower ? EN(ctx).lower_bar?.bonus ?? 0 : 0;
  // 진로 활동(자격증·구직 활동 — jobs/activity.js)
  return { exp: exp + lower + actChance(state, ctx), favor };
}

function cycleOf(ctx) {
  return ctx.has('economy.market') ? ctx.select('economy.market')?.cycle ?? 'normal' : 'normal';
}

/** 공고 카드 한 장 평가: 합격 확률·지원 가능 여부·이유 */
function assess(state, ctx, p, person, sk) {
  const job = jobDef(ctx, p.job);
  const reasons = [];
  if (!sk.ok) reasons.push({ key: 'seek', status: sk.status });
  const entry = entryOf(job, p.entry, p.route);
  const req = checkRequires(ctx.data, entryRequires(job, entry), person);
  for (const f of req.fails) reasons.push(f);
  const retire = retireAgeOf(ctx.data, job);
  if (retire != null && person.age >= retire) reasons.push({ key: 'retire_age', retire, age: person.age });
  const exp = experienceGap(state, ctx, job, entry);
  if (exp) reasons.push(exp);
  const S = state.jobs.seek;
  const cur = state.jobs.job;
  if (cur && cur.job === p.job && cur.employer === p.employer) reasons.push({ key: 'same_job' });
  let chance = null;
  const z = applicantZ(ctx.data, job, person, p.employer_type) + actZ(state, ctx, job, p.route);
  if (p.route === 'open_recruit') {
    const applied = S.applied[p.key] ?? [];
    const res = cmpDate(state.time.date, resultsDate(ctx, p.key)) >= 0;
    const max = applyMax(ctx);
    if (res) reasons.push({ key: 'closed' });
    if (applied.includes(p.id)) reasons.push({ key: 'applied' });
    else if (applied.length >= max) reasons.push({ key: 'apply_max', max });
    chance = offerChance(ctx.data, { route: 'open_recruit', employerType: p.employer_type, z, cycle: cycleOf(ctx), bonus: bonusFor(state, ctx, job) }) * (entry?.chance_mult ?? 1);
  } else if (p.route === 'license' || p.route === 'instant') {
    if (S.offers.some((o) => o.posting.id === p.id)) reasons.push({ key: 'applied' });
    chance = offerChance(ctx.data, { route: p.route, employerType: p.employer_type, z, cycle: cycleOf(ctx), bonus: bonusFor(state, ctx, job) }) * (entry?.chance_mult ?? 1);
    if (p.route === 'instant' && sk.kind === 'graduating') reasons.push({ key: 'graduating' });
  } else if (p.route === 'exam') {
    if (sk.kind === 'employed') reasons.push({ key: 'employed' });
    const mine = S.prep && samePrep(S.prep, p);
    chance = examChance(ctx.data, { entry_exam: examOf(job, entry) }, { z, prep: prepLevel(ctx, mine ? S.prep : null) });
    if (S.prep && !mine) reasons.push({ key: 'other_prep' });
  } else if (p.route === 'startup') {
    if (sk.kind === 'graduating') reasons.push({ key: 'graduating' });
    const cap = capital(state, ctx, job, entry);
    if (!cap.ok) reasons.push({ key: 'capital', need: cap.need, have: cap.have });
  }
  return { ...p, ok: !reasons.length, reasons, chance, z };
}

/** 지금 볼 수 있는 공고(카드) — 자격 없으면 빈 목록 */
export function postings(state, ctx) {
  if (!state.time || !state.jobs.seek) return [];
  const sk = seekStatus(state, ctx);
  if (!sk.ok) return [];
  const person = heroPersonOf(ctx);
  const home = heroCity(ctx);
  return rawPostings(state, ctx)
    .filter((p) => (sk.kind === 'employed' ? ['open_recruit', 'license'].includes(p.route) : true))
    .map((p) => {
      const a = assess(state, ctx, p, person, sk);
      return { ...a, distance: distanceOf(ctx.data, p.city, home), chance_level: a.chance == null ? null : chanceLevel(ctx.data, a.chance) };
    })
    // 면허 공고는 그 트랙을 밟은 사람에게만(다른 사람에겐 못 가는 길이라 소음)
    .filter((p) => p.route !== 'license' || !p.reasons.some((r) => r.key === 'track'));
}

/** 한 시즌 공채 지원 한도(구직 활동 칸이 있으면 더) */
const applyMax = (ctx) => EN(ctx).apply_max + actApplyExtra(ctx);

export function season(state, ctx) {
  const date = state.time.date;
  const s = seasonOf(ctx, date);
  if (!s) {
    const next = EN(ctx).seasons.map((x) => ({ ...x, at: { year: date.year + (x.month <= date.month ? 1 : 0), month: x.month, day: 1 } })).sort((a, b) => cmpDate(a.at, b.at))[0];
    return { open: false, next: next?.at ?? null };
  }
  const key = seasonKey(date);
  return { open: true, key, results: resultsDate(ctx, key), applied: (state.jobs.seek.applied[key] ?? []).length, max: applyMax(ctx) };
}

// ── 준비·자본 ──
export function prepLevel(ctx, prep) {
  if (!prep) return 0;
  return Math.min(1, prep.months / EN(ctx).exam.prep_full_months);
}

/** 창업 자본 { ok, need, have, own, family, loan } (만 원) */
export function capital(state, ctx, job, entry = entryOf(job, null, 'startup')) {
  const mod = (job.modules ?? []).find((m) => m.id === 'revenue');
  const need = entry?.capital ?? mod?.params?.startup_cost?.[0] ?? EN(ctx).startup.default_cost;
  const own = Math.max(0, Math.floor(ctx.has('economy.person') ? ctx.select('economy.person')?.cash ?? 0 : 0));
  const hh = ctx.has('economy.household') ? ctx.select('economy.household') : null;
  const family = Math.max(0, Math.floor((hh?.comp?.financial ?? 0) * EN(ctx).startup.family_share));
  const loan = entry?.loan ?? EN(ctx).startup.loan_max; // 전문직 개업 대출(닥터론 등)은 갈래 loan
  const have = own + family + loan;
  return { ok: have >= need, need, have, own, family, loan };
}

/** 시험 준비가 이 공고(직업·갈래)의 것인가 — 옛 세이브의 준비 기록은 entry가 없다(그 직업 첫 시험 갈래) */
const samePrep = (prep, p) => prep.job === p.job && (prep.entry ?? p.entry) === p.entry;
/** 시험 갈래 키 '직업:갈래'(포기 기록) */
const prepKey = (x) => `${x.job}:${x.entry ?? ''}`;

/** 이 직업 경력(년) — 지금 직장 + 지난 직장 기록 */
export function careerYearsIn(state, ctx, jobId) {
  const past = (state.jobs.past ?? []).filter((r) => r.job === jobId).reduce((s, r) => s + (r.end ? daysBetween(r.start, r.end) / 365.2425 : 0), 0);
  const cur = state.jobs.job?.job === jobId ? ctx.select('jobs.years') - (state.jobs.job.years_before ?? 0) : 0;
  return past + Math.max(0, cur);
}

/** 갈래 경력 요건(개업 등) 미달이면 이유 */
function experienceGap(state, ctx, job, entry) {
  if (!entry?.experience) return null;
  const have = careerYearsIn(state, ctx, job.id);
  return have >= entry.experience ? null : { key: 'experience', need: entry.experience, have: Math.floor(have) };
}

// ── 입직 최종 자격(세션 7 검수 S7-01·07) ──
// 공고 카드(assess)·제안 수락(accept)·기한 자동 입사(tick)·졸업 뒤 입사(pending)·시험 응시·선발 제의가 모두 이 판정 하나를 쓴다.
// 경로별 예외는 balance.jobs.entry.gate.skip[경로](예: 경력직 이직 제안은 공채 나이 상한 면제)에 데이터로 둔다.
// → { ok, reasons:[{ key, … }], defer: 날짜 | null } — defer는 지금은 못 하지만 그날부터 시작할 수 있다(복무 중 시험·면허 합격 = 임용 유예)
/** starting = 실제 출근 시점 검사(예약 입사): 졸업 예정도 아직 학생이면 기다린다(세션 7④ 검수 74-05 — 로스쿨·대학원 진학 중 입사) */
export function entryGate(state, ctx, posting, person = heroPersonOf(ctx), { starting = false } = {}) {
  const job = jobDef(ctx, posting.job);
  const reasons = [];
  if (!job || job.deprecated) return { ok: false, reasons: [{ key: 'job' }], defer: null };
  const G = EN(ctx).gate ?? {};
  const route = posting.rank ? 'career' : posting.route;
  const skip = G.skip?.[route] ?? [];
  const entry = entryOf(job, posting.entry, posting.route);
  const req = checkRequires(ctx.data, entryRequires(job, entry), person);
  for (const f of req.fails) if (!skip.includes(f.key)) reasons.push(f);
  const retire = retireAgeOf(ctx.data, job);
  if (retire != null && person.age >= retire) reasons.push({ key: 'retire_age', retire, age: person.age });
  let defer = null;
  const st = ctx.select('jobs.status');
  if (st === 'military' || person.military === 'serving') {
    const end = ctx.has('military.summary') ? ctx.select('military.summary')?.window?.end ?? null : null;
    if ((G.defer_routes ?? []).includes(posting.route) && end) defer = { ...end };
    reasons.push({ key: 'military' });
  } else if (st === 'student' && (starting || seekStatus(state, ctx).kind !== 'graduating') && !leaveRoute(state, ctx, posting)) reasons.push({ key: 'student' });
  return { ok: !reasons.length, reasons, defer: reasons.every((r) => r.key === 'military') ? defer : null };
}

/** 대학 재학 중에도 받을 수 있는 공고(선수 선발 — 입단하면 휴학, balance.jobs.entry.gate.leave_routes · DESIGN 14.17-8).
 *  공고 key(선발 'scout')로 본다 — 경력직 제안(key 'offer')도 경로는 scout라 경로만으로는 가를 수 없다 */
function leaveRoute(state, ctx, posting) {
  if (!(EN(ctx).gate?.leave_routes ?? []).includes(posting.key ?? posting.route)) return false;
  return ctx.has('education.standing') && ctx.select('education.standing')?.type === 'university';
}

// ── 행동(주인공) ──
export function apply(state, ctx, { id }) {
  const p = postings(state, ctx).find((x) => x.id === id);
  if (!p) return { ok: false, reason: 'no_posting' };
  if (!p.ok) return { ok: false, reason: p.reasons[0]?.key ?? 'no', reasons: p.reasons };
  const S = state.jobs.seek;
  if (p.route === 'open_recruit') {
    (S.applied[p.key] ??= []).push(p.id);
    S.apps ??= {};
    S.apps[p.id] = strip(p);
    ctx.log({ type: 'job_applied', job: p.job, name: p.name, employer: p.employer_name, route: p.route });
    ctx.emit('job_applied', { job: p.job, route: p.route });
    return { ok: true, pending: true, results: resultsDate(ctx, p.key) };
  }
  if (p.route === 'license' || p.route === 'instant') {
    const pass = ctx.rng.chance(p.chance);
    result(state, ctx, p, pass);
    return { ok: true, pass };
  }
  if (p.route === 'exam') return startPrep(state, ctx, { job: p.job, entry: p.entry });
  if (p.route === 'startup') return startup(state, ctx, p);
  return { ok: false, reason: 'route' };
}

const strip = (p) => ({ id: p.id, key: p.key, route: p.route, job: p.job, name: p.name, icon: p.icon, entry: p.entry, start_rank: p.start_rank ?? null, employer: p.employer, employer_name: p.employer_name, employer_type: p.employer_type, city: p.city, dept: p.dept, salary: p.salary, work_style: p.work_style, chance: p.chance });

function result(state, ctx, p, pass) {
  const S = state.jobs.seek;
  S.results.push({ date: { ...state.time.date }, job: p.job, employer: p.employer, route: p.route, pass });
  if (S.results.length > EN(ctx).history_max) S.results.splice(0, S.results.length - EN(ctx).history_max);
  ctx.log({ type: 'job_result', id: pass ? 'pass' : 'fail', job: p.job, name: p.name, employer: p.employer_name, route: p.route, pass });
  ctx.emit('job_result', { job: p.job, pass, route: p.route });
  if (pass) S.offers.push({ posting: strip(p), until: addDays(state.time.date, EN(ctx).offer_days) });
}

export function startPrep(state, ctx, { job, entry = null }) {
  const S = state.jobs.seek;
  const j = jobDef(ctx, job);
  const e = j ? entryOf(j, entry, 'exam') : null;
  const exam = e?.route === 'exam' ? examOf(j, e) : null;
  if (!exam) return { ok: false, reason: 'no_exam' };
  if (S.prep?.job === job && (S.prep.entry ?? e.id) === e.id) return { ok: true };
  S.prep = { job, entry: e.id, since: { ...state.time.date }, months: 0, tries: 0 };
  ctx.log({ type: 'job_prep', id: 'start', job, name: entryName(j, e), exam: exam.name });
  ctx.emit('job_prep_changed', { job, on: true });
  return { ok: true };
}

export function stopPrep(state, ctx) {
  const S = state.jobs.seek;
  if (!S.prep) return { ok: false };
  const j = jobDef(ctx, S.prep.job);
  const e = j ? entryOf(j, S.prep.entry, 'exam') : null;
  ctx.log({ type: 'job_prep', id: 'stop', job: S.prep.job, name: j ? entryName(j, e) : '', exam: examOf(j, e)?.name ?? '', tries: S.prep.tries });
  ctx.emit('job_prep_changed', { job: S.prep.job, on: false });
  S.prep = null;
  return { ok: true };
}

function startup(state, ctx, p) {
  const job = jobDef(ctx, p.job);
  const cap = capital(state, ctx, job, entryOf(job, p.entry, 'startup'));
  if (!cap.ok) return { ok: false, reason: 'capital' };
  // 개인 돈 → 가구 지원 → 사업대출 순서로 채운다
  let left = cap.need;
  const own = Math.min(cap.own, left);
  left -= own;
  const family = Math.min(cap.family, left);
  left -= family;
  const loan = Math.min(cap.loan, left);
  // 자금 이전 → 사업대출 → 개업 비용 지출을 한 거래로(세션 7 검수 S7-04: 대출은 개인 장부 loans.business에 남아 이자·상환된다)
  if (family > 0 && ctx.has('economy.transfer')) ctx.dispatch('economy.transfer', { kind: 'startup', amount: family, to: 'person' });
  const borrowed = loan > 0 && ctx.has('money.loans') ? loan : 0;
  if (borrowed) ctx.dispatch('money.borrow', { kind: 'business', amount: borrowed });
  if (own + family + borrowed > 0) ctx.emit('money_spent', { kind: 'startup', amount: own + family + borrowed });
  state.jobs.seek.startups++;
  const r = ctx.dispatch('jobs.employ', { job: p.job, employer: p.employer, route: 'startup', capital: { own, family, loan, total: cap.need } });
  ctx.log({ type: 'job_startup', job: p.job, name: p.name, own, family, loan, total: cap.need });
  return r;
}

/**
 * 시간형 본업 경력 제안(evt_hourly_bridge — 조건 job_bridge·효과 job_bridge). option: regular | manager | startup.
 * 옮길 일은 지금 직업의 bridges[option] { job, employer, rank, waive: [면제 요건 키], startup }(jobs.json).
 * apply = false면 지금 옮길 수 있는지만, true면 옮긴다. 입직 최종 자격(entryGate)은 같이 본다.
 */
export function bridge(state, ctx, option, apply = false) {
  const rec = state.jobs.job;
  const cur = rec ? jobDef(ctx, rec.job) : null;
  const def = cur?.bridges?.[option];
  if (!def || payModel(cur, rec) !== 'hourly') return false;
  const j = jobDef(ctx, def.job);
  if (!j || (def.employer && !empDef(ctx, def.employer))) return false;
  const gate = entryGate(state, ctx, { ...def, route: def.startup ? 'startup' : 'bridge', rank: null });
  if (!gate.ok && !gate.reasons.every((r) => (def.waive ?? []).includes(r.key))) return false;
  if (def.startup) {
    if (!capital(state, ctx, j, entryOf(j, null, 'startup')).ok) return false;
    return apply ? startup(state, ctx, { ...def, name: j.name }) : true;
  }
  if (!apply) return true;
  return ctx.dispatch('jobs.employ', { job: def.job, employer: def.employer, rank: def.rank, route: 'bridge' });
}

export function accept(state, ctx, { id }) {
  const S = state.jobs.seek;
  const o = S.offers.find((x) => x.posting.id === id);
  if (!o) return { ok: false, reason: 'no_offer' };
  S.offers = S.offers.filter((x) => x !== o);
  const p = o.posting;
  const gate = entryGate(state, ctx, p);
  if (!gate.ok) {
    // 복무 중 시험·면허 합격: 전역하는 날부터 시작(임용 유예). 그 밖에 자격이 안 되면 제안이 사라진다
    if (gate.defer) {
      S.pending = { posting: p, start: gate.defer, deferred: true };
      ctx.log({ type: 'job_accepted', job: p.job, name: p.name, employer: p.employer_name, start: gate.defer, deferred: true });
      return { ok: true, pending: true };
    }
    ctx.log({ type: 'job_offer_void', job: p.job, name: p.name, employer: p.employer_name, reason: gate.reasons[0]?.key ?? 'no' });
    return { ok: false, reason: gate.reasons[0]?.key ?? 'no', reasons: gate.reasons };
  }
  const sk = seekStatus(state, ctx);
  if (leaveRoute(state, ctx, p)) ctx.dispatch('education.leave', { on: true, kind: 'job' });
  else if (sk.kind === 'graduating') {
    const d = state.time.date;
    S.pending = { posting: p, start: { year: d.month >= 3 ? d.year + 1 : d.year, month: 3, day: 1 } };
    ctx.log({ type: 'job_accepted', job: p.job, name: p.name, employer: p.employer_name, start: S.pending.start });
    S.offers = [];
    return { ok: true, pending: true };
  }
  S.offers = [];
  S.pending = null; // 바로 입사하면 앞서 잡아 둔 입사 예정(졸업 후·전역 후)은 취소된다
  // 이직은 경력·직급·직급 체류기간을 이어 간다(재직 중이 아니면 마지막 직장 기록에서)
  const prev = state.jobs.job ?? state.jobs.past?.at(-1) ?? null;
  const carry = p.rank && prev && prev.job === p.job;
  const years = carry ? (state.jobs.job ? ctx.select('jobs.years') : careerYearsOf(prev)) : 0;
  return ctx.dispatch('jobs.employ', { job: p.job, employer: p.employer, dept: p.dept, route: p.route, salary: p.salary, rank: p.rank ?? p.start_rank ?? undefined, years, rank_years: carry ? prev.rank_years ?? 0 : 0 });
}

/** 지난 직장 기록의 경력 연수(이전 경력 + 그 직장 근속) */
const careerYearsOf = (rec) => Math.max(0, (rec.years_before ?? 0) + (rec.end ? daysBetween(rec.start, rec.end) / 365.2425 : 0));

export function decline(state, ctx, { id }) {
  const S = state.jobs.seek;
  const o = S.offers.find((x) => x.posting.id === id);
  if (!o) return { ok: false };
  S.offers = S.offers.filter((x) => x !== o);
  ctx.log({ type: 'job_declined', job: o.posting.job, name: o.posting.name, employer: o.posting.employer_name });
  return { ok: true };
}

/** 합격 비교 점수(자동 입사·자동 지원): 연봉 × 안정성 × 희망 가중 */
function utility(state, ctx, p) {
  const A = EN(ctx).auto;
  const wish = state.jobs.wish === p.job ? A.wish_mult : 1;
  return (p.salary ?? 0) * (0.5 + (p.stability ?? 0.8)) * wish * (p.route === 'instant' ? A.instant_mult : 1);
}

// ── 시간 흐름(jobs 시스템 date_changed가 부른다) ──
export function tick(state, ctx, from, to) {
  const S = state.jobs.seek;
  const sk = seekStatus(state, ctx);
  const seeking = sk.ok && sk.kind === 'seeker';
  // 구직 기간
  if (seeking) {
    S.since ??= { ...from };
    const months = daysBetween(S.since, to) / 30.437;
    const before = S.months;
    S.months = months;
    // 오래 걸리면 스트레스·가족 관계(달마다)
    const L = EN(ctx).long_seek;
    const fullMonths = Math.floor(months) - Math.floor(before);
    if (months > L.after_months && fullMonths > 0) {
      const k = actSeekStress(ctx); // 구직 활동을 하고 있으면 덜 지친다
      if (ctx.has('status.change')) ctx.dispatch('status.change', { stress: L.stress * fullMonths * k, happiness: -L.happiness * fullMonths * k });
      if (ctx.has('relations.change') && ctx.has('family.members')) {
        for (const m of ctx.select('family.members')) if (['father', 'mother'].includes(m.role) && !m.away && state.relations?.people[m.id]) ctx.dispatch('relations.change', { id: m.id, intimacy: -L.parent_intimacy * fullMonths, cause: 'job_seeking' });
      }
    }
  } else if (!sk.ok || sk.kind === 'employed') {
    S.since = null;
    S.months = 0;
  }
  // 시험 준비 개월
  if (S.prep) {
    if (sk.ok && sk.kind !== 'employed') S.prep.months += (daysBetween(from, to) / 30.437) * actPrepMult(ctx); // 자격증·시험 준비 칸이 있으면 빨리
    else if (sk.kind === 'employed') stopPrep(state, ctx);
  }
  // 공채 결과
  for (const key of Object.keys(S.applied)) {
    if (S.resolved.includes(key)) continue;
    if (cmpDate(to, resultsDate(ctx, key)) < 0) continue;
    S.resolved.push(key);
    if (S.resolved.length > 12) S.resolved.splice(0, S.resolved.length - 12);
    const person = heroPersonOf(ctx);
    let any = false;
    for (const pid of S.applied[key]) {
      const p = S.apps?.[pid];
      if (!p) continue;
      const job = jobDef(ctx, p.job);
      const z = applicantZ(ctx.data, job, person, p.employer_type) + actZ(state, ctx, job, 'open_recruit');
      const chance = offerChance(ctx.data, { route: 'open_recruit', employerType: p.employer_type, z, cycle: cycleOf(ctx), bonus: bonusFor(state, ctx, job) }) * (entryOf(job, p.entry, 'open_recruit')?.chance_mult ?? 1);
      const pass = ctx.rng.chance(chance);
      any ||= pass;
      result(state, ctx, p, pass);
      delete S.apps[pid];
    }
    if (!any) S.fails++;
    delete S.applied[key];
  }
  // 시험(entry_exam.month 1일)
  if (S.prep) {
    const j = jobDef(ctx, S.prep.job);
    const m = examOf(j, j && entryOf(j, S.prep.entry, 'exam'))?.month;
    const examDay = m && { year: to.month >= m ? to.year : to.year - 1, month: m, day: 1 };
    if (examDay && cmpDate(from, examDay) < 0 && cmpDate(to, examDay) >= 0 && S.prep.months >= EN(ctx).exam.min_months && sk.ok && sk.kind !== 'employed') takeExam(state, ctx, j);
  }
  // 합격 기한: 가장 나은 곳에 자동 입사(자동 결정 턴이면 바로)
  if (S.offers.length) {
    const auto = !!ctx.turnOptions?.auto;
    const due = S.offers.filter((o) => auto || cmpDate(to, o.until) >= 0);
    if (due.length) {
      const best = [...S.offers].sort((a, b) => utility(state, ctx, b.posting) - utility(state, ctx, a.posting))[0];
      // 직장인이 직접 고르는 턴이면 기한이 지나면 그냥 남는다(이직은 직접 고른다), 자동 결정이면 더 나을 때만 옮긴다
      const employed = seekStatus(state, ctx).kind === 'employed';
      if (!employed || (auto && utility(state, ctx, best.posting) > currentUtility(state, ctx) * EN(ctx).auto.switch_margin)) accept(state, ctx, { id: best.posting.id });
      else S.offers = S.offers.filter((o) => !due.includes(o));
    }
  }
  // 졸업 뒤 입사
  if (S.pending && cmpDate(to, S.pending.start) >= 0) {
    const p = S.pending.posting;
    const gate = entryGate(state, ctx, p, heroPersonOf(ctx), { starting: true });
    // 아직 학생·복무 중이면 기다린다(로스쿨 등 다음 학교로 갔으면 그 학교를 마칠 때까지), 그 밖의 자격 미달이면 입사가 취소된다
    const wait = gate.reasons.length && gate.reasons.every((r) => ['student', 'military'].includes(r.key));
    if (gate.ok) {
      S.pending = null;
      ctx.dispatch('jobs.employ', { job: p.job, employer: p.employer, dept: p.dept, route: p.route, salary: p.salary, rank: p.start_rank ?? undefined });
    } else if (!wait || daysBetween(S.pending.start, to) > EN(ctx).gate.pending_max_days) {
      S.pending = null;
      ctx.log({ type: 'job_offer_void', job: p.job, name: p.name, employer: p.employer_name, reason: gate.reasons[0]?.key ?? 'no' });
    }
  }
  // 경력직 제안(14.6): 일하다 그만둔 사람은 같은 직업의 다른 고용처에서 수시로 제안을 받는다(달마다 확률)
  const last = state.jobs.past?.at(-1);
  const CH = ctx.data.balance.jobs.career.offers;
  if (seeking && last && from.month !== to.month && !['retire', 'career_end'].includes(last.reason) && !['self', 'platform'].includes(last.employer_type) && !S.offers.length && !S.startup_intent && ctx.rng.chance(CH.career_hire_p ?? 0)) {
    const lj = jobDef(ctx, last.job);
    if (lj) scoutOffer(state, ctx, lj, last, ctx.rng.float(CH.career_raise[0], CH.career_raise[1]));
  }
  if (S.referral && cmpDate(to, S.referral.until) > 0) S.referral = null;
  // 선발·스카우트(해마다 1월): 나이 창 안에서 능력치가 기준을 넘으면 확률로 제의
  if (from.year !== to.year) scoutCheck(state, ctx, to);
}

function scoutCheck(state, ctx, to) {
  const sk = seekStatus(state, ctx);
  if (!sk.ok && !leaveRoute(state, ctx, { key: 'scout' })) return;
  const age = state.time.age ?? 0;
  const person = heroPersonOf(ctx);
  const R = EN(ctx).routes.scout;
  for (const j of JOBS(ctx).filter((x) => x.scout && hasRoute(x, 'scout'))) {
    const sc = j.scout;
    if (age < sc.age[0] || age > sc.age[1] || state.jobs.job?.job === j.id) continue;
    const v = person.stats?.[sc.stat] ?? 0;
    if (v < sc.need) continue;
    // 적성 요건(requires)은 그대로. 눈에 띄는 기준(need)은 넘었지만 요건에 조금 못 미친 근접 후보는 '발견'되어 따로 훈련받는다(14.17-8)
    if (!entryGate(state, ctx, { job: j.id, route: 'scout', key: 'scout' }, person).ok) {
      const req = entryRequires(j, entryOf(j, null, 'scout'))?.stats?.[sc.stat];
      if (R.near && req != null && v < req && ctx.rng.chance(R.near.p)) {
        ctx.applyEffect(R.near.effect);
        ctx.log({ type: 'job_scout_spotted', id: j.id, name: j.name });
      }
      continue;
    }
    const z = applicantZ(ctx.data, j, person, j.employer_types[0]);
    const chance = Math.min(sc.p * Math.exp(EN(ctx).routes.scout.k * Math.max(0, z)), EN(ctx).routes.scout.max);
    if (!ctx.rng.chance(chance)) continue;
    const rng = createRng({ a: normalizeSeed(`${state.meta?.seed}:scout:${to.year}:${j.id}`) });
    const p = makePosting(state, ctx, rng, { id: `sc:${j.id}:${state.time.date.year}`, job: j, route: 'scout', key: 'scout' });
    result(state, ctx, p, true);
  }
}

function currentUtility(state, ctx) {
  const c = ctx.select('jobs.card');
  if (!c || c.interim) return 0;
  return (c.salary ?? 0) * (0.5 + (types(ctx)[state.jobs.job?.employer_type]?.stability ?? 0.8));
}

function takeExam(state, ctx, j) {
  const S = state.jobs.seek;
  const person = heroPersonOf(ctx);
  const entry = entryOf(j, S.prep.entry, 'exam');
  const exam = examOf(j, entry);
  const req = checkRequires(ctx.data, entryRequires(j, entry), person);
  S.prep.tries++;
  const z = applicantZ(ctx.data, j, person, j.employer_types[0]) + actZ(state, ctx, j, 'exam');
  const pass = req.ok && ctx.rng.chance(examChance(ctx.data, { entry_exam: exam }, { z, prep: prepLevel(ctx, S.prep) }));
  const tries = S.prep.tries;
  S.prep.months = 0;
  S.prep.total = (S.prep.total ?? 0) + 1;
  const name = entryName(j, entry);
  ctx.log({ type: 'job_exam', id: pass ? 'pass' : 'fail', job: j.id, name, exam: exam.name, pass, tries });
  ctx.emit('job_exam', { job: j.id, pass, tries });
  if (pass) {
    // 임용 고용처: 갈래 고용처 중 집에서 가까운 곳(같은 도시 → 아무 곳) — 시험 직업은 배치가 정해진다
    const list = entryEmployers(ctx.data, j, entry);
    const home = heroCity(ctx);
    const e = list.find((x) => x.city && x.city === home) ?? list[0] ?? null;
    const etype = e?.type ?? j.employer_types[0];
    S.prep = null;
    S.offers.push({ posting: { id: `ex:${j.id}:${entry.id}:${state.time.date.year}`, key: 'exam', route: 'exam', job: j.id, name, icon: j.icon, entry: entry.id, start_rank: entry.rank ?? null, employer: e?.id ?? null, employer_name: e?.name ?? '', employer_type: etype, city: e?.city ?? null, dept: e?.depts?.[0] ?? null, salary: firstSalary(ctx.data, j, e ?? etype, entry.rank), work_style: j.work_style, stability: types(ctx)[etype]?.stability ?? 0.9 }, until: addDays(state.time.date, EN(ctx).offer_days) });
  } else if (ctx.has('status.change')) ctx.dispatch('status.change', { stress: EN(ctx).exam.fail_stress, happiness: -EN(ctx).exam.fail_stress / 2 });
}

// ── 자동 결정(자동 결정 턴): 지원·시험 준비·바로 시작 일 ──
export function autoSeek(state, ctx) {
  if (!ctx.turnOptions?.auto) return;
  const S = state.jobs.seek;
  const sk = seekStatus(state, ctx);
  const A = EN(ctx).auto;
  // 징검다리 일(알바형 본업)을 하는 동안에도 공채는 계속 본다
  const bridge = sk.kind === 'employed' && payModel(jobDef(ctx, state.jobs.job?.job), state.jobs.job) === 'hourly';
  if (!sk.ok || (sk.kind === 'employed' && !bridge)) return;
  const list = postings(state, ctx);
  const wish = state.jobs.wish ? jobDef(ctx, state.jobs.wish) : null;
  // 희망이 시험 직업이면 준비(학생 때부터는 안 함 — 졸업 뒤)
  // 희망이 시험 직업이면 준비 — 갈래가 여럿이면 붙을 만한 것 중 첫 연봉이 높은 곳(9·7·5급, 회계사·세무사)
  // 포기는 갈래별(세션 7④ 리뷰: 5급을 포기했다고 9급까지 막지 않는다). 예전 세이브의 직업 id 항목은 그 직업 전체 포기로 읽는다
  const gaveUp = (x) => (S.prep_gaveup ?? []).some((k) => k === x.job || k === prepKey(x));
  if (sk.kind === 'seeker' && wish && hasRoute(wish, 'exam') && !S.prep) {
    const p = list.filter((x) => x.route === 'exam' && x.job === wish.id && x.ok && !gaveUp(x)).sort((a, b) => b.chance * b.salary - a.chance * a.salary)[0];
    if (p) startPrep(state, ctx, { job: wish.id, entry: p.entry });
  }
  if (S.prep && S.prep.tries >= A.exam_give_up) {
    (S.prep_gaveup ??= []).push(prepKey(S.prep));
    stopPrep(state, ctx);
  }
  // 희망이 트랙 직업(면허·임용)이고 그 트랙을 밟는 중이면 공채로 새지 않는다(면허 재응시 기회가 남은 동안)
  if (wish && waitingTrack(state, ctx, wish)) {
    const mine = list.filter((x) => x.route === 'license' && x.ok && x.job === wish.id);
    if (mine.length) { for (const p of mine) apply(state, ctx, { id: p.id }); return; }
    if (hasRoute(wish, 'license')) return;
  }
  // 면허 직업: 갈 수 있는 갈래 모두에 한 번에 지원(대형·중형·소형 로펌 …) — 합격한 곳 중 나은 곳에 입사(tick)
  const lic = list.filter((x) => x.route === 'license' && x.ok);
  if (lic.length) {
    for (const p of lic) apply(state, ctx, { id: p.id });
    return;
  }
  // 공채: 지원(아직 안 한 시즌이면 갈 만한 곳부터)
  const open = list.filter((x) => x.route === 'open_recruit' && x.ok);
  if (open.length && !S.prep) {
    // 기준을 낮췄으면 붙을 가능성 위주로 더 많이 지원
    const lower = !!S.lower;
    const ranked = open.sort((a, b) => (lower ? b.chance - a.chance : utility(state, ctx, b) * Math.sqrt(b.chance) - utility(state, ctx, a) * Math.sqrt(a.chance)));
    for (const p of ranked.slice(0, A.apply_n + actApplyExtra(ctx) + (lower ? EN(ctx).lower_bar?.extra_apply ?? 0 : 0))) apply(state, ctx, { id: p.id });
  }
  // 창업(희망이면, 자본 되면)
  if (wish && payModel(wish) === 'venture' && hasRoute(wish, 'startup') && sk.kind === 'seeker') {
    const p = list.find((x) => x.route === 'startup' && x.job === wish.id && x.ok);
    if (p) { apply(state, ctx, { id: p.id }); return; }
  }
  // 자영업 전환(14.6): 한동안 직장을 못 구한 중년은 자본이 되면 창업을 고른다
  if (sk.kind === 'seeker' && !S.prep && state.time.age >= A.startup_age && (S.startup_intent || (S.months >= A.startup_after_months && ctx.rng.chance(A.startup_p)))) {
    const st = list.filter((x) => x.route === 'startup' && x.ok).sort((a, b) => utility(state, ctx, b) - utility(state, ctx, a))[0];
    S.startup_intent = false;
    if (st) { apply(state, ctx, { id: st.id }); return; }
  }
  // 오래 못 구하면 바로 시작하는 일(희망이 바로 시작이면 처음부터)
  if (sk.kind === 'seeker' && !S.offers.length && !S.prep) {
    const wishInstant = wish && hasRoute(wish, 'instant');
    if (wishInstant || S.months >= A.instant_after_months) {
      const inst = list.filter((x) => x.route === 'instant' && x.ok && (wishInstant ? x.job === wish.id : !(A.instant_skip ?? []).includes(x.job)));
      if (inst.length && ctx.rng.chance(wishInstant ? 1 : A.instant_p)) {
        const best = inst.sort((a, b) => utility(state, ctx, b) - utility(state, ctx, a))[0];
        apply(state, ctx, { id: best.id });
      }
    }
  }
}

/** 희망 직업의 트랙을 밟는 중이고(재학·대학원) 면허를 아직 딸 수 있나 */
function waitingTrack(state, ctx, wish) {
  const need = wish.requires?.track ?? [];
  if (!need.length) return false;
  const tracks = ctx.has('education.tracks') ? ctx.select('education.tracks') : [];
  if (!need.some((t) => tracks.includes(t))) return false;
  if (!wish.requires?.license) return true;
  const L = ctx.has('education.license') ? ctx.select('education.license') : null;
  if (!L) return true; // 아직 졸업 전(국가시험 전)
  if (L.passed != null) return true;
  const t = ctx.select('education.trackDef', L.track);
  return (L.tries ?? 0) < (t?.license?.retry ?? 0);
}

// ── 추천(favor job_referral) ──
export function onFavor(state, ctx, { id, kind, granted }) {
  if (kind !== 'job_referral' || !granted) return;
  state.jobs.seek.referral = { npc: id, until: addMonths(state.time.date, EN(ctx).referral_months) };
  const nm = ctx.has('npc.brief') ? ctx.select('npc.brief', id)?.name ?? '' : '';
  ctx.log({ type: 'job_referral', npc: id, who: nm });
}

export const resultsDateOf = resultsDate;

/** 이직·스카우트 제안(연간 사이클): 같은 직업 다른 고용처(없으면 같은 고용처 유형) — 연봉 = 지금 × (1 + raise) → 합격 목록 */
export function scoutOffer(state, ctx, job, rec, raise) {
  if (payModel(job, rec) !== 'ladder') return null;
  const rank = ctx.data['defs/ladders'].ladders[job.ladder].ranks.find((r) => r.id === rec.rank);
  if (!rank) return null;
  const others = (job.employers ?? []).filter((id) => id !== rec.employer)
    .map((id) => empDef(ctx, id)).filter((e) => e && (!rank.tiers || rank.tiers.includes(e.tier))); // 등급 한정 직급(파트너)은 그 등급 고용처만
  if (!others.length) return null;
  const e = ctx.rng.pick(others);
  const band = compensationBand(ctx.data, job, e, rank, ctx.select('jobs.years'), rec.evals?.at(-1)?.grade ?? null);
  const target = (rec.pay ?? bandAmount(band)) * (1 + raise);
  const pay = round10(band.calibrated ? Math.min(band.high, Math.max(band.low, target)) : target);
  const posting = {
    id: `of:${job.id}:${e.id}:${state.time.date.year}-${state.time.date.month}`, key: 'offer', route: 'scout', job: job.id, name: job.name, icon: job.icon ?? '💼',
    employer: e.id, employer_name: e.name, employer_type: e.type, city: e.city ?? null, dept: e.depts?.length ? ctx.rng.pick(e.depts) : null,
    salary: pay, work_style: job.work_style, stability: types(ctx)[e.type]?.stability ?? 0.8, rank: rec.rank,
  };
  state.jobs.seek.offers.push({ posting, until: addDays(state.time.date, EN(ctx).offer_days), scout: true });
  ctx.log({ type: 'job_offer', job: job.id, name: job.name, employer: e.name, salary: pay });
  ctx.emit('job_offer', { job: job.id, employer: e.id });
  return posting;
}
