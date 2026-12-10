// 생활 시스템(세션 7③ [A]): 군 복무 판정·시기·복무·NPC 같은 규칙, 주거(통근·시세·이사 선택·계약·독립), 돈(실수령·생활비·부족분 순서·실업급여·투자 비율·대출 한도·청약)
import { describe, it, expect } from 'vitest';
import { createGame } from '../src/engine/game.js';
import { data } from './helpers.js';
import { judge, militaryFor, windowFor, startYear, planDef } from '../src/engine/military/rules.js';
import { quote, commuteMinutes } from '../src/engine/housing/quotes.js';
import { takeHome, taxRate } from '../src/engine/systems/money.js';
import { createRng } from '../src/engine/core/rng.js';

const M = data['defs/military'];
const male = (seed = 7) => {
  const g = createGame({ data });
  g.newGame({ seed, preset: { profile: { sex: 'M', name: '민준' } } });
  return g;
};

describe('군 복무 규칙(14.12-4)', () => {
  it('판정: 건강 z가 낮을수록 면제·보충역, 비율은 대략 현역 80%+ · 보충역 5~15% · 면제 2~8%', () => {
    expect(judge(M, 3, 3).kind).toBe('active');
    expect(judge(M, -3, -3).kind).toBe('exempt');
    const rng = createRng({ a: 99 });
    const n = { active: 0, supplementary: 0, exempt: 0 };
    for (let i = 0; i < 20000; i++) n[judge(M, rng.normal(), rng.normal()).kind]++;
    expect(n.active / 20000).toBeGreaterThan(0.8);
    expect(n.supplementary / 20000).toBeGreaterThan(0.05);
    expect(n.supplementary / 20000).toBeLessThan(0.15);
    expect(n.exempt / 20000).toBeGreaterThan(0.02);
    expect(n.exempt / 20000).toBeLessThan(0.08);
  });

  it('시기: 1학년 뒤·2학년 뒤·졸업 후·나이, 기간은 형태별 개월', () => {
    expect(startYear(planDef(M, 'year1'), { birthYear: 2027, entry: 2046, years: 4 })).toBe(2047);
    expect(startYear(planDef(M, 'year2'), { birthYear: 2027, entry: 2046, years: 4 })).toBe(2048);
    expect(startYear(planDef(M, 'after_grad'), { birthYear: 2027, entry: 2046, years: 4 })).toBe(2050);
    expect(startYear(planDef(M, 'age'), { birthYear: 2027, entry: null })).toBe(2047);
    const w = windowFor(M, 'supplementary', 2047);
    expect((w.end.year - w.start.year) * 12 + w.end.month - w.start.month).toBe(21);
  });

  it('NPC 같은 규칙: 여자는 null, 남자는 기간 또는 면제', () => {
    expect(militaryFor(M, { sex: 'F', birthYear: 2027 }, { judge: 0, plan: 0.5 })).toBeNull();
    expect(militaryFor(M, { sex: 'M', birthYear: 2027, healthZ: -3 }, { judge: -3, plan: 0.5 })).toBe('exempt');
    const w = militaryFor(M, { sex: 'M', birthYear: 2027, entry: 2046, years: 4 }, { judge: 1, plan: 0.1 });
    expect(w.kind).toBe('active');
    expect(w.start.year).toBe(2047);
  });

  it('주인공: 19살에 판정 → 대학생은 1학년 가을 시기 선택 → 복무 중 소속 military·초점 칸 → 전역 체력 변화', () => {
    const g = male(11);
    g.runUntil((s) => s.military.kind != null, { maxTurns: 6000, auto: true });
    expect(g.select('military.summary').grade).not.toBeNull();
    g.runUntil((s) => s.military.window || s.military.kind === 'exempt' || s.time.age >= 30, { maxTurns: 6000, auto: true });
    const S = g.select('military.summary');
    if (S.kind === 'exempt') return;
    expect(S.plan).toBeTruthy();
    expect(g.state.log.some((e) => e.type === 'mil_scheduled')).toBe(true);
    g.runUntil((s) => s.military.started, { maxTurns: 8000, auto: true });
    g.nextTurn({ auto: true });
    expect(g.select('jobs.status')).toBe('military');
    expect(g.select('focus.time').fixed.some((f) => f.id.startsWith('military_'))).toBe(true);
    const st0 = g.state.stats.stamina.value;
    g.runUntil((s) => s.military.done, { maxTurns: 8000, auto: true });
    expect(g.state.log.some((e) => e.type === 'mil_discharged')).toBe(true);
    expect(g.state.stats.stamina.value).toBeGreaterThan(st0 - 1);
  });

  it('여자 주인공은 판정 대상이 아니다', () => {
    const g = createGame({ data });
    g.newGame({ seed: 3, preset: { profile: { sex: 'F' } } });
    g.runUntil((s) => s.time.age >= 21, { maxTurns: 6000, auto: true });
    expect(g.select('military.summary').kind).toBe('none');
  });
});

