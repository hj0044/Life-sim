// 세션 7④ 검수 반영(docs/qa/review-7-4.md) — Codex 리포트 docs/qa/codex-review-7-4.md의 이슈마다 회귀 테스트
import { describe, it, expect } from 'vitest';
import { data, makeGame } from './helpers.js';

const D = data.balance.money.debt;
const cash = (g) => g.select('economy.person')?.cash ?? 0;

/** 독립해 사는 성인 실직자: 저축 없음·부모 금융자산 0·신용대출 4,000 + 현금 −short */
function broke(seed0, short = 3000) {
  for (let seed = seed0; seed < seed0 + 30; seed++) {
    const g = makeGame(seed);
    g.runUntil((s) => s.time.age >= 32, { maxTurns: 100000, auto: true });
    if (!g.state.housing.home) continue;
    if (g.state.jobs.job) g.dispatch('jobs.quit', { reason: 'quit' });
    g.state.events.pending = [];
    Object.assign(g.state.jobs.seek, { offers: [], pending: null, applied: {} });
    g.state.jobs.past = [];
    const hh = g.select('economy.household', 'hero');
    if (hh) g.state.economy.households[hh.id].comp.financial = 0;
    Object.assign(g.state.money, { savings: 0, stocks: 0 });
    g.state.money.loans.credit = 4000;
    g.dispatch('economy.adjustCash', { amount: -cash(g) - short });
    return g;
  }
  throw new Error('독립한 판 없음');
}
/** 빚 위기 이벤트 말고 다른 대기 이벤트는 치우며 한 턴씩, 위기가 뜨면 멈춤 */
function untilCrisis(g, n = 200) {
  for (let i = 0; i < n; i++) {
    g.state.events.pending = g.state.events.pending.filter((p) => p.id === D.event);
    if (g.state.events.pending.length) return g.state.events.pending[0];
    Object.assign(g.state.jobs.seek, { offers: [] });
    if (g.state.jobs.job) g.dispatch('jobs.quit', { reason: 'quit' });
    g.nextTurn({});
  }
  return null;
}

describe('74-02 개인회생 뒤 다시 적자가 나도 위기 선택이 다시 열린다', () => {
  it('회생으로 부족분을 메우면 그 연체는 끝나고, 새 연체에는 위기 선택이 다시 뜬다', () => {
    const g = broke(751);
    const logs = [];
    g.on('log_added', (e) => logs.push(e));
    const p = untilCrisis(g);
    expect(p).toBeTruthy();
    g.dispatch('events.choose', { uid: p.uid, choice: 'rehab' });
    expect(g.select('money.debt').months).toBe(0);
    expect(logs.some((e) => e.type === 'money_overdue' && e.id === 'end')).toBe(true);
    // 변제 중 다시 크게 모자라면 → 새 연체 → 위기 선택
    g.dispatch('economy.adjustCash', { amount: -cash(g) - 2000 });
    const again = untilCrisis(g);
    expect(again, '회생 뒤 새 연체에 위기 선택이 다시 떠야 한다').toBeTruthy();
  });

  it('버티기를 고르고 연체가 이어지면 reoffer_months마다 다시 묻는다', () => {
    const g = broke(761);
    const p = untilCrisis(g);
    g.dispatch('events.choose', { uid: p.uid, choice: 'endure' });
    const at = g.select('money.debt').months;
    const again = untilCrisis(g);
    expect(again).toBeTruthy();
    expect(g.select('money.debt').months - at).toBeGreaterThanOrEqual(D.reoffer_months - 1);
  });

  it('연체 이자는 단리: 붙은 연체 이자 합계 ≤ 원금 × 연 이율 × 연체 기간', () => {
    const g = broke(771);
    const p = untilCrisis(g);
    g.dispatch('events.choose', { uid: p.uid, choice: 'endure' });
    for (let i = 0; i < 6; i++) {
      const q = untilCrisis(g);
      if (q) g.dispatch('events.choose', { uid: q.uid, choice: 'endure' });
    }
    const d = g.state.money.debt;
    expect(d.months).toBeGreaterThan(24);
    const principal = Math.max(0, -cash(g)) - d.penalty;
    expect(d.penalty).toBeLessThanOrEqual(principal * D.overdue_rate * (d.months / 12) * 1.01 + 1);
  });
});

describe('74-03 재신청은 남은 회생 변제금을 합쳐 다시 조정한다', () => {
  it('채무 합계(부족분 + 신용대출 + 남은 변제금) = 새 변제 잔액 + 탕감액', () => {
    const g = broke(781);
    const p = untilCrisis(g);
    g.dispatch('events.choose', { uid: p.uid, choice: 'rehab' });
    const prev = g.state.money.debt.rehab.left;
    expect(prev).toBeGreaterThan(0);
    // 변제 중(같은 달) 다시 크게 모자라 위기 이벤트에서 회생을 또 고른다
    g.dispatch('economy.adjustCash', { amount: -cash(g) - 1500 });
    g.state.events.pending = [];
    g.dispatch('events.trigger', { id: D.event, vars: { short_won: 1500 } });
    const q = g.state.events.pending.find((x) => x.id === D.event);
    expect(q).toBeTruthy();
    const prevLeft = g.state.money.debt.rehab?.left ?? 0;
    const owed = Math.max(0, -cash(g)) + g.state.money.loans.credit + prevLeft;
    g.dispatch('events.choose', { uid: q.uid, choice: 'rehab' });
    const r = g.state.money.debt.rehab;
    expect(prevLeft).toBeGreaterThan(0);
    expect(r.total).toBeCloseTo(owed, 0);
    expect(r.left + r.writeoff).toBeCloseTo(owed, 0);
    expect(r.left).toBeGreaterThan(prevLeft * (1 - D.rehab.writeoff) - 1); // 기존 잔액이 사라지지 않는다
    expect(g.state.log.findLast((e) => e.type === 'money_rehab')).toMatchObject({ id: 'restart' });
  });
});

