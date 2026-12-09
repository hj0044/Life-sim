// 직업 시스템(DESIGN 14, 세션 7①): 일 상태(work_status)·본업 기록·직업 데이터(jobs·ladders·employers·work) 검증.
// - 일 상태: student job_seeking employed military unemployed leave retired(defs/work statuses). 교육·소속에서 파생하고,
//   바뀌면 버스 work_status_changed { from, to } + 로그 work_status.
// - 본업 기록 state.jobs.job = { job, employer, dept, rank, start(날짜), years_before, leave } — 진입·승진·평가·이직은 세션 7②.
//   ①에서는 action employ / quit만(화면·테스트·이벤트 연결점).
// - 성인 주인공의 '일하는 중'은 아직 소속 추첨(affiliation 'work')이다(직업 진입은 ②). 그동안 본업이 없어도 재직으로 본다(card.interim).
// - 직업 특색(flavor)·모듈(modules)은 데이터 선언만(동작은 ②). 요건 판정은 jobs/requires.js(주인공·NPC 공통).
import { checkRequires, educationLevels, REQUIRE_KEYS } from '../jobs/requires.js';
import { cmpDate, daysBetween } from '../core/dates.js';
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
const employerDef = (ctx, id) => find(EMP(ctx).list, id);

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
  const military = mil === 'exempt' ? 'exempt' : !mil || !date ? 'none' : cmpDate(date, mil.start) >= 0 && cmpDate(date, mil.end) < 0 ? 'serving' : cmpDate(date, mil.end) >= 0 ? 'done' : 'none';
  return {
    age: state.time?.age ?? 0,
    level: entered ? rec.tier : adult ? 'high' : 'none',
    major: rec?.major ?? null,
    stats,
    enrolled: !!entered,
    military,
  };
}

