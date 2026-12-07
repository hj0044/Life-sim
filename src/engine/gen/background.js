import { generateName, protagonistBirthYear } from './names.js';
import { generateFamily } from './family.js';
import { generateHousehold, householdDefaults } from './household.js';
import { inheritHeight, inheritTalents, rollSex, randomPersonality } from './protagonist.js';
import { clamp } from '../core/curves.js';

export function generateBackground(ctx, { id, city, generation, gender = rollSex(ctx), ageOffset, rank }) {
  const config = ctx.data.balance.social_affinity;
  const classId = Object.keys(config.rank_by_class).find((key) => config.rank_by_class[key] === rank) ?? 'normal';
  const env = { city, family_class: classId, ...config.background.rank_environments[rank - 1] };
  let home = generateHousehold(ctx, env);
  if (classId === 'normal' && home.wealth !== rank) {
    // 지정한 분위·자산 추첨이 경계를 넘으면 그 계층의 대표값을 쓴다.
    home = { ...home, ...householdDefaults(ctx.data, { wealth: rank, region: home.region, type: home.type }), wealth: rank, city: home.city, province: home.province };
  }
  const family = generateFamily(ctx, null, home);
  const parents = Object.values(family.members).filter((member) => ['mother', 'father'].includes(member.role));
  const inherit = ctx.data.balance.family.inherit;
  const personality = randomPersonality(ctx);
  for (const key of Object.keys(personality.big5)) {
    const mid = (parents[0].personality.big5[key] + parents[1].personality.big5[key]) / 2;
    personality.big5[key] = Math.round(clamp(mid * inherit.personality_mix + personality.big5[key] * (1 - inherit.personality_mix), 0, 100));
  }
  const { members, pending, ...backgroundHome } = family;
  return {
    id, gender, generation, age_offset: ageOffset,
    name: generateName(ctx, gender, protagonistBirthYear(ctx) - ageOffset, { surname: family.surname }),
    adult_height: inheritHeight(ctx, parents, gender, ctx.rng.normal(0, inherit.height_sd)),
    talents: inheritTalents(ctx, parents, () => ctx.rng.normal(0, inherit.talent_sd)),
    personality: personality.big5,
    traits: personality.tags,
    family: backgroundHome,
    image_id: null,
  };
}
