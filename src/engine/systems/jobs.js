// 직업 시스템(DESIGN 14, 세션 7①): 일 상태(work_status)·본업 기록·직업 데이터(jobs·ladders·employers·work) 검증.
// - 일 상태: student job_seeking employed military unemployed leave retired(defs/work statuses). 교육·소속에서 파생하고,
//   바뀌면 버스 work_status_changed { from, to } + 로그 work_status.
// - 본업 기록 state.jobs.job = { job, employer, dept, rank, start(날짜), years_before, leave } — 진입·승진·평가·이직은 세션 7②.
//   ①에서는 action employ / quit만(화면·테스트·이벤트 연결점).
// - 세션 7②[A]: 진입(jobs/seek.js — 공채·시험·면허·창업·즉시, 합격 → 입사), 희망 직업(wish)·추천, 첫 연봉(공고 연봉 = 사다리 첫 직급 × 고용처).
//   성인 주인공의 '일하는 중'은 이제 본업 기록에서만 나온다(소속 affiliation도 jobs.working을 읽는다).
// - 요건 판정은 jobs/requires.js(주인공·NPC 공통), 진입 판정은 jobs/entry.js(주인공·NPC 공통).
// - 세션 7②[B]: 연간 인사 사이클(jobs/career.js — 해마다 1월 1일 평가·승진·연봉·구조조정·정년·이직 제안, 번아웃), 모듈 레지스트리(jobs/modules),
//   직장 사람(같은 고용처 동료·상사 + 직장 모임), 근무 형태 초점 칸(조건 work_style), NPC 직업(career_tendency → 직군, 지연 계산·핵심 인물은 해마다 저장),
//   부모 직업 사다리(economy careerStep 안 — career.js).
import { checkRequires, educationLevels, REQUIRE_KEYS } from '../jobs/requires.js';
import { addDays, addMonths, cmpDate, daysBetween } from '../core/dates.js';
import * as Seek from '../jobs/seek.js';
import * as Career from '../jobs/career.js';
import { firstSalary } from '../jobs/entry.js';
import { payModel } from '../jobs/pay.js';
import { ventureIncome } from '../jobs/venture.js';
import { moduleTags, moduleOf } from '../jobs/modules/index.js';
import { employerById } from '../jobs/employers.js';
import { entriesOf, entryOf, entryName, examOf } from '../jobs/entries.js';
import * as Act from '../jobs/activity.js';
import { createRng, normalizeSeed } from '../core/rng.js';
import { compare } from '../core/conditions.js';
import { scopeOf } from '../core/scope.js';

const HERO = 'hero';
const B = (ctx) => ctx.data.balance.jobs;
const W = (ctx) => ctx.data['defs/work'];
const LAD = (ctx) => ctx.data['defs/ladders'].ladders;
const EMP = (ctx) => ctx.data['defs/employers'];
const JOBS = (ctx) => ctx.data.jobs.jobs;
const round10 = (v) => Math.round(v / 10) * 10;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const inList = (arg, v) => [].concat(arg).includes(v);

const byId = new WeakMap();
function find(list, id) {
  let m = byId.get(list);
  if (!m) byId.set(list, (m = new Map(list.map((x) => [x.id, x]))));
  return m.get(id) ?? null;
}
const jobDef = (ctx, id) => find(JOBS(ctx), id);
const employerDef = (ctx, id) => employerById(ctx.data, id);

// ── 사람 요약(요건 판정용) ──
function heroPerson(state, ctx) {
  const rec = state.education?.hero;
  const date = state.time?.date;
  const adult = ctx.check({ school_stage: 'adult' });
  const standing = ctx.has('education.standing') ? ctx.select('education.standing') : undefined;
  const enrolledNow = standing?.type === 'university';
  const entered = rec?.decision === 'enroll' && rec.tier && rec.entry != null && (enrolledNow || adult && standing?.type !== 'retake' && rec.entry <= (date?.year ?? 0));
  const stats = {};
  for (const s of ctx.data['defs/stats'].stats) stats[s.id] = state.stats?.[s.id]?.value ?? 0;
  const mil = rec?.military;
  const military = mil === 'exempt' ? 'exempt' : !mil || !date ? 'none' : cmpDate(date, mil.start) >= 0 && cmpDate(date, mil.end) < 0 ? 'serving' : cmpDate(date, mil.end) >= 0 ? 'done' : 'scheduled';
  const lic = ctx.has('education.license') ? ctx.select('education.license') : null;
  return {
    age: state.time?.age ?? 0,
    level: entered ? rec.tier : adult || (standing?.type === 'high' && standing.grade >= 3) ? 'high' : 'none', // 고3은 졸업 예정(공채 지원)
    major: rec?.major ?? null,
    stats,
    enrolled: !!entered,
    military,
    tracks: ctx.has('education.tracks') ? ctx.select('education.tracks') : [],
    license: lic?.passed != null ? [lic.track] : [],
    big5: ctx.has('personality.big5') ? ctx.select('personality.big5') : {},
  };
}

function npcPerson(state, ctx, id) {
  const p = ctx.select('npc.person', id);
  if (!p) return null;
  const rec = ctx.has('education.record') ? ctx.select('education.record', id) : null;
  const type = p.affiliation?.type;
  const enrolled = type === 'university' || (rec?.decision === 'enroll' && p.age >= 23);
  const lic = ctx.has('education.license') ? ctx.select('education.license', id) : null;
  return {
    age: p.age,
    level: enrolled && rec?.tier ? rec.tier : p.age >= 19 ? 'high' : 'none',
    major: rec?.major ?? null,
    stats: p.stats ?? {},
    enrolled,
    military: type === 'military' ? 'serving' : 'none',
    tracks: ctx.has('education.tracks') ? ctx.select('education.tracks', id) : [],
    license: lic?.passed != null ? [lic.track] : [],
    big5: p.personality?.big5 ?? {},
  };
}

// ── 일 상태 ──
function deriveStatus(state, ctx) {
  if (!state.time) return null;
  const J = state.jobs;
  if (J.job) return J.job.leave ? 'leave' : 'employed';
  const standing = ctx.has('education.standing') ? ctx.select('education.standing') : undefined;
  if (standing?.type === 'military') return 'military';
  if (standing && ['high', 'retake', 'university'].includes(standing.type)) return 'student';
  if (ctx.check({ school_stage: ['elementary', 'middle', 'high'] })) return 'student';
  if (!ctx.check({ school_stage: 'adult' })) return null;
  if (J.retired || (state.time.age ?? 0) >= B(ctx).retire_status_age) return 'retired';
  if (J.past.length) return 'unemployed';
  return 'job_seeking';
}

function refreshStatus(state, ctx) {
  const J = state.jobs;
  const to = deriveStatus(state, ctx);
  if (to === J.status) return;
  const from = J.status;
  J.status = to;
  J.status_since = state.time?.date ? { ...state.time.date } : null;
  // 학생·군 복무 전환은 교육 로그가 이미 말한다
  if (to && !['student', 'military'].includes(to)) {
    ctx.log({ type: 'work_status', id: to, from, name: statusName(ctx, to) });
    ctx.emit('work_status_changed', { from, to });
  }
}
const statusName = (ctx, id) => W(ctx).statuses.find((s) => s.id === id)?.name ?? '';

// ── 연봉(세전, 만 원) ──
function salaryOf(ctx, { job, employer, rank, years = 0 }) {
  const j = jobDef(ctx, job);
  if (!j) return 0;
  return Career.bandPay(ctx.data, j, employerDef(ctx, employer) ?? j.employer_types[0], rank, years);
}

/** 지금 연봉: 기록에 정해진 연봉(pay — 입사 공고·인사 사이클)이 있으면 그것, 없으면 사다리 밴드 */
function payOf(state, ctx, rec) {
  // 시간형 본업: 알바 시스템 전업 기록의 월 실질 소득(총수입 − 업무 비용) × 12
  if (payModel(jobDef(ctx, rec.job), rec) === 'hourly') return Math.round((ctx.has('partTime.main') ? ctx.select('partTime.main')?.net ?? 0 : 0) * 12);
  if (rec.pay != null) return rec.pay;
  return salaryOf(ctx, { job: rec.job, employer: rec.employer, rank: rec.rank, years: yearsOf(state, rec) });
}

function yearsOf(state, rec) {
  if (!rec || !state.time?.date) return 0;
  return Math.max(0, (rec.years_before ?? 0) + daysBetween(rec.start, state.time.date) / 365.2425);
}

function employ(state, ctx, { job, employer, rank, dept, years = 0, rank_years = 0, route = null, salary = null, capital = null }) {
  const j = jobDef(ctx, job);
  if (!j || j.deprecated) return { ok: false, reason: `알 수 없는 직업 '${job}'` };
  const emp = employer ?? j.employers?.[0] ?? null;
  const e = emp ? employerDef(ctx, emp) : null;
  if (emp && !e) return { ok: false, reason: `알 수 없는 고용처 '${emp}'` };
  const model = route === 'startup' ? 'venture' : payModel(j);
  const lad = LAD(ctx)[j.ladder];
  const r = rank ? lad?.ranks.find((x) => x.id === rank) : lad?.ranks.filter((x) => x.min_years <= years).at(-1) ?? lad?.ranks[0];
  if (!r && model !== 'hourly') return { ok: false, reason: `사다리 '${j.ladder}'에 없는 직급 '${rank}'` };
  const J = state.jobs;
  // 바로 옮기는 이직도 그만두는 것과 같은 정산(퇴직금)을 거친다(세션 7 검수 S7-10)
  if (J.job) {
    settle(state, ctx, J.job, 'move');
    J.past.push({ ...J.job, end: { ...state.time.date }, reason: 'move' });
    if (payModel(jobDef(ctx, J.job.job), J.job) === 'hourly' && ctx.has('partTime.endMain')) ctx.dispatch('partTime.endMain', { reason: 'move' });
  }
  const etype = e?.type ?? j.employer_types[0];
  // 창업형 첫해 순이익: 사업 고정 실력(mem.z)을 소득 모듈 기록에 남긴다(해마다 같은 실력 + 운 — jobs/venture.js)
  const mem = {};
  const incomeModule = (j.modules ?? []).find((m) => moduleOf(m.id)?.income)?.id ?? 'revenue';
  const pay = model === 'hourly' ? null : model === 'venture'
    ? ventureIncome(ctx.data, j, ctx.rng, mem) ?? salary ?? salaryOf(ctx, { job, employer: emp, rank: r?.id, years })
    : salary ?? salaryOf(ctx, { job, employer: emp, rank: r?.id, years });
  J.job = {
    job, employer: emp, employer_type: etype, dept: dept ?? e?.depts?.[0] ?? null, rank: model === 'hourly' ? null : r.id, pay_model: model, start: { ...state.time.date }, years_before: years, leave: false,
    route, pay, rank_since: { ...state.time.date }, rank_years, evals: [], city: e?.city ?? null, ...(capital ? { capital } : {}),
    ...(mem.z != null ? { mod: { [incomeModule]: { z: mem.z } } } : {}),
  };
  J.retired = false;
  J.seek.offers = [];
  if (J.seek.prep) Seek.stopPrep(state, ctx);
  J.seek.since = null;
  J.seek.months = 0;
  J.seek.lower = false;
  if (model === 'hourly' && ctx.has('partTime.startMain')) ctx.dispatch('partTime.startMain', { job });
  ctx.log({ type: 'job_started', id: job, name: j.name, employer: e?.name ?? '', rank: model === 'hourly' ? '' : Career.rankLabel(ctx.data, j, r.id), salary: payOf(state, ctx, J.job), route });
  ctx.emit('job_started', { job, employer: emp, rank: J.job.rank, route });
  refreshStatus(state, ctx);
  meetWorkplace(state, ctx);
  denseAfter(state, ctx);
  return { ok: true };
}

