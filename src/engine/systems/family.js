// family: 주인공의 가족·가정환경(state.family). order 2: 주인공 능력치·성격·키(order 5~320)보다 먼저 부모를 만들어 유전에 쓴다.
//
// state.family = {
//   surname, wealth(1~5 요약), region(5분류), type('양부모'|'한부모'|'조손'),
//   city, province, class, network, income_decile, income_tier, income_pct, monthly_income(원), asset_pct, net_assets(원), debt(원),
//   housing, tenure, dual_income, primary_earner, parents_employment, parents_edu, parents_job_field,
//   siblings: { older, younger }, parenting, mood, care, grandparents_live_with, constitution, pet, support: { tuition, marriage, housing }(원),
//   members: { [id]: 가족 인물 }, pending: [{ at, member }](태어날 동생), transfers, turn_slots(이번 턴 초점 칸, 일시),
//   setup: null | { mode: 'points'|'free', ... }(커스텀 생성 선택, 자유 모드 표시)
// }
// 생성: gen/family.js·gen/household.js. 커스텀: newGame({ preset: { family: { setup } } }) → setup 검사(gen/custom.js) 후 생성.
// 영향(전부 data/balance.json family): 성장기 상태값·부모 친밀(home_effects), 초점 활동 성장 보너스(env.growth), 부모 자동 배분(parent_style).
// 다른 시스템은 액션(status.change, relations.change, stats.grow)과 버스(npc_met)로만 건드린다.
import { generateName } from '../gen/names.js';
import { generateFamily } from '../gen/family.js';
import { incomeFromMonthly, assetPctOf, wealthOf, supportOf, cityById, citiesOf, householdDefaults, MANWON } from '../gen/household.js';
import { checkSetup } from '../gen/custom.js';
import { compare } from '../core/conditions.js';
import { interp, curveSchema } from '../core/curves.js';
import { daysBetween, addDays } from '../core/dates.js';
import { scopeOf } from '../core/scope.js';

const weightList = (itemProps, required) => ({
  type: 'array',
  items: { type: 'object', required: [...required, 'weight'], properties: { ...itemProps, weight: { type: 'number', min: 0 } } },
});
const idList = (extra = {}) => ({ type: 'array', items: { type: 'object', required: ['id', 'name'], properties: { id: { type: 'string' }, name: { type: 'string' }, ...extra } } });
const range = { type: 'array', items: { type: 'number' }, custom: (v) => (v.length === 2 && v[0] <= v[1] ? null : '[최소, 최대]') };
const pareto = { type: 'object', required: ['min', 'alpha', 'max'], properties: { min: { type: 'number' }, alpha: { type: 'number', min: 0.1 }, max: { type: 'number' } } };
const decileRules = (valueKey) => ({ type: 'array', items: { type: 'object', required: ['decile', valueKey], properties: { decile: range, [valueKey]: { type: 'object', values: { type: 'number', min: 0 } } } } });
const REGIONS = ['서울 강남권', '서울 비강남', '수도권', '지방 광역시', '지방 중소도시'];
const regionMult = { type: 'object', values: { type: 'number', min: 0 }, custom: (v) => Object.keys(v).filter((k) => !REGIONS.includes(k)).map((k) => `없는 지역 분류 ${k}`).join(', ') || null };
const ten = { type: 'array', items: { type: 'number', min: 0 }, custom: (v) => (v.length === 10 ? null : '10개(1~10분위)') };

