// 개인 궁합(DESIGN 10.4 affinity + compat_tags, 세션 6.5): 만날 때 주인공·상대 성격 조합 규칙으로 정한다.
// 규칙은 data/defs/relations.json compat.rules(조건식, 그 사람 스코프). 잡음은 balance.relations.affinity.noise_sd.
import { checkIn, scopeOf } from '../core/scope.js';
import { compare } from '../core/conditions.js';
import { clamp } from '../core/curves.js';

/** { affinity, tags } */
export function rollCompat(ctx, defs, A, id) {
  const tags = [];
  let sum = 0;
  for (const rule of defs.compat.rules) {
    if (!checkIn(ctx, id, rule.when)) continue;
    tags.push(rule.id);
    sum += rule.affinity ?? 0;
  }
  const affinity = Math.round(clamp(1 + sum + ctx.rng.normal(0, A.noise_sd ?? 0), A.min, A.max) * 100) / 100;
  return { affinity, tags };
}

/**
 * 조건식 trait_pair: 주인공과 스코프 인물의 Big5 비교.
 * { "trait_pair": { "openness": { "diff": "<=12" }, "extraversion": { "both": ">=60" } } }
 * 키: both(둘 다) · either(한쪽이라도) · diff(차이의 절댓값) · me(주인공) · them(상대)
 */
export function traitPair(state, arg, ctx) {
  const id = scopeOf(ctx);
  const them = id ? ctx.select('npc.big5', id) : null;
  if (!them) return false;
  for (const [trait, spec] of Object.entries(arg)) {
    const a = ctx.select('personality.trait', trait);
    const b = them[trait];
    if (a == null || b == null) return false;
    for (const [k, s] of Object.entries(spec)) {
      let ok;
      switch (k) {
        case 'both': ok = compare(a, s) && compare(b, s); break;
        case 'either': ok = compare(a, s) || compare(b, s); break;
        case 'diff': ok = compare(Math.abs(a - b), s); break;
        case 'me': ok = compare(a, s); break;
        case 'them': ok = compare(b, s); break;
        default: throw new Error(`trait_pair: 알 수 없는 키 '${k}'`);
      }
      if (!ok) return false;
    }
  }
  return true;
}
