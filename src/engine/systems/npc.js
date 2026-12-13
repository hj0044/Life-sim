// npc: 등장 인물(DESIGN 11). 고정 코어는 data/npcs.json, 역할·등급·자율 사건 규칙은 data/defs/npc.json.
//
// state.npc = { people: { [npcId]: {
//   id, role, tier: 'core'|'side'|'background', met, met_turn, acc(마지막 계산 뒤 지난 일수),
//   dev: { stat: 발달 비율 } | null(만나기 전), life: { region, moved, partner: {name, gender, birth_year}|null, college: 'none'|'yes'|'no', done: [1회성 사건 id] }
// } } }
//
// - 새 게임: 풀에서 세대별 인원(balance.npc.cast)을 뽑고 역할(eligible 조건 통과한 것 중 가중치)을 배정 → 'background'
// - 배경 인물은 고정 데이터만 참조하고, 분기마다 만남 판정(역할 meet). 만나면 'side'(발달 비율 생성)
// - 주변 ↔ 핵심: defs/npc.json promote/demote 조건식(relation 조건 = 그 사람과의 관계), 핵심 최대 core_max
// - 등급별 계산 간격 balance.npc.interval_days(핵심 매 턴 / 주변 월 / 배경 분기)
// - 자율 사건(진학·연애·이별·이사, 취업·결혼은 구조만): 만난 인물만, 확률은 per_year·성격·재능 보정. 구조화 로그 npc_event
// - 새 인물 유입: recruit(역할) — 안 만난 배경 인물·판에 없는 풀 인물을 새 역할로 만난다(이벤트 npc.from = "new")
// - 가족(family 시스템의 부모)도 같은 인물 뷰(person)·역할 규칙(contact)을 쓴다. 가족은 항상 핵심.
// NPC 현재 능력치는 저장하지 않고 나이·재능·발달 비율로 계산한다(gen/people.js currentStats).
import { oppositeGender, protagonistBirthYear } from '../gen/names.js';
import { compare, inList, splitArg } from '../core/conditions.js';
const NPC_ARG_KEYS = ['id', 'count']; // splitArg용(같은 배열이어야 캐시가 맞는다)
import { generateBackground } from '../gen/background.js';
import { householdDefaults } from '../gen/household.js';
import { socialAffinity, socialRank, socialStage } from './social-affinity.js';
import { daysBetween } from '../core/dates.js';
import { scopeOf, withScope, checkIn } from '../core/scope.js';
import { rollDev, currentStats, talentOf, traitMod, talentFactor, backgroundName } from '../gen/people.js';

const GENERATIONS = ['peer', 'elder', 'junior'];
const VALUES = ['돈', '가족', '성공', '자유', '사랑', '안정', '재미', '명예', '정의', '관계'];
const REGIONS = ['서울 강남권', '서울 비강남', '수도권', '지방 광역시', '지방 중소도시'];
const OFFSET_RANGE = { peer: [-3, 3], elder: [20, 40], junior: [-10, -4] };
const LIFE_KINDS = ['college', 'dating', 'breakup', 'move', 'job', 'marry', 'divorce'];

const defs = (ctx) => ctx.data['defs/npc'];
const roleCache = new WeakMap(); // 역할 목록 → id별 Map
function roleDef(ctx, id) {
  const roles = defs(ctx).roles;
  let m = roleCache.get(roles);
  if (!m) {
    m = new Map();
    for (const r of roles) if (!m.has(r.id)) m.set(r.id, r); // find와 같게: 같은 id면 앞의 것
    roleCache.set(roles, m);
  }
  return m.get(id);
}
const B = (ctx) => ctx.data.balance.npc;

// 풀 데이터 id → 정의 (데이터 객체별 캐시)
const poolCache = new WeakMap();
function poolById(ctx) {
  const list = ctx.data.npcs?.npcs ?? [];
  if (!poolCache.has(list)) poolCache.set(list, new Map(list.map((n) => [n.id, n])));
  return poolCache.get(list);
}

const heroAge = (state, ctx) => (state.time ? ctx.select('time.ageExact') : 0);
const isFamily = (ctx, id) => ctx.has('family.isMember') && ctx.select('family.isMember', id);
// 풀 인물(npc_###)과 가족(fam_*)은 id가 겹치지 않는다(스키마로 강제) → 판에 있는 풀 인물이면 가족 조회를 건너뛴다
const familyOnly = (state, ctx, id) => !state.npc.people[id] && isFamily(ctx, id);

const definition = (state, ctx, id) => state.npc.people[id]?.definition ?? poolById(ctx).get(id);
const householdCache = new WeakMap();

function fixedHome(ctx, d) {
  if (!householdCache.has(ctx.data)) householdCache.set(ctx.data, new WeakMap());
  const homes = householdCache.get(ctx.data);
  if (!homes.has(d)) {
    const classDef = ctx.data['defs/family'].household.classes.find((entry) => entry.id === d.family.class);
    homes.set(d, { ...householdDefaults(ctx.data, d.family), network: classDef?.network ?? 0, ...d.family });
  }
  return homes.get(d);
}

