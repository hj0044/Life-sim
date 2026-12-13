// 세션 7 검수 반영(docs/qa/review-7.md) — Codex 리포트 docs/qa/codex-review-7.md의 이슈마다 회귀 테스트
import { describe, it, expect } from 'vitest';
import { data, makeGame } from './helpers.js';
import { createGame } from '../src/engine/game.js';
import { createRng, normalizeSeed } from '../src/engine/core/rng.js';
import { addDays, cmpDate, daysBetween } from '../src/engine/core/dates.js';
import { serialize, parseSave } from '../src/engine/save/save.js';
import * as Career from '../src/engine/jobs/career.js';
import * as Seek from '../src/engine/jobs/seek.js';
import audience, { audiencePay } from '../src/engine/jobs/modules/audience.js';
import careerWindow from '../src/engine/jobs/modules/career_window.js';
import { newOut } from '../src/engine/jobs/modules/index.js';

const job = (id) => data.jobs.jobs.find((j) => j.id === id);
const rngOf = (s) => createRng({ a: normalizeSeed(String(s)) });
const gameWith = (d, seed) => {
  const g = createGame({ data: d });
  g.newGame({ seed });
  return g;
};
/** 자동 결정 없이 진행(선택 이벤트는 고를 수 있는 첫 선택지) */
function manual(g, pred, maxTurns = 100000) {
  for (let n = 0; !pred(g.state); n++) {
    if (n >= maxTurns) throw new Error(`manual: ${maxTurns}턴 안에 끝나지 않음`);
    const p = g.state.events.pending[0];
    if (p) {
      const c = g.select('events.choices', p.uid).find((x) => x.available) ?? g.select('events.choices', p.uid)[0];
      g.dispatch('events.choose', { uid: p.uid, choice: c.id });
      continue;
    }
    g.nextTurn({});
  }
}
function toSeeker(g) {
  g.runUntil((s) => s.time.age >= 17, { maxTurns: 100000 });
  manual(g, () => ['job_seeking', 'unemployed'].includes(g.select('jobs.status')));
  return g;
}
/** 합격 제안을 직접 넣는다(공고 카드와 같은 모양) */
function offer(g, jobId, route, extra = {}) {
  const j = job(jobId);
  const emp = data['defs/employers'].list.find((e) => e.id === j.employers?.[0]);
  const posting = { id: `test:${jobId}:${route}`, key: 'test', route, job: jobId, name: j.name, employer: emp?.id ?? null, employer_name: emp?.name ?? '', employer_type: emp?.type ?? j.employer_types[0], city: emp?.city ?? null, dept: null, salary: 3000, work_style: j.work_style, stability: 0.8, ...extra };
  g.state.jobs.seek.offers.push({ posting, until: addDays(g.state.time.date, 30) });
  return posting;
}
const logsOf = (g, type) => g.state.log.filter((l) => l.type === type);

