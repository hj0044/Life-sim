// 가족 생성(DESIGN 11.4·11.5): 가정환경(gen/household.js) → 부모 2명(고용·직업 분야·학력·재능·성격·키) → 가정 요소 → 조부모·형제.
// 주인공은 부모에서 유전된다(gen/protagonist.js). 랜덤 생성·커스텀 생성 모두 이 함수 하나(setup = 커스텀 선택, 없으면 전부 랜덤).
//
// 형편과 재능의 상관: 부모 재능 = N(gen.talent) + talent_income.coef × 소득 z + 직업 분야 talents.
//   → 주인공 재능(부모 평균 + 노이즈)과 부모 소득이 약하게 양의 상관(목표 0.2~0.4, tests/balance-report.js).
// 커스텀 역생성: 직접 고른 주인공 재능·성격·키가 있으면 부모를 그 값 쪽으로 당긴다(balance.family.reverse).
//
// 가족 인물(members): 같이 사는(또는 같이 살았던) 사람만 — 부모(한부모면 한 명, 조손이면 없음), 조부모(동거·양육 시), 손위 형제.
// 손아래 형제는 pending에 두고 그 나이가 되면 태어난다(family 시스템). 함께 살지 않는 친부모는 away(유전에만 씀).
import { randomTalents, randomPersonality, randomAdultHeight, inheritTalents, inheritHeight } from './protagonist.js';
import { rollSpec, rollDev, talentOf } from './people.js';
import { generateHousehold, homeFactors, rollSiblings, normInv } from './household.js';
import { generateName, protagonistBirthYear } from './names.js';
import { clamp, interp } from '../core/curves.js';

const avg = (xs) => xs.reduce((s, x) => s + x, 0) / xs.length;
const decileRule = (rules, d) => rules.find((r) => d >= r.decile[0] && d <= r.decile[1]) ?? rules[rules.length - 1];
const weightedKey = (ctx, weights) => ctx.rng.weighted(Object.entries(weights).map(([id, weight]) => ({ id, weight }))).id;

/** 주 소득자·배우자 고용 형태 { primary, father, mother } */
function rollEmployment(ctx, hh, present) {
  const E = ctx.data['defs/family'].household.employment;
  const primary = present.length === 1 ? present[0] : ctx.rng.chance(E.primary_father_p) ? 'father' : 'mother';
  const out = { primary };
  out[primary] = weightedKey(ctx, decileRule(E.primary, hh.income_decile).weights);
  const other = primary === 'father' ? 'mother' : 'father';
  out[other] = hh.dual_income ? weightedKey(ctx, decileRule(E.second, hh.income_decile).weights) : 'none';
  return out;
}

/** 고용 형태·분위·지역 → 직업 분야(무직이면 null) */
function rollField(ctx, hh, employment) {
  if (employment === 'none') return null;
  const fields = ctx.data['defs/family'].household.job_fields.filter((f) => (employment === 'self' ? f.self : !f.self_only));
  return ctx.rng.weighted(fields.map((f) => ({ f, weight: interp(f.weight, hh.income_decile) * (f.region_mult?.[hh.region] ?? 1) }))).f;
}

/** 분야 안에서 분위에 맞는 직업 이름(없으면 가장 가까운 것) */
function jobName(ctx, field, decile, employment, sex) {
  const H = ctx.data['defs/family'].household;
  if (!field) return employment === 'none' && decile >= 1 ? H.none_job[sex] : H.none_job.unemployed;
  const fit = field.jobs.filter((j) => decile >= j.decile[0] && decile <= j.decile[1]);
  if (fit.length) return ctx.rng.pick(fit).name;
  const dist = (j) => Math.min(Math.abs(decile - j.decile[0]), Math.abs(decile - j.decile[1]));
  return field.jobs.reduce((a, b) => (dist(b) < dist(a) ? b : a)).name;
}

/** 부모 재능: 형편·직업 분야 보정(역생성이면 고른 주인공 재능 쪽으로) */
export function parentTalents(ctx, z, field, heroTalents) {
  const T = ctx.data['defs/family'].household.talent_income;
  const G = ctx.data.balance.gen.talent;
  const R = ctx.data.balance.family.reverse;
  const out = {};
  for (const def of ctx.data['defs/stats'].stats) {
    const mean = G.mean + (T.coef[def.id] ?? 0) * z + (field?.talents?.[def.id] ?? 0);
    let v = rollSpec(ctx, { ...G, mean }, false);
    const hero = heroTalents?.[def.id];
    if (hero != null) v = R.talent_w * hero + (1 - R.talent_w) * v + ctx.rng.normal(0, R.talent_sd);
    out[def.id] = Math.round(clamp(v, G.min, G.max));
  }
  return out;
}

