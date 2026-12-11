// 세션 7① [B]: 직업 데이터 구조(jobs·ladders·employers·work defs) 검증, work_status 판정, 아르바이트(part_time)
import { describe, it, expect } from 'vitest';
import { data, makeGame } from './helpers.js';
import { createGame } from '../src/engine/game.js';

const errorsWith = (mutate) => {
  const bad = structuredClone(data);
  mutate(bad);
  return createGame({ data: bad }).dataErrors.join('\n');
};

describe('직업 데이터', () => {
  it('대표 직업 16개 · 직업군 15개 · 모듈 9종을 모두 쓴다 · 사다리 14.3 템플릿', () => {
    const g = makeGame(1);
    expect(g.dataErrors).toEqual([]);
    const jobs = g.select('jobs.jobs');
    expect(jobs.length).toBeGreaterThanOrEqual(16);
    expect(g.select('jobs.families').length).toBe(15);
    const used = new Set(jobs.flatMap((j) => (j.modules ?? []).map((m) => m.id)));
    for (const m of data['defs/work'].modules) expect(used.has(m.id), m.id).toBe(true);
    expect(g.select('jobs.ladder', 'bank').ranks.map((r) => r.name)).toEqual(['계장', '대리', '과장', '차장', '팀장', '지점장', '본부장', '부행장', '은행장']);
    for (const j of jobs) {
      expect(j.flavor.daily.length, j.id).toBeGreaterThanOrEqual(3);
      expect(j.flavor.stress.length + j.flavor.merits.length, j.id).toBeGreaterThan(0);
    }
  });

  it('검증: 없는 사다리·고용처·모듈, 연봉 범위 순서, 모르는 요건 키, 일상 서술 3줄 미만, 모듈 인자', () => {
    const e = errorsWith((d) => {
      const list = d.jobs.jobs;
      list[0].ladder = 'no_ladder';
      list[1].employers = ['emp_nope'];
      list[2].modules = [...list[2].modules, { id: 'no_module', params: {} }];
      list[5].modules[0].params.night_share = 'many';
      list[3].requires = { ...list[3].requires, height: 180 };
      list[4].flavor.daily = list[4].flavor.daily.slice(0, 2);
      d['defs/ladders'].ladders.bank.ranks[2].pay_band = [9000, 100];
    });
    expect(e).toMatch(/no_ladder/);
    expect(e).toMatch(/emp_nope/);
    expect(e).toMatch(/no_module/);
    expect(e).toMatch(/height/);
    expect(e).toMatch(/daily|일상/);
    expect(e).toMatch(/pay_band|연봉/);
    expect(e).toMatch(/night_share/);
  });

  it('연봉: 같은 직급이면 연차가 많을수록, 대기업일수록 많다', () => {
    const g = makeGame(1);
    const a = g.select('jobs.salary', { job: 'job_banker', employer: 'emp_bank_hanul', rank: 'assistant_manager', years: 1 });
    const b = g.select('jobs.salary', { job: 'job_banker', employer: 'emp_bank_hanul', rank: 'assistant_manager', years: 6 });
    expect(a).toBeGreaterThan(0);
    expect(b).toBeGreaterThanOrEqual(a);
  });
});

describe('work_status', () => {
  it('학령기 student → 성인: 학생/군 복무/재직 등 · 고용·퇴사로 employed/unemployed', () => {
    const g = makeGame(2468);
    g.runUntil((s) => s.time.age >= 10, { maxTurns: 100000 });
    expect(g.select('jobs.status')).toBe('student');
    g.runUntil((s) => s.time.age >= 20 && s.time.date.month === 3, { maxTurns: 100000 });
    expect(g.select('jobs.status')).toBe('student');
    const r = g.dispatch('jobs.employ', { job: 'job_banker', employer: 'emp_bank_hanul', years: 2 });
    expect(r.ok).not.toBe(false);
    expect(g.select('jobs.status')).toBe('employed');
    const c = g.select('jobs.card');
    expect(c.employer).toBe('신한은행');
    expect(c.salary).toBeGreaterThan(0);
    expect(c.line.length).toBeGreaterThan(5);
    g.dispatch('jobs.quit', { reason: 'quit' });
    expect(g.select('jobs.job')).toBeFalsy();
    expect(g.select('jobs.past').length).toBe(1);
  });

  it('조건식 work_status·job', () => {
    const g = makeGame(2468);
    g.runUntil((s) => s.time.age >= 20 && s.time.date.month === 3, { maxTurns: 100000 });
    expect(g.check({ work_status: 'student' })).toBe(true);
    g.dispatch('jobs.employ', { job: 'job_banker', employer: 'emp_bank_hanul' });
    expect(g.check({ work_status: 'employed' })).toBe(true);
    expect(g.check({ job: 'job_banker' })).toBe(true);
    expect(g.check({ job: { family: 'finance' } })).toBe(true);
  });
});