/** NPC family 새 필드(docs/NPC_FIELDS.md). npcs.json의 각 인물 family에 선택으로 붙는다 */
export function npcFamilySchema(data) {
  const H = data['defs/family']?.household;
  const ids = (list) => (list ?? []).map((x) => x.id);
  const en = (list) => ({ type: 'string', enum: ids(list) });
  const R = H?.npc_rules;
  const cities = data['defs/regions']?.cities ?? [];
  // 개연성 검사(docs/NPC_FIELDS.md) — 규칙 값은 household.npc_rules
  const plausible = (f) => {
    if (!R || !f) return null;
    const errs = [];
    const city = f.city && cities.find((c) => c.id === f.city);
    if (city && f.region && city.region !== f.region) errs.push(`city ${f.city}(${city.region})가 region ${f.region}과 다름`);
    const range = R.wealth_decile[String(f.wealth)];
    if (range && f.income_decile != null && (f.income_decile < range[0] || f.income_decile > range[1])) errs.push(`wealth ${f.wealth}면 income_decile ${range[0]}~${range[1]}`);
    if (f.income_tier && f.income_tier !== 'normal' && f.income_decile != null && f.income_decile !== R.tier_needs_decile) errs.push(`income_tier ${f.income_tier}는 income_decile ${R.tier_needs_decile}에서만`);
    if (f.income_tier === 'normal' && f.income_decile === R.tier_needs_decile) errs.push(`income_decile ${R.tier_needs_decile}이면 income_tier는 top10 이상`);
    const minW = R.class_min_wealth[f.class];
    if (minW && f.wealth != null && f.wealth < minW) errs.push(`class ${f.class}는 wealth ${minW} 이상`);
    if (f.class === 'chaebol' && f.income_tier && f.income_tier !== R.chaebol_tier) errs.push(`chaebol은 income_tier ${R.chaebol_tier}`);
    if (f.dual_income && f.type && f.type !== '양부모') errs.push('dual_income은 양부모일 때만');
    return errs.length ? errs.join('; ') : null;
  };
  return {
    type: 'object',
    custom: plausible,
    properties: {
      city: { type: 'string', ref: 'city' },
      income_decile: { type: 'integer', min: 1, max: 10 },
      income_tier: en(H?.income.tiers),
      class: en(H?.classes),
      housing: en(H?.housing.types),
      tenure: { type: 'string', enum: [...new Set((H?.housing.types ?? []).flatMap((t) => Object.keys(t.tenure)))] },
      network: { type: 'number', min: 0, max: 1 },
      asset_pct: { type: 'number', min: 0, max: 1 },
      dual_income: { type: 'boolean' },
      parents_employment: { type: 'string', enum: ids(H?.employment.types) },
      parents_job_field: { type: 'string', enum: ids(H?.job_fields) },
      parents_edu: en(H?.edu.levels),
      siblings: { type: 'object', properties: { older: { type: 'integer', min: 0, max: 5 }, younger: { type: 'integer', min: 0, max: 5 } } },
      parenting: en(H?.parenting),
      mood: en(H?.mood),
      care: en(H?.care),
      grandparents_live_with: { type: 'boolean' },
      constitution: en(H?.constitution),
      pet: { type: 'string', nullable: true, enum: ids(H?.pets.list).filter(Boolean) },
    },
  };
}