// 입사·이직·퇴사 직후 며칠은 하루 턴(DESIGN 3.2 촘촘 모드, 세션 7 검수 S7-11) — 사유 'job', balance.jobs.dense_days일 뒤 해제
function denseAfter(state, ctx) {
  const days = B(ctx).dense_days ?? 0;
  if (!days || !ctx.has('time.enterDense')) return;
  state.jobs.dense_until = addDays(state.time.date, days);
  ctx.dispatch('time.enterDense', { reason: 'job' });
}

// ── 직장 사람(14.6-6): 입사하면 같은 고용처 동료·상사를 만난다(6.5 연결 coworker·boss·senior·junior) ──
function meetWorkplace(state, ctx) {
  const rec = state.jobs.job;
  if (!rec || !ctx.has('npc.recruit')) return;
  const P = CR(ctx).workplace;
  rec.people = [];
  if (payModel(jobDef(ctx, rec.job), rec) === 'hourly') return;
  const self = state.jobs.job.employer_type === 'self' || state.jobs.job.employer_type === 'platform';
  if (self || (P.skip_ladders ?? []).includes(jobDef(ctx, rec.job)?.ladder)) return; // 알바형·자영업·크리에이터는 직장 동료 대신 알바 시스템·고객
  // 두 번째 직장부터는 새로 가까워지는 사람이 적다(사람 탭 규모 — 6.5 관계 리포트 목표)
  const later = state.jobs.past.some((p) => p.people?.length);
  const range = later ? P.coworkers_later ?? P.coworkers : P.coworkers;
  // 아는 사람이 이미 많으면(사람 탭 규모 상한 network_cap) 새로 가까워지는 직장 사람이 줄어든다
  const known = P.network_cap && ctx.has('relations.board') ? Object.keys(ctx.select('relations.board').labels).length : 0;
  const room = P.network_cap ? Math.max(0, P.network_cap - known) : Infinity;
  const n = Math.min(room, ctx.rng.int(range[0], range[1]));
  for (let i = 0; i < n; i++) {
    const r = ctx.dispatch('npc.recruit', { role: 'coworker' });
    if (!r?.ok || !r.id || rec.people.includes(r.id)) continue;
    rec.people.push(r.id);
    setNpcWork(state, ctx, r.id, rec);
    const gap = (ctx.select('npc.person', r.id)?.age ?? state.time.age) - state.time.age;
    if (ctx.has('relations.addTie')) ctx.dispatch('relations.addTie', { id: r.id, tie: gap >= P.senior_gap ? 'senior' : gap <= -P.senior_gap ? 'junior' : 'coworker' });
  }
  // 상사·나머지 동료는 직장 모임 1칸의 인원으로만(14.17-8) — 고용처 유형별 범위
  const ts = P.team_size?.[rec.employer_type] ?? P.team_size?.default;
  if (ts) rec.team = ctx.rng.int(ts[0], ts[1]);
  if (P.boss && room > n && ctx.rng.chance(later ? P.boss_later ?? 1 : P.boss === true ? 1 : P.boss)) {
    const r = ctx.dispatch('npc.recruit', { role: 'coworker', generation: 'elder' });
    if (r?.ok && r.id) {
      rec.boss = r.id;
      setNpcWork(state, ctx, r.id, rec, 'boss');
      if (ctx.has('relations.addTie')) ctx.dispatch('relations.addTie', { id: r.id, tie: 'boss' });
    }
  }
}

/** 같은 고용처 NPC의 직업 기록(직장 사람은 주인공 직장 기준으로 저장) */
function setNpcWork(state, ctx, id, rec, role = 'coworker') {
  const j = jobDef(ctx, rec.job);
  const age = ctx.select('npc.person', id)?.age ?? 30;
  const years = Math.max(0, age - CR(ctx).npc.start_age + 2);
  const lad = LAD(ctx)[j.ladder];
  let rank = Career.rankForYears(ctx.data, j, years, role === 'boss' ? 1 : 0, employerDef(ctx, rec.employer)?.tier);
  if (role === 'boss') {
    const mine = lad.ranks.findIndex((x) => x.id === rec.rank);
    const theirs = lad.ranks.findIndex((x) => x.id === rank);
    if (theirs <= mine) rank = lad.ranks[Math.min(lad.ranks.length - 1, mine + 1)].id;
  }
  (state.jobs.npc ??= {})[id] = { job: rec.job, employer: rec.employer, employer_type: rec.employer_type, rank, dept: rec.dept, since: state.time.date.year - Math.floor(years), workplace: true };
}

function quit(state, ctx, { reason = 'quit' } = {}) {
  const J = state.jobs;
  if (!J.job) return { ok: false, reason: '다니는 직장 없음' };
  const old = J.job;
  settle(state, ctx, old, reason);
  if (payModel(jobDef(ctx, old.job), old) === 'hourly' && ctx.has('partTime.endMain')) ctx.dispatch('partTime.endMain', { reason });
  J.past.push({ ...old, end: { ...state.time.date }, reason });
  J.job = null;
  if (reason === 'retire') J.retired = true;
  ctx.log({ type: 'job_ended', id: old.job, name: jobDef(ctx, old.job)?.name ?? '', reason });
  ctx.emit('job_ended', { job: old.job, reason });
  // 마지막 출근 장면은 실제 정년 퇴직 날(74-04 — 나이 창이 아니라 퇴직 기록에 맞춘다). 이미 본 장면이면 다시 띄우지 않는다
  const RE = ctx.data.balance.jobs.retire_event;
  if (reason === 'retire' && RE && !state.events?.seen?.[RE] && ctx.has('events.trigger')) ctx.dispatch('events.trigger', { id: RE });
  refreshStatus(state, ctx);
  if (reason !== 'military') denseAfter(state, ctx);
  return { ok: true };
}

/** 직장을 떠날 때 정산: 퇴직금(근속 × 월급, 자영업·플랫폼·구단 없음 · 폐업 없음) — 퇴사·이직 공통 */
function settle(state, ctx, old, reason) {
  if (payModel(jobDef(ctx, old.job), old) !== 'ladder' || ['self', 'platform', 'team'].includes(old.employer_type) || reason === 'closure') return;
  const sev = Career.severance(ctx.data, payOf(state, ctx, old), yearsOf(state, old));
  if (sev > 0) {
    ctx.emit('income_earned', { kind: 'severance', amount: sev, source: old.job });
    ctx.log({ type: 'job_severance', amount: sev, years: Math.floor(yearsOf(state, old)) });
  }
}

// ── 월급(세후, 개인 돈) — 생활비·세금 세부는 세션 7③ 돈 ──
function paySalary(state, ctx, from, to) {
  const rec = state.jobs.job;
  if (!rec || rec.leave) return;
  if (payModel(jobDef(ctx, rec.job), rec) === 'hourly') {
    // 소득은 알바 시스템 전업 기록이 날짜마다 준다. 이전 저장(사다리 직급으로 하던 배달·알바)은 여기서 전업 기록으로 옮긴다
    rec.rank = null;
    rec.pay_model = 'hourly';
    if (ctx.has('partTime.main') && !ctx.select('partTime.main')) ctx.dispatch('partTime.startMain', { job: rec.job });
    return;
  }
  const days = daysBetween(from, to);
  if (days <= 0) return;
  // 세전 연봉 → 실수령(세션 7③: money.takeHome 실효세율 구간, 없으면 balance.jobs.take_home 비율)
  const gross = payOf(state, ctx, rec);
  if (gross < 0 && payModel(jobDef(ctx, rec.job), rec) === 'venture') {
    const amount = Math.round(-gross * days / 365.2425 * 10) / 10;
    if (amount) ctx.emit('money_spent', { kind: 'venture_loss', amount, source: rec.job });
    return;
  }
  const net = ctx.has('money.takeHome') ? ctx.select('money.takeHome', gross) : gross * B(ctx).take_home;
  const f = days / 365.2425;
  const amount = Math.round(net * f * 10) / 10;
  if (amount > 0) ctx.emit('income_earned', { kind: 'salary', amount, gross: Math.round(gross * f * 10) / 10, source: rec.job });
}

// 건강(9.1) 연결: 번아웃 단계 → 인사평가 가점(음수)·번아웃 퇴사 확률. 건강 시스템이 없으면 예전 스트레스 규칙
function burnoutEval(ctx) {
  if (!ctx.has('health.burnout')) return 0;
  return ctx.data.balance.health?.burnout_eval?.[ctx.select('health.burnout')] ?? 0;
}
function burnoutQuitP(state, ctx) {
  if (ctx.has('health.burnout')) return ctx.data.balance.health?.burnout_quit?.[ctx.select('health.burnout')] ?? 0;
  const stress = ctx.has('status.value') ? ctx.select('status.value', 'stress') : state.status?.stress;
  return stress != null && stress >= CR(ctx).burnout.stress ? CR(ctx).burnout.p : 0;
}

const BC = (ctx) => ctx.data.balance.health?.burnout_choice ?? null;
const burnoutStage = (ctx) => (ctx.has('health.burnout') ? ctx.select('health.burnout') : 0);

