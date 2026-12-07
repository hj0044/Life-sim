// 주인공 생성 로직. 각 시스템의 initState가 자기 영역이 없을 때 여기 함수를 부른다.
// 세션 4: 부모(family 시스템, src/engine/gen/family.js)에서 유전한다(DESIGN 11.4).
//   재능 = 부모 평균 + N(0, inherit.talent_sd), 키 = 부모 평균 + 성별 보정 + N(0, height_sd),
//   성격 = 부모 평균 × mix + 랜덤 × (1 - mix), 부모 초점 성향 = 부모 성격·집안 형편 보정.
// 부모가 없으면(family 시스템 미등록 등) 세션 2처럼 시드 랜덤(random* 함수).
// 커스텀 생성(DESIGN 11.5): family.setup에 직접 고른 재능·성격·키가 있으면 그 값은 그대로 쓰고 나머지만 생성한다.
// 모든 함수: (ctx, ...입력) => 순수 데이터. 랜덤은 ctx.rng만.
import { clamp, interp } from '../core/curves.js';
import { rollSpec, traitMod } from './people.js';

// 유전은 함께 살지 않는 친부모(한부모·조손)도 포함
const parentsOf = (ctx) => (ctx.has('family.geneticParents') ? ctx.select('family.geneticParents') : []);
const setupOf = (ctx) => (ctx.has('family.setup') ? ctx.select('family.setup') : null);
const avg = (xs) => xs.reduce((s, x) => s + x, 0) / xs.length;

export function rollSex(ctx) {
  return ctx.rng.chance(ctx.data.balance.gen.female_ratio) ? 'F' : 'M';
}

// ── 시드 랜덤(부모 생성에도 씀) ──
export function randomTalents(ctx) {
  const out = {};
  for (const def of ctx.data['defs/stats'].stats) out[def.id] = rollSpec(ctx, ctx.data.balance.gen.talent);
  return out;
}

export function randomTags(ctx) {
  const [tmin, tmax] = ctx.data.balance.gen.tags;
  const pool = [...ctx.data['defs/personality'].tags];
  const tags = [];
  const n = ctx.rng.int(tmin, tmax);
  while (tags.length < n && pool.length) tags.push(pool.splice(ctx.rng.int(0, pool.length - 1), 1)[0]);
  return tags;
}

export function randomPersonality(ctx) {
  const big5 = {};
  for (const d of ctx.data['defs/personality'].big5) big5[d.id] = rollSpec(ctx, ctx.data.balance.gen.personality);
  return { big5, tags: randomTags(ctx) };
}

export function randomAdultHeight(ctx, sex) {
  const { mean, sd } = ctx.data.balance.gen.adult_height[sex];
  return Math.round(ctx.rng.normal(mean, sd) * 10) / 10;
}

// ── 유전(순수 계산 부분은 테스트용으로 따로 내보냄) ──
/** 부모 재능 → 자녀 재능. noise(statId) = 랜덤 편차 */
export function inheritTalents(ctx, parents, noise) {
  const { min, max } = ctx.data.balance.gen.talent;
  const out = {};
  for (const def of ctx.data['defs/stats'].stats) {
    out[def.id] = Math.round(clamp(avg(parents.map((p) => p.talents[def.id])) + noise(def.id), min, max));
  }
  return out;
}

export function inheritHeight(ctx, parents, sex, noise) {
  const { height_sex_offset } = ctx.data.balance.family.inherit;
  return Math.round((avg(parents.map((p) => p.adult_height)) + height_sex_offset[sex] + noise) * 10) / 10;
}

// ── 시스템이 부르는 함수 ──
/** { [statId]: talent } */
export function rollTalents(ctx) {
  const parents = parentsOf(ctx);
  const sd = ctx.data.balance.family.inherit.talent_sd;
  const out = parents.length ? inheritTalents(ctx, parents, () => ctx.rng.normal(0, sd)) : randomTalents(ctx);
  const chosen = setupOf(ctx)?.talents;
  if (chosen) for (const [id, v] of Object.entries(chosen)) if (v != null && id in out) out[id] = v;
  return out;
}

/** { big5: { [id]: 0~100 }, tags: [...] } */
export function rollPersonality(ctx) {
  const parents = parentsOf(ctx);
  const rnd = randomPersonality(ctx);
  const chosen = setupOf(ctx)?.personality?.big5 ?? {};
  const mix = ctx.data.balance.family.inherit.personality_mix;
  const big5 = {};
  for (const [id, v] of Object.entries(rnd.big5)) {
    if (chosen[id] != null) big5[id] = chosen[id];
    else big5[id] = parents.length ? Math.round(clamp(mix * avg(parents.map((p) => p.personality.big5[id])) + (1 - mix) * v, 0, 100)) : v;
  }
  return { big5, tags: rnd.tags };
}

/** 성인 최종키(cm, 소수 1자리) */
export function rollAdultHeight(ctx, sex) {
  const chosen = setupOf(ctx)?.adult_height;
  if (chosen != null) return chosen;
  const parents = parentsOf(ctx);
  if (!parents.length) return randomAdultHeight(ctx, sex);
  return inheritHeight(ctx, parents, sex, ctx.rng.normal(0, ctx.data.balance.family.inherit.height_sd));
}

export function rollBuild(ctx) {
  return ctx.data.balance.gen.build;
}

/** 부모의 초점 배분 성향 { [activityId]: weight } — 부모 성격 평균 × 소득분위 곡선 × 양육 방식·돌봄 배수 */
export function rollParentStyle(ctx) {
  const { weights, spread: baseSpread } = ctx.data.balance.focus.parent_style;
  const parents = parentsOf(ctx);
  const ps = ctx.data.balance.family?.parent_style;
  const spread = parents.length && ps ? ps.spread : baseSpread;
  const big5 = {};
  if (parents.length) for (const d of ctx.data['defs/personality'].big5) big5[d.id] = avg(parents.map((p) => p.personality.big5[d.id]));
  const info = parents.length && ctx.has('family.info') ? ctx.select('family.info') : null;
  const out = {};
  for (const [id, w] of Object.entries(weights)) {
    if (id.startsWith('_')) continue;
    let v = w;
    if (parents.length && ps) v *= traitMod(big5, ps.traits?.[id]);
    if (info && ps) {
      if (ps.income?.[id] && info.income_decile) v *= interp(ps.income[id], info.income_decile);
      v *= ps.home?.parenting?.[info.parenting]?.[id] ?? 1;
      v *= ps.home?.care?.[info.care]?.[id] ?? 1;
    }
    out[id] = Math.round(v * (1 + ctx.rng.float(-spread, spread)) * 100) / 100;
  }
  return out;
}