describe('S7-01·07 입직 최종 자격(복무·요건·정년)', () => {
  // 시드 11: 남자, 20살 3월 현역 입대(자동 결정)
  const inService = () => {
    const g = makeGame(11);
    g.runUntil((s) => s.military?.started, { maxTurns: 100000, auto: true });
    if (g.state.jobs.job) g.dispatch('jobs.quit', { reason: 'quit' });
    return g;
  };

  it('복무 중 시험 합격은 전역일부터 시작(임용 유예), 바로 시작 일은 제안이 사라진다', () => {
    const g = inService();
    expect(g.select('jobs.status')).toBe('military');
    const end = g.state.military.window.end;
    g.state.stats.comprehension.value = 60;
    const ex = offer(g, 'job_civil9', 'exam');
    const r = g.dispatch('jobs.accept', { id: ex.id });
    expect(r).toMatchObject({ ok: true, pending: true });
    expect(g.state.jobs.job).toBe(null);
    expect(g.state.jobs.seek.pending).toMatchObject({ deferred: true, start: end });
    const inst = offer(g, 'job_rider', 'instant');
    expect(g.dispatch('jobs.accept', { id: inst.id })).toMatchObject({ ok: false, reason: 'military' });
    expect(logsOf(g, 'job_offer_void').at(-1)).toMatchObject({ job: 'job_rider', reason: 'military' });
    // 전역 전까지는 본업이 시작되지 않는다
    manual(g, (s) => cmpDate(s.time.date, end) >= 0 || !!s.jobs.job, 5000);
    expect(cmpDate(g.state.time.date, end)).toBeGreaterThanOrEqual(0);
  });

  it('세션 8 회귀: 바로 입사하면 앞서 잡아 둔 입사 예정은 취소된다(나중에 덮어쓰지 않음)', () => {
    const g = makeGame(11);
    g.runUntil(() => g.select('time.age') >= 24, { maxTurns: 100000, auto: true });
    if (g.state.jobs.job) g.dispatch('jobs.quit', { reason: 'quit' });
    const ex = offer(g, 'job_civil9', 'exam');
    g.state.jobs.seek.pending = { posting: ex, start: addDays(g.state.time.date, 200) };
    g.state.jobs.seek.offers = [];
    const inst = offer(g, 'job_rider', 'instant');
    const r = g.dispatch('jobs.accept', { id: inst.id });
    expect(r.ok, JSON.stringify(r)).toBe(true);
    expect(g.state.jobs.seek.pending).toBe(null);
  });

  it('기한 자동 입사도 같은 판정: 복무 중엔 입사하지 않는다', () => {
    const g = inService();
    offer(g, 'job_rider', 'instant');
    g.nextTurn({ auto: true });
    expect(g.state.jobs.job).toBe(null);
    expect(g.select('jobs.status')).toBe('military');
  });

  it('복무 중엔 시험을 보지 않는다(준비 기록은 남는다)', () => {
    const g = inService();
    g.state.jobs.seek.prep = { job: 'job_civil9', since: { ...g.state.time.date }, months: 30, tries: 0 };
    const end = g.state.military.window.end;
    manual(g, (s) => cmpDate(s.time.date, end) >= 0, 5000);
    expect(logsOf(g, 'job_exam')).toHaveLength(0);
    expect(g.state.jobs.seek.prep?.job).toBe('job_civil9');
  });

  it('수락할 때 요건을 다시 본다: 공고 뒤 체력이 기준 아래면 입사 취소', () => {
    const g = toSeeker(makeGame(24680));
    const p = offer(g, 'job_rider', 'instant');
    g.state.stats.stamina.value = 1;
    const r = g.dispatch('jobs.accept', { id: p.id });
    expect(r.ok).toBe(false);
    expect(r.reasons.some((x) => x.key === 'stats' && x.stat === 'stamina')).toBe(true);
    expect(g.state.jobs.job).toBe(null);
  });

  it('정년이 지난 나이엔 어떤 경로로도 입직하지 않고, 경력직 이직 제안은 공채 나이 상한만 면제', () => {
    const g = toSeeker(makeGame(24680));
    const person = { ...g.select('jobs.person'), level: 'sky', major: 'business', stats: { logic: 90, charisma: 90 }, enrolled: true, military: 'done' };
    const bank = { job: 'job_banker', route: 'open_recruit' };
    expect(Seek.entryGate(g.state, g.ctx, bank, { ...person, age: 61 }).reasons.map((r) => r.key)).toEqual(expect.arrayContaining(['age', 'retire_age']));
    const career = { ...bank, route: 'scout', rank: 'team_leader' };
    expect(Seek.entryGate(g.state, g.ctx, career, { ...person, age: 45 }).ok).toBe(true);
    expect(Seek.entryGate(g.state, g.ctx, career, { ...person, age: 61 }).reasons.map((r) => r.key)).toEqual(['retire_age']);
  });

  it('선발 제의(운동선수)도 직업 요건을 함께 본다', () => {
    const g = toSeeker(makeGame(24680));
    const weak = { ...g.select('jobs.person'), age: 20, level: 'high', stats: { athletics: 31, stamina: 23 } };
    expect(Seek.entryGate(g.state, g.ctx, { job: 'job_athlete', route: 'scout' }, weak).ok).toBe(false);
  });
});

