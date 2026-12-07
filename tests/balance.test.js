// 밸런스 리포트 테스트: 고정 시드 N개 × 배분 4가지(공부형/운동형/놀기형/자동)를 35세까지 돌려 목표 범위를 검사한다.
// 시드 수: BALANCE_SEEDS (기본 12), 이벤트 리포트 BALANCE_EVENT_SEEDS (기본 20, 0→80세). 전체 리포트: npm run balance (시드 40개, 표 출력)
import { describe, it, expect, beforeAll } from 'vitest';
import { report, formatReport, eventReport, formatEventReport, AGE_BANDS } from './balance-report.js';

const SEEDS = Number(process.env.BALANCE_SEEDS ?? 12);
const EVENT_SEEDS = Number(process.env.BALANCE_EVENT_SEEDS ?? 20);
const AGE = 35;

// 목표 (balance.json / defs 조정 기준)
export const TARGETS = {
  focused: [0.8, 0.95], // 꾸준히 초점을 준 능력치: 재능의 80~95%
  unfocused: [0.3, 0.5], // 거의 안 준 능력치: 30~50% (외모 제외)
  autoAll: [0.45, 0.8], // 자동 배분은 골고루 → 다 같이 90% 가까이 가면 안 됨
  study: { stressMin: 60, stressMax: 80, happinessMax: 45 }, // 공부 몰빵: 스트레스 60~80(부담 누적 포함) 행복↓
  play: { stressMax: 25, happinessMin: 70 }, // 놀기·휴식 위주: 반대
  // 이벤트(0→80세 자동 진행)
  events: {
    romanceMean: [2, 5], // 평생 연애(연인 단계 진입) 평균 횟수
    romanceZeroMax: 0.3, // 연애 0회 판 비율 상한
    firstLoveIn15to30Min: 0.7, // 첫 연애가 15~30세인 비율 하한
    maxPerLife: 12, // 어떤 이벤트도 평생 평균 이 횟수를 넘지 않는다
    chance: [0.15, 0.9], // 선택지별 평균 성공 확률
    bands: { preschool: [3, 15], elementary: [8, 30], secondary: [15, 50], twenties: [10, 60], thirties: [5, 45], middle_age: [5, 45], senior: [3, 40] },
  },
};

let rep;
let ev;
beforeAll(() => {
  rep = report({ seeds: SEEDS, untilAge: AGE });
  console.log(formatReport(rep, { seeds: SEEDS, untilAge: AGE }));
  ev = eventReport({ seeds: EVENT_SEEDS, untilAge: 80 });
  console.log(formatEventReport(ev));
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
    expect(s.stress, '공부형 스트레스 상한').toBeLessThanOrEqual(TARGETS.study.stressMax);
    expect(s.happiness, '공부형 행복').toBeLessThanOrEqual(TARGETS.study.happinessMax);
    expect(p.stress, '놀기형 스트레스').toBeLessThanOrEqual(TARGETS.play.stressMax);
    expect(p.happiness, '놀기형 행복').toBeGreaterThanOrEqual(TARGETS.play.happinessMin);
  });
});

describe(`이벤트 리포트 (시드 ${EVENT_SEEDS}개, 0→80세)`, () => {
  const T = TARGETS.events;
  it(`평생 연애 ${T.romanceMean.join('~')}회, 0회 판 ${pct(T.romanceZeroMax)} 이하, 첫 연애 15~30세 ${pct(T.firstLoveIn15to30Min)} 이상`, () => {
    expect(inRange(ev.romance.mean, T.romanceMean), `연애 평균 ${ev.romance.mean}`).toBe(true);
    expect(ev.romance.zeroShare, '연애 0회 판').toBeLessThanOrEqual(T.romanceZeroMax);
    expect(ev.romance.firstIn15to30, '첫 연애 15~30세').toBeGreaterThanOrEqual(T.firstLoveIn15to30Min);
  });

  it('모든 이벤트가 한 번 이상 뜨고, 어떤 이벤트도 평생 평균 maxPerLife를 넘지 않는다', () => {
    expect(ev.never, '한 번도 안 뜬 이벤트').toEqual([]);
    const over = Object.entries(ev.perEvent).filter(([, n]) => n > T.maxPerLife);
    expect(over, '너무 자주 반복').toEqual([]);
  });

  it('나이대별 이벤트 수가 목표 범위', () => {
    for (const b of AGE_BANDS) expect(inRange(ev.bands[b.id], T.bands[b.id]), `${b.name} ${ev.bands[b.id].toFixed(1)}`).toBe(true);
  });

  it(`선택지별 평균 성공 확률 ${T.chance.map(pct).join('~')}`, () => {
    const bad = ev.checks.filter((c) => !inRange(Math.round(c.chance * 1000) / 1000, T.chance)).map((c) => `${c.key} ${pct(c.chance)}`);
    expect(bad).toEqual([]);
  });
});