const mergedHome = new WeakMap();
function home(state, ctx, id) {
  if (familyOnly(state, ctx, id)) return ctx.select('family.social');
  const d = definition(state, ctx, id);
  if (!d) return null;
  const base = fixedHome(ctx, d);
  const life = state.npc.people[id]?.life;
  // 연간 가계 결산(economy, 세션 6.1)을 한 번 이상 거친 NPC 가구는 결산 값(소득분위·자산 백분위)을 쓴다 — 주인공과 같은 규칙
  const econ = state.npc.people[id]?.econ ?? null;
  if (!econ && !life?.city) return base;
  // 합친 결과는 (결산 요약 객체, 이사한 도시)가 같으면 재사용한다(턴마다 수천 번 불리는 경로)
  const key = econ ?? base;
  const hit = mergedHome.get(key);
  if (hit && hit.base === base && hit.city === (life?.city ?? null)) return hit.out;
  const out = { ...base, ...(econ ?? {}), ...(life?.city ? { city: life.city, region: life.region } : {}) };
  mergedHome.set(key, { base, city: life?.city ?? null, out });
  return out;
}

function schoolOf(ctx, id) {
  const type = ctx.select('affiliation.of', id).type;
  if (['none', 'daycare', 'kindergarten'].includes(type)) return 'preschool';
  if (type === 'university') return 'college';
  return ['work', 'unemployed', 'retired'].includes(type) ? 'adult' : type;
}

/** 인물 뷰(읽기 전용, 즉석 생성). 가족·풀 인물 공통 */
function view(state, ctx, id) {
  const hAge = heroAge(state, ctx);
  if (familyOnly(state, ctx, id)) {
    const m = ctx.select('family.member', id);
    const age = m.age_at_birth + hAge;
    return {
      id, src: 'family', name: m.name, gender: m.gender, role: m.role, tier: 'core', met: true,
      generation: 'family', age, age_offset: m.age_at_birth, talents: m.talents, dev: m.dev,
      personality: m.personality, traits: m.personality.tags, adult_height: m.adult_height, job: m.job, employment: m.employment,
      life: { region: state.family.region, moved: false, partner: null, college: 'none' },
    };
  }
  const p = state.npc.people[id];
  const d = definition(state, ctx, id);
  if (!p || !d) return null;
  const age = hAge + d.age_offset;
  return {
    ...d, id, src: 'pool', role: p.role, tier: p.tier, met: p.met, age, dev: p.dev, life: p.life,
    personality: { big5: d.personality, tags: d.traits ?? [] },
  };
}

/** 엔진 내부용 가벼운 인물 뷰: 풀 인물의 고정 데이터를 통째로 복사하지 않고 규칙(조건 npc·brief·만남·자율 사건)이
 * 읽는 필드만 담는다(성격 없음 — 필요하면 definition). 화면·person 셀렉터는 view를 쓴다 */
function lite(state, ctx, id) {
  if (familyOnly(state, ctx, id)) return view(state, ctx, id);
  const p = state.npc.people[id];
  const d = p && definition(state, ctx, id);
  if (!d) return null;
  return {
    id, src: 'pool', name: d.name, gender: d.gender, generation: d.generation, age_offset: d.age_offset, talents: d.talents,
    role: p.role, tier: p.tier, met: p.met, age: heroAge(state, ctx) + d.age_offset, dev: p.dev, life: p.life,
  };
}

const allIds = (state, ctx) => [
  ...(ctx.has('family.members') ? ctx.select('family.members').map((m) => m.id) : []),
  ...Object.keys(state.npc.people),
];

/** 떠난 본업 직장의 동료·상사이고 지금 직장·알바에서 함께 일하지 않는 사람 */
function formerColleague(ctx, id) {
  if (!ctx.has('jobs.pastMembers') || !ctx.select('jobs.pastMembers').has(id)) return false;
  const now = [
    ...(ctx.has('jobs.circleMembers') ? ctx.select('jobs.circleMembers') : []),
    ...(ctx.has('partTime.circleMembers') ? ctx.select('partTime.circleMembers') : []),
  ];
  return !now.includes(id);
}

/** 필터 일치(조건식 npc · 셀렉터 list 공통) */
function matches(ctx, v, filter) {
  if (!v) return false;
  for (const k in filter) {
    const spec = filter[k];
    let ok;
    switch (k) {
      case 'id': ok = inList(spec, v.id); break;
      case 'role': ok = inList(spec, v.role); break;
      case 'group': ok = inList(spec, roleDef(ctx, v.role)?.group); break;
      case 'tier': ok = inList(spec, v.tier); break;
      case 'generation': ok = inList(spec, v.generation); break;
      case 'gender': ok = inList(spec, v.gender); break;
      case 'met': ok = v.met === spec; break;
      case 'family': ok = (v.src === 'family') === spec; break;
      case 'age': ok = compare(Math.floor(v.age), spec); break;
      case 'age_offset': ok = compare(v.age_offset, spec); break;
      case 'moved': ok = !!v.life?.moved === spec; break;
      case 'partner': ok = !!v.life?.partner === spec; break;
      // 배우자가 있는지(세션 8-1 — 연인 partner 중 결혼한 것) / 이혼·사별 뒤인지(재혼 위험률)
      case 'married': ok = !!v.life?.partner?.married === spec; break;
      case 'ever_married': ok = (v.life?.marriages ?? 0) > 0 === spec; break;
      case 'college': ok = inList(spec, v.life?.college); break;
      case 'school': ok = inList(spec, schoolOf(ctx, v.id)); break;
      // 떠난 직장에서 만난 사람(지금 함께 일하지 않음, 세션 7 검수 S7-08 — 옛 직장 동료의 자동 접촉을 끊는다)
      case 'former_colleague': ok = formerColleague(ctx, v.id) === spec; break;
      default: throw new Error(`npc 조건: 알 수 없는 키 '${k}'`);
    }
    if (!ok) return false;
  }
  return true;
}

