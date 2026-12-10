// 현재 소속(DESIGN 11.6). 등록할 때만 추첨하고, 현재 학년·기관은 같은 학제로 계산한다.
import { compare } from '../core/conditions.js';
import { ageOn } from '../core/dates.js';
import { clamp, interp, curveSchema } from '../core/curves.js';
import { scopeOf } from '../core/scope.js';
import { talentFactor } from '../gen/people.js';
import { academicYear, schoolStanding } from './time.js';

const HERO = 'hero';
const NONE = Object.freeze({ type: 'none', institution_id: null, grade: null });
const config = (ctx) => ctx.data['defs/institutions'];
const cache = new WeakMap();

function campuses(ctx, city, type) {
  const records = config(ctx).institutions;
  if (!cache.has(records)) {
    const map = new Map();
    for (const school of records) {
      if (school.deprecated || school.school_type) continue; // 특수 고교·등급 대학은 교육 시스템이 고른다
      const key = `${school.city}:${school.type}`;
      if (!map.has(key)) map.set(key, []);
      map.get(key).push(school);
    }
    cache.set(records, map);
  }
  return cache.get(records).get(`${city}:${type}`) ?? [];
}

const byIdCache = new WeakMap();
function institutionById(ctx, id) {
  const records = config(ctx).institutions;
  if (!byIdCache.has(records)) byIdCache.set(records, new Map(records.map((i) => [i.id, i])));
  return byIdCache.get(records).get(id);
}

function input(state, ctx, id) {
  if (id !== HERO) return ctx.has('npc.affiliationInput') ? ctx.select('npc.affiliationInput', id) : null;
  return {
    city: ctx.select('family.city')?.id,
    care: ctx.select('family.social').care,
    birth: state.time?.birth ?? ctx.data.balance.time.start_date,
    college: ctx.has('education.college') ? ctx.select('education.college') : undefined,
    working: ctx.has('jobs.working') ? ctx.select('jobs.working') : undefined,
    retired: ctx.has('jobs.retired') ? ctx.select('jobs.retired') : undefined, // 정년 퇴직 뒤 소속 '은퇴'(세션 7 검수 S7-09 — 전: 무직)
    hero: true,
  };
}

function drawsCollege(ctx, draw) {
  const rule = ctx.data['defs/npc'].life_events.find((entry) => entry.kind === 'college');
  if (draw == null || !rule || rule.deprecated) return 'no';
  const { stat, coef } = rule.talent_mod ?? {};
  const isStat = ctx.data['defs/stats'].stats.some((entry) => entry.id === stat);
  const talent = !stat ? 50 : isStat ? ctx.select('stats.talent', stat) : ctx.select('stats.group', stat).talent;
  return draw < (rule.chance ?? 1) * talentFactor(talent, coef ?? 0) ? 'yes' : 'no';
}

function standing(ctx, student, date, draws) {
  const cal = ctx.data.calendar.school;
  const rule = config(ctx).rules;
  const age = ageOn(student.birth, date);
  if (age < 0) return NONE;
  // 교육 시스템(세션 6): 특수 고교·재수·군 복무·대학은 교육 기록으로. false = 학생 아님(대학 추첨 안 함)
  const edu = student.edu;
  if (edu) return edu;
  const school = schoolStanding(cal, student.birth.year, date);
  if (school.stage) return { type: school.id, grade: school.grade };
  if (school.id === 'preschool') {
    const preschool = rule.childhood.find((option) => age >= option.min_age
      && draws.care < (option.care?.[student.care] ?? option.chance));
    return { type: preschool?.type ?? 'none', grade: null };
  }
  const firstUniversity = student.birth.year + cal.entry_year_offset + cal.stages.reduce((years, stage) => years + stage.years, 0);
  const year = academicYear(cal, date) - firstUniversity;
  if (edu === undefined && year >= 0 && year < rule.university_years) {
    const college = student.college ?? (student.hero ? drawsCollege(ctx, draws.college) : 'no');
    if (college === 'yes') return { type: 'university', grade: year + 1 };
  }
  if (student.retired) return { type: 'retired', grade: null };
  const working = student.working ?? draws.work < interp(rule.work_chance, age);
  return { type: working ? 'work' : 'unemployed', grade: null };
}

function affiliation(state, ctx, id = HERO, date = state.time?.date ?? ctx.data.balance.time.start_date) {
  const student = input(state, ctx, id);
  const draws = state.affiliation?.draws[id];
  if (!student || !draws) return NONE;
  if (ctx.has('education.standing')) student.edu = ctx.select('education.standing', id, date);
  const { type, grade, institution_id: fixed } = standing(ctx, student, date, draws);
  const institutions = fixed ? [] : campuses(ctx, student.city, type);
  let campus = fixed ? institutionById(ctx, fixed) : undefined;
  if (institutions.length) {
    const rule = config(ctx).rules;
    const academic = rule.academic[type];
    const district = ctx.data['defs/regions'].cities.find((city) => city.id === student.city)?.school ?? 0;
    const score = draws.admissions[type] ?? 50;
    const chance = academic ? clamp(academic.base + district * academic.school + score * academic.score, 0, 1) : rule.campus_chance[type];
    const index = Number(institutions.length > 1 && draws.school < chance) + draws.transfers;
    campus = institutions[index % institutions.length];
  }
  const classCount = config(ctx).rules.classes[type];
  const origin = { type, institution_id: campus?.id ?? null, grade };
  if (classCount && campus && grade != null) origin.class = 1 + (Math.floor(draws.room * classCount) + grade - 1) % classCount;
  return origin;
}