function rollEdu(ctx, decile, talents, field) {
  const E = ctx.data['defs/family'].household.edu;
  const order = E.levels.map((l) => l.id);
  const minIdx = field?.edu_min ? order.indexOf(field.edu_min) : 0;
  const intellect = talentOf(ctx, talents, 'intellect');
  const w = decileRule(E.by_decile, decile).weights;
  return ctx.rng.weighted(order.map((id, i) => ({ id, weight: i < minIdx ? 0 : w[id] * Math.max(0.05, 1 + (E.intellect_coef[id] ?? 0) * ((intellect - 50) / 50)) }))).id;
}

function reversePersonality(ctx, heroBig5) {
  const p = randomPersonality(ctx);
  if (!heroBig5) return p;
  const w = ctx.data.balance.family.reverse.personality_w;
  for (const [k, v] of Object.entries(heroBig5)) if (v != null && k in p.big5) p.big5[k] = Math.round(clamp(w * v + (1 - w) * p.big5[k], 0, 100));
  return p;
}

/** 부모 키: 고른 주인공 키가 있으면 부모 평균 ≈ 그 키 - 성별 보정 */
function parentHeights(ctx, heroSex, heroHeight) {
  if (heroHeight == null) return { M: randomAdultHeight(ctx, 'M'), F: randomAdultHeight(ctx, 'F') };
  const H = ctx.data.balance.gen.adult_height;
  const off = ctx.data.balance.family.inherit.height_sex_offset;
  const mid = heroHeight - off[heroSex];
  const d = (H.M.mean - H.F.mean) / 2;
  const n = ctx.rng.normal(0, ctx.data.balance.family.reverse.height_sd);
  const r1 = (x) => Math.round(x * 10) / 10;
  return { M: r1(mid + d + n), F: r1(mid - d - n) };
}

/** 형제 한 명(부모에서 유전) */
function sibling(ctx, parents, heroSex, { older, gap }, i) {
  const S = ctx.data['defs/family'].household.siblings;
  const B = ctx.data.balance.family;
  const sex = ctx.rng.chance(ctx.data.balance.gen.female_ratio) ? 'F' : 'M';
  const ageAtBirth = older ? gap : -gap;
  const rnd = randomPersonality(ctx);
  const big5 = {};
  for (const [k, v] of Object.entries(rnd.big5)) big5[k] = Math.round(clamp(B.inherit.personality_mix * avg(parents.map((p) => p.personality.big5[k])) + (1 - B.inherit.personality_mix) * v, 0, 100));
  return {
    id: `fam_sib${i + 1}`,
    role: 'sibling',
    gender: sex,
    title: older ? S.titles.older[heroSex][sex] : S.titles.younger[sex],
    name: generateName(ctx, sex, protagonistBirthYear(ctx) - ageAtBirth, { surname: parents.find((p) => p.role === 'father')?.name.slice(0, 1) }),
    age_at_birth: ageAtBirth,
    talents: inheritTalents(ctx, parents, () => ctx.rng.normal(0, B.inherit.talent_sd)),
    dev: rollDev(ctx, B.parent_value_ratio),
    personality: { big5, tags: rnd.tags },
    adult_height: inheritHeight(ctx, parents, sex, ctx.rng.normal(0, B.inherit.height_sd)),
    job: null,
  };
}

function grandparent(ctx, parent, sex) {
  const G = ctx.data['defs/family'].household.grandparents;
  const ageAtBirth = parent.age_at_birth + rollSpec(ctx, G.gap);
  return {
    id: sex === 'F' ? 'fam_grandma' : 'fam_grandpa',
    role: 'grandparent',
    gender: sex,
    title: sex === 'F' ? '할머니' : '할아버지',
    side: parent.role,
    name: generateName(ctx, sex, protagonistBirthYear(ctx) - ageAtBirth, { surname: sex === 'M' && parent.role === 'father' ? parent.name.slice(0, 1) : null }),
    age_at_birth: ageAtBirth,
    talents: randomTalents(ctx),
    dev: rollDev(ctx, ctx.data.balance.family.parent_value_ratio),
    personality: randomPersonality(ctx),
    adult_height: randomAdultHeight(ctx, sex),
    job: '은퇴',
  };
}