function list(state, ctx, filter = {}) {
  return allIds(state, ctx).filter((id) => matches(ctx, lite(state, ctx, id), filter));
}

/** 접촉 규칙(역할 contact 중 처음 맞는 것) 또는 null */
function contactOf(state, ctx, id) {
  const v = lite(state, ctx, id);
  if (!v || !v.met || v.age < 0) return null;
  const role = roleDef(ctx, v.role);
  return (role?.contact ?? []).find((c) => checkIn(ctx, id, c.when)) ?? null;
}

// ── 새 게임: 등장 인물 선발·역할 배정 ──
const social = (ctx) => ctx.data.balance.social_affinity;

function cityDraw(ctx, region) {
  const cities = ctx.data['defs/regions'].cities.filter((city) => city.region === region);
  const local = ctx.select('family.city');
  if (local?.region === region && ctx.rng.chance(social(ctx).background.local_chance)) return local.id;
  return ctx.rng.weighted(cities, (city) => city.pop)?.id ?? local?.id;
}

function addToCast(state, ctx, d) {
  state.npc.people[d.id] = {
    id: d.id, role: null, tier: 'background', met: false, met_turn: null, acc: 0, dev: null,
    life: { region: d.family.region, city: d.family.city ?? cityDraw(ctx, d.family.region), moved: false, partner: null, college: 'none', done: [] },
    ...(poolById(ctx).has(d.id) ? {} : { definition: d }),
  };
  ctx.dispatch('affiliation.register', { id: d.id });
}

function nextBackgroundId(state) {
  return `npc_bg_${state.npc.next_background ?? 1}`;
}

function background(state, ctx, options, rank) {
  const id = nextBackgroundId(state);
  state.npc.next_background = (state.npc.next_background ?? 1) + 1;
  const local = ctx.select('family.city');
  const city = ctx.rng.chance(social(ctx).background.local_chance)
    ? local.id : ctx.rng.weighted(ctx.data['defs/regions'].cities, (item) => item.pop).id;
  return generateBackground(ctx, { id, city, rank, ...options });
}

function targetRank(ctx, hero, age, romantic = false) {
  const data = ctx.data;
  const cfg = social(ctx);
  const rank = socialRank(data, hero);
  const stage = socialStage(data, age);
  const same = Math.min(stage.same_class_chance + (stage.rank_bonus?.[rank] ?? 0), 1 - cfg.min_cross_class);
  if (ctx.rng.chance(same)) return rank;
  const other = cfg.background.alternate_ranks.filter((item) => item !== rank);
  if (romantic && ctx.rng.chance(cfg.romance.partner_near_chance)) {
    // 인접 계층(±1): 배경 인물로 만들 수 있는 모든 계층(일반 1~5 + 지역 유지·재벌급) 중에서 — 재벌급(7)의 '가까운 계층'이 5가 되지 않게
    const near = [...new Set([...cfg.background.alternate_ranks, ...Object.values(cfg.rank_by_class)])].filter((item) => item !== rank && Math.abs(item - rank) <= 1);
    if (near.length) return ctx.rng.pick(near);
    return other.reduce((best, item) => Math.abs(item - rank) < Math.abs(best - rank) ? item : best);
  }
  return ctx.rng.weighted(other, (item) => 1 / (1 + Math.abs(rank - item)));
}

function cast(state, ctx) {
  const pool = [...poolById(ctx).values()].filter((n) => !n.deprecated);
  const hero = ctx.select('family.social');
  for (const gen of GENERATIONS) {
    const candidates = pool.filter((n) => n.generation === gen);
    const [min, max] = B(ctx).cast[gen];
    const n = ctx.rng.int(min, max);
    for (let i = 0; i < n; i++) {
      const rank = targetRank(ctx, hero, 0);
      const sameRank = candidates.filter((d) => socialRank(ctx.data, d.family) === rank);
      const d = ctx.rng.weighted(sameRank, (item) => socialAffinity(ctx.data, hero, fixedHome(ctx, item), 0))
        ?? (social(ctx).background.enabled
          ? background(state, ctx, { generation: gen, ageOffset: ctx.rng.int(...OFFSET_RANGE[gen]) }, rank)
          : ctx.rng.pick(candidates));
      if (!d) break;
      const index = candidates.indexOf(d);
      if (index >= 0) candidates.splice(index, 1);
      addToCast(state, ctx, d);
      const roles = defs(ctx).roles.filter((r) => r.assign !== false && r.generation === gen && checkIn(ctx, d.id, r.eligible ?? {}));
      const affinity = ctx.select('socialAffinity.between', d.id);
      const role = ctx.rng.weighted(roles, (r) => (r.weight ?? 1) * (r.group === 'friend' ? 1 + affinity : 1));
      if (role) state.npc.people[d.id].role = role.id;
      else delete state.npc.people[d.id];
    }
  }
}