describe('S7-02 구독자 시장 상한·체감 수익', () => {
  it('대박이 해마다 나도 구독자는 시장 상한, 연봉은 체감 상한 안', () => {
    const C = data.balance.jobs.career.modules.audience;
    const rec = { mod: {} };
    const rng = rngOf('aud');
    let out;
    for (let y = 0; y < 60; y++) {
      out = newOut();
      rec.mod.audience = audience.onYear({ data, params: { growth_sd: 1.2, breakout: 1 }, rec, rng, coreZ: 3, out });
      expect(Number.isSafeInteger(rec.mod.audience.subs)).toBe(true);
      expect(rec.mod.audience.subs).toBeLessThanOrEqual(C.market_cap);
    }
    expect(out.payOverride).toBeLessThanOrEqual(audiencePay(C, C.market_cap));
    expect(audiencePay(C, C.market_cap)).toBeLessThan(200000); // 20억 원 미만
    expect(audiencePay(C, 100000)).toBe(Math.round(100000 * C.per_sub / 10) * 10); // 무릎 아래는 그대로
  });
});

describe('S7-03 직종 은퇴와 노동시장 은퇴', () => {
  it('선수 수명 모듈은 career_end로 끝나고, 그 뒤에도 일반 구직이 열린다', () => {
    const out = newOut();
    careerWindow.onYear({ data, params: job('job_athlete').modules.find((m) => m.id === 'career_window').params, rec: { mod: { career_window: { retire_at: 33 } } }, rng: rngOf(1), age: 34, out });
    expect(out.quit).toBe('career_end');
    const g = toSeeker(makeGame(24680));
    g.dispatch('jobs.employ', { job: 'job_athlete' });
    g.dispatch('jobs.quit', { reason: 'career_end' });
    expect(g.state.jobs.retired).toBe(false);
    expect(g.select('jobs.status')).toBe('unemployed');
    expect(g.select('jobs.seekStatus').ok).toBe(true);
    g.dispatch('jobs.employ', { job: 'job_factory' });
    g.dispatch('jobs.quit', { reason: 'retire' });
    expect(g.select('jobs.status')).toBe('retired');
  });
});

describe('S7-04 창업 대출 장부', () => {
  it('사업대출은 개인 장부 loans.business에 남고 순자산·원리금에 들어간다', () => {
    const d = structuredClone(data);
    d.balance.jobs.entry.startup.loan_max = 20000;
    const g = toSeeker(gameWith(d, 24680));
    manual(g, (s) => s.time.age >= 22);
    const c = g.select('jobs.postings').find((x) => x.route === 'startup' && x.job === 'job_cafe_owner');
    const nw0 = g.select('money.netWorth');
    g.dispatch('jobs.apply', { id: c.id });
    const log = logsOf(g, 'job_startup').at(-1);
    expect(log.loan).toBeGreaterThan(0);
    expect(g.state.money.loans.business).toBe(log.loan);
    expect(g.select('money.sheet').business_loan).toBe(log.loan);
    expect(g.select('money.netWorth')).toBeLessThanOrEqual(nw0 - log.loan + 1);
    expect(g.check({ personal_debt: `>=${log.loan}` })).toBe(true);
    const start = { ...g.state.time.date };
    manual(g, (s) => daysBetween(start, s.time.date) >= 365, 5000);
    expect(g.state.money.loans.business).toBeLessThan(log.loan);
    expect(g.state.money.year.interest + (g.state.money.last_year?.interest ?? 0)).toBeGreaterThan(0);
  });
});

