// 세션 7④ [D] 설계 결정 5건(DESIGN 14.17-8): 번아웃 선택 · 대표 동료 + 직장 모임 · 빚 위기 · 선수 선발(근접 후보·대학 휴학) · 단기 고용 구분
import { describe, it, expect } from 'vitest';
import { data, makeGame } from './helpers.js';

const BC = data.balance.health.burnout_choice;

/** 성인이 될 때까지 진행 → 은행원으로 입사 */
function adultBanker(seed, age = 30) {
  const g = makeGame(seed);
  g.runUntil((s) => s.time.age >= age, { maxTurns: 100000, auto: true });
  if (g.state.jobs.job) g.dispatch('jobs.quit', { reason: 'quit' });
  g.state.events.pending = [];
  g.dispatch('jobs.employ', { job: 'job_banker', employer: 'emp_bank_hanul', years: 3 });
  g.state.jobs.job.start.year -= 1; // 입사 첫해는 인사를 건너뛴다(min_days)
  g.state.events.pending = [];
  return g;
}

/** 번아웃 min_stage로 인사 한 번 → 선택 이벤트가 뜬 판(실적 모듈 해고 등으로 직장이 없어진 판은 건너뛴다) */
function burnoutOffer(seed) {
  for (let s = seed; s < seed + 20; s++) {
    const g = adultBanker(s);
    g.state.health.burnout = BC.min_stage;
    g.dispatch('jobs.runYear');
    const p = g.select('events.pending').find((x) => x.id === BC.event);
    if (p) return { g, p };
  }
  throw new Error('번아웃 선택 판 없음');
}

describe('번아웃 선택(14.17-8)', () => {
  it('번아웃 2단계면 인사 뒤 바로 그만두지 않고 휴직·부서 이동·버티기·퇴사 선택을 띄운다', () => {
    const { g, p } = burnoutOffer(701);
    expect(g.state.jobs.job?.job).toBe('job_banker');
    expect(g.select('events.choices', p.uid).map((c) => c.id)).toEqual(['leave', 'transfer', 'endure', 'quit']);
  });

  it('휴직: 무급으로 months개월 쉬고 저절로 복직 · 부서 이동: 같은 고용처 다른 부서', () => {
    const { g, p } = burnoutOffer(702);
    g.dispatch('events.choose', { uid: p.uid, choice: 'leave' });
    expect(g.select('jobs.status')).toBe('leave');
    let paid = 0;
    g.on('income_earned', (e) => { if (e.kind === 'salary') paid += e.amount; });
    const until = g.state.jobs.job.leave.until;
    expect(until).toBeTruthy();
    g.runUntil((s) => !s.jobs.job?.leave, { maxTurns: 200 });
    expect(paid).toBe(0); // 무급 휴직
    expect(g.select('jobs.status')).toBe('employed');
    expect(g.state.log.some((e) => e.type === 'job_leave' && e.id === 'end' && e.kind === 'burnout')).toBe(true);

    const { g: h, p: q } = burnoutOffer(703);
    const dept0 = h.state.jobs.job.dept;
    h.dispatch('events.choose', { uid: q.uid, choice: 'transfer' });
    expect(h.state.jobs.job.dept).not.toBe(dept0);
    expect(h.state.jobs.job.burnout.choice).toBe('transfer');
  });

  it('버티기를 고른 다음 해부터만 번아웃 퇴사 확률이 걸린다(1단계 이하면 선택 기록을 지운다)', () => {
    const g = adultBanker(704);
    g.state.health.burnout = 3;
    g.state.jobs.job.burnout = { choice: 'endure', year: g.state.time.date.year - 1 };
    let quits = 0;
    for (let i = 0; i < 40 && g.state.jobs.job; i++) {
      g.state.events.pending = [];
      g.dispatch('jobs.runYear');
      if (!g.state.jobs.job) quits++;
      else g.state.jobs.job.burnout = { choice: 'endure', year: 0 };
    }
    expect(quits).toBe(1);
    const h = adultBanker(705);
    h.state.jobs.job.burnout = { choice: 'endure', year: 0 };
    h.state.health.burnout = 0;
    h.dispatch('jobs.runYear');
    expect(h.state.jobs.job.burnout).toBe(null);
  });
});