/** 해마다 인사 뒤 번아웃 처리 → 퇴사했으면 true. 선택 이벤트를 띄울 수 없으면(이벤트 시스템 없음) 예전처럼 확률 퇴사 */
function burnoutTurn(state, ctx, rec) {
  const C = BC(ctx);
  const stage = burnoutStage(ctx);
  if (!C || stage < C.min_stage) {
    if (rec.burnout) rec.burnout = null; // 회복하면 다음 번아웃은 다시 선택부터
    if (ctx.rng.chance(burnoutQuitP(state, ctx))) return quit(state, ctx, { reason: 'burnout' }).ok;
    return false;
  }
  if (rec.burnout?.choice === 'endure' && ctx.rng.chance(burnoutQuitP(state, ctx))) return quit(state, ctx, { reason: 'burnout' }).ok;
  const offered = ctx.has('events.pending') && !!ctx.dispatch('events.trigger', { id: C.event, vars: { stage_n: stage } })?.ok;
  if (!offered && ctx.rng.chance(burnoutQuitP(state, ctx))) return quit(state, ctx, { reason: 'burnout' }).ok;
  return !state.jobs.job;
}

/** 번아웃 선택 반영 { "job_burnout": "leave" | "transfer" | "endure" } */
function burnoutChoose(state, ctx, choice) {
  const rec = state.jobs.job;
  const C = BC(ctx);
  if (!rec || !C) return { ok: false };
  rec.burnout = { choice, year: state.time.date.year };
  const opt = C[choice] ?? {};
  if (choice === 'leave') {
    rec.leave = { kind: 'burnout', since: { ...state.time.date }, until: addMonths(state.time.date, opt.months) };
    ctx.log({ type: 'job_leave', id: 'start', kind: 'burnout', months: opt.months });
    ctx.emit('job_leave', { on: true, kind: 'burnout' });
    refreshStatus(state, ctx);
  } else if (choice === 'transfer') {
    const depts = employerDef(ctx, rec.employer)?.depts ?? [];
    const others = depts.filter((d) => d !== rec.dept);
    if (others.length) rec.dept = ctx.rng.pick(others);
    rec.eval_bonus = (rec.eval_bonus ?? 0) + (opt.eval_bonus ?? 0);
    ctx.log({ type: 'job_dept_moved', id: 'burnout', dept: rec.dept });
  }
  if (opt.status && ctx.has('status.change')) ctx.dispatch('status.change', opt.status);
  ctx.emit('job_burnout_choice', { choice });
  return { ok: true };
}

/** 기한 있는 휴직(번아웃 휴직)이 끝나면 복직 */
function leaveTick(state, ctx, to) {
  const rec = state.jobs.job;
  if (!rec?.leave?.until || cmpDate(to, rec.leave.until) < 0) return;
  const kind = rec.leave.kind;
  rec.leave = false;
  ctx.log({ type: 'job_leave', id: 'end', kind });
  ctx.emit('job_leave', { on: false, kind });
  refreshStatus(state, ctx);
}

// ── 연간 인사 사이클(주인공, 해마다 1월 1일) ──
const CR = (ctx) => B(ctx).career;
const statZ = (ctx, stats, core) => {
  const [ref, sd] = B(ctx).entry.stat_ref;
  return core.length ? core.reduce((sum, id) => sum + ((stats[id] ?? ref) - ref) / sd, 0) / core.length : 0;
};

/** 일 비중(근무 고정 칸 + '일 더 하기' 칸) / 전체 칸 — 주마다 쌓아 한 해 평균 */
function trackWork(state, ctx, days) {
  const J = state.jobs;
  if (!J.job || J.job.leave || !ctx.has('focus.time')) return;
  const t = ctx.select('focus.time');
  const fixed = t.fixed.filter((f) => f.id.startsWith('work_')).reduce((a, f) => a + f.slots, 0);
  const more = (state.focus?.plan?.slots ?? []).filter((x) => x?.kind === 'activity' && x.id === 'work_more').length;
  const share = t.total ? (fixed + more) / t.total : 0;
  J.work_sum = (J.work_sum ?? 0) + share * days;
  J.work_days = (J.work_days ?? 0) + days;
}

function heroYear(state, ctx) {
  const J = state.jobs;
  const rec = J.job;
  if (!rec || rec.leave) return;
  const years = yearsOf(state, rec);
  const j = jobDef(ctx, rec.job);
  // 정년은 평가 주기와 따로: 갓 입사해 올해 평가를 건너뛰어도 정년이 지났으면 퇴직(S7-07 정년 뒤 근무 방지)
  if (state.time.age >= Career.retireAgeOf(ctx.data, j)) {
    quit(state, ctx, { reason: 'retire' });
    return;
  }
  if (payModel(j, rec) === 'hourly' || daysBetween(rec.start, state.time.date) < CR(ctx).min_days) return;
  const person = heroPerson(state, ctx);
  const E = CR(ctx).eval;
  const share = J.work_days ? J.work_sum / J.work_days : E.work_ref;
  J.work_sum = 0;
  J.work_days = 0;
  // 상사 관계: 상사를 인물로 만나지 않으면(14.17-8) 대표 동료와의 관계가 직장 평판을 대신한다
  const rep = rec.boss ?? rec.people?.[0] ?? null;
  const bossRel = rep ? ctx.select('relations.get', rep) : null;
  const levels = educationLevels(ctx.data);
  const netIds = (rec.people ?? []).filter((id) => (ctx.select('relations.get', id)?.intimacy ?? 0) >= 40);
  const cycle = ctx.has('economy.market') ? ctx.select('economy.market')?.cycle ?? 'normal' : 'normal';
  const coreZ = statZ(ctx, person.stats, j.core_stats ?? []);
  const res = Career.careerYear(ctx.data, {
    job: j, rec, age: state.time.age, years, year: state.time.date.year - 1, cycle, rng: ctx.rng, hero: true,
    coreZ: coreZ - E.core_center, workZ: (share - E.work_ref) / E.work_sd, conscZ: ((person.big5.conscientiousness ?? E.consc_ref) - E.consc_ref) / E.consc_sd,
    bossZ: bossRel ? (bossRel.intimacy - 20) / E.boss_sd : 0,
    eduZ: (levels.indexOf(person.level) - levels.indexOf('metro')) / 2, netZ: netIds.length / 2 - 0.5,
    employer: employerDef(ctx, rec.employer), bonus: (rec.eval_bonus ?? 0) + burnoutEval(ctx),
  });
  rec.eval_bonus = 0;
  ctx.log({ type: 'job_eval', id: res.grade, grade: res.grade, year: state.time.date.year - 1, name: j.name, pay: res.pay, work: Math.round(share * 100) });
  ctx.emit('job_evaluated', { grade: res.grade, job: rec.job });
  if (res.promoted) {
    ctx.log({ type: 'job_promoted', id: res.promoted, name: Career.rankLabel(ctx.data, j, res.promoted), job: j.name, pay: res.pay });
    ctx.emit('job_promoted', { rank: res.promoted, job: rec.job });
  }
  for (const l of res.out.logs) ctx.log({ ...l, job: j.name });
  for (const [ev, payload] of res.out.emits) ctx.emit(ev, payload);
  const st = { stress: res.out.stress, health: res.out.health, happiness: res.out.happiness };
  if (Object.values(st).some((v) => v) && ctx.has('status.change')) ctx.dispatch('status.change', st);
  if (res.quit) {
    quit(state, ctx, { reason: res.quit });
    return;
  }
  // 번아웃(14.17-8): 단계 min_stage부터는 휴직·부서 이동·버티기 선택을 먼저 준다. 버티기를 고른 뒤에도 그 단계면 퇴사 확률(balance.health.burnout_quit)
  if (burnoutTurn(state, ctx, rec)) return;
  // 자발적 이직(자동 결정 턴만 — 직접 하는 플레이어는 스스로 그만둔다): 직업 이직률 × 나이(청년 첫 직장은 짧다) × 평가
  const V = CR(ctx).voluntary;
  const O0 = CR(ctx).offers;
  if (V && ctx.turnOptions?.auto && !(V.skip_families ?? []).includes(j.family)) {
    const pv = (j.turnover ?? 0.05) * V.mult * (state.time.age < V.young_age ? V.young : 1) * (V.grade_mult[res.grade] ?? 1);
    if (ctx.rng.chance(Math.min(0.8, pv))) {
      // 상당수는 다른 고용처로 바로 옮긴다(이직) — 같은 직업의 경력직 제안을 받아 입사
      if (ctx.rng.chance(V.move_share ?? 0)) {
        const p = Seek.scoutOffer(state, ctx, j, rec, ctx.rng.float(O0.raise[0], O0.raise[1]));
        if (p && Seek.accept(state, ctx, { id: p.id })?.ok) return;
      }
      quit(state, ctx, { reason: 'quit' });
      // 중년의 자발적 퇴사는 일부가 창업(자영업 전환)을 노린다 — 자동 구직이 창업 공고를 먼저 본다
      if (state.time.age >= V.to_self_age && ctx.rng.chance(V.to_self)) J.seek.startup_intent = true;
      return;
    }
  }
  // 이직·스카우트 제안(비교 카드 → 합격 목록)
  const O = CR(ctx).offers;
  const pOffer = (j.turnover ?? 0.05) * O.mult * (O.grade_mult[res.grade] ?? 1);
  if (ctx.rng.chance(Math.min(0.9, pOffer))) Seek.scoutOffer(state, ctx, j, rec, ctx.rng.float(O.raise[0], O.raise[1]));
}

// ── NPC 직업(14.8): career_tendency → 직군 → 요건에 맞는 직업 · 직급은 연차 + 개인 merit(지연 계산, 같은 해면 같은 답) ──
const npcCache = new WeakMap();
function npcEntryAge(ctx, person) {
  const levels = educationLevels(ctx.data);
  const i = levels.indexOf(person.level);
  const extra = (person.tracks ?? []).reduce((a, t) => a + Math.max(0, (trackDefs(ctx).find((x) => x.id === t)?.years ?? 4) - 4), 0);
  return i <= levels.indexOf('high') ? 20 : i === levels.indexOf('junior') ? 22 : 25 + extra;
}