/**
 * setup: 커스텀 생성 선택({ mode, talents, personality: { big5 }, adult_height, env }) 또는 null(전부 랜덤).
 * 반환: state.family 전체(순수 데이터)
 */
export function generateFamily(ctx, setup = null, household = null) {
  const F = ctx.data['defs/family'];
  const B = ctx.data.balance.family;
  const H = F.household;
  const env = setup?.env ?? {};
  const heroSex = ctx.has('profile.sex') ? ctx.select('profile.sex') : 'M';
  const hh = household ?? generateHousehold(ctx, env);
  const surname = ctx.rng.weighted(F.surnames).name;

  // 함께 사는 부모
  const typeDef = F.types.find((t) => t.id === hh.type);
  let present = ['father', 'mother'];
  if (hh.type === '한부모') present = [ctx.rng.chance(typeDef.mother_p ?? 0.5) ? 'mother' : 'father'];
  if (hh.type === '조손') present = [];
  const employment = rollEmployment(ctx, hh, present.length ? present : ['father', 'mother']);
  const zMax = H.talent_income.z_max;
  const z = clamp(normInv(hh.income_pct), -zMax, zMax);
  const heights = parentHeights(ctx, heroSex, setup?.adult_height ?? null);

  const members = {};
  const parents = [];
  for (const sex of ['M', 'F']) {
    const role = F.roles[sex];
    const emp = employment[role];
    const field = rollField(ctx, hh, emp);
    const talents = parentTalents(ctx, z, field, setup?.talents);
    const ageAtBirth = rollSpec(ctx, B.parent_age_at_birth[sex]);
    const m = {
      id: `fam_${role}`,
      role,
      gender: sex,
      name: generateName(ctx, sex, protagonistBirthYear(ctx) - ageAtBirth, { surname: sex === 'M' ? surname : null }),
      age_at_birth: ageAtBirth,
      talents,
      dev: rollDev(ctx, B.parent_value_ratio),
      personality: reversePersonality(ctx, setup?.personality?.big5),
      adult_height: heights[sex],
      employment: emp,
      job_field: field?.id ?? null,
      edu: rollEdu(ctx, hh.income_decile, talents, field),
      job: field ? jobName(ctx, field, hh.income_decile, emp, sex) : H.none_job[emp === 'none' && role !== employment.primary ? sex : 'unemployed'],
    };
    if (!present.includes(role)) m.away = true;
    members[m.id] = m;
    parents.push(m);
  }

  const big5 = {};
  for (const d of ctx.data['defs/personality'].big5) big5[d.id] = avg(parents.map((p) => p.personality.big5[d.id]));
  const home = homeFactors(ctx, hh, big5, env);

  // 조부모: 동거하거나 키워 주면 가족 인물
  if (home.grandparents_live_with || home.care === 'grandparents') {
    const side = parents.find((p) => !p.away && p.role === (ctx.rng.chance(0.5) ? 'father' : 'mother')) ?? parents[ctx.rng.int(0, 1)];
    const gm = grandparent(ctx, side, 'F');
    members[gm.id] = gm;
    if (ctx.rng.chance(H.grandparents.grandfather_p)) {
      const gp = grandparent(ctx, side, 'M');
      members[gp.id] = gp;
    }
  }

  // 형제: 손위는 바로, 손아래는 태어날 때(pending)
  const sibs = rollSiblings(ctx, env);
  const pending = [];
  const mother = parents.find((p) => p.role === 'mother');
  sibs.forEach((s, i) => {
    const gap = s.older ? Math.min(s.gap, Math.max(1, mother.age_at_birth - 20)) : s.gap;
    const m = sibling(ctx, parents, heroSex, { ...s, gap }, i);
    if (s.older) members[m.id] = m;
    else pending.push({ at: gap, member: m });
  });

  const roleOf = (k) => Object.fromEntries(parents.filter((p) => !p.away).map((p) => [p.role, p[k]]));
  return {
    surname,
    ...hh,
    ...home,
    siblings: { older: sibs.filter((s) => s.older).length, younger: sibs.filter((s) => !s.older).length },
    primary_earner: employment.primary,
    parents_employment: roleOf('employment'),
    parents_edu: roleOf('edu'),
    parents_job_field: roleOf('job_field'),
    members,
    pending,
    transfers: 0,
    setup: setup ? { ...structuredClone(setup), mode: setup.mode === 'free' ? 'free' : 'points' } : null,
  };
}