describe('S7-05 NPC 직업·정년·정원', () => {
  it('저장된 NPC 직업은 턴이 끝날 때마다 소속과 맞는다(같은 턴 소속·인물 시스템 뒤 — 시드 2·410 재현)', () => {
    const g = makeGame(410);
    let bad = 0;
    let checked = 0;
    g.runUntil((s) => {
      for (const id of Object.keys(s.jobs.npc ?? {})) {
        checked++;
        if (g.select('affiliation.of', id)?.type !== 'work') bad++;
      }
      return s.time.age >= 60;
    }, { maxTurns: 100000, auto: true });
    expect(checked).toBeGreaterThan(100);
    expect(bad).toBe(0);
  });

  it('정원 직급은 직급마다: 연차가 충분해도 상위 quota 분위 밖이면 못 오른다', () => {
    const bank = job('job_banker');
    expect(Career.rankForYears(data, bank, 40, 1)).not.toMatch(/division_head|vice_president|ceo/);
    expect(Career.rankForYears(data, bank, 40, 4)).toBe('ceo');
    const rng = rngOf('quota');
    let branch = 0;
    let ceo = 0;
    const N = 20000;
    const order = Career.ladderOf(data, bank).ranks.map((r) => r.id);
    for (let i = 0; i < N; i++) {
      const r = Career.rankForYears(data, bank, 40, rng.normal(0, 1));
      if (order.indexOf(r) >= order.indexOf('branch_manager')) branch++;
      if (r === 'ceo') ceo++;
    }
    expect(branch / N).toBeGreaterThan(0.17);
    expect(branch / N).toBeLessThan(0.23);
    expect(ceo / N).toBeLessThan(0.002);
    expect(Math.abs(Career.normalQuantile(0.975) - 1.96)).toBeLessThan(0.001);
  });

  it('저장된 NPC 직업은 소속이 일이 아니면(은퇴·복무·학교) 지난 직업으로 옮겨지고 표시도 없다', () => {
    const g = makeGame(24680);
    g.runUntil((s) => s.time.age >= 8, { maxTurns: 100000, auto: true });
    const gp = g.select('family.members').find((m) => m.role.startsWith('grand'));
    if (!gp) return;
    g.state.jobs.npc = { [gp.id]: { job: 'job_banker', employer: 'emp_bank_hanul', employer_type: 'large', rank: 'ceo', since: 1990 } };
    g.nextTurn({ auto: true });
    expect(g.state.jobs.npc[gp.id]).toBeUndefined();
    expect(g.state.jobs.npc_past[gp.id]).toMatchObject({ job: 'job_banker', reason: 'retire' });
    expect(g.select('jobs.npcJob', gp.id)).toBe(null);
  });
});

describe('S7-08 옛 직장 동료', () => {
  it('직장을 떠나면 옛 동료와의 자동 직장 접촉이 끊긴다', () => {
    const fixture = structuredClone(data);
    fixture.balance.jobs.career.workplace.network_cap = 0;
    const g = gameWith(fixture, 11);
    g.runUntil((s) => s.time.age >= 21, { maxTurns: 5000, auto: true });
    g.dispatch('jobs.employ', { job: 'job_banker' });
    expect(g.state.jobs.job.people.length).toBeGreaterThan(0);
    const id = g.state.jobs.job.people[0];
    expect(g.check({ npc: { id, former_colleague: false } })).toBe(true);
    g.dispatch('jobs.quit', { reason: 'quit' });
    expect(g.select('jobs.pastMembers').has(id)).toBe(true);
    expect(g.check({ npc: { id, former_colleague: true } })).toBe(true);
    expect(g.select('npc.contact', id)?.intimacy ?? 0).not.toBe(10); // 직장 동료 규칙(intimacy 10)이 아니다
  });
});