/** NPC가 노동시장에서 은퇴했나: 저장된(또는 마지막) 직업의 정년, 없으면 은퇴 나이 — 소속 입력(npc.affiliationInput)이 읽는다 */
function npcRetired(state, ctx, id, age) {
  const past = state.jobs?.npc_past?.[id];
  if (past?.reason === 'retire') return true;
  const rec = state.jobs?.npc?.[id] ?? past;
  const j = rec ? jobDef(ctx, rec.job) : null;
  return age >= (j ? Career.retireAgeOf(ctx.data, j) : B(ctx).retire_status_age);
}

// NPC 직업은 지금 소속과 맞춘다(세션 7 검수 S7-05): 주인공처럼 입대·진학하거나 정년이 되면 직장을 떠난다 →
// 저장 기록(state.jobs.npc)에서 지난 직업(state.jobs.npc_past)으로. 소속이 다시 '일'이 되면 새로 계산한다(지연 계산·시드 고정).
function syncNpcJobs(state, ctx) {
  const store = state.jobs.npc;
  if (!store || !ctx.has('affiliation.of')) return;
  for (const [id, rec] of Object.entries(store)) {
    const type = ctx.select('affiliation.of', id)?.type;
    if (type === 'work') continue;
    (state.jobs.npc_past ??= {})[id] = { job: rec.job, rank: rec.rank, employer: rec.employer, until: state.time.date.year, reason: type === 'retired' ? 'retire' : type ?? 'none' };
    delete store[id];
  }
}

function npcJob(state, ctx, id) {
  if (!state.time || id === HERO) return null;
  const stored = state.jobs.npc?.[id];
  if (stored) return stored;
  const p = ctx.has('npc.person') ? ctx.select('npc.person', id) : null;
  if (!p || p.affiliation?.type !== 'work') return null;
  let m = npcCache.get(state.jobs);
  if (!m || m.year !== state.time.date.year) npcCache.set(state.jobs, (m = { year: state.time.date.year, map: new Map() }));
  if (m.map.has(id)) return m.map.get(id);
  const out = computeNpcJob(state, ctx, id, p);
  m.map.set(id, out);
  return out;
}

function computeNpcJob(state, ctx, id, p) {
  const rng = createRng({ a: normalizeSeed(`${state.meta?.seed}:npcjob:${id}`) });
  const person = npcPerson(state, ctx, id);
  if (!person) return null;
  const fw = familyWeights(ctx, ctx.has('npc.careerTendency') ? ctx.select('npc.careerTendency', id) : []);
  const anyFw = Object.keys(fw).length > 0;
  const cands = JOBS(ctx).filter((j) => !j.deprecated).map((j) => {
    const fails = checkRequires(ctx.data, j.requires ?? {}, person).fails.filter((f) => f.key !== 'age');
    if (fails.length || p.age >= Career.retireAgeOf(ctx.data, j)) return null; // 정년이 지난 직업은 고르지 않는다
    const w = (anyFw ? (fw[j.family] ?? CR(ctx).npc_other) : 1) * (j.openings ?? 1) * (j.family === 'transition' ? CR(ctx).npc_transition : 1);
    return w > 0 ? { id: j.id, weight: w } : null;
  }).filter(Boolean);
  if (!cands.length) return null;
  const j = jobDef(ctx, rng.weighted(cands).id);
  const entry = npcEntryAge(ctx, person);
  const years = Math.max(0, p.age - entry);
  const merit = rng.normal(0, 1);
  const emps = (j.employers ?? []).map((e) => employerDef(ctx, e)).filter(Boolean);
  const e = emps.length ? rng.pick(emps) : null;
  return { job: j.id, employer: e?.id ?? null, employer_type: e?.type ?? j.employer_types[0], rank: Career.rankForYears(ctx.data, j, years, merit, e?.tier), dept: e?.depts?.length ? rng.pick(e.depts) : null, since: state.time.date.year - Math.floor(years), merit: Math.round(merit * 100) / 100 };
}

/** 핵심 인물·직장 사람은 해마다 저장된 기록으로 평가·승진(같은 사다리 규칙) */
function npcYear(state, ctx) {
  const people = state.npc?.people ?? {};
  for (const p of Object.values(people)) {
    if (p.tier !== 'core' && !state.jobs.npc?.[p.id]) continue;
    const rec = npcJob(state, ctx, p.id);
    if (!rec) continue;
    const stored = ((state.jobs.npc ??= {})[p.id] ??= { ...rec });
    const j = jobDef(ctx, stored.job);
    if (!j?.ladder) continue;
    const rng = createRng({ a: normalizeSeed(`${state.meta?.seed}:npcyear:${p.id}:${state.time.date.year}`) });
    stored.rank_years = (stored.rank_years ?? 0) + 1;
    const ev = Career.evaluate(ctx.data, { coreZ: stored.merit ?? 0 }, rng);
    stored.evals = [...(stored.evals ?? []), { grade: ev.grade }].slice(-3);
    const up = Career.promoteStep(ctx.data, { job: j, rec: stored, years: state.time.date.year - stored.since, merit: Career.meritOf(ctx.data, stored.evals) }, rng);
    if (up) {
      stored.rank = up;
      stored.rank_years = 0;
    }
  }
}

/** NPC 직업 표시: { job, name, icon, rank, employer } | null */
function npcJobView(state, ctx, id) {
  const r = npcJob(state, ctx, id);
  if (!r) return null;
  const j = jobDef(ctx, r.job);
  const lad = LAD(ctx)[j.ladder];
  return { job: j.id, name: j.name, icon: j.icon, family: j.family, rank: Career.rankLabel(ctx.data, j, r.rank), employer: employerDef(ctx, r.employer)?.name ?? '', workplace: !!r.workplace };
}

const pastCache = new WeakMap();
/** 떠난 직장 사람 목록(기록 배열 길이가 같으면 같은 답 — 접촉 판정이 턴마다 부른다) */
function pastMembers(past) {
  const hit = pastCache.get(past);
  if (hit?.n === past.length) return hit.ids;
  const ids = new Set(past.flatMap((p) => [...(p.people ?? []), ...(p.boss ? [p.boss] : [])]));
  pastCache.set(past, { n: past.length, ids });
  return ids;
}

// ── 화면용 직장 카드 ──
function card(state, ctx) {
  const J = state.jobs;
  const rec = J.job;
  if (!rec) return null;
  const j = jobDef(ctx, rec.job);
  const lad = LAD(ctx)[j.ladder];
  const r = lad?.ranks.find((x) => x.id === rec.rank);
  const e = employerDef(ctx, rec.employer);
  const years = yearsOf(state, rec);
  const d = state.time.date;
  const daily = j.flavor.daily;
  const hourly = payModel(j, rec) === 'hourly' && ctx.has('partTime.main') ? ctx.select('partTime.main') : null;
  return {
    job: j.id, name: j.name, icon: j.icon ?? W(ctx).families.find((f) => f.id === j.family)?.icon ?? '💼',
    family: W(ctx).families.find((f) => f.id === j.family)?.name ?? '',
    employer: e?.name ?? '', employer_type: EMP(ctx).types[e?.type]?.name ?? '', dept: rec.dept,
    hourly, rank: hourly ? '' : Career.rankLabel(ctx.data, j, r?.id), years: Math.floor(years), salary: payOf(state, ctx, rec),
    work_style: W(ctx).work_styles.find((w) => w.id === j.work_style)?.name ?? '',
    intro: j.flavor.intro, line: daily[(d.year * 12 + d.month) % daily.length],
    leave: !!rec.leave,
    eval: rec.evals?.at(-1)?.grade ?? null,
    employment: employmentKind(ctx, rec), employment_name: W(ctx).employment_kinds.names[employmentKind(ctx, rec)] ?? '',
  };
}

/** 고용 지표 구분(14.17-8): 본업 소득 방식 → 'regular' 상용 | 'short' 단기(시간형 본업) | 'self' 비임금 */
function employmentKind(ctx, rec) {
  if (!rec) return null;
  return W(ctx).employment_kinds.by_pay_model[payModel(jobDef(ctx, rec.job), rec)] ?? null;
}

// ── 스키마(데이터 검증): 참조·급여 밴드 순서·요건 키·모듈 파라미터·직업 특색 ──
function moduleParamErrors(modDef, params = {}) {
  const errs = [];
  const spec = modDef.params ?? {};
  for (const [k, p] of Object.entries(spec)) if (p.required && params[k] === undefined) errs.push(`필수 파라미터 '${k}' 없음`);
  for (const [k, v] of Object.entries(params)) {
    const p = spec[k];
    if (!p) { errs.push(`모르는 파라미터 '${k}'`); continue; }
    const bad =
      p.type === 'string' ? typeof v !== 'string' || (p.enum && !p.enum.includes(v))
        : p.type === 'strings' ? !Array.isArray(v) || v.some((x) => typeof x !== 'string')
          : p.type === 'range' ? !Array.isArray(v) || v.length !== 2 || v.some((x) => typeof x !== 'number') || v[0] > v[1]
            : p.type === 'integer' ? !Number.isInteger(v) || (p.min != null && v < p.min) || (p.max != null && v > p.max)
              : p.type === 'number' ? typeof v !== 'number' || (p.min != null && v < p.min) || (p.max != null && v > p.max)
                : true;
    if (bad) errs.push(`파라미터 '${k}' 형식 오류(${p.type}${p.enum ? `: ${p.enum.join('/')}` : ''})`);
  }
  return errs;
}

function ladderErrors(lad) {
  const errs = [];
  let prev = null;
  for (const r of lad.ranks) {
    if (r.pay_band[0] > r.pay_band[1]) errs.push(`${r.id}: pay_band 최소가 최대보다 큼`);
    if (prev && !r.decline) {
      if (r.pay_band[0] < prev.pay_band[0] || r.pay_band[1] < prev.pay_band[1]) errs.push(`${r.id}: 급여 밴드가 아래 직급(${prev.id})보다 낮음(전성기 뒤 직급이면 decline: true)`);
      if (r.min_years < prev.min_years) errs.push(`${r.id}: min_years가 아래 직급보다 작음`);
    }
    if (r.years_in_rank && r.years_in_rank[0] > r.years_in_rank[1]) errs.push(`${r.id}: years_in_rank 범위 오류`);
    prev = r;
  }
  return errs;
}

const range = { type: 'array', items: { type: 'number', min: 0 }, custom: (v) => (v.length === 2 && v[0] <= v[1] ? null : '[최소, 최대]') };

