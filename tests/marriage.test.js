// 세션 8-1 결혼·부부(DESIGN 15A.11·15A.12): 규칙 순수 함수 + 흐름(약혼 → 상견례 → 결혼식 → 이혼)과 단일 출처(married는 관계에서 파생)
import { describe, it, expect } from 'vitest';
import { data, makeGame } from './helpers.js';
import { marryHazard, weddingCost, giftMoney, division, alimony, approvalScore } from '../src/engine/family/marriage-rules.js';

const B = data.balance.marriage;

describe('결혼 규칙(순수 함수)', () => {
  it('위험률: 20세 미만 0, 여성은 곡선이 앞당겨지고, 재혼은 나이 곡선을 늦춰 본다', () => {
    expect(marryHazard(B, { age: 19, sex: 'F' })).toBe(0);
    expect(marryHazard(B, { age: 28, sex: 'F' })).toBeGreaterThan(marryHazard(B, { age: 28, sex: 'M' }));
    // 50살 재혼은 같은 나이 초혼보다 높다(평균 재혼 연령이 초혼보다 약 15년 늦음)
    expect(marryHazard(B, { age: 50, sex: 'M', remarry: true })).toBeGreaterThan(marryHazard(B, { age: 50, sex: 'M' }));
  });
  it('결혼 비용: 항목 합 = 총액, 하객 × 식대는 예식장에, 계층이 높을수록 비싸다', () => {
    const a = weddingCost(B, { wealth: 3, guests: 200 });
    expect(a.total).toBe(Object.values(a.items).reduce((x, y) => x + y, 0));
    expect(a.items.hall).toBe(Math.round(B.wedding.items.hall * B.wedding.wealth_mult[2]) + Math.round(200 * B.wedding.meal));
    expect(weddingCost(B, { wealth: 5, guests: 200 }).total).toBeGreaterThan(a.total);
    expect(weddingCost(B, { wealth: 1, guests: 200 }).total).toBeLessThan(a.total);
  });
  it('축의금: 친밀 구간별 금액, 내가 갔던 결혼식이면 더, 기준 미만은 안 온다', () => {
    const g = giftMoney(B, [{ intimacy: 90 }, { intimacy: 40, favor: 1 }, { intimacy: 0 }]);
    expect(g.guests).toBe(2);
    expect(g.amount).toBe(B.gifts.tiers[0][1] + B.gifts.tiers[1][1] + B.gifts.favor_bonus);
  });
  it('재산 분할: 결혼 전 각자 몫은 그대로, 혼인 중 늘어난 몫만 비율로 — 비율은 50% ± 소득 비중', () => {
    const d = division(B, { net: 30000, heroPre: 5000, spousePre: 3000, heroShare: 0.5 });
    expect(d.marital).toBe(22000);
    expect(d.ratio).toBe(0.5);
    expect(d.toSpouse).toBe(3000 + 11000);
    const rich = division(B, { net: 30000, heroPre: 5000, spousePre: 3000, heroShare: 1 });
    expect(rich.ratio).toBeCloseTo(B.divorce.base_ratio + B.divorce.swing);
    expect(rich.toSpouse).toBeLessThan(d.toSpouse);
    // 혼인 중 재산이 줄었으면 손실을 나눠 지고, 줄 돈은 0 아래로 가지 않는다
    expect(division(B, { net: 1000, heroPre: 5000, spousePre: 3000 }).toSpouse).toBe(0);
  });
  it('위자료는 결혼 연수 띠, 상견례 점수는 0~100', () => {
    expect(alimony(B, 2)).toBe(B.divorce.alimony[0][1]);
    expect(alimony(B, 40)).toBe(B.divorce.alimony.at(-1)[1]);
    expect(approvalScore(B, { classGap: 9, ageGap: 30, jobless: true, eduGap: 5 })).toBe(0);
    expect(approvalScore(B, {})).toBe(B.approval.base);
  });
});