const schemas = (data) => ({
  'defs/family': {
    type: 'object',
    required: ['surnames', 'given', 'wealth', 'regions', 'jobs', 'roles', 'types', 'household'],
    properties: {
      surnames: weightList({ name: { type: 'string' } }, ['name']),
      given: { type: 'object', required: ['M', 'F'], values: { type: 'array', items: { type: 'string' } } },
      wealth: weightList({ level: { type: 'integer', min: 1, max: 5 } }, ['level']),
      regions: weightList({ id: { type: 'string', id: 'region', enum: REGIONS } }, ['id']),
      jobs: {
        type: 'object',
        required: ['1', '2', '3', '4', '5'],
        values: { type: 'array', items: { type: 'string' }, custom: (v) => (v.length ? null : '직업 목록이 비었음') },
      },
      roles: { type: 'object', required: ['M', 'F'], values: { type: 'string', ref: 'npc_role' } },
      types: weightList({ id: { type: 'string', enum: ['양부모', '한부모', '조손'] }, name: { type: 'string' }, mother_p: { type: 'number', min: 0, max: 1 }, income_mult: curveSchema }, ['id', 'name']),
      household: {
        type: 'object',
        required: ['income', 'assets', 'balance_sheet', 'classes', 'wealth_summary', 'dual_income', 'employment', 'job_fields', 'none_job', 'talent_income', 'edu', 'housing', 'siblings', 'parenting', 'mood', 'care', 'grandparents', 'constitution', 'pets', 'support', 'changes', 'defaults'],
        properties: {
          income: {
            type: 'object',
            required: ['deciles', 'tiers'],
            properties: {
              deciles: { type: 'array', items: { type: 'object', required: ['decile', 'monthly'], properties: { decile: { type: 'integer' }, monthly: range } }, custom: (v) => (v.length === 9 ? null : '1~9분위 9개') },
              tiers: { type: 'array', items: { type: 'object', required: ['id', 'name'], properties: { id: { type: 'string', enum: ['normal', 'top10', 'top1', 'top01'] }, p: { type: 'number', min: 0, max: 1 }, pareto, free_only: { type: 'boolean' } } } },
            },
          },
          assets: {
            type: 'object',
            required: ['corr', 'deciles', 'tiers', 'levels'],
            properties: {
              corr: { type: 'number', min: -1, max: 1 },
              deciles: { type: 'array', items: { type: 'object', required: ['decile', 'net'], properties: { net: range } }, custom: (v) => (v.length === 9 ? null : '1~9분위 9개') },
              tiers: { type: 'array', items: { type: 'object', required: ['id', 'pareto'], properties: { id: { type: 'string', enum: ['top10', 'top1', 'top01'] }, pareto } } },
              levels: { type: 'array', items: { type: 'object', required: ['id', 'name', 'pct'], properties: { pct: range } } },
            },
          },
          balance_sheet: {
            type: 'object',
            required: ['components', 'age_coef', 'head_age_dist', 'luck_age_shift', 'home', 'mortgage', 'jeonse_loan', 'financial', 'realty', 'business', 'credit', 'debt_cap_years', 'primary_share', 'rules', 'composition', 'small', 'npc_head_age_offset'],
            properties: {
              components: { type: 'array', items: { type: 'object', required: ['id', 'name', 'side'], properties: { id: { type: 'string', id: 'asset_component' }, side: { type: 'string', enum: ['asset', 'debt'] }, real: { type: 'boolean' } } } },
              age_coef: curveSchema,
              luck_age_shift: curveSchema,
              rules: { type: 'array', items: { type: 'object', required: ['id', 'asset_type'], properties: { id: { type: 'string' }, asset_type: { type: 'string', enum: ['realty', 'business'] }, realty_required: { type: 'boolean' }, min_asset_pct: { type: 'number', min: 0, max: 1 }, rent_share: range } } },
              composition: { type: 'array', items: { type: 'object', required: ['id', 'share', 'name'], properties: { id: { type: 'string', ref: 'asset_component' }, share: { type: 'number', min: 0, max: 1 } } } },
            },
          },
          classes: { type: 'array', items: { type: 'object', required: ['id', 'name'], properties: { id: { type: 'string', enum: ['normal', 'local_elite', 'chaebol'] }, rate: { type: 'number', min: 0, max: 1 }, region_mult: regionMult, asset_pct: range, assets: pareto, realty: pareto, asset_type: { type: 'string', enum: ['realty', 'business'] }, keep_asset_pct: { type: 'number', min: 0, max: 1 }, min_decile: { type: 'integer', min: 1, max: 10 }, tier: { type: 'string', enum: ['top01'] } } } },
          wealth_summary: { type: 'object', required: ['income_weight', 'cuts'], properties: { income_weight: { type: 'number', min: 0, max: 1 }, cuts: { type: 'array', items: { type: 'number' }, custom: (v) => (v.length === 4 ? null : 'wealth 1~5 경계 4개') }, hysteresis: { type: 'number', min: 0, max: 0.2 }, income_age: curveSchema } },
          dual_income: { type: 'object', required: ['p'], properties: { p: curveSchema } },
          employment: { type: 'object', required: ['types', 'primary', 'second', 'primary_father_p'], properties: { types: idList(), primary: decileRules('weights'), second: decileRules('weights'), primary_father_p: { type: 'number', min: 0, max: 1 } } },
          job_fields: { type: 'array', items: { type: 'object', required: ['id', 'name', 'weight', 'jobs'], properties: { id: { type: 'string', id: 'job_field' }, weight: curveSchema, talents: { type: 'object', keyRef: 'stat', values: { type: 'number' } }, region_mult: regionMult, edu_min: { type: 'string', enum: ['high', 'college', 'grad'] }, jobs: { type: 'array', items: { type: 'object', required: ['name', 'decile'], properties: { name: { type: 'string' }, decile: range, asset_type: { type: 'string', enum: ['realty', 'business'] } } } } } } },
          talent_income: { type: 'object', required: ['z_max', 'coef'], properties: { coef: { type: 'object', keyRef: 'stat', values: { type: 'number' } } } },
          edu: { type: 'object', required: ['levels', 'by_decile', 'intellect_coef'], properties: { levels: idList(), by_decile: decileRules('weights') } },
          housing: { type: 'object', required: ['types', 'tenures'], properties: { types: { type: 'array', items: { type: 'object', required: ['id', 'name', 'tenure', 'base', 'asset'], properties: { id: { type: 'string', id: 'housing' }, asset: curveSchema, region: regionMult, tenure: { type: 'object', values: { type: 'number', min: 0 } } } } }, tenures: idList() } },
          siblings: { type: 'object', required: ['count', 'older_p', 'gap', 'titles'], properties: { count: weightList({ n: { type: 'integer', min: 0 } }, ['n']) } },
          parenting: weightList({ id: { type: 'string' }, name: { type: 'string' }, traits: { type: 'object', keyRef: 'big5', values: { type: 'number' } }, decile: curveSchema }, ['id', 'name']),
          mood: weightList({ id: { type: 'string' }, name: { type: 'string' }, traits: { type: 'object', keyRef: 'big5', values: { type: 'number' } }, decile: curveSchema }, ['id', 'name']),
          care: { type: 'array', items: { type: 'object', required: ['id', 'name', 'weight'], properties: { weight: { type: 'object', required: ['single', 'dual', 'alone'], values: { type: 'number', min: 0 } } } } },
          constitution: weightList({ id: { type: 'string' }, name: { type: 'string' } }, ['id', 'name']),
          pets: { type: 'object', required: ['list', 'housing_mult'], properties: { list: weightList({ id: { type: 'string', nullable: true }, name: { type: 'string' } }, ['name']) } },
          support: { type: 'object', values: { type: 'any' } },
          changes: { type: 'object', values: { type: 'any' } },
        },
      },
    },
  },
  'defs/regions': {
    type: 'object',
    required: ['provinces', 'cities'],
    properties: {
      provinces: { type: 'array', items: { type: 'object', required: ['id', 'name'], properties: { id: { type: 'string', id: 'province' } } } },
      cities: {
        type: 'array',
        items: {
          type: 'object',
          required: ['id', 'name', 'province', 'region', 'pop', 'school', 'housing', 'jobs', 'income_weights'],
          properties: {
            id: { type: 'string', id: 'city' },
            province: { type: 'string', ref: 'province' },
            region: { type: 'string', enum: REGIONS },
            pop: { type: 'number', min: 0 },
            school: { type: 'integer', min: 1, max: 5 },
            housing: { type: 'integer', min: 1, max: 5 },
            jobs: { type: 'integer', min: 1, max: 5 },
            income_weights: ten,
          },
        },
      },
    },
  },
  'balance.family': {
    type: 'object',
    required: ['parent_age_at_birth', 'inherit', 'parent_value_ratio', 'parent_style', 'reverse', 'env', 'home_effects'],
    properties: {
      inherit: {
        type: 'object',
        required: ['talent_sd', 'height_sd', 'height_sex_offset', 'personality_mix'],
        properties: { personality_mix: { type: 'number', min: 0, max: 1 }, talent_sd: { type: 'number', min: 0 }, height_sd: { type: 'number', min: 0 } },
      },
      reverse: { type: 'object', required: ['talent_w', 'talent_sd', 'personality_w', 'height_sd'], properties: { talent_w: { type: 'number', min: 0, max: 1 }, personality_w: { type: 'number', min: 0, max: 1 } } },
      env: {
        type: 'object',
        required: ['growth', 'opportunity'],
        properties: {
          growth: { type: 'array', items: { type: 'object', required: ['when', 'activities', 'bonus'], properties: { when: { type: 'condition' }, activities: { type: 'array', items: { type: 'string', enum: (data['defs/focus']?.activities ?? []).map((a) => a.id) } }, bonus: { type: 'number', min: 0 } } } },
          opportunity: curveSchema,
          opportunity_tier: { type: 'object', values: { type: 'number', min: 0 } },
        },
      },
      home_effects: {
        type: 'object',
        required: ['rules', 'start'],
        properties: {
          rules: { type: 'array', items: { type: 'object', required: ['when', 'age'], properties: { when: { type: 'condition' }, age: range, status: { type: 'object', keyRef: 'status', values: { type: 'number' } }, parent_intimacy: { type: 'number' } } } },
          start: { type: 'array', items: { type: 'object', required: ['when', 'status'], properties: { when: { type: 'condition' }, status: { type: 'object', keyRef: 'status', values: { type: 'number' } } } } },
        },
      },
    },
  },
  'balance.custom': {
    type: 'object',
    required: ['talent_points', 'talent', 'free_talent', 'height_sd_range', 'free_height', 'env'],
    properties: {
      talent_points: { type: 'integer', min: 0 },
      talent: { type: 'object', required: ['base', 'min', 'max', 'refund', 'brackets'], properties: { brackets: { type: 'array', items: { type: 'object', required: ['upto', 'cost'], properties: { upto: { type: 'integer' }, cost: { type: 'number', min: 0 } } } } } },
      env: {
        type: 'object',
        required: ['points', 'max_refund', 'income_decile', 'income_tier', 'city_school', 'city_housing'],
        properties: {
          points: { type: 'integer', min: 0 },
          income_decile: { type: 'array', items: { type: 'number' }, custom: (v) => (v.length === 10 ? null : '10개(1~10분위)') },
          city_school: { type: 'array', items: { type: 'number' }, custom: (v) => (v.length === 5 ? null : '학군 1~5 비용 5개') },
          city_housing: { type: 'array', items: { type: 'number' }, custom: (v) => (v.length === 5 ? null : '집값 1~5 비용 5개') },
        },
      },
    },
  },
  // NPC 가족 새 필드(선택). npc 시스템의 npcs 스키마와 별개로 family 쪽에서 검사한다
  'npcs.npcs': {
    type: 'array',
    optional: true,
    items: { type: 'object', properties: { family: npcFamilySchema(data) } },
    // 지역 유지·재벌급 인원 한도(household.npc_rules.class_max)
    custom: (list) => {
      const max = data['defs/family']?.household?.npc_rules?.class_max ?? {};
      const over = Object.entries(max).filter(([id, n]) => list.filter((x) => x.family?.class === id).length > n);
      return over.length ? over.map(([id, n]) => `family.class ${id}는 ${n}명까지`).join('; ') : null;
    },
  },
});