// 진입 갈래 정합(entries.js): 경로는 entry 목록 안, id 겹침 없음, 시험 경로는 시험, 시작 직급·직급 이름은 사다리에, 갈래 고용처는 직업 고용처 안에서 하나 이상
function entryErrors_(j, data) {
  const out = [];
  const lad = data?.['defs/ladders']?.ladders?.[j.ladder];
  const rankIds = new Set((lad?.ranks ?? []).map((r) => r.id));
  for (const id of Object.keys(j.rank_names ?? {})) if (!rankIds.has(id)) out.push(`${j.id} rank_names: 사다리에 없는 직급 ${id}`);
  if (!j.entries) return out;
  const ids = new Set();
  for (const e of j.entries) {
    if (ids.has(e.id)) out.push(`${j.id} 갈래 id 겹침 ${e.id}`);
    ids.add(e.id);
    if (!(j.entry ?? []).includes(e.route)) out.push(`${j.id}/${e.id}: entry 목록에 없는 경로 ${e.route}`);
    if (e.route === 'exam' && !(e.exam ?? j.entry_exam)) out.push(`${j.id}/${e.id}: 시험 경로에 exam 없음`);
    if (e.rank && !rankIds.has(e.rank)) out.push(`${j.id}/${e.id}: 사다리에 없는 시작 직급 ${e.rank}`);
    if (e.employers?.some((id) => !(j.employers ?? []).includes(id))) out.push(`${j.id}/${e.id}: 직업 employers에 없는 고용처`);
    if ((e.employers || e.tiers) && data?.['defs/employers']) {
      const list = (e.employers ?? j.employers ?? []).map((id) => data['defs/employers'].list.find((x) => x.id === id)).filter((x) => x && (!e.tiers || e.tiers.includes(x.tier)));
      if (!list.length) out.push(`${j.id}/${e.id}: 갈 수 있는 고용처가 없음`);
    }
  }
  for (const r of j.entry ?? []) if (!j.entries.some((e) => e.route === r)) out.push(`${j.id}: 경로 ${r}에 갈래 없음`);
  return out;
}

function schemas(data) {
  const work = data['defs/work'];
  const mods = new Map((work?.modules ?? []).map((m) => [m.id, m]));
  const levels = data['defs/education'] ? educationLevels(data) : [];
  const majors = (data['defs/education']?.majors ?? []).map((m) => m.id);
  const flavorTags = (kind) => new Set((work?.tags?.[kind] ?? []).map((t) => t.id));
  const tagList = (kind) => ({ type: 'array', items: { type: 'string' }, custom: (v) => { const s = flavorTags(kind); const bad = v.filter((x) => !s.has(x)); return bad.length ? `defs/work tags.${kind}에 없는 태그 ${bad.join(', ')}` : null; } });
  return {
    'defs/work': {
      type: 'object', required: ['statuses', 'employment_kinds', 'families', 'modules', 'work_styles', 'entry_routes', 'tags'],
      properties: {
        statuses: { type: 'array', items: { type: 'object', required: ['id', 'name'], properties: { id: { type: 'string', id: 'work_status' }, name: { type: 'string' } } },
        // 고용 지표 구분(14.17-8): 소득 방식 → 상용·단기·비임금
        employment_kinds: {
          type: 'object', required: ['by_pay_model', 'names'],
          custom: (v) => { const bad = ['ladder', 'hourly', 'venture'].find((m) => !v.names?.[v.by_pay_model?.[m]]); return bad ? `employment_kinds.by_pay_model.${bad}: names에 없는 구분` : null; },
        },
          custom: (v) => { const need = ['student', 'job_seeking', 'employed', 'military', 'unemployed', 'leave', 'retired']; const miss = need.filter((id) => !v.some((s) => s.id === id)); return miss.length ? `일 상태 빠짐: ${miss.join(', ')}` : null; } },
        families: { type: 'array', items: { type: 'object', required: ['id', 'name'], properties: { id: { type: 'string', id: 'job_family' }, name: { type: 'string' }, icon: { type: 'string' } } } },
        modules: { type: 'array', items: { type: 'object', required: ['id', 'name', 'params'], properties: { id: { type: 'string', id: 'job_module' }, name: { type: 'string' }, params: { type: 'object', values: { type: 'object', required: ['type'], properties: { type: { type: 'string', enum: ['string', 'strings', 'range', 'integer', 'number'] } } } } } } },
        work_styles: { type: 'array', items: { type: 'object', required: ['id', 'name', 'slots'], properties: { id: { type: 'string', id: 'work_style' }, slots: { type: 'integer', min: 0, max: 6 } } } },
        entry_routes: { type: 'array', items: { type: 'object', required: ['id', 'name'], properties: { id: { type: 'string', id: 'entry_route' } } } },
        tags: { type: 'object', required: ['stress', 'merits', 'exp', 'event'], values: { type: 'array', items: { type: 'object', required: ['id'], properties: { id: { type: 'string' } } } } },
        career_fields: { type: 'object', values: { type: 'string', ref: 'job_family' } },
        career_track_min: { type: 'number', min: 0, max: 1 },
        auto_wish_age: { type: 'integer', min: 10, max: 30 },
        parent_jobs: { type: 'object', values: { type: 'object', properties: { job: { type: 'string', ref: 'job' }, ladder: { type: 'string', ref: 'ladder' }, type: { type: 'string', ref: 'employer_type' }, min_rank: { type: 'string' } } } },
        recommend: { type: 'object', properties: { skip: { type: 'array', items: { type: 'string', ref: 'job' } }, auto_skip: { type: 'array', items: { type: 'string', ref: 'job' } }, auto_top: { type: 'integer', min: 1 }, auto_temp: { type: 'number', min: 0 }, family_traits: { type: 'object', keyRef: 'job_family', values: { type: 'object', keyRef: 'big5', values: { type: 'number', min: -1, max: 1 } } } } },
      },
    },
    'defs/ladders': {
      type: 'object', required: ['ladders'],
      properties: {
        ladders: {
          type: 'object', keyId: 'ladder',
          values: {
            type: 'object', required: ['name', 'ranks', 'promotion', 'retire_age', 'pension'],
            custom: ladderErrors_,
            properties: {
              retire_age: { type: 'integer', min: 30, max: 80 },
              pension: { type: 'string', enum: ['national', 'civil', 'military', 'teacher', 'none'] },
              promotion: { type: 'object', required: ['methods', 'weights'], properties: {
                methods: { type: 'array', items: { type: 'string', enum: ['seniority', 'merit', 'exam', 'quota', 'revenue', 'audience'] } },
                weights: { type: 'object', required: ['seniority', 'merit', 'education', 'network', 'luck'], values: { type: 'number', min: 0, max: 1 } },
                upper_weights: { type: 'object', values: { type: 'number', min: 0, max: 1 } },
              } },
              ranks: { type: 'array', items: { type: 'object', required: ['id', 'name', 'min_years', 'pay_band'], properties: {
                id: { type: 'string' }, name: { type: 'string' }, min_years: { type: 'number', min: 0 }, pay_band: range, years_in_rank: range,
                auto: { type: 'boolean' }, exam: { type: 'boolean' }, quota: { type: 'number', min: 0, max: 1 }, decline: { type: 'boolean' },
                entry_only: { type: 'boolean' }, tiers: { type: 'array', items: { type: 'string' } },
              } }, custom: (v) => (v.length ? null : '직급이 하나 이상') },
            },
          },
        },
      },
    },
    'defs/employers': {
      type: 'object', required: ['types', 'list'],
      properties: {
        types: { type: 'object', keyId: 'employer_type', values: { type: 'object', required: ['name', 'pay_mult', 'stability', 'overtime', 'restructure'], properties: {
          pay_mult: { type: 'number', min: 0.1, max: 5 }, stability: { type: 'number', min: 0, max: 1 }, overtime: { type: 'number', min: 0, max: 1 }, restructure: { type: 'number', min: 0, max: 1 },
        } } },
        list: { type: 'array', items: { type: 'object', required: ['id', 'name', 'type', 'families'], properties: {
          id: { type: 'string', id: 'employer' }, name: { type: 'string' }, type: { type: 'string', ref: 'employer_type' },
          city: { type: 'string', nullable: true, ref: 'city' }, families: { type: 'array', items: { type: 'string', ref: 'job_family' } },
          tier: { type: 'string' }, pay_mult: { type: 'number', min: 0.1, max: 5 }, real_name: { type: 'string' },
          depts: { type: 'array', items: { type: 'string' } }, deprecated: { type: 'boolean' },
        } } },
      },
    },
    jobs: {
      type: 'object', required: ['jobs'],
      properties: {
        jobs: { type: 'array', items: {
          type: 'object',
          required: ['id', 'name', 'family', 'ladder', 'employer_types', 'entry', 'requires', 'core_stats', 'work_style', 'employment', 'modules', 'event_tags', 'flavor'],
          properties: {
            id: { type: 'string', id: 'job', custom: (v) => (/^job_[a-z0-9_]+$/.test(v) ? null : 'id는 job_로 시작하는 소문자·숫자·밑줄') },
            name: { type: 'string' }, icon: { type: 'string' }, deprecated: { type: 'boolean' },
            pay_model: { type: 'string', enum: ['ladder', 'hourly', 'venture'] },
            family: { type: 'string', ref: 'job_family' },
            ladder: { type: 'string', ref: 'ladder', nullable: true },
            retire_age: { type: 'integer', min: 30, max: 80 },
            part_time: { type: 'array', items: { type: 'string', ref: 'pt_kind' } },
            bridges: { type: 'object', values: { type: 'object', required: ['job'], properties: {
              job: { type: 'string', ref: 'job' }, employer: { type: 'string', ref: 'employer' }, rank: { type: 'string' },
              waive: { type: 'array', items: { type: 'string' } }, startup: { type: 'boolean' },
            } } },
            employer_types: { type: 'array', items: { type: 'string', ref: 'employer_type' }, custom: (v) => (v.length ? null : '하나 이상') },
            employers: { type: 'array', items: { type: 'string', ref: 'employer' } },
            entry: { type: 'array', items: { type: 'string', ref: 'entry_route' }, custom: (v) => (v.length ? null : '진입 경로 하나 이상') },
            entries: { type: 'array', items: { type: 'object', required: ['id', 'route'], properties: {
              id: { type: 'string' }, name: { type: 'string' }, route: { type: 'string', ref: 'entry_route' }, rank: { type: 'string' },
              employers: { type: 'array', items: { type: 'string', ref: 'employer' } }, tiers: { type: 'array', items: { type: 'string' } },
              exam: { type: 'object', required: ['name', 'month', 'pass_rate'], properties: { name: { type: 'string' }, month: { type: 'integer', min: 1, max: 12 }, pass_rate: { type: 'number', min: 0, max: 1 } } },
              requires: { type: 'object', custom: (v) => { const bad = Object.keys(v).filter((k) => !REQUIRE_KEYS.includes(k)); return bad.length ? `모르는 요건 키 ${bad.join(', ')}` : null; } },
              experience: { type: 'number', min: 0, max: 30 }, capital: { type: 'number', min: 0 }, loan: { type: 'number', min: 0 },
              openings: { type: 'number', min: 0, max: 10 }, chance_mult: { type: 'number', min: 0, max: 1 },
            } } },
            rank_names: { type: 'object', values: { type: 'string' } },
            requires: {
              type: 'object',
              custom: (v) => {
                const bad = Object.keys(v).filter((k) => !REQUIRE_KEYS.includes(k));
                if (bad.length) return `모르는 요건 키 ${bad.join(', ')} (허용: ${REQUIRE_KEYS.join(', ')})`;
                if (v.education_min && !levels.includes(v.education_min)) return `education_min은 ${levels.join('/')} 중 하나`;
                if (v.age && !(Array.isArray(v.age) && v.age.length === 2 && v.age[0] <= v.age[1])) return 'age는 [최소, 최대]';
                return null;
              },
              properties: {
                majors: { type: 'array', items: { type: 'string', enum: majors } },
                stats: { type: 'object', keyRef: 'stat', values: { type: 'number', min: 0, max: 100 } },
                military_done: { type: 'boolean' },
                enrolled: { type: 'string', enum: ['university_or_grad'] },
                track: { type: 'array', items: { type: 'string', ref: 'edu_track' } },
                license: { type: 'boolean' },
              },
            },
            core_stats: { type: 'array', items: { type: 'string', ref: 'stat' } },
            openings: { type: 'number', min: 0, max: 10 },
            turnover: { type: 'number', min: 0, max: 1 },
            entry_exam: { type: 'object', required: ['name', 'month', 'pass_rate'], properties: { name: { type: 'string' }, month: { type: 'integer', min: 1, max: 12 }, pass_rate: { type: 'number', min: 0, max: 1 } } },
            scout: { type: 'object', required: ['age', 'stat', 'need', 'p'], properties: { age: range, stat: { type: 'string', ref: 'stat' }, need: { type: 'number', min: 0, max: 100 }, p: { type: 'number', min: 0, max: 1 } } },
            work_style: { type: 'string', ref: 'work_style' },
            employment: { type: 'string', enum: ['regular', 'contract', 'self', 'gig'] },
            modules: { type: 'array', items: { type: 'object', required: ['id'], properties: { id: { type: 'string', ref: 'job_module' } },
              custom: (m) => { const d = mods.get(m.id); if (!d) return null; const e = moduleParamErrors(d, m.params); return e.length ? `모듈 ${m.id}: ${e.join('; ')}` : null; } } },
            event_tags: tagList('event'),
            exp_tags: tagList('exp'),
            flavor: { type: 'object', required: ['intro', 'daily', 'stress', 'merits'], properties: {
              intro: { type: 'string', custom: (v) => (v.trim().length >= 8 ? null : '한 줄 소개가 너무 짧음') },
              daily: { type: 'array', items: { type: 'string', custom: (v) => (v.trim().length >= 8 ? null : '일상 문장이 너무 짧음') }, custom: (v) => (v.length >= 3 && new Set(v).size === v.length ? null : '일상 묘사는 서로 다른 문장 3개 이상') },
              stress: { ...tagList('stress'), custom: (v) => (v.length ? tagList('stress').custom(v) : '스트레스 태그 하나 이상') },
              merits: { ...tagList('merits'), custom: (v) => (v.length ? tagList('merits').custom(v) : '장점 태그 하나 이상') },
            } },
          },
        }, custom: (v) => {
          // 소득 구조별 필수: 사다리형은 ladder, 시간형은 알바 종류(part_time) — 세션 7④
          const bad = v.filter((j) => ((j.pay_model ?? 'ladder') === 'ladder' && !j.ladder) || (j.pay_model === 'hourly' && !j.part_time?.length)).map((j) => j.id);
          if (bad.length) return `소득 구조에 필요한 ladder/part_time 없음: ${bad.join(', ')}`;
          const entryErr = v.flatMap((j) => entryErrors_(j, data));
          if (entryErr.length) return entryErr.join(' · ');
          const used = new Set(v.map((j) => j.family));
          const miss = (work?.families ?? []).map((f) => f.id).filter((f) => !used.has(f));
          return miss.length > 8 ? `직업이 없는 직군이 너무 많음: ${miss.join(', ')}` : null;
        } },
      },
    },
    // 번아웃 선택(14.17-8) — 선택 이벤트와 선택지별 수치
    'balance.health.burnout_choice': {
      type: 'object', required: ['min_stage', 'event', 'leave', 'transfer'],
      properties: { min_stage: { type: 'integer', min: 1 }, event: { type: 'string' }, leave: { type: 'object', required: ['months'], properties: { months: { type: 'integer', min: 1 } } } },
    },
    'balance.jobs': { type: 'object', required: ['check_days', 'band_years', 'retire_status_age', 'take_home', 'venture', 'entry', 'career', 'career_act'], properties: {
      career_act: { type: 'object', required: ['explore', 'cert', 'intern', 'hunt'], properties: {
        explore: { type: 'object', required: ['cap', 'z'], properties: { cap: { type: 'number', min: 0 }, z: { type: 'number', min: 0, max: 1 } } },
        cert: { type: 'object', required: ['prep_mult', 'per_cert', 'max', 'chance'], properties: { prep_mult: { type: 'number', min: 0, max: 3 }, per_cert: { type: 'number', min: 0.1 }, max: { type: 'integer', min: 0 }, chance: { type: 'number', min: 0, max: 0.2 } } },
        intern: { type: 'object', required: ['cap', 'z'], properties: { cap: { type: 'number', min: 0 }, z: { type: 'number', min: 0, max: 1 } } },
        hunt: { type: 'object', required: ['chance', 'extra_apply', 'stress_relief'], properties: { chance: { type: 'number', min: 0, max: 0.2 }, extra_apply: { type: 'integer', min: 0 }, stress_relief: { type: 'number', min: 0, max: 1 } } },
      } },
      career: { type: 'object', required: ['eval', 'promotion', 'restructure', 'burnout', 'offers', 'severance_months', 'min_days', 'npc', 'workplace', 'modules'], properties: {
        eval: { type: 'object', required: ['w', 'sd', 'cuts', 'grades', 'points', 'pay', 'band_position'], custom: (v) => (v.cuts.length === v.grades.length - 1 ? null : 'cuts는 grades보다 하나 적게') },
        modules: { type: 'object', keyRef: 'job_module' },
      } },
      take_home: { type: 'number', min: 0.3, max: 1 },
      entry: { type: 'object', required: ['stat_ref', 'stat_w', 'edu_step', 'edu_cap', 'tier_pref', 'type_base', 'routes', 'cycle', 'chance_cuts', 'seasons', 'results_days', 'offer_days', 'postings', 'apply_max', 'salary_noise', 'exam', 'startup', 'long_seek', 'referral_bonus', 'referral_months', 'history_max', 'auto'], properties: {
        tier_pref: { type: 'object', keyRef: 'employer_type', values: { type: 'number', min: 0, max: 2 } },
        type_base: { type: 'object', keyRef: 'employer_type', values: { type: 'number', min: 0, max: 1 } },
        routes: { type: 'object', required: ['open_recruit', 'license', 'instant', 'scout'], values: { type: 'object', required: ['k', 'min', 'max'] } },
        seasons: { type: 'array', items: { type: 'object', required: ['month'], properties: { month: { type: 'integer', min: 1, max: 12 } } } },
        auto: { type: 'object', properties: { instant_skip: { type: 'array', items: { type: 'string', ref: 'job' } } } },
      } },
    } },
  };
}
// 사다리 검사(급여 밴드 오름차순·연차 순서). decline: true 직급은 예외
function ladderErrors_(lad) {
  const e = ladderErrors(lad);
  return e.length ? e.join('; ') : null;
}