describe('주거(15B)', () => {
  it('통근 거리표: 같은 도시 < 같은 시·도 < 수도권 쌍 < 먼 곳', () => {
    const C = data['defs/housing'].commute;
    expect(commuteMinutes(data, 'seoul_gangnam', 'seoul_gangnam')).toBe(C.same_city);
    expect(commuteMinutes(data, 'seoul_gangnam', 'seoul_seocho')).toBe(C.same_province.seoul);
    const gg = data['defs/regions'].cities.find((c) => c.province === 'gyeonggi').id;
    expect(commuteMinutes(data, 'seoul_gangnam', gg)).toBe(C.pairs['seoul|gyeonggi']);
    const bs = data['defs/regions'].cities.find((c) => c.province === 'busan').id;
    expect(commuteMinutes(data, 'seoul_gangnam', bs)).toBe(C.far);
  });

  it('시세: 집값 수준이 높을수록 비싸고, 원룸은 살 수 없다', () => {
    const lo = data['defs/regions'].cities.find((c) => c.housing === 1).id;
    const a = quote(data, { type: 'apt', tenure: 'own', city: 'seoul_gangnam' });
    const b = quote(data, { type: 'apt', tenure: 'own', city: lo });
    expect(a.price).toBeGreaterThan(b.price * 5);
    expect(quote(data, { type: 'oneroom', tenure: 'own', city: lo })).toBeNull();
    expect(quote(data, { type: 'oneroom', tenure: 'monthly', city: lo }).rent).toBeGreaterThan(0);
  });

  it('이사는 선택지로만: 제안 → 선택 → 보증금·첫 독립(개인 가구·사회적 배경)', () => {
    // 26살에 일하고 아직 부모님 집에 사는 판(자동 진행이 이미 독립했으면 다음 시드)
    let g = null;
    for (let seed = 5; seed < 40 && !g; seed++) {
      const t = male(seed);
      t.runUntil((s) => s.time.age >= 26, { maxTurns: 9000, auto: true });
      if (t.select('housing.residence').tenure === 'parents' && t.select('money.gross') > 0) g = t;
    }
    expect(g).toBeTruthy();
    g.dispatch('economy.adjustCash', { amount: 3000 });
    const city = g.select('family.info').city;
    const before = g.select('money.liquid');
    g.dispatch('housing.offer', { kind: 'independence', reason: 'test', city });
    const P = g.select('housing.pending');
    expect(P).toBeTruthy();
    expect(P.options.stay).toBe(true);
    expect(g.select('events.pending').some((e) => e.id === 'evt_home_independence')).toBe(true);
    // 아직 이사 안 함(자동 이사 없음)
    expect(g.select('housing.residence').tenure).toBe('parents');
    const card = g.select('events.pending').find((e) => e.id === 'evt_home_independence');
    g.dispatch('events.choose', { uid: card.uid, choice: 'oneroom' });
    const r = g.select('housing.residence');
    expect(r.tenure).toBe('monthly');
    expect(g.select('housing.summary').independent).toBe(true);
    expect(g.select('economy.person').household).toBe('hero_own');
    expect(g.select('money.liquid')).toBeLessThan(before);
    expect(g.state.economy.people.hero.social).toBeTruthy();
    expect(g.state.log.some((e) => e.type === 'home_moved' && e.first)).toBe(true);
  });

  it('근무지 변경 선택지: 자가면 세놓기, 발령이면 거절, 기간 안 통근이면 먼 통근', () => {
    const g = male(5);
    g.runUntil((s) => s.time.age >= 30, { maxTurns: 9000, auto: true });
    g.dispatch('economy.adjustCash', { amount: 60000 });
    const lo = data['defs/regions'].cities.find((c) => c.housing === 1 && c.province === 'gyeongbuk').id;
    g.dispatch('housing.offer', { kind: 'independence', reason: 'test', city: lo });
    if (g.select('housing.pending').options.buy) {
      const card = g.select('events.pending').find((e) => e.id === 'evt_home_independence');
      g.dispatch('events.choose', { uid: card.uid, choice: 'buy' });
      expect(g.select('housing.residence').tenure).toBe('own');
      const far = data['defs/regions'].cities.find((c) => c.province === 'jeonnam').id;
      g.dispatch('housing.offer', { kind: 'move', reason: 'job_transfer', city: far });
      const P = g.select('housing.pending');
      expect(P.options.refuse).toBe(true);
      expect(P.options.commute).toBeUndefined(); // 편도 150분 넘으면 매일 통근 불가
      expect(P.options.rent_out).toBeTruthy();
      const c2 = g.select('events.pending').find((e) => e.id === 'evt_home_move');
      g.dispatch('events.choose', { uid: c2.uid, choice: 'rent_out' });
      expect(g.select('housing.summary').rented_out).toBeTruthy();
      expect(g.select('housing.rentalIncome')).toBeGreaterThan(0);
      expect(g.select('housing.residence').city).toBe(far);
    }
  });
});