/** 29살까지 자동 → 아는 이성 한 명을 연인으로 */
function withLover(seed = 8642) {
  const g = makeGame(seed);
  g.runUntil((s) => s.time.age >= 29, { maxTurns: 100000, auto: true });
  while (g.blocked()) for (const p of [...g.select('events.pending')]) g.dispatch('events.auto', { uid: p.uid });
  if (g.state.marriage.stage === 'married') g.dispatch('marriage.divorce', { kind: 'agreement' });
  const sex = g.select('profile.sex');
  let id = g.select('relations.ids').find((x) => g.select('relations.get', x)?.flags.includes('dating'));
  if (!id) {
    id = g.select('relations.ids').find((x) => {
      const r = g.select('relations.get', x);
      const b = g.select('npc.brief', x);
      return r?.recall === 'active' && !r.conflict && b && b.gender !== sex && b.age >= 20 && g.select('npc.role', x)?.group !== 'family' && (g.select('npc.role', x)?.axes ?? []).includes('romance');
    });
    g.dispatch('relations.change', { id, romance_stage: 'lover', romance: 50, trust: 40, intimacy: 40, cause: 'event', ref: 'test' });
  }
  return { g, id };
}
const marry = (g, id) => {
  g.dispatch('marriage.engage', { id });
  for (let i = 0; i < 3 && g.state.marriage.pending; i++) g.dispatch('marriage.decide', { choice: 'force' });
  g.state.events.pending = [];
  g.dispatch('marriage.wedding', {});
  g.state.events.pending = [];
};

describe('결혼 흐름과 단일 출처', () => {
  it('약혼 → 결혼식: 관계 단계·전역 married 플래그는 관계에서 파생, 비용은 분담대로 정산', () => {
    const { g, id } = withLover();
    expect(id).toBeTruthy();
    g.dispatch('marriage.engage', { id });
    expect(g.select('relations.get', id).flags).toContain('engaged');
    for (let i = 0; i < 3 && g.state.marriage.pending; i++) g.dispatch('marriage.decide', { choice: 'force' });
    const prep = g.select('marriage.prep');
    expect(prep.cost.total).toBe(Object.values(prep.cost.items).reduce((a, b) => a + b, 0));
    expect(Object.values(prep.split).reduce((a, b) => a + b, 0)).toBe(prep.cost.total);
    g.state.events.pending = [];
    g.dispatch('marriage.wedding', {});
    expect(g.state.marriage.stage).toBe('married');
    expect(g.select('relations.get', id).flags).toContain('married');
    expect(g.state.flags).toContain('married');
    const w = g.state.log.findLast((e) => e.type === 'family_wedding');
    expect(w).toMatchObject({ id: 'first', npc: id, total_won: prep.cost.total });
  });

  it('이혼: 관계 단절(이혼)로 married가 빠지고 전 배우자, 재산 분할만큼 낸다', () => {
    const { g, id } = withLover();
    marry(g, id);
    const before = g.select('money.netWorth');
    g.dispatch('marriage.divorce', { kind: 'lawsuit', fault: 'hero' });
    const r = g.select('relations.get', id);
    expect(r.flags).not.toContain('married');
    expect(r.flags).toContain('ex_spouse');
    expect(g.state.flags).not.toContain('married');
    expect(g.state.marriage).toMatchObject({ stage: null, partner: null });
    expect(g.state.marriage.count.divorces).toBe(1);
    const d = g.state.log.findLast((e) => e.type === 'family_divorced');
    expect(d).toMatchObject({ id: 'lawsuit', fault: 'hero', alimony_won: alimony(B, 0) });
    // 낸 돈 = 분할 + 위자료 + 재판 비용(순자산 기준, 빚을 내서라도)
    expect(Math.round(before - g.select('money.netWorth'))).toBe(d.to_spouse_won + d.alimony_won + B.divorce.lawsuit_cost);
  });

  it('NPC는 같은 위험률 함수를 쓴다(marriage.hazard 선택자)', () => {
    const g = makeGame(1);
    for (const [age, sex] of [[25, 'F'], [33, 'M'], [50, 'M']]) {
      expect(g.select('marriage.hazard', { kind: 'marry', age, sex })).toBe(marryHazard(B, { age, sex }));
      expect(g.select('marriage.hazard', { kind: 'marry', age, sex, remarry: true })).toBe(marryHazard(B, { age, sex, remarry: true }));
    }
  });

  it('맞벌이는 배우자가 일할 때만, 외벌이로 바꿀 수 있다', () => {
    const { g, id } = withLover();
    marry(g, id);
    expect(g.dispatch('marriage.setIncomeMode', { mode: 'single' }).ok).toBe(true);
    expect(g.select('marriage.status').income_mode).toBe('single');
    const r = g.dispatch('marriage.setIncomeMode', { mode: 'dual' });
    expect(r.ok).toBe(!!g.state.marriage.spouse.working);
  });
});