function meet(state, ctx, id) {
  const p = state.npc.people[id];
  if (!p || p.met) return false;
  p.met = true;
  p.met_turn = state.turn;
  p.tier = 'side';
  p.dev = rollDev(ctx, B(ctx).value_ratio);
  const v = view(state, ctx, id);
  const role = roleDef(ctx, p.role);
  ctx.emit('npc_met', { id, role: p.role });
  ctx.log({ type: 'npc_met', id: p.role, npc: id, name: v.name, role_name: role?.name ?? p.role });
  return true;
}

// ── 새 인물 유입(세션 5 보완): 성인 이후 직장·동호회·소개 등 만남 이벤트가 데려온다 ──
// 후보: 아직 안 만난 배경 인물 + 이번 판에 뽑히지 않은 풀 인물. 역할을 새 역할로 바꾸고 만난다.
// filter: { role(필수, 역할 id), gender, generation(기본 = 역할 generation), age(만 나이 비교식, 기본 역할 eligible만) }
function recruitable(state, ctx, { role, gender, generation, age } = {}) {
  const r = roleDef(ctx, role);
  if (!r) return [];
  const gens = [].concat(generation ?? r.generation ?? GENERATIONS);
  const hAge = heroAge(state, ctx);
  const out = [];
  const faded = [];
  const R = B(ctx).recruit ?? {};
  const generated = Object.values(state.npc.people).flatMap((entry) => entry.definition ? [entry.definition] : []);
  for (const d of [...poolById(ctx).values(), ...generated]) {
    if (d.deprecated || !gens.includes(d.generation)) continue;
    const p = state.npc.people[d.id];
    if (gender && ![].concat(gender).includes(d.gender)) continue;
    const a = Math.floor(hAge + d.age_offset);
    if (a < 0 || (age !== undefined && !compare(a, age))) continue;
    if (!p?.met) out.push(d.id);
    // 재회 후보: 만났지만 연락이 끊겨 멀어진 사람(관계 조건 balance.npc.recruit.reunite) — 예: 옛 반 친구가 직장 동료로
    else if (p.role !== role && R.reunite && checkIn(ctx, d.id, R.reunite)) faded.push(d.id);
  }
  if (out.length || faded.length) return out.length ? out : faded;
  return backgroundOptions(state, ctx, { role, gender, generation, age }).length ? [nextBackgroundId(state)] : [];
}

function backgroundOptions(state, ctx, { role, gender, generation, age }, extra = 0) {
  const settings = social(ctx).background;
  const r = roleDef(ctx, role);
  if (!settings.enabled || !r || (state.npc.recruits_generated ?? 0) >= settings.max_recruits + extra) return [];
  const generations = [].concat(generation ?? r.generation ?? GENERATIONS);
  const genders = [].concat(gender ?? ['M', 'F']).filter((g) => g === 'M' || g === 'F');
  const hAge = heroAge(state, ctx);
  return generations.flatMap((gen) => {
    const range = OFFSET_RANGE[gen];
    if (!range) return [];
    return Array.from({ length: range[1] - range[0] + 1 }, (_, i) => range[0] + i)
      .filter((offset) => hAge + offset >= 0 && (age === undefined || compare(Math.floor(hAge + offset), age)))
      .flatMap((ageOffset) => genders.map((sex) => ({ generation: gen, ageOffset, gender: sex })));
  });
}

function recruit(state, ctx, { id, ...filter }) {
  const ids = recruitable(state, ctx, filter);
  const hero = ctx.select('family.social');
  const age = state.time?.age ?? 0;
  const romantic = filter.role === 'introduced' && filter.gender != null;
  const forced = id && ids.includes(id) && definition(state, ctx, id);
  const rank = forced ? null : targetRank(ctx, hero, age, romantic);
  const sameRank = ids.filter((candidate) => {
    const other = home(state, ctx, candidate);
    return other && socialRank(ctx.data, other) === rank;
  });
  const choose = (candidates) => ctx.rng.weighted(candidates, (candidate) => 0.1 + ctx.select('socialAffinity.between', candidate));
  let d = forced || definition(state, ctx, choose(sameRank));
  if (!d && ids.length) {
    // 연애 상대 소개(이성 introduced): 풀에 그 계층이 없으면 생성 한도를 romance_extra만큼 더 써서 그 계층·지역 배경 인물을 만든다
    const options = backgroundOptions(state, ctx, filter, romantic ? social(ctx).background.romance_extra ?? 0 : 0);
    if (options.length) {
      d = background(state, ctx, ctx.rng.pick(options), rank);
      state.npc.recruits_generated = (state.npc.recruits_generated ?? 0) + 1;
    } else {
      d = definition(state, ctx, choose(ids));
    }
  }
  if (!d) return { ok: false, reason: '데려올 인물 없음' };
  const pick = d.id;
  if (!state.npc.people[pick]) addToCast(state, ctx, d);
  const p = state.npc.people[pick];
  const reunited = p.met;
  p.role = filter.role;
  if (!reunited) meet(state, ctx, pick);
  else {
    // 재회: 새 역할로 다시 이어진다(관계는 그대로, 접촉 규칙만 새 역할 것)
    if (p.tier === 'background') p.tier = 'side';
    ctx.emit('npc_reunited', { id: pick, role: filter.role });
  }
  return { ok: true, id: pick, reunited };
}

const yearsChance = (perYear, years) => 1 - Math.exp(-Math.max(0, perYear) * years);