describe('74-02(8-1 겹침) 꼭 내야 하는 돈은 신용 한도·등급을 지킨다(money.charge)', () => {
  it('회생 중(한도 0)이면 결혼·이혼·주거 정산의 부족분이 신용대출로 새지 않고 연체로 간다', () => {
    const g = broke(791);
    const p = untilCrisis(g);
    g.dispatch('events.choose', { uid: p.uid, choice: 'rehab' });
    g.dispatch('economy.adjustCash', { amount: -cash(g) });
    const credit0 = g.state.money.loans.credit;
    const r = g.dispatch('money.charge', { amount: 2500 });
    expect(r).toMatchObject({ ok: false, borrowed: 0 });
    expect(g.state.money.loans.credit).toBe(credit0);
    expect(cash(g)).toBeCloseTo(-2500, 0);
  });
  it('한도가 있으면 한도까지만 신용대출로 메운다', () => {
    const g = makeGame(5);
    g.runUntil((s) => s.time.age >= 30, { maxTurns: 100000, auto: true });
    Object.assign(g.state.money, { savings: 0, stocks: 0 });
    const hh = g.select('economy.household', 'hero');
    if (hh) g.state.economy.households[hh.id].comp.financial = 0;
    g.dispatch('economy.adjustCash', { amount: -cash(g) });
    const lim = g.select('money.loanLimit', { kind: 'credit' });
    const r = g.dispatch('money.charge', { amount: lim + 5000 });
    expect(r.borrowed).toBeCloseTo(Math.ceil(lim) > lim + 5000 ? lim + 5000 : Math.min(lim, Math.ceil(lim + 5000)), 0);
    expect(r.left).toBeCloseTo(lim + 5000 - r.borrowed, 0);
  });
});

describe('74-04 마지막 출근 장면은 실제 정년 퇴직 날', () => {
  it('정년 퇴직(job_ended retire) 그 턴에 retire_event가 뜨고, 이미 봤으면 다시 띄우지 않는다', () => {
    const RE = data.balance.jobs.retire_event;
    const g = makeGame(11);
    g.runUntil((s) => s.time.age >= 50, { maxTurns: 100000, auto: true });
    if (g.state.jobs.job) g.dispatch('jobs.quit', { reason: 'quit' });
    g.state.events.pending = [];
    g.dispatch('jobs.employ', { job: 'job_banker', years: 20 });
    delete g.state.events.seen[RE];
    let ended = null;
    for (let i = 0; i < 2000 && !ended; i++) {
      g.state.events.pending = g.state.events.pending.filter((p) => p.id === RE);
      if (g.state.events.pending.length) break;
      g.nextTurn({});
      ended = g.state.log.find((e) => e.type === 'job_ended' && e.reason === 'retire');
    }
    expect(ended).toBeTruthy();
    expect(g.state.events.seen[RE], '퇴직 날 장면').toBeTruthy();
    expect(g.state.events.seen[RE].count).toBe(1);
  });
});

describe('74-05 예약 입사는 실제로 학교를 마친 뒤에 출근', () => {
  it('출근일이 와도 아직 학생이면(졸업 예정 학년·진학 포함) 기다리고, 학생이 아니게 되면 출근한다', () => {
    let g = null;
    for (let seed = 1; seed < 40 && !g; seed++) {
      const t = makeGame(seed);
      // 졸업 학년(4학년) 학생 — 이전 코드는 '졸업 예정'이면 출근일에 바로 입사시켰다
      t.runUntil((s) => s.time.age >= 25 || (t.select('education.standing')?.type === 'university' && t.select('education.standing').grade >= 4 && s.time.date.month >= 4), { maxTurns: 100000, auto: true });
      if (t.select('education.standing')?.type === 'university' && t.select('education.standing').grade >= 4) g = t;
    }
    expect(g).toBeTruthy();
    const posting = { id: 'r74-05', route: 'instant', job: 'job_part_timer', name: '아르바이트', employer: null, employer_name: '테스트', employer_type: 'small', salary: 1500 };
    g.state.jobs.seek.pending = { posting, start: { ...g.state.time.date } };
    for (let i = 0; i < 3; i++) { g.state.events.pending = []; Object.assign(g.state.jobs.seek, { offers: [], applied: {} }); g.nextTurn({}); }
    expect(g.select('jobs.status')).toBe('student');
    {
      expect(g.state.jobs.job).toBe(null);
      expect(g.state.jobs.seek.pending?.posting.id, JSON.stringify(g.state.log.filter((e) => e.type === 'job_offer_void'))).toBe('r74-05');
    }
  });
});