// ── 조회 ──
const fam = (state) => state.family;
const list = (v) => (Array.isArray(v) ? v : [v]);
const inList = (value, spec) => (spec === true ? value != null && value !== false : spec === false ? value == null || value === false : list(spec).includes(value));
const H = (ctx) => ctx.data['defs/family'].household;
const present = (state) => Object.values(state.family.members).filter((m) => !m.away);
const parentsHome = (state) => present(state).filter((m) => (m.role === 'father' || m.role === 'mother') && !m.apart);

/** 새 필드가 없는 기록(옛 세이브)을 기본값으로 채운다 */
function complete(state, ctx) {
  const f = state.family;
  const d = householdDefaults(ctx.data, f);
  for (const [k, v] of Object.entries(d)) if (f[k] === undefined) f[k] = v;
  f.members ??= {};
  f.pending ??= [];
  f.transfers ??= 0;
  f.setup ??= null;
  f.parents_employment ??= {};
  f.parents_edu ??= {};
  f.parents_job_field ??= {};
  f.primary_earner ??= 'father';
}

/** 상태값 변화(status 시스템 액션) */
const statusChange = (ctx, deltas) => Object.keys(deltas).length && ctx.has('status.change') && ctx.dispatch('status.change', deltas);

/** 동생 출생: 가족 인물로 추가 → relations가 npc_met으로 관계를 만든다 */
function addMember(state, ctx, m, kind) {
  state.family.members[m.id] = m;
  if (m.role === 'sibling') state.family.siblings[m.age_at_birth > 0 ? 'older' : 'younger'] = Object.values(state.family.members).filter((x) => x.role === 'sibling' && (m.age_at_birth > 0 ? x.age_at_birth > 0 : x.age_at_birth <= 0)).length;
  ctx.emit('npc_met', { id: m.id, role: m.role });
  ctx.log({ type: 'family', id: kind, npc: m.id, name: m.name, title: m.title ?? null });
}