// ── 진로: 희망 직업·트랙 안내·추천(14.12-1) ──
function setWish(state, ctx, job) {
  if (job != null && !jobDef(ctx, job)) return { ok: false, reason: `알 수 없는 직업 '${job}'` };
  const J = state.jobs;
  if (J.wish === job) return { ok: true };
  const from = J.wish;
  J.wish = job ?? null;
  J.wish_auto = false;
  ctx.log({ type: 'job_wish', id: job ? 'set' : 'clear', job: job ?? null, from, name: job ? jobDef(ctx, job).name : '' });
  ctx.emit('job_wish_changed', { from, to: J.wish });
  return { ok: true };
}

const trackDefs = (ctx) => ctx.data['defs/education'].tracks ?? [];

/** 추천 상위 몇 개 중 점수 가중 추첨(모두가 같은 1순위로 몰리지 않게) */
function autoPick(ctx, list) {
  if (!list.length) return null;
  const top = list[0].score;
  return ctx.rng.weighted(list.map((r) => ({ id: r.job, weight: Math.exp((r.score - top) * W(ctx).recommend.auto_temp) }))).id;
}

/** 자동 결정 턴의 희망 직업: 전문 트랙(면허·임용 직업)이 있으면 그 직업, 없으면 추천 1순위. 플레이어가 정한 희망은 건드리지 않는다 */
function autoWish(state, ctx) {
  const J = state.jobs;
  if (J.wish && !J.wish_auto) return;
  if ((state.time?.age ?? 0) < W(ctx).auto_wish_age) return;
  const tracks = [ctx.has('education.tracks') ? ctx.select('education.tracks') : []].flat();
  const byTrack = JOBS(ctx).find((j) => !j.deprecated && jobTracks(j).some((t) => tracks.includes(t)));
  const keep = J.wish && reachable(state, ctx, jobDef(ctx, J.wish), heroPerson(state, ctx)) ? J.wish : null;
  const pick = byTrack?.id ?? keep ?? autoPick(ctx, recommend(state, ctx, W(ctx).recommend.auto_top, W(ctx).recommend.auto_skip ?? []));
  if (pick && pick !== J.wish) {
    setWish(state, ctx, pick);
    J.wish_auto = true;
  }
}
/** 직업이 요구하는 트랙 id 목록 */
const jobTracks = (j) => j?.requires?.track ?? [];