function tryMeet(state, ctx, id, years) {
  const v = lite(state, ctx, id);
  if (!v || v.age < 0) return;
  const m = roleDef(ctx, v.role)?.meet;
  if (!m || !checkIn(ctx, id, m.when ?? {})) return;
  if (ctx.rng.chance(yearsChance(m.per_year, years))) meet(state, ctx, id);
}

// ── 자율 사건 ──
const LIFE = {
  college(state, ctx, p, v, ok) {
    // 교육 시스템이 있으면 같은 규칙으로 정해 둔 경로(수능·진학 결정)를 따른다
    const edu = ctx.has('education.npcCollege') ? ctx.select('education.npcCollege', p.id) : null;
    if (edu != null) ok = edu;
    p.life.college = ok ? 'yes' : 'no';
    return { id: ok ? 'college' : 'college_skip' };
  },
  dating(state, ctx, p, v) {
    const gender = oppositeGender(v.gender);
    const birth_year = protagonistBirthYear(ctx) - v.age_offset;
    const otherHome = home(state, ctx, v.id);
    const class_rank = targetRank(ctx, otherHome, v.age, true);
    p.life.partner = { name: backgroundName(ctx, gender, birth_year), gender, birth_year, class_rank };
    return { id: 'dating', partner: p.life.partner.name, partner_gender: gender };
  },
  breakup(state, ctx, p) {
    const partner = p.life.partner?.name ?? '';
    p.life.partner = null;
    // 이별 사유(defs/romance npc_breakup_reasons: 기본 가중치 × 조건이 맞으면 boost) — 주인공 연애와 같은 사유 목록
    const reasons = ctx.data['defs/romance']?.npc_breakup_reasons ?? [];
    const reason = reasons.length ? ctx.rng.weighted(reasons, (r) => r.weight * (r.when && checkIn(ctx, p.id, r.when) ? r.boost ?? 1 : 1)).id : null;
    return { id: 'breakup', partner, reason };
  },
  move(state, ctx, p) {
    const regions = (ctx.data['defs/family']?.regions ?? REGIONS.map((id) => ({ id, weight: 1 }))).filter((r) => r.id !== p.life.region);
    p.life.region = ctx.rng.weighted(regions).id;
    p.life.city = cityDraw(ctx, p.life.region);
    p.life.moved = true;
    return { id: 'move', region: p.life.region };
  },
  // 세션 7(직업)에서 확장: 지금은 데이터 확률 0, 결과 없음
  job: () => null,
  // 결혼·이혼(세션 8-1): 위험률은 주인공과 같은 규칙(hazard: marry·divorce — marriage.hazard 선택자). 배우자는 배경 생성 인물(연인 partner에 married)
  marry(state, ctx, p) {
    const partner = p.life.partner;
    if (!partner || partner.married) return null;
    partner.married = state.time.date.year;
    p.life.marriages = (p.life.marriages ?? 0) + 1;
    return { id: (p.life.marriages > 1 ? 'remarry' : 'marry'), partner: partner.name };
  },
  divorce(state, ctx, p) {
    const partner = p.life.partner;
    if (!partner?.married) return null;
    p.life.partner = null;
    p.life.divorces = (p.life.divorces ?? 0) + 1;
    return { id: 'divorce', partner: partner.name };
  },
};

function lifeEvents(state, ctx, id, years) {
  const p = state.npc.people[id];
  let v = null; // 인물 뷰는 필요할 때 한 번만
  for (const ev of defs(ctx).life_events) {
    if (ev.deprecated || (!ev.once && !(ev.per_year > 0))) continue;
    if (ev.once && p.life.done.includes(ev.id)) continue;
    v ??= lite(state, ctx, id);
    if (v.age < 0 || !checkIn(ctx, id, ev.when ?? {})) continue;
    let mod = traitMod(definition(state, ctx, id).personality, ev.trait_mod); // 성격 Big5(풀 인물 고정 데이터)
    if (ev.talent_mod) mod *= talentFactor(talentOf(ctx, v.talents, ev.talent_mod.stat), ev.talent_mod.coef);
    let hit;
    if (ev.once) {
      hit = ctx.rng.chance(Math.min(1, (ev.chance ?? 1) * mod));
      p.life.done.push(ev.id);
    } else {
      // hazard: 주인공과 같은 결혼 규칙의 연 위험률(나이·성별·결혼 연수 — 세션 8-1). per_year는 배율
      const rate = ev.hazard && ctx.has('marriage.hazard') ? ctx.select('marriage.hazard', { kind: ev.hazard, age: v.age, sex: v.gender, remarry: (p.life.marriages ?? 0) > 0, years: p.life.partner?.married ? state.time.date.year - p.life.partner.married : 0 }) : 1;
      if (!ctx.rng.chance(yearsChance(ev.per_year * rate * mod, years))) continue;
      hit = true;
    }
    const r = LIFE[ev.kind](state, ctx, p, v, hit);
    if (!r) continue;
    ctx.log({ type: 'npc_event', ...r, kind: ev.kind, event: ev.id, npc: id, name: v.name });
    ctx.emit('npc_life_event', { ...r, variant: r.id, id, kind: ev.kind, event: ev.id });
  }
}

// ── 등급 ──
function setTier(state, ctx, id, tier) {
  const p = state.npc.people[id];
  if (!p || p.tier === tier) return false;
  const from = p.tier;
  p.tier = tier;
  const name = defs(ctx).tiers.find((t) => t.id === tier)?.name ?? tier;
  ctx.log({ type: 'npc_tier', id: tier, npc: id, name: definition(state, ctx, id)?.name, from, tier_name: name });
  ctx.emit('npc_tier_changed', { id, from, to: tier });
  return true;
}