function nextSiblingId(state) {
  let i = 1;
  while (state.family.members[`fam_sib${i}`] || state.family.pending.some((p) => p.member.id === `fam_sib${i}`)) i++;
  return `fam_sib${i}`;
}

const LADDER = ['monthly_rent', 'villa', 'jeonse_apt', 'own_apt'];

/**
 * 가정 변화(효과식 family_change). op = { kind?, income_mult, assets_add(만 원), assets_mult, debt_add(만 원), employment, mood, parenting,
 *   city, housing, transfer, sibling, divorce }. kind는 defs/family.json household.changes의 묶음(직접 준 값이 우선)
 */
function familyChange(state, op, ctx) {
  const f = state.family;
  const preset = op.kind ? H(ctx).changes[op.kind] : null;
  if (op.kind && !preset) throw new Error(`family_change: 없는 kind '${op.kind}'`);
  const o = { ...(preset ?? {}), ...op };
  const before = { income_decile: f.income_decile, mood: f.mood, city: f.city, housing: f.housing, type: f.type };
  const econ = ctx.has('economy.change'); // 세션 6.1: 소득·자산·부채는 economy 대차대조표가 바꾸고 요약을 setFinances로 돌려준다
  if (!econ && o.income_mult != null) f.monthly_income = Math.max(0, Math.round((f.monthly_income * o.income_mult) / MANWON) * MANWON);
  if (o.employment) {
    const role = typeof o.employment === 'object' ? null : f.primary_earner;
    for (const [r, t] of Object.entries(typeof o.employment === 'object' ? o.employment : { [role]: o.employment })) {
      if (f.parents_employment[r] !== undefined || f.members[`fam_${r}`]) {
        f.parents_employment[r] = t;
        if (f.members[`fam_${r}`]) f.members[`fam_${r}`].employment = t;
      }
    }
  }
  if (!econ && o.assets_mult != null) f.net_assets = Math.round((f.net_assets * o.assets_mult) / MANWON) * MANWON;
  if (!econ && o.assets_add != null) f.net_assets += o.assets_add * MANWON;
  if (!econ && o.debt_add != null) f.debt = Math.max(0, f.debt + o.debt_add * MANWON);
  if (o.mood != null) {
    const ids = H(ctx).mood.map((m) => m.id); // 화목 → 보통 → 불화 순
    f.mood = typeof o.mood === 'number' ? ids[Math.max(0, Math.min(ids.length - 1, ids.indexOf(f.mood) - o.mood))] : o.mood;
  }
  if (o.parenting) f.parenting = o.parenting;
  if (o.city) {
    let city = cityById(ctx.data, o.city);
    if (!city) {
      const cur = cityById(ctx.data, f.city);
      const cands = citiesOf(ctx.data).filter((c) => c.id !== f.city && (o.city !== 'same_region' || c.region === cur?.region));
      city = cands.length ? ctx.rng.weighted(cands, (c) => c.pop) : cur;
    }
    Object.assign(f, { city: city.id, province: city.province, region: city.region });
  }
  if (o.housing) {
    if (o.housing === 'downgrade' || o.housing === 'upgrade') {
      const i = Math.max(0, LADDER.indexOf(f.housing === 'house' ? 'villa' : f.housing));
      f.housing = LADDER[Math.max(0, Math.min(LADDER.length - 1, i + (o.housing === 'upgrade' ? 1 : -1)))];
    } else f.housing = o.housing;
    const t = H(ctx).housing.types.find((x) => x.id === f.housing);
    f.tenure = Object.entries(t.tenure).sort((a, b) => b[1] - a[1])[0][0];
  }
  if (o.transfer) {
    f.transfers += 1;
    ctx.emit('school_transferred', { city: f.city });
  }
  let left = null;
  if (o.divorce && f.type === '양부모') {
    const custody = ctx.rng.chance(ctx.data['defs/family'].types.find((t) => t.id === '한부모')?.mother_p ?? 0.5) ? 'mother' : 'father';
    left = custody === 'mother' ? 'father' : 'mother';
    const leaver = f.members[`fam_${left}`];
    if (leaver) leaver.apart = true;
    f.type = '한부모';
    f.dual_income = false;
  }
  if (o.sibling === 'younger') {
    const parents = Object.values(f.members).filter((m) => m.role === 'father' || m.role === 'mother');
    const S = H(ctx).siblings;
    const sex = ctx.rng.chance(0.5) ? 'F' : 'M';
    const base = f.pending[0]?.member ?? Object.values(f.members).find((m) => m.role === 'sibling');
    const m = {
      ...(base ?? parents[0]),
      id: nextSiblingId(state),
      role: 'sibling',
      gender: sex,
      title: S.titles.younger[sex],
      name: generateName(ctx, sex, ctx.select('time.date').year, { surname: f.surname }),
      age_at_birth: -Math.floor(ctx.has('time.ageExact') ? ctx.select('time.ageExact') : 0),
      job: null,
    };
    delete m.away;
    delete m.apart;
    addMember(state, ctx, m, 'sibling_born');
  }
  // 소득·자산이 바뀌면 분위·구간·요약 재계산(economy가 있으면 대차대조표에서 → setFinances)
  if (econ) {
    const money = {};
    for (const k of ['income_mult', 'employment', 'assets_add', 'assets_mult', 'debt_add']) if (o[k] != null) money[k] = o[k];
    ctx.dispatch('economy.change', { ...money, left });
  } else {
    Object.assign(f, incomeFromMonthly(ctx.data, f.monthly_income));
    if (f.class === 'chaebol') f.income_tier = 'top01';
    f.asset_pct = assetPctOf(ctx.data, f.net_assets);
    f.wealth = wealthOf(ctx.data, f);
    f.support = supportOf(ctx.data, f);
  }
  const changed = Object.fromEntries(Object.entries(before).filter(([k, v]) => f[k] !== v).map(([k, v]) => [k, { from: v, to: f[k] }]));
  ctx.emit('family_changed', { kind: op.kind ?? null, changed });
  if (!(o.sibling && !Object.keys(changed).length)) ctx.log({ type: 'family', id: op.kind ?? 'change', changed }); // 동생 출생만이면 sibling_born 로그 하나로
}

