// 결혼 규칙(순수 함수, DESIGN 15A.12 — 세션 8-1). 주인공 커플과 NPC가 같은 함수를 쓴다(15A.11-1·3).
// 금액은 만 원, 수치는 balance.marriage(B).
import { interp, clamp } from '../core/curves.js';

/** 결혼(청혼) 연 위험률: base(나이 + 성별 이동) × 재혼 배율 */
export function marryHazard(B, { age, sex, remarry = false }) {
  const H = B.hazard;
  if (age < H.min_age) return 0;
  return interp(H.base, age - (H.age_shift?.[sex] ?? 0) - (remarry ? H.remarry_age_shift ?? 0 : 0)) * (remarry ? H.remarry : 1);
}

/** 관계 질(연애·신뢰) → 배율 [min, max] */
export function quality(B, rel) {
  const Q = B.hazard.quality;
  const v = (Math.max(0, rel?.romance ?? 0) / Q.romance + Math.max(0, rel?.trust ?? 0) / Q.trust) / 2;
  return clamp(v, Q.min, Q.max);
}

/** NPC 부부 연 이혼 위험률(결혼 연수) */
export const npcDivorceHazard = (B, years) => interp(B.npc_divorce.curve, Math.max(0, years));

/** 상견례 점수 0~100 { classGap, ageGap, jobless, eduGap, agreeable(−1~1 양가 평균) } */
export function approvalScore(B, { classGap = 0, ageGap = 0, jobless = false, eduGap = 0, agreeable = 0 }) {
  const A = B.approval;
  const s = A.base - Math.abs(classGap) * A.class_gap - Math.max(0, Math.abs(ageGap) - A.age_free) * A.age_gap
    - (jobless ? A.jobless : 0) - Math.abs(eduGap) * A.edu_gap + agreeable * A.agreeable;
  return Math.round(clamp(s, 0, 100));
}

/** 결혼 비용(주거 제외) { items: { id: 금액 }, guests, total } — wealth 1~5, region 이름, guests = 하객 수 */
export function weddingCost(B, { wealth = 3, region, guests = 0 }) {
  const W = B.wedding;
  const mult = (W.wealth_mult[clamp(Math.round(wealth), 1, W.wealth_mult.length) - 1] ?? 1) * (W.region_mult[region] ?? 1);
  const items = {};
  for (const [k, v] of Object.entries(W.items)) items[k] = Math.round(v * mult);
  items.hall += Math.round(guests * W.meal);
  return { items, guests, total: Object.values(items).reduce((a, b) => a + b, 0) };
}

/** 축의금: 내 사람 [{ intimacy, favor }] → { guests, amount } */
export function giftMoney(B, people) {
  const G = B.gifts;
  let guests = 0;
  let amount = 0;
  for (const p of people) {
    if ((p.intimacy ?? 0) < G.min_intimacy) continue;
    const tier = G.tiers.find(([min]) => p.intimacy >= min);
    guests++;
    amount += (tier?.[1] ?? 0) + ((p.favor ?? 0) > 0 ? G.favor_bonus : 0);
  }
  return { guests, amount };
}

/** 배우자 세전 연봉(만 원): 학력 base × 나이 곡선 */
export function spouseGross(B, { age, college }) {
  const S = B.spouse;
  return Math.round((college ? S.gross.college : S.gross.none) * interp(S.age_curve, age));
}

/** 배우자 결혼 전 저축 */
export function spouseSavings(B, { age, working }) {
  return Math.round(Math.max(0, age - 24) * (working ? B.spouse.save_per_year.work : B.spouse.save_per_year.idle));
}

/**
 * 재산 분할: 내 몫 = 결혼 전 내 몫 + 혼인 중 늘어난 순자산 × 내 비율. 지금 순자산(net, 부부 재산을 주인공 명의로 합쳐 둔 값)에서 상대에게 줄 돈.
 * { net, heroPre, spousePre, heroShare(소득 비중 0~1) } → { marital, ratio, toSpouse }
 */
export function division(B, { net, heroPre, spousePre, heroShare = 0.5 }) {
  const D = B.divorce;
  const marital = net - heroPre - spousePre;
  const ratio = clamp(D.base_ratio + (heroShare - 0.5) * 2 * D.swing, 0, 1);
  const toSpouse = marital >= 0 ? spousePre + marital * (1 - ratio) : Math.max(0, spousePre + marital / 2);
  return { marital: Math.round(marital), ratio: Math.round(ratio * 100) / 100, toSpouse: Math.max(0, Math.round(Math.min(toSpouse, Math.max(0, net)))) };
}

/** 외도 위자료(만 원) — 결혼 연수 띠 */
export const alimony = (B, years) => (B.divorce.alimony.find(([y]) => years <= y) ?? B.divorce.alimony.at(-1))[1];