function updateTiers(state, ctx) {
  const { promote = {}, demote = {} } = defs(ctx);
  for (const p of Object.values(state.npc.people)) {
    if (!p.met) continue;
    if (p.tier === 'side' && promote.core && checkIn(ctx, p.id, promote.core)) setTier(state, ctx, p.id, 'core');
    else if (p.tier === 'core' && demote.core && checkIn(ctx, p.id, demote.core)) setTier(state, ctx, p.id, 'side');
  }
  const core = Object.values(state.npc.people).filter((p) => p.tier === 'core');
  const max = B(ctx).core_max;
  if (core.length > max) {
    const intim = (id) => (ctx.has('relations.get') ? ctx.select('relations.get', id)?.intimacy ?? 0 : 0);
    core.sort((a, b) => intim(a.id) - intim(b.id)).slice(0, core.length - max).forEach((p) => setTier(state, ctx, p.id, 'side'));
  }
}

// ── 데이터 스키마(풀은 GPT로 만든 100명을 그대로 넣을 수 있게 엄격히) ──
const statMapCheck = (kind) => (v) => {
  const n = Object.keys(v ?? {}).length;
  return n === 12 ? null : `${kind}: 능력치 12종이 모두 있어야 함 (현재 ${n})`;
};
const npcItem = {
  type: 'object',
  required: ['id', 'name', 'gender', 'generation', 'age_offset', 'adult_height', 'appearance_tags', 'personality', 'traits', 'speech', 'values', 'family', 'talents', 'career_tendency', 'romance_style', 'hook'],
  custom: (n) => {
    const r = OFFSET_RANGE[n.generation];
    if (r && typeof n.age_offset === 'number' && (n.age_offset < r[0] || n.age_offset > r[1])) return `${n.id}: ${n.generation} age_offset은 ${r[0]}~${r[1]}`;
    return null;
  },
  properties: {
    id: { type: 'string', id: 'npc', custom: (v) => (/^npc_\d{3,}$/.test(v) ? null : `NPC id 형식(npc_001): ${v}`) },
    name: { type: 'string' },
    gender: { type: 'string', enum: ['M', 'F'] },
    generation: { type: 'string', enum: GENERATIONS },
    age_offset: { type: 'integer', min: -10, max: 40 },
    adult_height: { type: 'number', min: 130, max: 210 },
    appearance_tags: { type: 'array', items: { type: 'string' } },
    personality: {
      type: 'object',
      required: ['openness', 'conscientiousness', 'extraversion', 'agreeableness', 'neuroticism'],
      values: { type: 'integer', min: 0, max: 100 },
      keyRef: 'big5',
    },
    traits: { type: 'array', items: { type: 'string' } },
    speech: { type: 'object', required: ['style', 'sample'], properties: { style: { type: 'string' }, sample: { type: 'string' } } },
    values: { type: 'array', items: { type: 'string', enum: VALUES } },
    family: {
      type: 'object',
      required: ['wealth', 'region', 'type'],
      properties: { wealth: { type: 'integer', min: 1, max: 5 }, region: { type: 'string', enum: REGIONS }, type: { type: 'string' } },
    },
    talents: { type: 'object', values: { type: 'integer', min: 0, max: 100 }, keyRef: 'stat', custom: statMapCheck('talents') },
    career_tendency: {
      type: 'array',
      items: { type: 'object', required: ['field', 'weight'], properties: { field: { type: 'string' }, weight: { type: 'number', min: 0, max: 1 } } },
    },
    romance_style: { type: 'array', items: { type: 'string' } },
    hook: { type: 'string' },
    image_id: { type: 'string', nullable: true },
    deprecated: { type: 'boolean' },
  },
};

const contactRule = {
  type: 'object',
  required: ['when', 'intimacy', 'cap'],
  properties: { when: { type: 'condition' }, intimacy: { type: 'number', min: 0 }, cap: { type: 'number', min: 0, max: 100 } },
};