describe('돈(14.12-3·5·7)', () => {
  it('실수령: 세전이 높을수록 실효율이 높다', () => {
    const B = data.balance.money;
    expect(taxRate(B, 3000)).toBeLessThan(taxRate(B, 10000));
    expect(takeHome(B, 3000)).toBeGreaterThan(2500);
    expect(takeHome(B, 3000)).toBeLessThan(2800);
  });

  it('부족분 순서: 예적금 → 주식 → 부모 가구 지원 → 신용대출', () => {
    const g = male(5);
    g.runUntil((s) => s.time.age >= 24, { maxTurns: 9000, auto: true });
    const S = g.state.money;
    S.savings = 100;
    S.stocks = 50;
    const cash = g.select('economy.person').cash;
    g.dispatch('economy.adjustCash', { amount: -cash - 120 });
    g.dispatch('money.cover');
    expect(S.savings).toBe(0);
    expect(S.stocks).toBeCloseTo(30, 0);
    g.dispatch('economy.adjustCash', { amount: -500 });
    g.state.economy.households.hero.comp.financial = 0;
    g.dispatch('money.cover');
    expect(S.loans.credit).toBeGreaterThan(0);
  });

  it('투자 비율: 정하면 바로 나눈다(합 1)', () => {
    const g = male(5);
    g.runUntil((s) => s.time.age >= 24, { maxTurns: 9000, auto: true });
    g.dispatch('economy.adjustCash', { amount: 1000 });
    const liquid = g.select('money.liquid');
    g.dispatch('money.setRatio', { cash: 1, savings: 2, stock: 1 });
    const s = g.select('money.summary');
    expect(s.ratio.savings).toBeCloseTo(0.5);
    expect(s.cash + s.savings + s.stocks).toBeCloseTo(liquid, -1);
    expect(s.stocks).toBeGreaterThan(0);
  });

  it('대출 한도: 소득이 없으면 전세·주담대 0, 신용은 최소 한도', () => {
    const g = male(5);
    g.runUntil((s) => s.time.age >= 19, { maxTurns: 9000, auto: true });
    const L = data.balance.money.loans;
    expect(g.select('money.loanLimit', { kind: 'jeonse', deposit: 10000, gross: 0 })).toBe(0);
    expect(g.select('money.loanLimit', { kind: 'mortgage', price: 30000, gross: 0 })).toBe(0);
    expect(g.select('money.loanLimit', { kind: 'credit', gross: 0 })).toBe(L.credit_min);
    expect(g.select('money.loanLimit', { kind: 'mortgage', price: 30000, gross: 5000 })).toBeLessThanOrEqual(30000 * L.ltv.first);
  });

  it('청약 가점: 무주택·납입 기간이 길수록 높고, 당첨 확률은 지역 컷에 따라 다르다', () => {
    const g = male(5);
    g.runUntil((s) => s.time.age >= 35, { maxTurns: 12000, auto: true });
    g.dispatch('money.openSubscription');
    g.state.money.subscription.since = { year: g.state.time.date.year - 8, month: 1, day: 1 };
    const sc = g.select('money.subscriptionScore');
    expect(sc.paid).toBeGreaterThan(5);
    expect(g.select('money.subscriptionChance', '지방 중소도시')).toBeGreaterThan(g.select('money.subscriptionChance', '서울 강남권'));
  });
});
