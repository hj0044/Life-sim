// 인물(부모·NPC) 공통 생성 도구. 랜덤은 ctx.rng만. 결과는 순수 데이터.
import { generateName, protagonistBirthYear } from './names.js';
import { clamp, interp } from '../core/curves.js';

export const round1 = (n) => Math.round(n * 10) / 10;

/** 정규분포 값을 [min, max]로 자른다(round=true면 정수) */
export function rollSpec(ctx, { mean, sd, min = -Infinity, max = Infinity }, round = true) {
  const v = clamp(ctx.rng.normal(mean, sd), min, max);
  return round ? Math.round(v) : v;
}

/** 나이별 능력 상한 비율(age_curves.capacity) */
export function capRatio(ctx, def, age) {
  return interp(ctx.data.age_curves.capacity[def.capacity], age);
}

/** 능력치별 발달 비율 { stat: 0~1 } — 현재값 = 재능 × 나이 상한 × 비율 */
export function rollDev(ctx, spec) {
  const out = {};
  for (const def of ctx.data['defs/stats'].stats) out[def.id] = Math.round(rollSpec(ctx, spec, false) * 100) / 100;
  return out;
}

/** 나이·재능·발달 비율 → 현재 능력치 { stat: 값(소수 1자리) } */
export function currentStats(ctx, talents, dev, age) {
  const out = {};
  for (const def of ctx.data['defs/stats'].stats) {
    out[def.id] = round1((talents[def.id] ?? 0) * capRatio(ctx, def, Math.max(0, age)) * (dev?.[def.id] ?? 0.6));
  }
  return out;
}

/** 계열(또는 능력치) 재능 평균 */
export function talentOf(ctx, talents, id) {
  const defs = ctx.data['defs/stats'].stats;
  if (talents[id] != null) return talents[id];
  const ids = defs.filter((d) => d.group === id).map((d) => d.id);
  if (!ids.length) throw new Error(`unknown stat or group '${id}'`);
  return ids.reduce((s, k) => s + (talents[k] ?? 0), 0) / ids.length;
}

/** 성격 계수 보정 Π(1 + coef × (값-50)/50) */
export function traitMod(big5, mods = {}) {
  let m = 1;
  for (const [trait, coef] of Object.entries(mods)) m *= 1 + (coef * ((big5[trait] ?? 50) - 50)) / 50;
  return Math.max(0, m);
}

export function talentFactor(value, coefficient) {
  return Math.max(0, 1 + coefficient * (value - 50) / 50);
}

/** 배경 인물 이름(즉석 생성 — 저장하지 않는 사람용) */
export function backgroundName(ctx, sex, birthYear = protagonistBirthYear(ctx)) {
  return generateName(ctx, sex, birthYear);
}
