// 군 복무 규칙(DESIGN 14.12-4, 세션 7③) — 주인공·NPC 같은 순수 함수. 데이터 data/defs/military.json.
import { addMonths } from '../core/dates.js';

export const kindDef = (M, id) => M.kinds.find((k) => k.id === id) ?? null;
export const planDef = (M, id) => M.plans.find((p) => p.id === id) ?? null;

/** 병역 판정: 건강 z(9.1) × health_weight + 잡음 → 등급 정의 { id, grade, name, kind } */
export function judge(M, healthZ, noise) {
  const w = M.health_weight;
  const z = w * healthZ + Math.sqrt(Math.max(0, 1 - w * w)) * noise;
  const sorted = [...M.grades].sort((a, b) => a.z_max - b.z_max);
  return sorted.find((g) => z <= g.z_max) ?? sorted.at(-1);
}

/** 입대 학년도: 계획(plan)과 학적·출생 연도로. minYear보다 이르면 minYear */
export function startYear(plan, { birthYear, entry, years, minYear = -Infinity }) {
  let y;
  if (plan.after_university_year != null && entry != null) y = entry + plan.after_university_year;
  else if (plan.after_graduation && entry != null) y = entry + years;
  else y = birthYear + (plan.age ?? 20);
  return Math.max(y, minYear);
}

/** 복무 기간 { start, end, kind } */
export function windowFor(M, kind, year) {
  const start = { year, month: M.start_month, day: 1 };
  return { start, end: addMonths(start, kindDef(M, kind).months), kind };
}

/** 대학생 입대 시기 자동 뽑기(가중치) — NPC·자동 결정 공통 */
export function drawPlan(M, student, draw) {
  const list = M.plans.filter((p) => !!p.student === !!student);
  const sum = list.reduce((s, p) => s + p.weight, 0);
  let acc = 0;
  for (const p of list) {
    acc += p.weight / sum;
    if (draw < acc) return p;
  }
  return list.at(-1);
}

/**
 * NPC(또는 시뮬레이션) 복무: { start, end, kind } | 'exempt' | null(대상 아님).
 * input { sex, birthYear, entry(대학 입학 학년도|null), years, healthZ }, draws { judge(정규), plan(0~1) }
 */
export function militaryFor(M, { sex, birthYear, entry = null, years = 4, healthZ = 0 }, draws) {
  if (!M || sex !== M.sex) return null;
  const g = judge(M, healthZ, draws.judge);
  if (g.kind === 'exempt') return 'exempt';
  const plan = drawPlan(M, entry != null, draws.plan);
  return windowFor(M, g.kind, startYear(plan, { birthYear, entry, years, minYear: birthYear + M.judge_age }));
}
