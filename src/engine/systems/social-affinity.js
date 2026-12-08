// 계층·생활권 유사성. 개인 간 궁합(relations.affinity)과는 별개다.
import { compare } from '../core/conditions.js';
import { scopeOf } from '../core/scope.js';

const config = (data) => data.balance.social_affinity;
// 사회적 배경: 고정된 출신 배경(home.social — economy, 연간 가계 결산이 움직이는 값과 별개)이 있으면 그 값을 본다
const S = (home, key) => (home.social && home.social[key] !== undefined ? home.social[key] : home[key]);
export const socialRank = (data, home) => config(data).rank_by_class[S(home, 'class')] ?? S(home, 'wealth');
export const socialStage = (data, age) => config(data).stages.find((stage) => age < stage.age) ?? config(data).stages.at(-1);

function parentFields(home) {
  return [].concat(typeof home.parents_job_field === 'string' ? home.parents_job_field : Object.values(home.parents_job_field ?? {})).filter(Boolean);
}

export function socialAffinity(data, a, b, age, sameInstitution = false) {
  if (!a || !b) return 0;
  const stage = socialStage(data, age);
  const rankA = socialRank(data, a);
  const rankB = socialRank(data, b);
  const fieldsA = parentFields(a);
  const fieldsB = parentFields(b);
  const includes = fieldsA.some((field) => fieldsB.includes(field));
  const assets = (Number(!!S(a, 'tenure') && S(a, 'tenure') === S(b, 'tenure')) + (1 - Math.abs((S(a, 'asset_pct') ?? 0.5) - (S(b, 'asset_pct') ?? 0.5)))) / 2;
  const possible = stage.class + stage.city + stage.institution + stage.jobs + stage.assets + stage.network;
  const observed = stage.class / (1 + Math.abs(rankA - rankB))
    + stage.city * Number(!!a.city && a.city === b.city)
    + stage.institution * Number(sameInstitution)
    + stage.jobs * Number(includes)
    + stage.assets * assets
    + stage.network * Math.min(S(a, 'network') ?? 0, S(b, 'network') ?? 0);
  return possible ? observed / possible : 0;
}

function between(state, ctx, id) {
  const hero = ctx.select('family.social');
  const other = ctx.select('npc.home', id);
  const institution = ctx.select('affiliation.of').institution_id;
  const shared = !!institution && institution === ctx.select('affiliation.of', id).institution_id;
  return socialAffinity(ctx.data, hero, other, state.time?.age ?? 0, shared);
}

export default {
  id: 'socialAffinity',
  order: 398,
  schemas: {
    'balance.social_affinity': {
      type: 'object', required: ['rank_by_class', 'min_cross_class', 'stages', 'background', 'romance', 'promotion', 'adult_friendship'],
    },
  },
  selectors: {
    between,
    adultFriendship(state, ctx, id) {
      const rule = config(ctx.data).adult_friendship;
      if ((state.time?.age ?? 0) < rule.min_age || ctx.select('family.isMember', id)) return null;
      const other = ctx.select('npc.home', id);
      if (!other) return null;
      const same = socialRank(ctx.data, ctx.select('family.social')) === socialRank(ctx.data, other);
      return { contact: same ? rule.same_contact : rule.cross_contact, focus: same ? rule.same_focus : rule.cross_focus };
    },
    rank(state, ctx, id) {
      const home = id ? ctx.select('npc.home', id) : ctx.select('family.social');
      return home ? socialRank(ctx.data, home) : null;
    },
  },
  conditions: {
    social_affinity(state, arg, ctx) {
      const options = arg && typeof arg === 'object' && !Array.isArray(arg);
      const id = options ? arg.target ?? scopeOf(ctx) : scopeOf(ctx);
      const spec = options ? arg.value : arg;
      return !!id && spec !== undefined && compare(between(state, ctx, id), spec);
    },
  },
};