function register(state, ctx, id) {
  if (state.affiliation.draws[id]) return;
  state.affiliation.draws[id] = {
    care: ctx.rng.float(), school: ctx.rng.float(), room: ctx.rng.float(), work: ctx.rng.float(), transfers: 0, admissions: {},
  };
  // 기존 시드로 살아가는 인물의 소속은 저장된 학급 추첨값으로 복원할 수 있다.
  if (id === HERO) state.affiliation.draws[id].college = ctx.rng.float();
}

function admit(state, ctx, id) {
  const draws = state.affiliation.draws[id];
  if (!draws) return;
  const { type } = affiliation(state, ctx, id);
  if (!config(ctx).rules.academic[type] || draws.admissions[type] != null) return;
  const score = id === HERO ? ctx.select('stats.group', 'intellect').value : ctx.select('npc.academicScore', id);
  draws.admissions[type] = score ?? 50;
}

const institutionType = ['daycare', 'kindergarten', 'elementary', 'middle', 'high', 'university'];
const extraLabels = ['retake', 'military'];
const str = { type: 'string' };
const probability = { type: 'number', min: 0, max: 1 };
const count = { type: 'integer', min: 1 };
const ruleSchema = {
  type: 'object', required: ['childhood', 'university_years', 'academic', 'campus_chance', 'classes', 'work_chance', 'labels'],
  properties: {
    childhood: {
      type: 'array', items: { type: 'object', required: ['type', 'min_age', 'chance'], properties: {
        type: { type: 'string', enum: ['daycare', 'kindergarten'] },
        min_age: count, chance: probability, care: { type: 'object', values: probability },
      } },
    },
    university_years: count,
    academic: {
      type: 'object', values: { type: 'object', required: ['base', 'school', 'score'], values: { type: 'number' } },
    },
    campus_chance: { type: 'object', values: probability },
    classes: { type: 'object', values: count },
    work_chance: curveSchema,
    labels: { type: 'object', required: ['none', 'work', 'unemployed', 'retired', ...institutionType, ...extraLabels], values: str },
  },
};

export default {
  id: 'affiliation',
  order: 399,
  schemas: {
    'defs/institutions': {
      type: 'object', required: ['rules', 'institutions'],
      properties: {
        rules: ruleSchema,
        institutions: {
          type: 'array',
          items: { type: 'object', required: ['id', 'type', 'city', 'name'], properties: {
            id: { type: 'string', id: 'institution' }, type: { type: 'string', enum: institutionType },
            city: { type: 'string', ref: 'city' }, name: str,
            school_type: { type: 'string', ref: 'school_type' }, tier: { type: 'string', ref: 'university_tier' }, deprecated: { type: 'boolean' },
          } },
        },
      },
    },
    'real/institutions': {
      type: 'object', optional: true, required: ['names'],
      properties: { names: { type: 'object', keyRef: 'institution', values: str } },
    },
  },
  initState(state, ctx) {
    state.affiliation ??= { draws: {} };
    register(state, ctx, HERO);
    for (const id of Object.keys(state.npc?.people ?? {})) register(state, ctx, id);
    for (const member of ctx.select('family.members')) register(state, ctx, member.id);
  },
  on: {
    date_changed(state, { from, to }, ctx) {
      const school = ctx.data.calendar.school;
      if (academicYear(school, from) === academicYear(school, to)) return;
      for (const id of Object.keys(state.affiliation.draws)) admit(state, ctx, id);
    },
    npc_met(state, { id }, ctx) {
      register(state, ctx, id);
      admit(state, ctx, id);
    },
    npc_life_event(state, { id, kind }, ctx) {
      if (kind === 'college') admit(state, ctx, id);
    },
    school_transferred(state) {
      state.affiliation.draws[HERO].transfers++;
    },
  },
  actions: { register: (state, { id }, ctx) => register(state, ctx, id) },
  selectors: {
    of: (state, ctx, id) => affiliation(state, ctx, id),
    institution(state, ctx, id) {
      const school = institutionById(ctx, id);
      if (!school) return null;
      const name = ctx.data['real/institutions']?.names[id];
      return name ? { ...school, name } : school;
    },
  },
  conditions: {
    affiliation(state, arg, ctx) {
      const person = affiliation(state, ctx, scopeOf(ctx) ?? HERO);
      if (typeof arg === 'string' || Array.isArray(arg)) return [].concat(arg).includes(person.type);
      return Object.entries(arg).every(([key, value]) => ['grade', 'class'].includes(key)
        ? person[key] != null && compare(person[key], value) : [].concat(value).includes(person[key]));
    },
    same_institution(state, arg, ctx) {
      const id = typeof arg === 'string' ? arg : scopeOf(ctx);
      if (!id) return false;
      const own = affiliation(state, ctx).institution_id;
      const same = !!own && own === affiliation(state, ctx, id).institution_id;
      return typeof arg === 'boolean' ? same === arg : same;
    },
  },
};