describe('S7-09 은퇴 소속', () => {
  it('정년 직전에 입사해 첫 평가를 건너뛰어도, 해가 바뀌어 정년이 지났으면 퇴직한다(시드 164·356 재현)', () => {
    const g = makeGame(24680);
    g.runUntil((s) => s.time.age >= 60 && s.time.date.month >= 11, { maxTurns: 100000, auto: true });
    if (g.state.jobs.job) g.dispatch('jobs.quit', { reason: 'quit' });
    g.dispatch('jobs.employ', { job: 'job_nurse' });
    const y = g.state.time.date.year;
    manual(g, (s) => s.time.date.year > y && !g.blocked());
    expect(g.state.jobs.job).toBeNull();
    expect(g.state.jobs.past.at(-1).reason).toBe('retire');
  });

  it('정년 퇴직하면 소속은 무직이 아니라 은퇴', () => {
    const g = toSeeker(makeGame(24680));
    g.dispatch('jobs.employ', { job: 'job_factory' });
    g.dispatch('jobs.quit', { reason: 'retire' });
    expect(g.select('affiliation.of', 'hero').type).toBe('retired');
  });
});

describe('S7-10 고용형태·전환일 정산', () => {
  it('플랫폼·자영업은 구조조정으로 끝나지 않는다', () => {
    for (const id of ['job_rider', 'job_youtuber']) {
      const j = job(id);
      const rng = rngOf(id);
      for (let y = 0; y < 300; y++) {
        const rec = { job: id, rank: Career.ladderOf(data, j)?.ranks[0].id ?? null, employer_type: j.employer_types[0], evals: [{ grade: 'D' }] };
        const res = Career.careerYear(data, { job: j, rec, age: 30, years: 3, year: 2050, cycle: 'recession', rng, coreZ: -2, workZ: 0, conscZ: 0, bossZ: 0 });
        expect(res.quit).not.toBe('fired');
      }
    }
  });

  it('실업급여는 시작한 날부터: 같은 기간 안의 급여와 겹치지 않는다', () => {
    const g = toSeeker(makeGame(24680));
    g.dispatch('jobs.employ', { job: 'job_factory' });
    manual(g, (s) => daysBetween(s.jobs.job.start, s.time.date) > 400, 5000);
    g.dispatch('jobs.quit', { reason: 'fired' });
    const b = g.state.money.benefit;
    expect(b.since).toEqual(g.state.time.date);
    const before = g.state.money.year.benefit;
    for (let p = g.state.events.pending[0]; p; p = g.state.events.pending[0]) g.dispatch('events.choose', { uid: p.uid, choice: g.select('events.choices', p.uid).find((x) => x.available)?.id ?? g.select('events.choices', p.uid)[0].id });
    const from = { ...g.state.time.date };
    g.nextTurn({});
    const days = daysBetween(from, g.state.time.date);
    if (g.state.money.year.benefit < before) return; // 해가 바뀌어 초기화된 경우
    expect(g.state.money.year.benefit - before).toBeCloseTo(b.monthly * days / 30.44, 0);
  });

  it('바로 옮기는 이직도 퇴직금을 정산한다', () => {
    const g = toSeeker(makeGame(24680));
    g.dispatch('jobs.employ', { job: 'job_factory' });
    manual(g, (s) => daysBetween(s.jobs.job.start, s.time.date) > 800, 5000);
    const n = logsOf(g, 'job_severance').length;
    g.dispatch('jobs.employ', { job: 'job_sales' });
    expect(logsOf(g, 'job_severance').length).toBe(n + 1);
  });
});

describe('S7-11 입사·퇴사 직후 촘촘 모드', () => {
  it('입사하면 dense_days 동안 하루 턴, 지나면 풀린다', () => {
    const g = toSeeker(makeGame(24680));
    g.dispatch('jobs.employ', { job: 'job_factory' });
    expect(g.state.time.dense).toContain('job');
    for (let p = g.state.events.pending[0]; p; p = g.state.events.pending[0]) g.dispatch('events.choose', { uid: p.uid, choice: g.select('events.choices', p.uid).find((x) => x.available)?.id ?? g.select('events.choices', p.uid)[0].id });
    const start = { ...g.state.time.date };
    g.nextTurn({});
    expect(daysBetween(start, g.state.time.date)).toBe(1);
    manual(g, (s) => daysBetween(start, s.time.date) > data.balance.jobs.dense_days, 100);
    expect(g.state.time.dense).not.toContain('job');
  });
});