const schemas = {
  npcs: { type: 'object', required: ['npcs'], properties: { npcs: { type: 'array', items: npcItem } } },
  'defs/npc': {
    type: 'object',
    required: ['tiers', 'promote', 'demote', 'roles', 'life_events'],
    properties: {
      tiers: {
        type: 'array',
        items: { type: 'object', required: ['id', 'name'], properties: { id: { type: 'string', enum: ['core', 'side', 'background'] }, name: { type: 'string' } } },
      },
      promote: { type: 'object', values: { type: 'condition' } },
      demote: { type: 'object', values: { type: 'condition' } },
      roles: {
        type: 'array',
        items: {
          type: 'object',
          required: ['id', 'name', 'group', 'axes', 'contact'],
          properties: {
            id: { type: 'string', id: 'npc_role' },
            name: { type: 'string' },
            note: { type: 'string' },
            group: { type: 'string', enum: ['family', 'friend', 'acquaintance'] },
            assign: { type: 'boolean' },
            generation: { type: 'string', enum: GENERATIONS },
            weight: { type: 'number', min: 0 },
            axes: { type: 'array', items: { type: 'string', enum: ['friend', 'romance'] } },
            eligible: { type: 'condition' },
            meet: { type: 'object', required: ['per_year'], properties: { when: { type: 'condition' }, per_year: { type: 'number', min: 0 } } },
            contact: { type: 'array', items: contactRule },
            start: { type: 'object', values: { type: 'number', min: -100, max: 100 } },
            // 사람 초점 비용(정수 규칙: 시간·에너지 정수)·자동 배분 가중치
            focus: {
              type: 'object',
              properties: {
                cost: { type: 'object', properties: { time: { type: 'integer', min: 0 }, energy: { type: 'integer' }, money: { type: 'number', min: 0 } } },
                weight: { type: 'number', min: 0 },
              },
            },
          },
          custom: (r) => (r.assign !== false && (!r.generation || !r.meet) ? `${r.id}: 배정 역할은 generation·meet 필요` : null),
        },
      },
      life_events: {
        type: 'array',
        items: {
          type: 'object',
          required: ['id', 'kind', 'name', 'when'],
          properties: {
            id: { type: 'string', id: 'npc_life_event' },
            kind: { type: 'string', enum: LIFE_KINDS },
            name: { type: 'string' },
            once: { type: 'boolean' },
            when: { type: 'condition', custom: (v) => (JSON.stringify(v).includes('"chance"') ? 'chance 대신 per_year/chance 필드 사용' : null) },
            chance: { type: 'number', min: 0, max: 1 },
            per_year: { type: 'number', min: 0 }, hazard: { type: 'string', enum: ['marry', 'divorce'] },
            trait_mod: { type: 'object', values: { type: 'number' }, keyRef: 'big5' },
            talent_mod: { type: 'object', required: ['stat', 'coef'] },
          },
        },
      },
    },
  },
  'balance.npc': {
    type: 'object',
    required: ['cast', 'interval_days', 'core_max', 'value_ratio'],
    properties: {
      cast: { type: 'object', required: GENERATIONS, values: { type: 'array', items: { type: 'integer', min: 0 } } },
      interval_days: { type: 'object', required: ['core', 'side', 'background'], values: { type: 'number', min: 0 } },
      core_max: { type: 'integer', min: 1 },
      recruit: { type: 'object', properties: { _note: { type: 'string' }, reunite: { type: 'condition' } } },
    },
  },
};

