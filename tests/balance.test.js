// 밸런스 리포트 테스트: 고정 시드 N개 × 배분 4가지(공부형/운동형/놀기형/자동)를 35세까지 돌려 목표 범위를 검사한다.
// 시드 수: BALANCE_SEEDS (기본 12), 이벤트 리포트 BALANCE_EVENT_SEEDS (기본 20, 0→80세), 가정환경 리포트 BALANCE_HOUSEHOLD_SEEDS (기본 10000, 가족 생성만).
// 전체 리포트: npm run balance (시드 40개, 표 출력)
import { describe, it, expect, beforeAll } from 'vitest';
import { report, formatReport, eventReport, formatEventReport, AGE_BANDS, householdReport, formatHouseholdReport, rareClassReport, formatSocialRow } from './balance-report.js';

const SEEDS = Number(process.env.BALANCE_SEEDS ?? 12);
const EVENT_SEEDS = Number(process.env.BALANCE_EVENT_SEEDS ?? 20);
const HOUSEHOLD_SEEDS = Number(process.env.BALANCE_HOUSEHOLD_SEEDS ?? 10000);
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
  // 가정환경(가족 생성, 현실 목표 대략값 — DESIGN 11.4)
  household: {
    metro: [0.45, 0.55], // 수도권 출생
    seoul: [0.14, 0.2], // 서울 출생
    decile: [0.07, 0.13], // 각 소득분위 비율
    top1: [0.005, 0.015], // 상위 1%(0.1% 포함)
    top01: [0, 0.003],
    localElite: [0.002, 0.01], // 지역 유지 약 0.5%
    chaebol: [0, 0.001], // 재벌급 약 0.01%
    own: [0.5, 0.64], // 자가 약 57%
    jeonse: [0.1, 0.2], // 전세 약 15%
    monthly: [0.18, 0.28], // 월세 약 23%
    apt: [0.5, 0.7], // 아파트 거주 50% 이상
    seoulOwnBelow: 0.05, // 서울 자가율은 전국보다 이만큼 이상 낮게
    dual: [0.42, 0.58], // 맞벌이 약 50%
    selfEmployed: [0.15, 0.26], // 부모 자영업 약 20%
    onlyChild: [0.4, 0.5], // 외동 40% 이상
    single: [0.05, 0.09], // 한부모 약 7%
    talentCorr: [0.2, 0.4], // 부모 소득(로그) ↔ 주인공 재능 평균
    gangnamIncomeMin: 1.3, // 서울 강남권 평균 소득 ≥ 지방 중소도시 × 1.3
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

it('일반 표본이 희소한 재벌급도 초등·성인 친구와 연인 동질성 목표를 충족한다', () => {
  const seeds = 16;
  const { sampled, rank, row } = rareClassReport({ seeds });
  console.log(`희소 계층 ${rank} — 자연 생성 시드 ${sampled}개: ${formatSocialRow(row)}`);
  expect(sampled).toBe(seeds);
  expect(inRange(row.elementary.same / row.elementary.total, [0.4, 0.55])).toBe(true);
  expect(inRange(row.adult.same / row.adult.total, [0.6, 0.8])).toBe(true);
  expect(row.romance.same / row.romance.total).toBeGreaterThanOrEqual(0.7);
}, 120000);

describe(`이벤트 리포트 (시드 ${EVENT_SEEDS}개, 0→80세)`, () => {
  const T = TARGETS.events;
  it(`평생 연애 ${T.romanceMean.join('~')}회, 0회 판 ${pct(T.romanceZeroMax)} 이하, 첫 연애 15~30세 ${pct(T.firstLoveIn15to30Min)} 이상`, () => {
    expect(inRange(ev.romance.mean, T.romanceMean), `연애 평균 ${ev.romance.mean}`).toBe(true);
    expect(ev.romance.zeroShare, '연애 0회 판').toBeLessThanOrEqual(T.romanceZeroMax);
    expect(ev.romance.firstIn15to30, '첫 연애 15~30세').toBeGreaterThanOrEqual(T.firstLoveIn15to30Min);
  });

  it('동질성: 초등·성인 같은 계층 친구와 같은·인접 계층 연인 비율이 목표 범위에 든다', () => {
    const { elementary, adult, romance } = ev.society.all;
    expect(inRange(elementary.same / elementary.total, [0.4, 0.55]), '초등 같은 계층 친구').toBe(true);
    expect(inRange(adult.same / adult.total, [0.6, 0.8]), '성인 같은 계층 친구').toBe(true);
    expect(romance.same / romance.total, '연인 같은·인접 계층').toBeGreaterThanOrEqual(0.7);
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

describe(`가정환경 리포트 (시드 ${HOUSEHOLD_SEEDS}개)`, () => {
  const T = TARGETS.household;
  let hh;
  beforeAll(() => {
    hh = householdReport({ seeds: HOUSEHOLD_SEEDS });
    console.log(formatHouseholdReport(hh));
  }, 120000);

  it('출생지: 수도권·서울 비율', () => {
    expect(inRange(hh.birth.metro, T.metro), `수도권 ${pct(hh.birth.metro)}`).toBe(true);
    expect(inRange(hh.birth.seoul, T.seoul), `서울 ${pct(hh.birth.seoul)}`).toBe(true);
  });

  it('소득분위·구간·계층 비율, 지역별 평균 소득', () => {
    hh.deciles.forEach((x, i) => expect(inRange(x, T.decile), `${i + 1}분위 ${pct(x)}`).toBe(true));
    expect(inRange(hh.tiers.top1, T.top1), `상위 1% ${pct(hh.tiers.top1)}`).toBe(true);
    expect(inRange(hh.tiers.top01, T.top01), `상위 0.1% ${pct(hh.tiers.top01)}`).toBe(true);
    expect(inRange(hh.classes.local_elite, T.localElite), `지역 유지 ${pct(hh.classes.local_elite)}`).toBe(true);
    expect(inRange(hh.classes.chaebol, T.chaebol), `재벌급 ${pct(hh.classes.chaebol)}`).toBe(true);
    expect(hh.regionIncome['서울 강남권'], '강남권 평균 소득').toBeGreaterThanOrEqual(hh.regionIncome['지방 중소도시'] * T.gangnamIncomeMin);
  });

  it('주거·맞벌이·자영업·외동·한부모 비율', () => {
    expect(inRange(hh.tenure.own, T.own), `자가 ${pct(hh.tenure.own)}`).toBe(true);
    expect(inRange(hh.tenure.jeonse, T.jeonse), `전세 ${pct(hh.tenure.jeonse)}`).toBe(true);
    expect(inRange(hh.tenure.monthly, T.monthly), `월세 ${pct(hh.tenure.monthly)}`).toBe(true);
    expect(inRange(hh.apt, T.apt), `아파트 ${pct(hh.apt)}`).toBe(true);
    expect(hh.seoulOwn, '서울 자가율').toBeLessThanOrEqual(hh.tenure.own - T.seoulOwnBelow);
    expect(inRange(hh.dual, T.dual), `맞벌이 ${pct(hh.dual)}`).toBe(true);
    expect(inRange(hh.selfEmployed, T.selfEmployed), `자영업 ${pct(hh.selfEmployed)}`).toBe(true);
    expect(inRange(hh.onlyChild, T.onlyChild), `외동 ${pct(hh.onlyChild)}`).toBe(true);
    expect(inRange(hh.single, T.single), `한부모 ${pct(hh.single)}`).toBe(true);
  });

  it('부모 소득 ↔ 주인공 재능 상관계수, 소득·자산 엇갈린 조합도 나온다', () => {
    expect(inRange(hh.talentCorr, T.talentCorr), `상관 ${hh.talentCorr.toFixed(3)}`).toBe(true);
    expect(hh.lowIncomeOwnHome, '소득 낮고 자가').toBeGreaterThan(0.03);
    expect(hh.highIncomeBigDebt, '소득 높은데 부채 큼').toBeGreaterThan(0.01);
  });
});