describe('고용 지표 구분(14.17-8)', () => {
  it('시간형 본업은 단기, 월급형은 상용, 사업형은 비임금', () => {
    const g = adultBanker(711);
    expect(g.select('jobs.employmentKind')).toBe('regular');
    g.dispatch('jobs.employ', { job: 'job_rider' });
    expect(g.select('jobs.employmentKind')).toBe('short');
    expect(g.select('jobs.card').employment_name).toBe(data['defs/work'].employment_kinds.names.short);
    g.dispatch('jobs.quit', {});
    expect(g.select('jobs.employmentKind')).toBe(null);
  });
});

describe('직장 관계: 대표 동료 1명 + 직장 모임 1칸(14.17-8)', () => {
  it('입사하면 인물로는 대표 동료 1명만, 상사·나머지 동료는 직장 모임의 인원으로', () => {
    const g = adultBanker(721, 26);
    const rec = g.state.jobs.job;
    expect(rec.people.length).toBeLessThanOrEqual(1);
    expect(rec.boss).toBeUndefined();
    const [lo, hi] = data.balance.jobs.career.workplace.team_size.large;
    expect(rec.team).toBeGreaterThanOrEqual(lo);
    expect(rec.team).toBeLessThanOrEqual(hi);
    const t0 = g.state.turn;
    g.runUntil((s) => s.turn > t0 + 2, { maxTurns: 10, auto: true });
    const team = g.select('circles.list').find((c) => c.kind === 'team' && c.active);
    if (g.state.jobs.job?.job === 'job_banker' && rec.people.length) {
      expect(team.members).toEqual(rec.people);
      expect(team.others).toBe(rec.team);
    }
  });
});

describe('선수 선발: 적성 요건 유지 · 근접 후보 발견 · 대학 입단 휴학(14.17-8)', () => {
  const ath = data.jobs.jobs.find((j) => j.id === 'job_athlete');
  const req = ath.requires.stats;

  /** 대학 재학 중(1~2학년) 판 */
  function student(seed0) {
    for (let seed = seed0; seed < seed0 + 40; seed++) {
      const g = makeGame(seed);
      g.runUntil((s) => s.time.age >= 20, { maxTurns: 100000, auto: true });
      // 곧 입대할 남학생은 빼고(복무가 입단·휴학 검사를 가로챈다 — 세션 8-1에서 난수 순서가 바뀌며 드러남)
      const mil = g.select('military.summary');
      const enlistLater = !!mil?.kind && !['none', 'exempt'].includes(mil.kind) && !mil.done;
      if (g.select('education.standing')?.type === 'university' && !g.state.jobs.job && !enlistLater) return g;
    }
    throw new Error('대학생 판 없음');
  }
  const toNextYear = (g) => { const y = g.state.time.date.year; g.runUntil((s) => s.time.date.year > y || s.jobs.seek.offers.length > 0, { maxTurns: 400, auto: true }); };

  it('대학생도 선발 제의를 받고, 입단하면 휴학 → 그만두면 복학(학년이 이어진다)', () => {
    const g = student(731);
    for (const id of ['athletics', 'stamina']) Object.assign(g.state.stats[id], { value: req[id] + 8, talent: Math.max(g.state.stats[id].talent, 80) });
    g.state.events.pending = [];
    let offer = null;
    for (let i = 0; i < 6 && !offer; i++) {
      toNextYear(g);
      offer = g.state.jobs.seek.offers.find((o) => o.posting.job === 'job_athlete');
    }
    expect(offer).toBeTruthy();
    const grade0 = g.select('education.standing').grade;
    expect(g.dispatch('jobs.accept', { id: offer.posting.id }).ok).toBe(true);
    expect(g.state.jobs.job.job).toBe('job_athlete');
    expect(g.select('jobs.status')).toBe('employed');
    expect(g.select('education.standing')).toBe(false); // 휴학
    expect(g.state.education.hero.leaves.at(-1)).toMatchObject({ kind: 'job', end: null });
    // 새 학년도 첫날(3월)을 휴학 중에 맞으면 그 학년도는 학년이 오르지 않는다
    const y = g.state.time.date.year;
    // 그사이 자발적 이직(자동 결정 턴만)으로 옮겨 가지 않게 직접 진행 턴으로 기다린다(선택 대기는 치운다) — 휴학·복학만 본다
    g.runUntil((s) => { s.events.pending = []; return s.time.date.year === y && s.time.date.month >= 4; }, { maxTurns: 400, auto: false });
    expect(g.state.jobs.job?.job, JSON.stringify(g.state.jobs.past?.at(-1))).toBe('job_athlete');
    expect(g.select('education.standing')).toBe(false);
    g.dispatch('jobs.quit', {});
    expect(g.state.education.hero.leaves.at(-1).end).toBeTruthy();
    const st = g.select('education.standing');
    expect(st?.type).toBe('university'); // 복학
    expect(st.grade).toBe(grade0);
  });

  it('요건에 조금 못 미친 근접 후보는 해마다 눈에 띄어 훈련(능력치↑)을 받고, 요건 미달이면 제의는 없다', () => {
    // 발견은 해마다 p(0.35) 확률 — 한 판 3년이면 못 볼 확률이 27%라 판 몇 개에서 본다(세션 8-1: 난수 순서가 바뀌며 드러난 흔들림)
    const sc = ath.scout;
    const spotted = [];
    for (let k = 0, seed = 741; k < 4 && !spotted.length; k++) {
      const g = student(seed);
      seed += 40;
      g.state.stats.athletics.value = sc.need + 0.5; // need ≤ v < requires
      Object.assign(g.state.stats.stamina, { value: req.stamina + 5, talent: Math.max(g.state.stats.stamina.talent, 80) });
      g.on('log_added', (e) => { if (e.type === 'job_scout_spotted') spotted.push(e); });
      let offered = false;
      for (let i = 0; i < 3; i++) {
        const y = g.state.time.date.year;
        g.runUntil((s) => s.time.date.year > y, { maxTurns: 400, auto: true });
        if (g.state.jobs.seek.offers.some((o) => o.posting.job === 'job_athlete') || g.state.jobs.job?.job === 'job_athlete') offered = true;
      }
      // 제의는 요건을 넘긴 뒤에만(발견 훈련으로 넘었을 수는 있다)
      if (offered) expect(g.state.stats.athletics.value).toBeGreaterThanOrEqual(req.athletics);
    }
    expect(spotted.length).toBeGreaterThan(0);
  });
});

