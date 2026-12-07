// 가족 생성(DESIGN 11.4): 부모 2명을 주인공 세팅(집안 형편·지역)에 맞춰 만든다.
// 부모 재능·성격·키는 balance.gen 분포, 나이는 balance.family.parent_age_at_birth,
// 직업 이름은 data/defs/family.json jobs[형편]. 주인공은 이 부모에서 유전된다(gen/protagonist.js).
import { randomTalents, randomPersonality, randomAdultHeight } from './protagonist.js';
import { rollSpec, rollDev } from './people.js';

export function generateFamily(ctx) {
  const F = ctx.data['defs/family'];
  const B = ctx.data.balance.family;
  const surname = ctx.rng.weighted(F.surnames).name;
  const wealth = ctx.rng.weighted(F.wealth).level;
  const region = ctx.rng.weighted(F.regions).id;
  const members = {};
  for (const sex of ['M', 'F']) {
    const role = F.roles[sex];
    const id = `fam_${role}`;
    const sn = sex === 'M' ? surname : ctx.rng.weighted(F.surnames).name;
    const given = ctx.rng.pick(F.given[sex]);
    members[id] = {
      id,
      role,
      gender: sex,
      name: sn + given,
      age_at_birth: rollSpec(ctx, B.parent_age_at_birth[sex]),
      talents: randomTalents(ctx),
      dev: rollDev(ctx, B.parent_value_ratio),
      personality: randomPersonality(ctx),
      adult_height: randomAdultHeight(ctx, sex),
      job: ctx.rng.pick(F.jobs[String(wealth)]),
    };
  }
  return { surname, wealth, region, type: '양부모', members };
}
