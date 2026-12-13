import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { createGame } from '../../src/engine/game.js';
import { buildDataBundle } from '../../src/engine/core/data.js';
import { daysBetween } from '../../src/engine/core/dates.js';
import { createRng, initRngState } from '../../src/engine/core/rng.js';
import { parseSave, serialize } from '../../src/engine/save/save.js';
import { affiliationLabel, eventCard, eventOutcome, jobScene } from '../../src/narration/present.js';
import { chooseActions, createPreset, resolveChoices } from './bots.mjs';

const dataDir = fileURLToPath(new URL('../../data/', import.meta.url));
export const data = buildDataBundle(Object.fromEntries(readdirSync(dataDir, { recursive: true })
  .filter((p) => p.endsWith('.json') && !p.split('/').some((x) => x.startsWith('.')))
  .sort().map((p) => ['../../data/' + p, JSON.parse(readFileSync(dataDir + p, 'utf8'))])));
const jobs = new Map(data.jobs.jobs.map((j) => [j.id, j]));
const modelOf = (rec) => rec?.pay_model ?? jobs.get(rec?.job)?.pay_model ?? 'ladder';
const ranksFor = (id) => data['defs/ladders'].ladders[jobs.get(id)?.ladder]?.ranks ?? [];
const ageBand = (age) => ['18-24', '25-29', '30-39', '40-49', '50-59', '60-69', '70+'].find((_, i) =>
  age >= [18, 25, 30, 40, 50, 60, 70][i] && age < [25, 30, 40, 50, 60, 70, Infinity][i]);
const careerEvent = (e) => /^(job_|part_time_|edu_license|edu_track|military_|home_|housing_|work_status)/.test(e.type);

function jobKey(rec) {
  if (!rec) return '';
  const { job, employer, start } = rec;
  return [job, employer, start.year, start.month, start.day].join('/');
}

function invalidNumber(value, path = '') {
  if (typeof value === 'number' && !Number.isFinite(value)) return path;
  if (value && typeof value === 'object') {
    for (const key of Object.keys(value)) {
      const result = invalidNumber(value[key], path + '/' + key);
      if (result) return result;
    }
  }
  return null;
}

function firstDifference(before, after, path = []) {
  if (Object.is(before, after)) return null;
  if (before && after && typeof before === 'object' && typeof after === 'object') {
    for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) {
      const diff = firstDifference(before[key], after[key], [...path, key]);
      if (diff) return diff;
    }
    return null;
  }
  return { path: path.join('.'), before: before ?? null, after: after ?? null };
}

function hash(value) {
  return createHash('sha256').update(JSON.stringify(value) ?? 'undefined').digest('hex');
}