describe('빚 위기: 연체 → 신용 하락 → 선택(14.17-8)', () => {
  const D = data.balance.money.debt;
  /** 독립해 사는 성인 실직자를 만들고 신용대출 한도까지 쓴 뒤 현금을 크게 모자라게 */
  function broke(seed0) {
    for (let seed = seed0; seed < seed0 + 30; seed++) {
      const g = makeGame(seed);
      g.runUntil((s) => s.time.age >= 32, { maxTurns: 100000, auto: true });
      if (!g.state.housing.home) continue;
      if (g.state.jobs.job) g.dispatch('jobs.quit', { reason: 'quit' });
      g.state.events.pending = [];
      Object.assign(g.state.jobs.seek, { offers: [], pending: null, applied: {} });
      g.state.jobs.past = []; // 경력직 제안이 바로 일자리를 주지 않게
      const hh = g.select('economy.household', 'hero');
      if (hh) g.state.economy.households[hh.id].comp.financial = 0; // 부모(가구)가 다 메워 주지 못하게
      Object.assign(g.state.money, { savings: 0, stocks: 0 });
      g.state.money.loans.credit = 4000;
      const c = g.select('economy.person')?.cash ?? 0;
      g.dispatch('economy.adjustCash', { amount: -c - 3000 });
      return g;
    }
    throw new Error('독립한 판 없음');
  }
  /** 선택 이벤트 말고 다른 대기 이벤트는 치우며 한 턴씩 */
  function stepUntil(g, pred, n = 120) {
    for (let i = 0; i < n && !pred(g.state); i++) {
      g.state.events.pending = g.state.events.pending.filter((p) => p.id === D.event);
      if (g.state.events.pending.length) break;
      g.nextTurn({});
    }
  }

  it('모자란 채 연체가 쌓이면 신용 하락, crisis_months면 주거 하향·회생·(부모)·버티기 선택', () => {
    const g = broke(751);
    const logs = [];
    g.on('log_added', (e) => logs.push(e));
    stepUntil(g, (s) => s.events.pending.some((p) => p.id === D.event));
    expect(logs.some((e) => e.type === 'money_overdue' && e.id === 'start')).toBe(true);
    expect(g.select('money.debt').rating).toBe('low');
    const p = g.select('events.pending').find((x) => x.id === D.event);
    expect(p).toBeTruthy();
    const ids = g.select('events.choices', p.uid).map((c) => c.id);
    expect(ids).toContain('rehab');
    expect(ids).toContain('endure');
    expect(ids).toContain('downgrade');
    // 신용 하락이면 신용대출 한도가 줄어든다(한도 × limit)
    const L = data.balance.money.loans;
    g.state.money.loans.credit = 0;
    expect(g.select('money.loanLimit', { kind: 'credit', gross: 0 })).toBeCloseTo(L.credit_min * D.ratings.low.limit, 6);
  });

  it('개인회생: 신용 빚의 writeoff를 탕감하고 나머지를 months개월 동안 갚는다 · 주거 하향: 원룸 월세나 부모님 집으로', () => {
    const g = broke(761);
    stepUntil(g, (s) => s.events.pending.some((p) => p.id === D.event));
    const p = g.select('events.pending').find((x) => x.id === D.event);
    const before = g.state.money.loans.credit + Math.max(0, -(g.select('economy.person')?.cash ?? 0));
    g.dispatch('events.choose', { uid: p.uid, choice: 'rehab' });
    const debt = g.select('money.debt');
    expect(debt.rating).toBe('rehab');
    expect(g.state.money.loans.credit).toBe(0);
    expect(debt.rehab.left).toBeCloseTo(before * (1 - D.rehab.writeoff), 0);
    expect(debt.rehab.monthly).toBeCloseTo(debt.rehab.left / D.rehab.months, 0);

    const h = broke(771);
    const home0 = h.state.housing.home;
    const opt = h.select('housing.downgradeOption');
    expect(['cheaper', 'parents']).toContain(opt);
    h.dispatch('money.cover');
    h.dispatch('housing.downgrade', { reason: 'debt' });
    if (opt === 'cheaper') expect(h.state.housing.home).toMatchObject({ type: 'oneroom', tenure: 'monthly', city: home0.city });
    else expect(h.state.housing.home).toBe(null);
  });
});