/**
 * 가계 결산·대차대조표 요약을 받는다(economy, 세션 6.1). 금액 원. 소득분위·구간·wealth·지원 가능액을 다시 계산하고,
 * 지역 유지·재벌급은 자산 백분위가 keep_asset_pct 아래로 떨어지면 보통 계층이 된다(계층 이동).
 * jobs: { father: { employment, job } } 부모 고용 변화(실직·은퇴·재취업)
 */
/** 결산·생성 값(가구 요약, 원)을 가정환경 기록에 반영: 소득분위·계층(keep_asset_pct 밑이면 보통)·wealth·지원 재계산 — 순수(리포트도 쓴다) */
export function applyFinances(data, f, p) {
  const classes = data['defs/family'].household.classes;
  for (const k of ['monthly_income', 'net_assets', 'debt', 'asset_pct', 'asset_type', 'social']) if (p[k] !== undefined) f[k] = p[k];
  Object.assign(f, incomeFromMonthly(data, f.monthly_income));
  const cls = classes.find((c) => c.id === f.class);
  if (cls?.keep_asset_pct != null && f.asset_pct < cls.keep_asset_pct) f.class = 'normal';
  if (f.class === 'chaebol') f.income_tier = 'top01';
  f.network = classes.find((c) => c.id === f.class)?.network ?? 0;
  // 연간 결산(economy)은 나이 보정 소득 백분위(wealth_income_pct)와 hysteresis(지난 wealth 기준)를 함께 준다
  const prev = p.hysteresis ? f.wealth : null;
  f.wealth = wealthOf(data, p.wealth_income_pct != null ? { ...f, income_pct: p.wealth_income_pct } : f, prev);
  f.support = supportOf(data, f);
  return f;
}

function setFinances(state, p, ctx) {
  const f = applyFinances(ctx.data, state.family, p);
  for (const [role, j] of Object.entries(p.jobs ?? {})) {
    const m = f.members[`fam_${role}`];
    if (f.parents_employment[role] !== undefined) f.parents_employment[role] = j.employment;
    if (m) Object.assign(m, { employment: j.employment, job: j.job ?? m.job });
  }
}

/** 경험 기회 배수(소득분위 곡선 × 상위 구간) */
function opportunity(state, ctx) {
  const E = ctx.data.balance.family.env;
  return interp(E.opportunity, state.family.income_decile) * (E.opportunity_tier?.[state.family.income_tier] ?? 1);
}