export default {
  id: 'npc',
  order: 400,
  schemas,

  initState(state, ctx) {
    if (!state.npc) {
      state.npc = { people: {} };
      cast(state, ctx);
    }
    state.npc.people ??= {};
    for (const p of Object.values(state.npc.people)) {
      p.acc ??= 0;
      p.life ??= { region: null, moved: false, partner: null, college: 'none', done: [] };
      p.life.done ??= [];
      const partner = p.life.partner;
      const d = definition(state, ctx, p.id);
      if (partner && d && partner.gender !== oppositeGender(d.gender)) {
        const gender = oppositeGender(d.gender);
        const birth_year = protagonistBirthYear(ctx) - d.age_offset;
        p.life.partner = { ...partner, name: backgroundName(ctx, gender, birth_year), gender, birth_year };
      }
    }
  },

  on: {
    // 등급별 계산 빈도: 배경 = 만남 판정, 만난 인물 = 자율 사건
    date_changed(state, { from, to }, ctx) {
      const days = daysBetween(from, to);
      const iv = B(ctx).interval_days;
      for (const p of Object.values(state.npc.people)) {
        p.acc += days;
        if (p.acc < (iv[p.tier] ?? 0)) continue;
        const years = p.acc / 365.2425;
        p.acc = 0;
        if (!p.met) tryMeet(state, ctx, p.id, years);
        else lifeEvents(state, ctx, p.id, years);
      }
    },
    turn_ended(state, payload, ctx) {
      updateTiers(state, ctx);
    },
  },

  selectors: {
    /** 인물 뷰(가족 포함): 고정 데이터 + 역할·등급·삶 + 현재 나이 + 현재 능력치 */
    person(state, ctx, id) {
      const v = view(state, ctx, id);
      if (!v) return null;
      const role = roleDef(ctx, v.role);
      return {
        ...v,
        age: Math.floor(v.age),
        role_name: role?.name ?? v.role,
        group: role?.group ?? null,
        school: schoolOf(ctx, v.id),
        affiliation: ctx.select('affiliation.of', id),
        stats: v.dev ? currentStats(ctx, v.talents, v.dev, v.age) : null,
      };
    },
    home,
    affiliationInput(state, ctx, id) {
      const v = view(state, ctx, id);
      if (!v) return null;
      const family = home(state, ctx, id);
      const heroBirth = state.time?.birth ?? ctx.data.balance.time.start_date;
      return {
        city: family?.city, care: family?.care,
        birth: { ...heroBirth, year: heroBirth.year - v.age_offset },
        college: v.life.college,
        working: v.employment ? v.employment !== 'none' : v.role === 'coworker' ? true : undefined,
        // 은퇴: 조부모 또는 직업 정년(jobs.npcRetired — 세션 7 검수 S7-05, 61세 은행장 같은 정년 뒤 재직 방지)
        retired: v.role === 'grandparent' || (!v.employment && ctx.has('jobs.npcRetired') && v.age >= 0 && ctx.select('jobs.npcRetired', id, Math.floor(v.age))),
      };
    },
    academicScore(state, ctx, id) {
      const v = view(state, ctx, id);
      return v?.dev ? talentOf(ctx, currentStats(ctx, v.talents, v.dev, v.age), 'intellect') : null;
    },
    /** 가벼운 인물 정보(능력치 계산 없음, 자주 부르는 곳용): { id, name, gender, role, tier, age, life } */
    brief(state, ctx, id) {
      const v = lite(state, ctx, id);
      return v ? { id, name: v.name, gender: v.gender, role: v.role, tier: v.tier, age: Math.floor(v.age), life: v.life } : null;
    },
    /** 초점 대상 계산용 최소 정보 { name, moved } — 인물 뷰를 만들지 않고(턴마다 사람 수만큼 불린다) */
    focusInfo(state, ctx, id) {
      if (familyOnly(state, ctx, id)) {
        const m = ctx.select('family.member', id);
        return m ? { name: m.name, moved: false } : null;
      }
      const p = state.npc.people[id];
      const d = p && definition(state, ctx, id);
      return d ? { name: d.name, moved: !!p.life?.moved } : null;
    },
    /** 직업 성향 [{ field, weight }](풀 인물 고정 데이터, 배경·가족 인물은 []) — 직업 시스템이 직군으로 바꿔 읽는다 */
    careerTendency(state, ctx, id) {
      if (familyOnly(state, ctx, id)) return [];
      return definition(state, ctx, id)?.career_tendency ?? [];
    },
    /** 성격 Big5(가족·풀 인물 공통, 고정 데이터) | null — 궁합 규칙·상대 쪽 친밀 성장이 읽는다 */
    big5(state, ctx, id) {
      if (familyOnly(state, ctx, id)) return ctx.select('family.member', id)?.personality?.big5 ?? null;
      return definition(state, ctx, id)?.personality ?? null;
    },
    /** 조건 필터로 id 목록: list({ met: true, group: 'friend' }) */
    list: (state, ctx, filter) => list(state, ctx, filter),
    /** 'core'|'side'|'background'(가족은 항상 core) */
    tier: (state, ctx, id) => (familyOnly(state, ctx, id) ? 'core' : state.npc.people[id]?.tier ?? null),
    /** 역할 정의 */
    role: (state, ctx, id) => roleDef(ctx, familyOnly(state, ctx, id) ? ctx.select('family.member', id)?.role : state.npc.people[id]?.role) ?? null,
    roles: (state, ctx) => defs(ctx).roles,
    /** 새로 데려올 수 있는 인물 id(안 만난 배경 인물 + 판에 없는 풀 인물): recruitable({ role, gender, age }) */
    recruitable: (state, ctx, filter) => recruitable(state, ctx, filter),
    /** 지금 접촉 중인지: 역할 contact 규칙 | null */
    contact: (state, ctx, id) => contactOf(state, ctx, id),
  },

  actions: {
    /** 연간 가계 결산 요약(economy가 결산 때 넣는다): { id, view: { income_decile, income_tier, income_pct, asset_pct, wealth } } */
    setEconomy(state, { id, view }) {
      const p = state.npc.people[id];
      if (p) p.econ = view;
    },
    /** 강제 만남(이벤트·디버그) { id } */
    meet: (state, { id }, ctx) => ({ ok: meet(state, ctx, id) }),
    /** 새 인물 유입 { role, gender?, generation?, age?, id? } → { ok, id } — 역할을 바꾸고 만난다(이벤트 npc.from = "new") */
    recruit: (state, payload, ctx) => recruit(state, ctx, payload),
    /** 등급 지정 { id, tier } */
    setTier(state, { id, tier }, ctx) {
      if (!['core', 'side'].includes(tier)) return { ok: false, reason: '등급은 core/side만' };
      if (!state.npc.people[id]?.met) return { ok: false, reason: '아직 만나지 않은 인물' };
      return { ok: setTier(state, ctx, id, tier) };
    },
  },

  conditions: {
    social_promotion(state, arg, ctx) {
      const id = scopeOf(ctx);
      if (!id) return false;
      const P = social(ctx).promotion;
      const threshold = Math.max(P.minimum, P.intimacy - P.similarity_bonus * ctx.select('socialAffinity.between', id));
      return ((ctx.select('relations.get', id)?.intimacy ?? 0) >= threshold) === arg;
    },
    // { "npc": { "id": "npc_001", "met": true } }       특정 인물
    // { "npc": { "role": "classmate", "count": ">=2" } } 그런 사람이 몇 명인지(count 생략 + 스코프 없음 = 1명 이상)
    // { "npc": { "moved": false } }                      스코프(지금 계산 중인 사람)
    npc(state, arg, ctx) {
      const { id, count, rest: filter } = splitArg(arg, NPC_ARG_KEYS);
      const scope = scopeOf(ctx);
      if (count !== undefined || (id == null && scope == null)) {
        return compare(list(state, ctx, id ? { ...filter, id } : filter).length, count ?? '>=1');
      }
      return matches(ctx, lite(state, ctx, id ?? scope), filter);
    },
  },

  effects: {
    // { "npc": { "id": "npc_001", "meet": true } } / { "npc": { "tier": "core" } }(스코프)
    npc(state, arg, ctx) {
      const id = arg.id ?? scopeOf(ctx);
      if (!id) throw new Error('npc 효과: 대상 없음');
      if (arg.meet) meet(state, ctx, id);
      if (arg.tier) withScope(ctx, id, () => setTier(state, ctx, id, arg.tier));
    },
  },
};
