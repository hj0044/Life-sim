// 진입 경로 판정(DESIGN 14.5, 세션 7②) — 주인공·NPC 같은 순수 함수.
// - applicantZ: 지원자 점수 z = 핵심 능력치(직업 core_stats, 실측 척도 기준표) + 학력 여유(요건 단계보다 높은 만큼) + 대학 등급(경쟁 고용처만)
// - offerChance: 합격 확률 = 고용처 형태 기본 × 경기 × e^(k·z) + 알바 경험 가점 + 추천(favor) 가점 (경로별 상·하한)
// - examChance: 시험 경로 한 해 합격 = entry_exam.pass_rate × 준비 정도 × e^(k·z)
// - 공고 카드 값: 첫 연봉(사다리 첫 직급 밴드 × 고용처 배수, 시간형은 기준 시간 실질 소득), 근무 강도, 거리, 안정성, 합격 가능성(대략)
import { checkRequires, educationLevels } from './requires.js';
import { bandAmount, compensationBand } from './pay.js';
import { hourlyMonthly } from './hourly.js';

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const EN = (data) => data.balance.jobs.entry;

/** 지원자 점수 z(직업 기준) */
export function applicantZ(data, job, person, employerType) {
  const E = EN(data);
  const [ref, sd] = E.stat_ref;
  const core = job.core_stats?.length ? job.core_stats : Object.keys(job.requires?.stats ?? {});
  const statZ = core.length ? core.reduce((s, id) => s + ((person.stats?.[id] ?? ref) - ref) / sd, 0) / core.length : 0;
  const order = educationLevels(data);
  const need = Math.max(0, order.indexOf(job.requires?.education_min ?? 'none'));
  const have = Math.max(0, order.indexOf(person.level ?? 'none'));
  const edu = Math.min(E.edu_cap, Math.max(0, have - need)) * E.edu_step;
  const tierW = E.tier_pref[employerType] ?? 0;
  // 대학 등급: metro를 0으로 위는 가점, 아래(전문대·지방대·고졸)는 감점(최대 tier_floor 단계) — 전체 합격률은 그대로 두고 학력 차이만 키운다
  const tier = tierW * Math.max(E.tier_floor ?? 0, have - order.indexOf('metro'));
  return statZ * E.stat_w + edu + tier;
}

/** 합격 확률(0~1). route: open_recruit | license | instant | scout. bonus: { exp, favor } */
export function offerChance(data, { route, employerType, z, cycle = 'normal', bonus = {} }) {
  const E = EN(data);
  const R = E.routes[route] ?? E.routes.open_recruit;
  const base = R.base ?? E.type_base[employerType] ?? 0.3;
  const cyc = E.cycle[cycle] ?? 1;
  const p = base * cyc * Math.exp(R.k * z) + (bonus.exp ?? 0) + (bonus.favor ?? 0);
  return clamp(p, R.min, R.max);
}

/** 시험 경로 한 해 합격 확률. prep = 준비 정도 0~1(준비 개월 ÷ prep_full_months) */
export function examChance(data, job, { z, prep }) {
  const X = EN(data).exam;
  const base = job.entry_exam?.pass_rate ?? 0.1;
  return clamp(base * clamp(prep, X.prep_min, 1) * Math.exp(X.k * z), X.min, X.max);
}

/** 첫 연봉(세전 만 원): 해당 고용처에서 신입에게 제시하는 직급 밴드 중심값. */
export function firstSalary(data, job, employer, rankId) {
  if (job.pay_model === 'hourly') {
    // 시간형: 알바 종류 P50 시급 × 공고 기준 시간(balance.part_time.full_time.card_hours)의 실질 소득(비용 뺀) × 12
    const kind = data['defs/part_time'].kinds.find((k) => k.id === [].concat(job.part_time ?? [])[0]);
    if (!kind) return 0;
    const B = data.balance.part_time;
    return Math.round(hourlyMonthly(data, kind, { wage: B.min_wage * kind.wage_mult, hours: B.full_time.card_hours, main: true, months: 12 }).net * 12 / 10) * 10;
  }
  const lad = data['defs/ladders'].ladders[job.ladder];
  const rank = lad.ranks.find((x) => x.id === rankId) ?? lad.ranks[0];
  return bandAmount(compensationBand(data, job, employer, rank));
}

/** 거리(0 가까움 · 1 같은 시·도 · 2 멂): 고용처 도시(없으면 어디서나 = 가까움) vs 사는 도시 */
export function distanceOf(data, employerCity, homeCity) {
  if (!employerCity || !homeCity || employerCity === homeCity) return 0;
  const cities = data['defs/regions'].cities;
  const a = cities.find((c) => c.id === employerCity)?.province;
  const b = cities.find((c) => c.id === homeCity)?.province;
  return a && a === b ? 1 : 2;
}

/** 요건 + 나이 + 학력 + 트랙·면허 판정(공통) */
export function eligibleFor(data, job, person) {
  return checkRequires(data, job.requires ?? {}, person);
}

/** 합격 가능성 라벨 단계 0 낮음 · 1 보통 · 2 높음 */
export const chanceLevel = (data, p) => (p < EN(data).chance_cuts[0] ? 0 : p < EN(data).chance_cuts[1] ? 1 : 2);