// 세션 7④ 리뷰: 시험 갈래(9·7·5급)가 생긴 뒤 포기 기록이 직업 단위라 5급을 포기하면 9급 자동 준비까지 막혔다 → 갈래 단위
describe('시험 포기는 갈래별', () => {
  // 포기·자동 준비는 자동 결정 턴의 구직(seek.autoSeek)이 한다
  const A = data.balance.jobs.entry.auto;
  function seeker(seed) {
    const g = makeGame(seed);
    g.runUntil((s) => s.time.age >= 26, { auto: true, maxTurns: 5000 });
    if (g.state.jobs.job) g.dispatch('jobs.quit', { reason: 'quit' });
    g.state.jobs.seek.prep = null;
    g.state.jobs.seek.prep_gaveup = [];
    g.state.stats.comprehension.value = Math.max(g.state.stats.comprehension.value, 40);
    g.dispatch('jobs.setWish', { job: 'job_civil9' });
    g.state.events.pending = [];
    return g;
  }
  it('5급을 포기하면 그 갈래만 기록하고 9급 준비로 넘어간다', () => {
    const g = seeker(4242);
    g.state.jobs.seek.prep = { job: 'job_civil9', entry: 'grade5', since: { ...g.state.time.date }, months: 0, tries: A.exam_give_up };
    for (let i = 0; i < 3 && !g.state.jobs.seek.prep_gaveup.length; i++) { g.state.events.pending = []; g.nextTurn({ auto: true }); }
    expect(g.state.jobs.seek.prep_gaveup).toContain('job_civil9:grade5');
    for (let i = 0; i < 3 && !g.state.jobs.seek.prep; i++) { g.state.events.pending = []; g.nextTurn({ auto: true }); }
    expect(g.state.jobs.seek.prep?.job).toBe('job_civil9');
    expect(g.state.jobs.seek.prep?.entry).not.toBe('grade5');
  });
  it('예전 세이브의 직업 id 포기 기록은 그 직업 전체를 막는다', () => {
    const g = seeker(4242);
    g.state.jobs.seek.prep_gaveup = ['job_civil9'];
    for (let i = 0; i < 3; i++) { g.state.events.pending = []; g.nextTurn({ auto: true }); }
    expect(g.state.jobs.seek.prep).toBeNull();
  });
});