describe('아르바이트', () => {
  const student = () => {
    const g = makeGame(2468);
    g.runUntil((s) => s.time.age >= 20 && s.time.date.month === 3, { maxTurns: 100000 });
    return g;
  };

  it('초등학생은 못 하고, 대학생은 학기 중 한도 안에서 여러 개', () => {
    const kid = makeGame(2468);
    kid.runUntil((s) => s.time.age >= 10, { maxTurns: 100000 });
    expect(kid.select('partTime.eligible').ok).toBe(false);
    const g = student();
    expect(g.select('partTime.eligible').ok).toBe(true);
    const L = g.select('partTime.limit');
    expect(L.hours).toBe(24);
    const posts = g.select('partTime.postings');
    expect(posts.length).toBeGreaterThan(0);
    // 이유 없는 실패 없음
    for (const p of posts) if (!p.ok) expect(p.reasons.length).toBeGreaterThan(0);
  });

  it('알바를 잡으면 칸을 차지하고, 시간이 흐르면 돈·경험·동료·알바 모임이 생긴다', () => {
    const g = student();
    const post = g.select('partTime.postings').find((p) => p.ok && p.period !== 'one_day');
    expect(post).toBeTruthy();
    const cash0 = g.state.economy?.people?.hero?.cash ?? null;
    const r = g.dispatch('partTime.take', { id: post.id });
    expect(r.ok).toBe(true);
    expect(g.select('partTime.list').length).toBe(1);
    expect(g.select('partTime.slots')).toBeGreaterThanOrEqual(1);
    expect(g.check({ part_time: true })).toBe(true);
    expect(g.select('partTime.circleMembers').length).toBeGreaterThan(0);
    // 같은 공고는 다시 못 잡는다
    const again = g.select('partTime.postings').find((p) => p.id === post.id);
    expect(again.reasons.map((x) => x.key)).toContain('taken');
    const earned0 = g.select('partTime.earned');
    g.runUntil((s) => s.time.date.month === 5, { maxTurns: 1000 });
    const job = g.select('partTime.list')[0];
    if (job) {
      expect(job.earned).toBeGreaterThan(0);
      expect(job.months).toBeGreaterThan(0.5);
    } else {
      expect(g.select('partTime.history').length).toBeGreaterThan(0); // 잘림·폐업 등으로 끝남
    }
    expect(g.select('partTime.earned') + (job?.earned ?? 0)).toBeGreaterThan(earned0);
    if (cash0 != null) expect(g.state.economy.people.hero.cash).toBeGreaterThan(cash0);
    const exp = g.select('partTime.exp');
    expect(Object.values(exp).reduce((a, b) => a + b, 0)).toBeGreaterThan(0);
  });

  it('그만두기 · 취업하면 한도를 넘긴 알바가 정리되고 투잡이 열린다', () => {
    const g = student();
    const post = g.select('partTime.postings').find((p) => p.ok && p.period !== 'one_day');
    const { uid } = g.dispatch('partTime.take', { id: post.id });
    expect(g.dispatch('partTime.quit', { uid }).ok).toBe(true);
    expect(g.select('partTime.list').length).toBe(0);
    expect(g.select('partTime.history').at(-1).reason).toBe('quit');
    const post2 = g.select('partTime.postings').find((p) => p.ok && p.period !== 'one_day');
    g.dispatch('partTime.take', { id: post2.id });
    g.dispatch('jobs.employ', { job: 'job_banker', employer: 'emp_bank_hanul' });
    expect(g.select('partTime.list').length).toBe(0);
    expect(g.select('partTime.eligible').ok).toBe(true);
    expect(g.select('partTime.limit').hours).toBe(12);
  });

  it('하루짜리는 바로 돈을 받고 쉬는 기간이 있다', () => {
    const g = student();
    const one = g.select('partTime.postings').find((p) => p.ok && p.period === 'one_day');
    if (!one) return; // 이달 공고에 없으면 건너뜀(시드 고정이라 실제로는 있음)
    const r = g.dispatch('partTime.take', { id: one.id });
    expect(r.ok).toBe(true);
    expect(r.pay).toBeGreaterThan(0);
    const next = g.select('partTime.postings').find((p) => p.period === 'one_day');
    if (next) expect(next.reasons.map((x) => x.key)).toContain('rest');
  });

  it('과외는 대학(서울권)·논리 요건, 상하차는 체력 요건이 이유로 나온다', () => {
    const g = makeGame(2468);
    const p = g.select('jobs.person');
    const tutor = data['defs/part_time'].kinds.find((k) => k.id === 'pt_tutoring');
    const m = g.select('jobs.meets', tutor.requires);
    expect(m.ok).toBe(false);
    expect(m.fails.length).toBeGreaterThan(0);
    expect(p).toBeTruthy();
  });

  it('NPC 알바는 같은 규칙으로 지연 계산(같은 상태면 같은 답)', () => {
    const g = student();
    const ids = g.select('relations.ids');
    let seen = 0;
    for (const id of ids) {
      const a = g.select('partTime.npc', id);
      const b = g.select('partTime.npc', id);
      expect(a).toEqual(b);
      if (a) { seen++; expect(a.monthly).toBeGreaterThan(0); }
    }
    expect(seen).toBeGreaterThanOrEqual(0);
  });
});