/** 직군 가중치(NPC career_tendency 문자열 → defs/work career_fields) */
function familyWeights(ctx, tendency = []) {
  const map = W(ctx).career_fields ?? {};
  const out = {};
  for (const t of tendency) {
    const f = map[t.field];
    if (f) out[f] = Math.max(out[f] ?? 0, t.weight ?? 0);
  }
  return out;
}

function wishTracks(state, ctx, id = HERO) {
  if (id === HERO) return jobTracks(jobDef(ctx, state.jobs?.wish));
  const tend = ctx.has('npc.careerTendency') ? ctx.select('npc.careerTendency', id) : [];
  const fw = familyWeights(ctx, tend);
  const top = Object.entries(fw).filter(([, w]) => w >= W(ctx).career_track_min).map(([f]) => f);
  return [...new Set(JOBS(ctx).filter((j) => !j.deprecated && top.includes(j.family)).flatMap(jobTracks))];
}

function guide(state, ctx, id) {
  const j = jobDef(ctx, id);
  if (!j) return null;
  const person = heroPerson(state, ctx);
  const req = checkRequires(ctx.data, j.requires ?? {}, person);
  const tracks = jobTracks(j).map((t) => trackDefs(ctx).find((x) => x.id === t)).filter(Boolean).map((t) => ({ id: t.id, name: t.name, long: t.long, cut: t.cut ?? null, stage: t.stage, years: t.years, license: t.license?.name ?? null }));
  // 진입 갈래(entries.js): 이름·경로·시험·첫 연봉 — 진로 카드가 길마다 보여 준다
  const entries = entriesOf(j).map((e) => ({ id: e.id, name: e.name ?? null, route: e.route, exam: examOf(j, e), experience: e.experience ?? null, rank: e.rank ? Career.rankLabel(ctx.data, j, e.rank) || null : null }));
  return { job: j.id, name: j.name, icon: j.icon, family: j.family, entry: j.entry, entries, exam: entries.find((e) => e.exam)?.exam ?? null, tracks, fails: req.fails, requires: j.requires ?? {}, salary: Seek_firstSalary(ctx, j) };
}
const Seek_firstSalary = (ctx, j) => {
  return firstSalary(ctx.data, j, employerDef(ctx, j.employers?.[0]) ?? j.employer_types[0]);
};

// 학교를 마쳤거나(성인) 대학·트랙이 정해진 뒤에는 학력·전공·트랙 요건을 못 채우는 직업은 추천하지 않는다
const BLOCKING = ['track', 'license', 'education_min', 'majors'];
function reachable(state, ctx, j, person) {
  const settled = ctx.check({ school_stage: 'adult' }) || person.enrolled;
  if (!settled) return true;
  const fails = checkRequires(ctx.data, j.requires ?? {}, person).fails;
  return !fails.some((f) => BLOCKING.includes(f.key) && !(f.key === 'license' && person.tracks.some((t) => (j.requires.track ?? []).includes(t))));
}

function recommend(state, ctx, n, skip = []) {
  const person = heroPerson(state, ctx);
  const big5 = person.big5 ?? {};
  const R = W(ctx).recommend;
  const [ref, sd] = ctx.data.balance.jobs.entry.stat_ref;
  return JOBS(ctx).filter((j) => !j.deprecated && !(R.skip ?? []).includes(j.id) && !skip.includes(j.id) && reachable(state, ctx, j, person)).map((j) => {
    const core = j.core_stats ?? [];
    const fit = core.length ? core.reduce((s, k) => s + ((person.stats[k] ?? ref) - ref) / sd, 0) / core.length : 0;
    const traits = Object.entries(R.family_traits?.[j.family] ?? {}).reduce((s, [k, c]) => s + c * ((big5[k] ?? 50) - 50) / 50, 0);
    return { job: j.id, name: j.name, icon: j.icon, score: Math.round((fit + traits) * 100) / 100 };
  }).sort((a, b) => b.score - a.score || (a.job < b.job ? -1 : 1)).slice(0, n);
}