const SOCIAL_KEYS = ['wealth', 'social', 'city', 'region', 'care', 'class', 'network', 'tenure', 'asset_pct', 'parents_job_field'];
const socialMemo = new WeakMap(); // state.family → { key, out } (family.social 결과 재사용)
function sameSocialKey(key, f) {
  for (let i = 0; i < SOCIAL_KEYS.length; i++) if (key[i] !== f[SOCIAL_KEYS[i]]) return false;
  return true;
}

export default {
  id: 'family',
  order: 2,
  schemas,

  initState(state, ctx) {
    const setup = state.family?.setup ?? null;
    if (!state.family?.members) {
      if (setup) {
        const r = checkSetup(ctx.data, { ...setup, sex: setup.sex ?? state.profile?.sex });
        if (!r.ok) throw new Error(`커스텀 설정 오류: ${r.errors.join(' / ')}`);
      }
      state.family = generateFamily(ctx, setup);
    }
    complete(state, ctx);
  },

  on: {
    // 새 게임 때 한 번: 체질 등 시작 상태값
    game_started(state, payload, ctx) {
      const d = {};
      for (const r of ctx.data.balance.family.home_effects.start) if (ctx.check(r.when)) for (const [k, v] of Object.entries(r.status)) d[k] = (d[k] ?? 0) + v;
      statusChange(ctx, d);
    },
    // 이번 턴 초점 칸(성장 보너스용, date_changed에서 쓰고 지운다)
    focus_committed(state, { slots }) {
      state.family.turn_slots = slots.filter((s) => s?.kind === 'activity').map((s) => s.id);
    },
    date_changed(state, { from, to }, ctx) {
      const f = state.family;
      const days = daysBetween(from, to);
      const years = days / 365.2425;
      const age = ctx.has('time.ageExact') ? ctx.select('time.ageExact', addDays(from, Math.floor(days / 2))) : 0;
      // 동생 출생
      const heroAge = ctx.has('time.ageExact') ? ctx.select('time.ageExact', to) : 0;
      while (f.pending.length && f.pending[0].at <= heroAge) addMember(state, ctx, f.pending.shift().member, 'sibling_born');
      // 성장기 가정 요소 → 상태값·부모 친밀
      const status = {};
      let intimacy = 0;
      for (const r of ctx.data.balance.family.home_effects.rules) {
        if (age < r.age[0] || age >= r.age[1] || !ctx.check(r.when)) continue;
        for (const [k, v] of Object.entries(r.status ?? {})) status[k] = (status[k] ?? 0) + v * years;
        intimacy += (r.parent_intimacy ?? 0) * years;
      }
      statusChange(ctx, status);
      if (intimacy && ctx.has('relations.change')) for (const p of parentsHome(state)) ctx.dispatch('relations.change', { id: p.id, intimacy });
      // 형편·학군 → 초점 활동 성장 보너스(속도만, 상한은 stats가 지킨다)
      if (f.turn_slots?.length && ctx.has('stats.grow')) {
        const acts = ctx.data['defs/focus'].activities;
        for (const r of ctx.data.balance.family.env.growth) {
          if (!ctx.check(r.when)) continue;
          for (const id of f.turn_slots) {
            if (!r.activities.includes(id)) continue;
            for (const [stat, base] of Object.entries(acts.find((a) => a.id === id)?.stats ?? {})) ctx.dispatch('stats.grow', { stat, base: base * r.bonus, years, age });
          }
        }
      }
      f.turn_slots = null;
    },
  },

  selectors: {
    /** 요약: { surname, wealth(1~5), region, type, city, income_decile, income_tier, class, housing, parenting, mood, care, ... } */
    info: (state) => {
      const { members, pending, turn_slots, setup, ...rest } = state.family;
      return rest;
    },
    social(state) {
      // 사회적 배경(social_affinity): economy가 고정한 출신 배경(social — balance.economy.social_rank_age)이 있으면 그것. 결산이 움직이는 wealth·계층과 별개
      // 턴마다 수만 번 불린다 → 입력 필드가 같으면 같은 객체를 돌려준다(읽기 전용, 계산 캐시 — 세이브에 안 들어감)
      const f = state.family;
      const hit = socialMemo.get(f);
      if (hit && sameSocialKey(hit.key, f)) return hit.out;
      const { wealth, social: s, city, region, care, class: householdClass, network, tenure, asset_pct, parents_job_field } = f;
      const out = s
        ? { wealth: s.wealth, city, region, care, class: s.class, network: s.network, tenure: s.tenure, asset_pct: s.asset_pct, parents_job_field }
        : { wealth, city, region, care, class: householdClass, network, tenure, asset_pct, parents_job_field };
      socialMemo.set(f, { key: SOCIAL_KEYS.map((k) => f[k]), out });
      return out;
    },
    /** 함께 사는 부모(한부모면 1명, 조손이면 없음) */
    parents: (state) => present(state).filter((m) => m.role === 'father' || m.role === 'mother'),
    /** 유전에 쓰는 친부모 2명(같이 살지 않아도) */
    geneticParents: (state) => Object.values(state.family.members).filter((m) => m.role === 'father' || m.role === 'mother'),
    /** 가족 인물(같이 사는 사람: 부모·조부모·형제. away 제외) */
    members: (state) => present(state),
    member: (state, ctx, id) => (state.family.members[id] && !state.family.members[id].away ? state.family.members[id] : null),
    isMember: (state, ctx, id) => !!state.family.members[id] && !state.family.members[id].away,
    /** 커스텀 생성 선택(없으면 null). mode = 'free'면 자유 모드 */
    setup: (state) => state.family.setup ?? null,
    city: (state, ctx) => cityById(ctx.data, state.family.city),
    /** 경험 기회 배수(조건식 opportunity가 쓰는 값) */
    opportunity: (state, ctx) => opportunity(state, ctx),
    /** NPC 가족 정보(npcs.json family + 없는 새 필드는 기본값) */
    npcFamily: (state, ctx, id) => {
      const n = (ctx.data.npcs?.npcs ?? []).find((x) => x.id === id);
      if (!n?.family) return null;
      return { ...householdDefaults(ctx.data, n.family), ...n.family };
    },
  },

  conditions: {
    // { "city": "seoul_gangnam" } / ["a","b"] / { "school": ">=4", "region": "지방 광역시", "province": "busan" }
    city(state, arg, ctx) {
      const c = cityById(ctx.data, fam(state).city);
      if (typeof arg === 'string' || Array.isArray(arg)) return list(arg).includes(fam(state).city);
      return Object.entries(arg).every(([k, v]) => (['school', 'housing', 'jobs'].includes(k) ? compare(c?.[k] ?? 0, v) : list(v).includes(k === 'id' ? c?.id : c?.[k])));
    },
    // { "housing": "own_apt" } / ["villa","house"] / { "tenure": "own" } / { "apt": true }
    housing(state, arg, ctx) {
      if (typeof arg === 'string' || Array.isArray(arg)) return list(arg).includes(fam(state).housing);
      const t = H(ctx).housing.types.find((x) => x.id === fam(state).housing);
      return Object.entries(arg).every(([k, v]) => (k === 'apt' ? !!t?.apt === v : k === 'tenure' ? list(v).includes(fam(state).tenure) : list(v).includes(fam(state).housing)));
    },
    parenting: (state, arg) => inList(fam(state).parenting, arg),
    family_mood: (state, arg) => inList(fam(state).mood, arg),
    care: (state, arg) => inList(fam(state).care, arg),
    constitution: (state, arg) => inList(fam(state).constitution, arg),
    family_class: (state, arg) => inList(fam(state).class, arg),
    family_type: (state, arg) => inList(fam(state).type, arg),
    income_tier: (state, arg) => inList(fam(state).income_tier, arg),
    // { "pet": true }(아무거나) / false(없음) / "dog" / ["dog","cat"]
    pet: (state, arg) => inList(fam(state).pet, arg),
    income_decile: (state, arg) => compare(fam(state).income_decile, arg),
    dual_income: (state, arg) => !!fam(state).dual_income === !!arg,
    grandparents_live_with: (state, arg) => !!fam(state).grandparents_live_with === !!arg,
    // { "siblings": 0 }(외동) / ">=2"(합) / { "older": ">=1", "younger": 0 }
    siblings(state, arg) {
      const s = fam(state).siblings ?? { older: 0, younger: 0 };
      if (typeof arg !== 'object' || Array.isArray(arg)) return compare(s.older + s.younger, arg);
      return Object.entries(arg).every(([k, v]) => compare(k === 'total' ? s.older + s.younger : s[k] ?? 0, v));
    },
    // 지금 계산 중인 사람(스코프)이 같이 사는 가족인가 — 가족 역할의 접촉 규칙(defs/npc.json)에서 쓴다
    lives_together(state, arg, ctx) {
      const m = state.family.members[scopeOf(ctx)];
      return (!!m && !m.away && !m.apart) === !!arg;
    },
    // 경험 기회: { "opportunity": 0.3 } = 30% × 형편 배수(balance.family.env.opportunity)
    opportunity: (state, arg, ctx) => ctx.rng.chance(Math.min(1, arg * opportunity(state, ctx))),
  },

  actions: {
    /** 가계 요약 반영(economy만 부른다): { monthly_income, net_assets, debt(원), asset_pct, asset_type, jobs } */
    setFinances: (state, payload, ctx) => setFinances(state, payload, ctx),
  },

  effects: {
    // { "family_change": { "kind": "job_loss" } } / { "family_change": { "income_mult": 1.2, "city": "same_region" } }
    family_change: (state, arg, ctx) => familyChange(state, arg, ctx),
  },
};
