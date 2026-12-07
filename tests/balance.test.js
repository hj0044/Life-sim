// 밸런스 리포트 테스트: 고정 시드 N개 × 배분 4가지(공부형/운동형/놀기형/자동)를 35세까지 돌려 목표 범위를 검사한다.
// 시드 수: BALANCE_SEEDS (기본 12). 전체 리포트: npm run balance (시드 40개, 표 출력)
import { describe, it, expect, beforeAll } from 'vitest';
import { report, formatReport } from './balance-report.js';

const SEEDS = Number(process.env.BALANCE_SEEDS ?? 12);
const AGE = 35;

// 목표 (balance.json / defs 조정 기준)
export const TARGETS = {
  focused: [0.8, 0.95], // 꾸준히 초점을 준 능력치: 재능의 80~95%
  unfocused: [0.3, 0.5], // 거의 안 준 능력치: 30~50% (외모 제외)
  autoAll: [0.45, 0.8], // 자동 배분은 골고루 → 다 같이 90% 가까이 가면 안 됨
  study: { stressMin: 55, happinessMax: 45 }, // 공부 몰빵: 스트레스↑ 행복↓
  play: { stressMax: 25, happinessMin: 70 }, // 놀기·휴식 위주: 반대
};

let rep;
beforeAll(() => {
  rep = report({ seeds: SEEDS, untilAge: AGE });
  console.log(formatReport(rep, { seeds: SEEDS, untilAge: AGE }));
}, 600000);

const inRange = (x, [lo, hi]) => x >= lo && x <= hi;
const pct = (x) => `${(x * 100).toFixed(1)}%`;

describe(`밸런스 리포트 (시드 ${SEEDS}개, ${AGE}세)`, () => {
  for (const key of ['study', 'exercise', 'play']) {
    it(`${key}: 집중 능력치 ${TARGETS.focused.map(pct).join('~')}, 비집중 ${TARGETS.unfocused.map(pct).join('~')}`, () => {
      const r = rep[key];
      expect(inRange(r.focused, TARGETS.focused), `${r.name} 집중 ${pct(r.focused)}`).toBe(true);
      expect(inRange(r.unfocused, TARGETS.unfocused), `${r.name} 비집중 ${pct(r.unfocused)}`).toBe(true);
    });
  }

  it('자동 배분은 전체 평균이 한쪽으로 몰리지 않는다', () => {
    expect(inRange(rep.auto.all, TARGETS.autoAll), `자동 전체 ${pct(rep.auto.all)}`).toBe(true);
  });

  it('상태값이 배분에 따라 움직인다: 공부형 스트레스↑ 행복↓, 놀기형 반대', () => {
    const s = rep.study.status;
    const p = rep.play.status;
    expect(s.stress, '공부형 스트레스').toBeGreaterThanOrEqual(TARGETS.study.stressMin);
    expect(s.happiness, '공부형 행복').toBeLessThanOrEqual(TARGETS.study.happinessMax);
    expect(p.stress, '놀기형 스트레스').toBeLessThanOrEqual(TARGETS.play.stressMax);
    expect(p.happiness, '놀기형 행복').toBeGreaterThanOrEqual(TARGETS.play.happinessMin);
  });
});