function npcPerson(state, ctx, id) {
  const p = ctx.select('npc.person', id);
  if (!p) return null;
  const rec = ctx.has('education.record') ? ctx.select('education.record', id) : null;
  const type = p.affiliation?.type;
  const enrolled = type === 'university' || (rec?.decision === 'enroll' && p.age >= 23);
  return {
    age: p.age,
    level: enrolled && rec?.tier ? rec.tier : p.age >= 19 ? 'high' : 'none',
    major: rec?.major ?? null,
    stats: p.stats ?? {},
    enrolled,
    military: type === 'military' ? 'serving' : 'none',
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
  const aff = ctx.has('affiliation.of') ? ctx.select('affiliation.of')?.type : null;
  if (aff === 'retired') return 'retired';
  if (aff === 'work') return 'employed';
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
  const lad = j && LAD(ctx)[j.ladder];
  const r = lad && (lad.ranks.find((x) => x.id === rank) ?? lad.ranks[0]);
  if (!r) return 0;
  const e = employerDef(ctx, employer);
  const mult = EMP(ctx).types[e?.type ?? j.employer_types[0]]?.pay_mult ?? 1;
  const t = clamp(years / B(ctx).band_years, 0, 1);
  return round10((r.pay_band[0] + (r.pay_band[1] - r.pay_band[0]) * t) * mult);
}

function yearsOf(state, rec) {
  if (!rec || !state.time?.date) return 0;
  return Math.max(0, (rec.years_before ?? 0) + daysBetween(rec.start, state.time.date) / 365.2425);
}

function employ(state, ctx, { job, employer, rank, dept, years = 0 }) {
  const j = jobDef(ctx, job);
  if (!j || j.deprecated) return { ok: false, reason: `알 수 없는 직업 '${job}'` };
  const emp = employer ?? j.employers?.[0] ?? null;
  const e = emp ? employerDef(ctx, emp) : null;
  if (emp && !e) return { ok: false, reason: `알 수 없는 고용처 '${emp}'` };
  const lad = LAD(ctx)[j.ladder];
  const r = rank ? lad.ranks.find((x) => x.id === rank) : lad.ranks.filter((x) => x.min_years <= years).at(-1) ?? lad.ranks[0];
  if (!r) return { ok: false, reason: `사다리 '${j.ladder}'에 없는 직급 '${rank}'` };
  const J = state.jobs;
  if (J.job) J.past.push({ ...J.job, end: { ...state.time.date }, reason: 'move' });
  J.job = { job, employer: emp, dept: dept ?? e?.depts?.[0] ?? null, rank: r.id, start: { ...state.time.date }, years_before: years, leave: false };
  J.retired = false;
  ctx.log({ type: 'job_started', id: job, name: j.name, employer: e?.name ?? '', rank: r.name });
  ctx.emit('job_started', { job, employer: emp, rank: r.id });
  refreshStatus(state, ctx);
  return { ok: true };
}

function quit(state, ctx, { reason = 'quit' } = {}) {
  const J = state.jobs;
  if (!J.job) return { ok: false, reason: '다니는 직장 없음' };
  const old = J.job;
  J.past.push({ ...old, end: { ...state.time.date }, reason });
  J.job = null;
  if (reason === 'retire') J.retired = true;
  ctx.log({ type: 'job_ended', id: old.job, name: jobDef(ctx, old.job)?.name ?? '', reason });
  ctx.emit('job_ended', { job: old.job, reason });
  refreshStatus(state, ctx);
  return { ok: true };
}

// ── 화면용 직장 카드 ──
function card(state, ctx) {
  const J = state.jobs;
  const rec = J.job;
  if (!rec) return J.status === 'employed' ? { interim: true } : null;
  const j = jobDef(ctx, rec.job);
  const lad = LAD(ctx)[j.ladder];
  const r = lad.ranks.find((x) => x.id === rec.rank);
  const e = employerDef(ctx, rec.employer);
  const years = yearsOf(state, rec);
  const d = state.time.date;
  const daily = j.flavor.daily;
  return {
    job: j.id, name: j.name, icon: j.icon ?? W(ctx).families.find((f) => f.id === j.family)?.icon ?? '💼',
    family: W(ctx).families.find((f) => f.id === j.family)?.name ?? '',
    employer: e?.name ?? '', employer_type: EMP(ctx).types[e?.type]?.name ?? '', dept: rec.dept,
    rank: r?.name ?? '', years: Math.floor(years), salary: salaryOf(ctx, { job: j.id, employer: rec.employer, rank: rec.rank, years }),
    work_style: W(ctx).work_styles.find((w) => w.id === j.work_style)?.name ?? '',
    intro: j.flavor.intro, line: daily[(d.year * 12 + d.month) % daily.length],
    leave: !!rec.leave,
  };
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

function schemas(data) {
  const work = data['defs/work'];
  const mods = new Map((work?.modules ?? []).map((m) => [m.id, m]));
  const levels = data['defs/education'] ? educationLevels(data) : [];
  const majors = (data['defs/education']?.majors ?? []).map((m) => m.id);
  const flavorTags = (kind) => new Set((work?.tags?.[kind] ?? []).map((t) => t.id));
  const tagList = (kind) => ({ type: 'array', items: { type: 'string' }, custom: (v) => { const s = flavorTags(kind); const bad = v.filter((x) => !s.has(x)); return bad.length ? `defs/work tags.${kind}에 없는 태그 ${bad.join(', ')}` : null; } });
  return {
    'defs/work': {
      type: 'object', required: ['statuses', 'families', 'modules', 'work_styles', 'entry_routes', 'tags'],
      properties: {
        statuses: { type: 'array', items: { type: 'object', required: ['id', 'name'], properties: { id: { type: 'string', id: 'work_status' }, name: { type: 'string' } } },
          custom: (v) => { const need = ['student', 'job_seeking', 'employed', 'military', 'unemployed', 'leave', 'retired']; const miss = need.filter((id) => !v.some((s) => s.id === id)); return miss.length ? `일 상태 빠짐: ${miss.join(', ')}` : null; } },
        families: { type: 'array', items: { type: 'object', required: ['id', 'name'], properties: { id: { type: 'string', id: 'job_family' }, name: { type: 'string' }, icon: { type: 'string' } } } },
        modules: { type: 'array', items: { type: 'object', required: ['id', 'name', 'params'], properties: { id: { type: 'string', id: 'job_module' }, name: { type: 'string' }, params: { type: 'object', values: { type: 'object', required: ['type'], properties: { type: { type: 'string', enum: ['string', 'strings', 'range', 'integer', 'number'] } } } } } } },
        work_styles: { type: 'array', items: { type: 'object', required: ['id', 'name', 'slots'], properties: { id: { type: 'string', id: 'work_style' }, slots: { type: 'integer', min: 0, max: 6 } } } },
        entry_routes: { type: 'array', items: { type: 'object', required: ['id', 'name'], properties: { id: { type: 'string', id: 'entry_route' } } } },
        tags: { type: 'object', required: ['stress', 'merits', 'exp', 'event'], values: { type: 'array', items: { type: 'object', required: ['id'], properties: { id: { type: 'string' } } } } },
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
            family: { type: 'string', ref: 'job_family' },
            ladder: { type: 'string', ref: 'ladder' },
            employer_types: { type: 'array', items: { type: 'string', ref: 'employer_type' }, custom: (v) => (v.length ? null : '하나 이상') },
            employers: { type: 'array', items: { type: 'string', ref: 'employer' } },
            entry: { type: 'array', items: { type: 'string', ref: 'entry_route' }, custom: (v) => (v.length ? null : '진입 경로 하나 이상') },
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
              },
            },
            core_stats: { type: 'array', items: { type: 'string', ref: 'stat' } },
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
          const used = new Set(v.map((j) => j.family));
          const miss = (work?.families ?? []).map((f) => f.id).filter((f) => !used.has(f));
          return miss.length > 8 ? `직업이 없는 직군이 너무 많음: ${miss.join(', ')}` : null;
        } },
      },
    },
    'balance.jobs': { type: 'object', required: ['check_days', 'band_years', 'retire_status_age'] },
  };
}
// 사다리 검사(급여 밴드 오름차순·연차 순서). decline: true 직급은 예외
function ladderErrors_(lad) {
  const e = ladderErrors(lad);
  return e.length ? e.join('; ') : null;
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
  },

  on: {
    game_started(state, payload, ctx) {
      refreshStatus(state, ctx);
    },
    date_changed(state, { from, to }, ctx) {
      const J = state.jobs;
      J.acc += daysBetween(from, to);
      if (J.acc < B(ctx).check_days) return;
      J.acc = 0;
      refreshStatus(state, ctx);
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
  },

  conditions: {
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
