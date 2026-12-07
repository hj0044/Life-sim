// 주인공 생성 로직. 각 시스템의 initState가 자기 영역이 없을 때 여기 함수를 부른다.
// 지금은 시드 랜덤(data/balance.json gen). 세션 4에서 부모 유전으로 바꿀 때 이 파일만 교체하면 된다.
// 모든 함수: (ctx, ...입력) => 순수 데이터. 랜덤은 ctx.rng만.
import { clamp } from '../core/curves.js';

const roll = (ctx, { mean, sd, min, max }) => Math.round(clamp(ctx.rng.normal(mean, sd), min, max));

export function rollSex(ctx) {
  return ctx.rng.chance(ctx.data.balance.gen.female_ratio) ? 'F' : 'M';
}

/** { [statId]: talent } */
export function rollTalents(ctx) {
  const out = {};
  for (const def of ctx.data['defs/stats'].stats) out[def.id] = roll(ctx, ctx.data.balance.gen.talent);
  return out;
}

/** { big5: { [id]: 0~100 }, tags: [...] } */
export function rollPersonality(ctx) {
  const { personality, tags: [tmin, tmax] } = ctx.data.balance.gen;
  const defs = ctx.data['defs/personality'];
  const big5 = {};
  for (const d of defs.big5) big5[d.id] = roll(ctx, personality);
  const pool = [...defs.tags];
  const tags = [];
  const n = ctx.rng.int(tmin, tmax);
  while (tags.length < n && pool.length) tags.push(pool.splice(ctx.rng.int(0, pool.length - 1), 1)[0]);
  return { big5, tags };
}

/** 성인 최종키(cm, 소수 1자리) */
export function rollAdultHeight(ctx, sex) {
  const { mean, sd } = ctx.data.balance.gen.adult_height[sex];
  return Math.round(ctx.rng.normal(mean, sd) * 10) / 10;
}

export function rollBuild(ctx) {
  return ctx.data.balance.gen.build;
}

/** 부모의 초점 배분 성향 { [activityId]: weight }. 세션 4에서 부모 성격 기반으로 교체 */
export function rollParentStyle(ctx) {
  const { spread, weights } = ctx.data.balance.focus.parent_style;
  const out = {};
  for (const [id, w] of Object.entries(weights)) {
    if (id.startsWith('_')) continue;
    out[id] = Math.round(w * (1 + ctx.rng.float(-spread, spread)) * 100) / 100;
  }
  return out;
}