export function simulate({ bot, seed, ageLimit = 85, maxTurns = 15000, saveTurn = 0, compare = false, targetJob = null, fit = false, probe = null, onChoice = null }, emitTrace, emitIssue) {
  const started = performance.now();
  const rngState = initRngState(`bot:${seed}`);
  let rng = createRng(rngState);
  const preset = createPreset(data, bot, seed, createRng(initRngState(`setup:${seed}`)), { fitJob: fit ? targetJob : null });
  let game;
  const result = {
    bot, seed, targetJob, fit, preset, status: 'running', lifespan: null, issues: {}, counts: {}, eventCounts: {}, jobEvents: {},
    income: {}, jobs: [], banks: {}, tenureDays: 0, unemployedDays: 0, seekDays: 0, changes: 0, directMoves: 0,
    ageBands: {}, evals: {}, starts: [], exits: [], education: {}, density: {}, colleagues: [],
    plannedPlayerSlots: 0, focusCounts: {}, traceHash: null, saved: null,
  };
  let logs = [];
  let income = [];
  let lastRec;
  let lastStatus;
  let lastAff;
  let turnDays = 0;
  let firstByPeriod = null;
  let oldCoworker;
  let peakPay = 0;
  let maxRss = process.memoryUsage.rss();
  let cashMin = Infinity;
  const digest = createHash('sha256');
  const turnHashes = compare ? [] : null;
  const genderById = new Map();

  const location = () => ({ age: game?.state?.time?.age ?? 0, turn: game?.state?.turn ?? 0, date: game?.state?.time?.date ?? null });
  function issue(key, detail) {
    if (!result.issues[key]) {
      result.issues[key] = { count: 0, first: { ...location(), detail } };
      emitIssue?.({ bot, seed, key, ...result.issues[key].first });
    }
    result.issues[key].count++;
  }

  function connect() {
    game = createGame({ data });
    if (game.dataErrors.length) throw new Error(game.dataErrors.join('\n'));
    game.on('log_added', (entry) => {
      logs.push(entry);
      result.counts[entry.type] = (result.counts[entry.type] ?? 0) + 1;
      if (entry.type === 'event') {
        result.eventCounts[entry.id] = (result.eventCounts[entry.id] ?? 0) + 1;
        if (emitTrace) entry = { ...entry, rendered: eventOutcome(game, entry) };
        const w = game.state.jobs.job;
        if (/^(evt_adult_new_colleague|evt_adult_crunch)$/.test(entry.id) && !w) issue('work_story_without_job', { event: entry.id, job: null, standing: game.select('affiliation.of') });
        if (entry.id === 'evt_stage_last_workday' && !w) issue('retirement_story_without_job', { event: entry.id, status: game.select('jobs.status') });
      }
      if (careerEvent(entry)) {
        const w = game.state.jobs.job;
        if (emitTrace && entry.type.startsWith('job_')) entry = { ...entry, rendered: jobScene(game, entry) };
        if (entry !== logs.at(-1)) logs[logs.length - 1] = entry;
        if (['job_started', 'job_ended', 'job_promoted', 'job_transfer', 'job_result', 'job_accepted', 'job_offer'].includes(entry.type)) {
          result.jobEvents[entry.type] ??= { count: 0, first: { ...location(), entry } };
          result.jobEvents[entry.type].count++;
        }
        if (w?.job === 'job_banker' && ['job_started', 'job_promoted'].includes(entry.type)) {
          result.banks[w.rank] ??= { ...location(), ageExact: game.select('time.ageExact'), pay: w.pay };
        }
        if (entry.type === 'job_started' && w) {
          const aff = game.select('affiliation.of');
          const req = game.select('jobs.meets', jobs.get(w.job).requires ?? {});
          result.starts.push({ ...location(), job: w.job, employer: w.employer, rank: w.rank, pay: w.pay, route: w.route, aff: aff.type, fails: req.fails });
          if (req.fails.length) issue('hire_requirement', { job: w.job, route: w.route, fails: req.fails });
          if (game.state.time.age < 18 && jobs.get(w.job).employment === 'regular') issue('minor_regular', { job: w.job });
          if (['high', 'university', 'military', 'retake'].includes(aff.type)) issue('main_job_conflicting_affiliation', { job: w.job, affiliation: aff.type, route: w.route });
        }
        if (entry.type === 'job_ended') {
          result.exits.push({ ...location(), job: entry.id, reason: entry.reason });
        }
        if (entry.type === 'job_eval') result.evals[entry.grade] = (result.evals[entry.grade] ?? 0) + 1;
      } else if (emitTrace && entry.type === 'event') logs[logs.length - 1] = entry;
    });
    game.on('income_earned', (p) => {
      income.push(p);
      const key = p.source ?? 'unknown';
      const row = (result.income[key] ??= {});
      row[p.kind] = (row[p.kind] ?? 0) + p.amount;
      if (p.kind === 'salary') {
        row.gross = (row.gross ?? 0) + p.gross;
        if (p.receipts != null) row.receipts = (row.receipts ?? 0) + p.receipts;
        if (p.costs != null) row.costs = (row.costs ?? 0) + p.costs;
        if (!game.state.jobs.job) issue('salary_without_job', p);
      }
      if (p.kind === 'unemployment' && game.state.jobs.job) issue('benefit_while_employed', p);
      if (!Number.isFinite(p.amount) || p.amount < 0 || (p.kind === 'salary' && !Number.isFinite(p.gross))) issue('invalid_income', p);
    });
    game.on('focus_committed', ({ slots }) => {
      for (const s of slots) {
        if (s?.by !== 'player') continue;
        const key = s.kind === 'person' ? 'person' : s.id;
        result.focusCounts[key] = (result.focusCounts[key] ?? 0) + 1;
        result.plannedPlayerSlots++;
      }
    });
    game.on('date_changed', ({ from, to, unit }) => {
      turnDays += daysBetween(from, to);
      firstByPeriod = { unit, date: to };
    });
  }

  function observe() {
    const { state } = game;
    const { age } = state.time;
    const rec = state.jobs.job;
    const status = game.select('jobs.status');
    const aff = game.select('affiliation.of');
    const standing = game.select('education.standing');
    const partners = [];
    let relations = 0;
    let sameSex = null;
    for (const [id, rel] of Object.entries(state.relations.people)) {
      if (rel.recall !== 'forgotten') relations++;
      if (rel.flags?.some((flag) => ['dating', 'engaged', 'married'].includes(flag))) partners.push([id, rel.romance_stage, rel.flags]);
      if (!sameSex && (rel.attraction || rel.their?.attraction || rel.romance > 0 || rel.their?.romance > 0 || partners.at(-1)?.[0] === id)) {
        if (!genderById.has(id)) genderById.set(id, game.select('npc.person', id)?.gender);
        const gender = genderById.get(id);
        if (gender === state.profile.sex) sameSex = id;
      }
    }
    if (sameSex) issue('same_sex_romance', { id: sameSex });
    if (partners.some(([, , flags]) => flags.includes('married'))) result.married ??= location();
    if (partners.length) result.dated ??= location();

    const date = state.time.date;
    const ageExact = game.select('time.ageExact');
    const prevAge = result.finalAge ?? ageExact;
    const band = ageBand(Math.floor(prevAge));
    if (band && turnDays) {
      const counts = (result.ageBands[band] ??= { all: 0, job: 0, shortMain: 0, partTimeOnly: 0, seeking: 0 });
      counts.all += turnDays;
      counts.job += lastRec && modelOf(lastRec) !== 'hourly' ? turnDays : 0;
      counts.shortMain += lastRec && modelOf(lastRec) === 'hourly' ? turnDays : 0;
      counts.partTimeOnly += !lastRec && lastAff?.partTime ? turnDays : 0;
      counts.seeking += ['job_seeking', 'unemployed'].includes(lastStatus) ? turnDays : 0;
    }
    if (lastRec) result.tenureDays += turnDays;
    if (lastStatus === 'unemployed') result.unemployedDays += turnDays;
    if (lastStatus === 'job_seeking') result.seekDays += turnDays;
    result.finalAgeYears = age;
    result.finalAge = ageExact;
    result.finalTurn = state.turn;
    if (state.turn > 0 && turnDays <= 0) issue('no_date_progress', { unit: firstByPeriod?.unit, date });
    if (standing?.type === 'military' && rec) issue('military_with_main_job', { job: rec.job, affiliation: aff.type });

    if (rec) {
      const def = jobs.get(rec.job);
      const ladder = data['defs/ladders'].ladders[def?.ladder];
      const model = modelOf(rec);
      const rank = ranksFor(rec.job).findIndex((r) => r.id === rec.rank);
      const pay = model === 'hourly' ? game.select('jobs.card')?.salary : rec.pay; // 시간형: 연 실질 소득(비용 뺀, jobs.card.salary)
      if (model === 'hourly' ? rec.rank != null : !ladder || rank < 0) issue('invalid_job_rank', { job: rec.job, rank: rec.rank });
      if (!Number.isFinite(pay) || (model !== 'venture' && pay < 0)) issue('invalid_pay', { job: rec.job, pay });
      const limit = def?.retire_age ?? ladder?.retire_age;
      if (limit != null && age >= limit && !rec.leave) {
        issue('working_after_retire_age', { job: rec.job, limit, rank: rec.rank, start: rec.start });
        if (age > limit) issue('working_one_year_past_retire_age', { job: rec.job, limit, start: rec.start });
      }
      peakPay = Math.max(peakPay, pay);
      if (aff.type !== 'work' && !rec.leave) issue('main_job_conflicting_affiliation', { job: rec.job, affiliation: aff.type });
      if (rec.job === 'job_banker') result.banks[rec.rank] ??= { age, ageExact, turn: state.turn, date, pay: rec.pay };
      if (lastRec && jobKey(lastRec) === jobKey(rec) && lastRec.rank !== rec.rank) {
        const oldRank = ranksFor(rec.job).findIndex((r) => r.id === lastRec.rank);
        if (rank - oldRank !== 1) issue('rank_jump', { job: rec.job, from: lastRec.rank, to: rec.rank });
        if (rank > oldRank && rec.pay < lastRec.pay) issue('promotion_pay_cut', { job: rec.job, from: lastRec.rank, to: rec.rank, oldPay: lastRec.pay, newPay: rec.pay });
      }
      if (state.jobs.past.length && lastRec && jobKey(lastRec) !== jobKey(rec)) {
        result.directMoves++;
        if (rec.job === lastRec.job && rank < ranksFor(rec.job).findIndex((r) => r.id === lastRec.rank))
          issue('same_job_rank_reset', { job: rec.job, route: rec.route, from: lastRec.rank, to: rec.rank });
      }
      result.finalJob = { id: rec.job, rank: rec.rank, pay, employer: rec.employer, model };
    }
    const members = game.select('jobs.circleMembers');
    if (state.turn === 0 || age <= 20 || age === 30 || (age % 5 === 0 && !result.ageSamples?.[age])) {
      if (state.turn === 0 || !result.ageSamples?.[age]) {
        const rendered = affiliationLabel(game);
        if (/undefined|NaN/.test(rendered) || typeof aff.type !== 'string') issue('invalid_affiliation', { aff, rendered });
        (result.ageSamples ??= {})[age] = { ...location(), job: rec?.job ?? null, status, relations, displayed: Object.keys(game.select('relations.board').labels).length, members: members.length, cash: game.select('economy.person').cash };
      }
    }
    if (rec && jobKey(lastRec) !== jobKey(rec)) {
      const rendered = affiliationLabel(game);
      if (!rendered || /undefined|NaN/.test(rendered)) issue('invalid_affiliation', { aff, rendered, job: rec.job });
      result.colleagues.push({ ...location(), job: rec.job, employer: rec.employer, people: members, displayed: Object.keys(game.select('relations.board').labels).length });
    }
    if (lastRec && jobKey(lastRec) !== jobKey(rec)) {
      const person = lastRec.people?.[0] ?? lastRec.boss;
      const test = person && game.select('relations.get', person);
      if (test) oldCoworker = { id: person, day: date, age, turn: state.turn, intimacy: test.intimacy, employer: lastRec.employer };
    }
    if (oldCoworker && daysBetween(oldCoworker.day, date) >= 365) {
      const rel = game.select('relations.get', oldCoworker.id);
      const npcJob = game.select('jobs.npcJob', oldCoworker.id);
      const npcAff = game.select('affiliation.of', oldCoworker.id);
      (result.formerCoworkers ??= []).push({ ...oldCoworker, at: location(), after: rel?.intimacy, recall: rel?.recall, noContact: rel?.no_contact, npcJob, npcAff });
      oldCoworker = null;
    }
    if (state.turn % 19 === 0) {
      for (const [id, npc] of Object.entries(state.jobs.npc ?? {})) {
        const view = game.select('jobs.npcJob', id);
        const affiliation = game.select('affiliation.of', id);
        const person = game.select('npc.person', id);
        const def = jobs.get(npc.job);
        const npcLadder = data['defs/ladders'].ladders[def?.ladder];
        if (!view?.name || (modelOf(npc) !== 'hourly' && !view.rank)) issue('invalid_npc_job_rank', { id, npc, view });
        if (affiliation.type !== 'work') issue('npc_job_affiliation_conflict', { id, age: person?.age, npcJob: npc.job, rank: npc.rank, affiliation });
        if (person?.age > (npcLadder?.retire_age ?? Infinity)) issue('npc_employed_past_retire_age', { id, age: person.age, job: npc.job, rank: npc.rank, limit: npcLadder.retire_age });
      }
    }
    const money = game.select('economy.person');
    cashMin = Math.min(cashMin, money.cash);
    const audit = result.audit ??= { debt: [], pay: [], changes: [], events: [] };
    const d = state.money.debt;
    if (money.cash < -0.1) {
      const point = { age, turn: state.turn, cash: money.cash, months: d?.months, rating: d?.rating, offered: d?.offered };
      let run = audit.debt.at(-1);
      if (!run || run.end.turn + 1 !== state.turn) {
        run = { start: point, days: 0, min: point };
        audit.debt.push(run);
      } else run.days += turnDays;
      run.end = point;
      if (point.cash < run.min.cash) run.min = point;
    }
    if (rec && (!lastRec || rec.job !== lastRec.job || rec.employer !== lastRec.employer || rec.rank !== lastRec.rank || age !== Math.floor(prevAge)))
      audit.pay.push([age,state.turn,rec.job,rec.employer,rec.rank,modelOf(rec),modelOf(rec)==='hourly'?game.select('jobs.card').salary:rec.pay]);
    if (jobKey(lastRec) !== jobKey(rec)) audit.changes.push([age,state.turn,rec?.job,modelOf(rec),lastRec?.job,lastRec?.reason]);
    for (const l of logs) if (/overdue|rehab|credit|bridge|debt|accident|burnout/.test([l.type,l.id,l.event,l.choice?.id].join(' '))) audit.events.push([age,state.turn,l.type,l.id,l.event,l.choice?.id]);
    if (money.cash < -0.1) issue('negative_cash', { cash: money.cash, loans: { ...state.money.loans }, tenure: state.housing.home?.tenure ?? 'parents', status });
    if (state.housing.home?.tenure && state.money.year.rent > 0) result.paidRent ??= location();
    if (!state.housing.home && lastAff?.home) issue('lost_home', { from: lastAff.home, cash: money.cash });
    const bad = invalidNumber({ time: state.time, stats: state.stats, stats_status: state.status, cash: money.cash, loans: state.money.loans, housing: state.housing.home, pay: rec?.pay });
    if (bad) issue('non_finite', bad);

    const majorJobLog = logs.filter((entry) => ['job_started', 'job_promoted', 'job_ended', 'job_transfer'].includes(entry.type));
    for (const name of new Set(majorJobLog.map((entry) => entry.type))) {
      const d = (result.density[name] ??= { n: 0, days: 0, daily: 0, nextN: 0, nextDays: 0, nextDaily: 0 });
      d.n++;
      d.days += turnDays;
      d.daily += + (turnDays === 1);
    }
    for (const name of result.previousJobLog ?? []) {
      const d = result.density[name];
      d.nextN++;
      d.nextDays += turnDays;
      d.nextDaily += + (turnDays === 1);
    }
    result.previousJobLog = [...new Set(majorJobLog.map((entry) => entry.type))];
    if (age >= 20 && turnDays) {
      const d = (result.density.adult ??= { n: 0, days: 0, daily: 0 });
      d.n++;
      d.days += turnDays;
      d.daily += + (turnDays === 1);
    }

    if (emitTrace) {
      const snapshot = {
        ...location(), ageExact, turnDays, unit: firstByPeriod?.unit ?? null, dense: [...state.time.dense], status,
        job: rec, jobLabel: affiliationLabel(game), affiliation: aff, standing: standing ?? null,
        stats: state.stats, wellbeing: state.status, money: game.select('money.summary'), housing: game.select('housing.summary'),
        partTime: game.select('partTime.list'), relations, workplace: members, partners,
        focus: state.focus.current?.slots ?? [], income, logs,
      };
      emitTrace(snapshot);
    }
    if (compare) {
      const turnHash = hash([location(), state.rng, rngState, state.stats, state.status, rec, aff, money.cash,
        state.money, state.housing, partners, state.events.pending, logs, income]);
      turnHashes.push({ ...location(), hash: turnHash });
      digest.update(turnHash);
    }
    lastRec = rec && { ...rec };
    lastStatus = status;
    lastAff = { partTime: state.part_time.jobs.length, home: state.housing.home?.tenure };
    if (state.turn % 128 === 0) maxRss = Math.max(maxRss, process.memoryUsage.rss());
  }

  try {
    connect();
    game.newGame({ seed, preset });
    result.origin = {
      name: game.state.profile.name, sex: game.state.profile.sex, city: game.select('family.city').id,
      wealth: game.state.family.wealth, decile: game.state.family.income_decile,
      familyType: game.state.family.type, talents: Object.fromEntries(Object.entries(game.state.stats).map(([id, x]) => [id, x.talent])),
    };
    observe();
    while (game.state.time.age < ageLimit) {
      if (game.state.turn >= maxTurns) throw new Error(`Turn cap ${maxTurns}`);
      logs = [];
      income = [];
      turnDays = 0;
      firstByPeriod = null;
      if (probe) probe(game);
      chooseActions(game, bot, rng, targetJob);
      const traceChoice = (emitTrace || onChoice) && ((uid, choice) => {
        onChoice?.(game,uid,choice);
        if (!emitTrace) return;
        logs.push({ type: 'choice_displayed', turn: game.state.turn, choice, card: eventCard(game, uid) });
      });
      resolveChoices(game, bot, rng, traceChoice, targetJob);
      game.nextTurn();
      if (game.state.turn === saveTurn) {
        const before = serialize(game.state);
        const savedAt = { ...location(), pending: game.select('events.pending').length, offers: game.state.jobs.seek.offers.length };
        const saved = parseSave(before);
        if (!saved.ok) throw new Error(`Save parse failed: ${saved.reason}`);
        connect();
        game.load(saved.state);
        rng = createRng(rngState);
        const after = JSON.parse(serialize(game.state)).state;
        const original = JSON.parse(before).state;
        const difference = firstDifference(original, after);
        const changed = Object.keys(after).filter((key) => hash(after[key]) !== hash(original[key]));
        result.saved = { ...savedAt, exactImmediately: changed.length === 0, changed, difference,
          changedPaths: changed.flatMap((key) => Object.keys(after[key] ?? {}).filter((part) =>
            hash(after[key]?.[part] ?? null) !== hash(original[key]?.[part] ?? null)).slice(0, 8).map((part) => key + '.' + part)) };
      }
      resolveChoices(game, bot, rng, traceChoice, targetJob);
      observe();
    }
    result.status = 'age_limit';
  } catch (error) {
    result.status = error.message.startsWith('Turn cap') ? 'turn_cap' : 'exception';
    result.error = { ...location(), stack: error.stack };
    issue(result.status, result.error);
  }
  if (game?.state?.jobs) {
    const { jobs: J, education, housing, money } = game.state;
    result.jobs = [...J.past, ...(J.job ? [J.job] : [])].map(({ job, employer, employer_type, rank, start, end, reason, route, pay, capital }) => ({
      job, employer, employer_type, rank, start, end, reason, route, pay, ...(capital ? { capital } : {}),
    }));
    const last = result.jobs.at(-1);
    if (last) result.finalJob = { id: last.job, rank: last.rank, pay: last.pay, employer: last.employer };
    result.changes = Math.max(0, result.jobs.length - 1);
    result.education = education?.hero ?? {};
    result.independence = housing?.independent_age ?? null;
    result.firstOwn = housing?.first_own_age ?? null;
    result.peakPay = peakPay;
    result.cashMin = Number.isFinite(cashMin) ? cashMin : null;
    result.finalMoney = money && game.select('money.summary');
    result.creditAge = money?.first.credit_age ?? null;
    result.traceHash = compare ? digest.digest('hex') : null;
    result.stateHash = hash(game.state);
  }
  delete result.previousJobLog;
  if (compare) Object.defineProperty(result, 'turnHashes', { value: turnHashes });
  result.ms = performance.now() - started;
  result.rssMiB = Math.max(maxRss, process.memoryUsage.rss()) / 1024 ** 2;
  return result;
}