export default {
  id: 'jobs',
  order: 185,
  schemas,

  initState(state) {
    state.jobs ??= {};
    const J = state.jobs;
    J.status ??= null;
    J.status_since ??= null;
    J.job ??= null;
    J.past ??= [];
    J.retired ??= false;
    J.acc ??= 0;
    J.wish ??= null;
    J.seek ??= Seek.newSeek();
    J.paid ??= 0;
    J.act ??= Act.newAct();
  },

  on: {
    // 소속·인물 시스템(399·400)이 이번 턴을 다 반영한 뒤에 NPC 직업 기록을 맞춘다(S7-05 — 같은 턴 안의 어긋남 방지)
    turn_ended(state, payload, ctx) {
      syncNpcJobs(state, ctx);
    },
    game_started(state, payload, ctx) {
      refreshStatus(state, ctx);
    },
    date_changed(state, { from, to }, ctx) {
      const J = state.jobs;
      if (J.dense_until && cmpDate(to, J.dense_until) >= 0) {
        J.dense_until = null;
        ctx.dispatch('time.exitDense', { reason: 'job' });
      }
      paySalary(state, ctx, from, to);
      leaveTick(state, ctx, to);
      Act.accumulate(state, ctx, from, to);
      Seek.tick(state, ctx, from, to);
      Seek.autoSeek(state, ctx);
      if (from.year !== to.year) {
        heroYear(state, ctx);
        npcYear(state, ctx);
      }
      J.acc += daysBetween(from, to);
      if (J.acc < B(ctx).check_days) return;
      trackWork(state, ctx, J.acc);
      J.acc = 0;
      refreshStatus(state, ctx);
      if (ctx.turnOptions?.auto) autoWish(state, ctx);
    },
    favor_asked(state, payload, ctx) {
      Seek.onFavor(state, ctx, payload);
    },
    // 입학·졸업·입대처럼 캘린더 일정이 지난 날은 바로
    calendar_event(state, payload, ctx) {
      refreshStatus(state, ctx);
    },
  },

  selectors: {
    /** 지금 일 상태 id | null(학령 전) — 저장된 값이 아니라 지금 계산 */
    status: (state, ctx) => deriveStatus(state, ctx),
    statusDef: (state, ctx, id = deriveStatus(state, ctx)) => W(ctx).statuses.find((s) => s.id === id) ?? null,
    /** 본업 기록 | null */
    job: (state) => state.jobs.job,
    past: (state) => state.jobs.past,
    /** 직장 카드 { name, icon, employer, dept, rank, years, salary(세전 만 원), line, … } | { interim: true }(소속 추첨으로 일하는 중, ②에서 교체) | null */
    card: (state, ctx) => card(state, ctx),
    /** 연차(소수) */
    years: (state) => yearsOf(state, state.jobs.job),
    jobDef: (state, ctx, id) => jobDef(ctx, id),
    jobs: (state, ctx) => JOBS(ctx).filter((j) => !j.deprecated),
    ladder: (state, ctx, id) => LAD(ctx)[id] ?? null,
    employer: (state, ctx, id) => employerDef(ctx, id),
    employerType: (state, ctx, id) => EMP(ctx).types[id] ?? null,
    families: (state, ctx) => W(ctx).families,
    /** 세전 연봉(만 원) { job, employer, rank, years } */
    salary: (state, ctx, arg) => salaryOf(ctx, arg),
    /** 요건 판정용 사람 요약(주인공 또는 NPC id) */
    person: (state, ctx, id = HERO) => (id === HERO ? heroPerson(state, ctx) : npcPerson(state, ctx, id)),
    /** 노동시장 은퇴(정년 퇴직 또는 은퇴 나이, 본업 없음) — 소속(affiliation)이 읽는다(학교 단계를 보지 않아 순환 없음) */
    retired: (state, ctx) => !state.jobs.job && (!!state.jobs.retired || (state.time?.age ?? 0) >= B(ctx).retire_status_age),
    /** NPC 은퇴(저장된 직업의 정년, 없으면 은퇴 나이) — npc 소속 입력이 읽는다 */
    npcRetired: (state, ctx, id, age) => npcRetired(state, ctx, id, age),
    /** 일하는 중(본업 기록, 휴직 아님) — 소속(affiliation)이 읽는다 */
    working: (state) => !!state.jobs.job && !state.jobs.job.leave,
    /** 고용 지표 구분 'regular' | 'short' | 'self' | null(본업 없음) — 시간형 본업은 단기(14.17-8) */
    employmentKind: (state, ctx) => employmentKind(ctx, state.jobs.job),
    /** 희망 직업 id | null */
    wish: (state) => state.jobs.wish,
    /** 희망 직업이 요구하는 전문 트랙(주인공) · NPC는 career_tendency 직군의 트랙 직업 */
    wishTracks: (state, ctx, id = HERO) => wishTracks(state, ctx, id),
    /** 진로 안내: 희망 직업(또는 추천)의 경로·트랙·요건 { job, route, tracks:[{ id, name, cut }], fails, exam } */
    guide: (state, ctx, id) => guide(state, ctx, id ?? state.jobs.wish),
    /** 추천 직업(희망이 없을 때): 능력·성향으로 [{ job, score }] 상위 n개 */
    recommend: (state, ctx, n = 3) => recommend(state, ctx, n),
    /** 취업 활동 자격 { ok, kind } */
    seekStatus: (state, ctx) => Seek.seekStatus(state, ctx),
    /** 지금 공고 카드 */
    postings: (state, ctx) => Seek.postings(state, ctx),
    /** 공채 시즌 { open, key, results, applied, max } | { open: false, next } */
    season: (state, ctx) => (state.time ? Seek.season(state, ctx) : null),
    /** 취업 활동 기록(읽기 전용) */
    seek: (state) => state.jobs.seek,
    offers: (state) => state.jobs.seek.offers,
    /** 진로 활동 누적 { explore, cert, intern(칸-년), certs(자격증 수) } */
    act: (state) => state.jobs.act ?? Act.newAct(),
    prep: (state, ctx) => {
      const p = state.jobs.seek.prep;
      if (!p) return null;
      const j = jobDef(ctx, p.job);
      const e = j ? entryOf(j, p.entry, 'exam') : null;
      return { ...p, level: Seek.prepLevel(ctx, p), exam: examOf(j, e)?.name ?? '', name: j ? entryName(j, e) : '' };
    },
    /** 창업 자본 { ok, need, have, own, family, loan } */
    capital: (state, ctx, job, entry = null) => { const j = jobDef(ctx, job); return Seek.capital(state, ctx, j, entryOf(j, entry, 'startup')); },
    /** NPC 직업(지연 계산) { job, name, icon, rank, employer, workplace } | null */
    npcJob: (state, ctx, id) => npcJobView(state, ctx, id),
    /** 부모 직업 사다리(가구 earner.career) → { name, rank } | null */
    earnerRank: (state, ctx, career) => (career ? Career.rankName(ctx.data, career.ladder, career.rank) : null),
    /** 직장 모임(circles kind team, key select) */
    circleKey: (state) => (state.jobs.job && !state.jobs.job.leave ? `${state.jobs.job.employer ?? state.jobs.job.job}:${state.jobs.job.start.year}` : null),
    circleMembers: (state) => (state.jobs.job ? [...(state.jobs.job.people ?? []), ...(state.jobs.job.boss ? [state.jobs.job.boss] : [])] : []),
    /** 직장 모임의 이름 없는 구성원 수(상사·나머지 동료) — circles kind team others_select */
    circleOthers: (state) => (state.jobs.job && !state.jobs.job.leave ? state.jobs.job.team ?? 0 : 0),
    circleName: (state, ctx) => (state.jobs.job ? employerDef(ctx, state.jobs.job.employer)?.name ?? jobDef(ctx, state.jobs.job.job)?.name ?? null : null),
    /** 떠난 직장에서 만난 사람(동료·상사) id 목록 */
    pastMembers: (state) => pastMembers(state.jobs.past ?? []),
    /** 직접 퇴사 미리보기 { severance(만 원), employer_type } | null — 직장 카드 '그만두기' 확인 시트(S7-15) */
    quitPreview: (state, ctx) => {
      const j = state.jobs.job;
      if (!j) return null;
      const none = payModel(jobDef(ctx, j.job), j) !== 'ladder' || ['self', 'platform', 'team'].includes(j.employer_type);
      return { severance: none ? 0 : Career.severance(ctx.data, payOf(state, ctx, j), yearsOf(state, j)), employer_type: j.employer_type };
    },
    /** 최근 인사평가 [{ year, grade }] */
    evals: (state) => state.jobs.job?.evals ?? [],
    /** 모듈 상태(실적·구독자 등) */
    module: (state, ctx, id) => state.jobs.job?.mod?.[id] ?? null,
    /** 요건 판정 → { ok, fails } */
    meets: (state, ctx, requires, id = HERO) => {
      const person = id === HERO ? heroPerson(state, ctx) : npcPerson(state, ctx, id);
      return person ? checkRequires(ctx.data, requires, person) : { ok: false, fails: [{ key: 'person' }] };
    },
  },

  actions: {
    /** 본업 시작 { job, employer?, rank?, dept?, years?(이전 경력 연수) } — 진입 판정 없이(② 진입 경로가 부른다) */
    employ: (state, payload, ctx) => employ(state, ctx, payload),
    /** 본업 끝 { reason: 'quit'|'fired'|'closure'|'retire' } */
    quit: (state, payload, ctx) => quit(state, ctx, payload),
    /** 공고 기준 낮추기 { on } (세션 7③ — 실업이 길어질 때 선택). 다음 입사 때 풀린다 */
    lowerBar(state, { on = true } = {}, ctx) {
      state.jobs.seek.lower = !!on;
      ctx.log({ type: 'job_lower_bar', on: !!on });
    },
    /** 희망 직업 { job | null } */
    setWish: (state, { job }, ctx) => setWish(state, ctx, job),
    /** 공고 지원 { id } — 공채는 결과 대기, 면허·즉시는 바로 판정, 시험은 준비 시작, 창업은 바로 시작 */
    apply: (state, payload, ctx) => Seek.apply(state, ctx, payload),
    /** 합격한 곳 입사 { id } / 거절 */
    accept: (state, payload, ctx) => Seek.accept(state, ctx, payload),
    decline: (state, payload, ctx) => Seek.decline(state, ctx, payload),
    /** 시험 준비 시작 { job } / 그만두기 */
    prep: (state, payload, ctx) => Seek.startPrep(state, ctx, payload),
    stopPrep: (state, payload, ctx) => Seek.stopPrep(state, ctx),
    /** 휴직 { on, kind } — 육아휴직·병가 연결점(세션 8·9) */
    leave: (state, { on = true, kind = 'personal' } = {}, ctx) => {
      const rec = state.jobs.job;
      if (!rec) return { ok: false, reason: '다니는 직장 없음' };
      rec.leave = on ? { kind, since: { ...state.time.date } } : false;
      ctx.log({ type: 'job_leave', id: on ? 'start' : 'end', kind });
      ctx.emit('job_leave', { on, kind });
      refreshStatus(state, ctx);
      return { ok: true };
    },
    /** 연간 인사 사이클을 지금 한 번(테스트·이벤트) */
    runYear: (state, payload, ctx) => heroYear(state, ctx),
    /** 일자리 소개 부탁 { id } → relations.askFavor(job_referral). 들어주면 다음 공채 합격 가점 */
    askReferral: (state, { id }, ctx) => ctx.dispatch('relations.askFavor', { id, kind: 'job_referral' }),
  },

  effects: {
    job_bridge(state, v, ctx) {
      Seek.bridge(state, ctx, v, true);
    },
    // { "job_eval_bonus": 0.3 } 다음 인사평가 가점(이벤트 결과) · { "job_quit": "burnout" } 퇴사
    job_eval_bonus(state, v) {
      if (state.jobs?.job) state.jobs.job.eval_bonus = (state.jobs.job.eval_bonus ?? 0) + Number(v);
    },
    // { "job_burnout": "leave" | "transfer" | "endure" } 번아웃 선택(14.17-8, balance.health.burnout_choice)
    job_burnout(state, v, ctx) {
      burnoutChoose(state, ctx, v);
    },
    job_quit(state, v, ctx) {
      if (state.jobs?.job) quit(state, ctx, { reason: typeof v === 'string' ? v : 'quit' });
    },
  },

  conditions: {
    job_bridge: (state, arg, ctx) => Seek.bridge(state, ctx, arg),
    // { "job_prep": true } 시험 준비 중 · "job_civil9" 그 직업 시험 준비 중
    // { "job_can_seek": true } 지금 취업 활동을 할 수 있나(구직·졸업 예정·재직 이직 — 진로 '구직 활동' 칸)
    job_can_seek: (state, arg, ctx) => (state.time && state.jobs?.seek ? Seek.seekStatus(state, ctx).ok : false) === arg,
    job_prep(state, arg) {
      const p = state.jobs?.seek?.prep;
      if (typeof arg === 'boolean') return !!p === arg;
      return !!p && inList(arg, p.job);
    },
    // { "job_wish": "job_doctor" } / { "job_wish": { "family": "medical" } } / true(정함)
    job_wish(state, arg, ctx) {
      const w = state.jobs?.wish;
      if (typeof arg === 'boolean') return !!w === arg;
      if (!w) return false;
      if (typeof arg === 'string' || Array.isArray(arg)) return inList(arg, w);
      return arg.family == null || inList(arg.family, jobDef(ctx, w)?.family);
    },
    // { "job_seek": { "months": ">=6", "fails": ">=2" } } 구직 기간(개월)·공채 낙방 시즌 수
    job_seek(state, arg) {
      const S = state.jobs?.seek;
      if (!S) return false;
      return Object.entries(arg).every(([k, spec]) => compare(k === 'months' ? Math.floor(S.months) : S[k] ?? 0, spec));
    },
    // { "work_style": "shift" } / true(근무 중) / false(근무 안 함 — 초점 '일·생활' 칸)
    work_style(state, arg, ctx) {
      const rec = state.jobs?.job;
      const style = rec && !rec.leave ? jobDef(ctx, rec.job)?.work_style ?? null : null;
      if (typeof arg === 'boolean') return !!style === arg;
      return !!style && inList(arg, style);
    },
    job_pay_model(state, arg, ctx) {
      const rec = state.jobs?.job;
      return !!rec && !rec.leave && inList(arg, payModel(jobDef(ctx, rec.job), rec));
    },
    // { "job_family": "finance" }
    job_family: (state, arg, ctx) => !!state.jobs?.job && inList(arg, jobDef(ctx, state.jobs.job.job)?.family),
    // { "rank": "manager" } / { "rank": { "min": "manager" } }(사다리 순서로 그 직급 이상)
    rank(state, arg, ctx) {
      const rec = state.jobs?.job;
      if (!rec?.rank || payModel(jobDef(ctx, rec.job), rec) === 'hourly') return false;
      if (typeof arg === 'string' || Array.isArray(arg)) return inList(arg, rec.rank);
      const ranks = LAD(ctx)[jobDef(ctx, rec.job).ladder].ranks.map((r) => r.id);
      return arg.min == null || (ranks.indexOf(rec.rank) >= ranks.indexOf(arg.min) && ranks.includes(arg.min));
    },
    // { "employer_type": "large" }
    employer_type: (state, arg) => !!state.jobs?.job && inList(arg, state.jobs.job.employer_type),
    // { "evaluation": "S" } / ["S", "A"] — 최근 인사평가
    evaluation: (state, arg) => !!state.jobs?.job?.evals?.length && inList(arg, state.jobs.job.evals.at(-1).grade),
    // { "job_module": "rotation" } — 지금 직업에 켜진 모듈(또는 모듈 이벤트 태그)
    job_module: (state, arg, ctx) => !!state.jobs?.job && [].concat(arg).some((t) => moduleTags(jobDef(ctx, state.jobs.job.job)).includes(t)),
    // { "work_status": "student" } / ["job_seeking", "unemployed"] — 주인공(NPC 스코프에선 거짓)
    work_status: (state, arg, ctx) => !scopeOf(ctx) && inList(arg, deriveStatus(state, ctx)),
    // { "job": "job_banker" } / { "job": { "family": "finance" } } / { "job": { "tag": "bank" } } / { "job": true }(본업 있음)
    job(state, arg, ctx) {
      const rec = state.jobs.job;
      if (typeof arg === 'boolean') return !!rec === arg;
      if (!rec) return false;
      const j = jobDef(ctx, rec.job);
      if (typeof arg === 'string' || Array.isArray(arg)) return inList(arg, rec.job);
      return (arg.family == null || inList(arg.family, j.family)) && (arg.tag == null || [].concat(arg.tag).some((t) => j.event_tags.includes(t)));
    },
  },
};