describe('S7-14 로드 직후 관계 표현', () => {
  it('연애 축은 이성만 — 진행 중에도 동성의 연애 단계는 null, 세이브 왕복 뒤 관계가 같다', () => {
    const g = makeGame(119);
    g.runUntil((s) => s.time.age >= 20, { maxTurns: 100000, auto: true });
    const sex = g.select('profile.sex');
    for (const [id, r] of Object.entries(g.state.relations.people)) {
      const gender = g.select('npc.brief', id)?.gender;
      if (gender && gender === sex) expect(r.romance_stage).toBe(null);
    }
    const before = structuredClone(g.state.relations.people);
    const r = parseSave(serialize(g.state, { savedAt: 1 }));
    const g2 = createGame({ data });
    g2.load(r.state);
    expect(g2.state.relations.people).toEqual(before);
  });
});

describe('S7-16 이직 제안: 직급·연차가 어떻게 되는지 보인다', () => {
  it('같은 직업 경력 제안은 직급·직급 체류기간을 이어 가고 카드에 "이어 가요", 다른 직업 신입은 "처음부터"', async () => {
    const { seekView } = await import('../src/narration/present.js');
    const fixture = structuredClone(data);
    const bank = fixture.jobs.jobs.find((j) => j.id === 'job_banker');
    bank.requires = { age: [22, 59] }; // 경력직 이직의 등급·직급 체류 검증에 필요한 자격만 둔다.
    const g = toSeeker(gameWith(fixture, 24680));
    g.dispatch('jobs.employ', { job: 'job_banker', employer: 'emp_bank_hanul', years: 6, rank: 'assistant_manager', rank_years: 3 });
    const rec = g.state.jobs.job;
    const posting = Seek.scoutOffer(g.state, g.ctx, bank, rec, 0.1);
    expect(posting).toBeTruthy();
    const v = seekView(g);
    expect(v.offers[0].start).toBe(data.scenes.work.seek_offer_carry);
    expect(g.dispatch('jobs.accept', { id: posting.id }).ok).toBe(true);
    expect(g.state.jobs.job.employer).toBe(posting.employer);
    expect(g.state.jobs.job.rank).toBe(rec.rank);
    expect(g.state.jobs.job.rank_years).toBe(3);
    // 다른 직업(직급 없는 공채) 제안
    g.state.jobs.seek.offers.push({ posting: { ...posting, id: 'x', job: 'job_sales', rank: undefined }, until: addDays(g.state.time.date, 30) });
    expect(seekView(g).offers.at(-1).start).toBe(data.scenes.work.seek_offer_reset);
  });
});

describe('S7-16 승진한 해엔 연봉이 줄지 않는다', () => {
  it('이직 제안 연봉이 새 고용처 밴드보다 높아도 승진으로 깎이지 않는다(사다리 급여만)', () => {
    const bank = job('job_banker');
    let promos = 0;
    for (let seed = 1; seed <= 300 && promos < 5; seed++) {
      const rec = { job: 'job_banker', rank: 'manager', rank_years: 9, employer_type: 'small', evals: ['S', 'S', 'A'].map((grade, i) => ({ year: i, grade })), pay: 10240 };
      const res = Career.careerYear(data, { job: bank, rec, age: 47, years: 16, year: 2070, cycle: 'normal', rng: rngOf(seed), coreZ: 1, workZ: 0, conscZ: 0, bossZ: 0, employer: null });
      if (!res.promoted) continue;
      promos++;
      expect(rec.pay).toBeGreaterThanOrEqual(10240);
    }
    expect(promos).toBeGreaterThan(0);
  });
});
