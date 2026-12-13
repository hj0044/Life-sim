// 시간형(hourly) 소득 — 알바(곁일)와 시간형 본업(알바 '전업': 배달·택배·아르바이트)이 같이 쓰는 순수 함수(DESIGN 14.17).
//   시급 = 개인 시급 × 지역 배수 × 숙련(본업 첫해만)
//   주 소득 = 시급 × (시간 + 야간 시간 × 야간 가산 + 40시간 넘는 시간 × 연장 가산)
//   월 총수입 = 주 소득 × weeks_per_month × (근로자·주 15시간 이상이면 주휴 배수)
//   월 비용 = 총수입 × cost_share(연료·보험·장비·수수료 — 플랫폼 노동), 실질 소득 = 총수입 − 비용
// 알바 종류(defs/part_time kinds)의 wage_mult = 최저시급 대비 P50, rates = 분포 모양·가산·비용을 가져올 연구 항목(defs/pay derived.hourly).
const H = (data) => data.balance.part_time;
const round1 = (v) => Math.round(v * 10) / 10;
const round2 = (v) => Math.round(v * 100) / 100;

/** 종류의 시급 모양 { spread: [P10/P50, P90/P50], floor, region, night, overtime, employee, cost } */
export function kindRates(data, kind) {
  const B = H(data);
  const R = kind?.rates ? data['defs/pay']?.derived?.hourly?.[kind.rates] : null;
  if (!R) return { spread: B.full_time.spread, floor: B.min_wage, region: {}, night: B.legal.night, overtime: B.legal.overtime, employee: true, cost: 0 };
  return {
    spread: [R.wage[0] / R.wage[1], R.wage[2] / R.wage[1]],
    floor: R.floor,
    region: R.region ?? {},
    night: R.legal ? R.legal.night : (R.night_mult ?? 1) - 1,
    overtime: R.legal?.overtime ?? 0,
    employee: !!R.legal,
    cost: R.cost_share ?? 0,
  };
}

/** 개인 시급(만 원): P50 × 분포(z: 표준정규 — P10·P90에 맞춘 로그 보간), 근로자는 최저임금 이상 */
export function personalWage(data, kind, z) {
  const r = kindRates(data, kind);
  const p50 = H(data).min_wage * kind.wage_mult;
  const ratio = z >= 0 ? r.spread[1] ** (z / 1.2816) : r.spread[0] ** (-z / 1.2816);
  return round2(Math.max(r.floor ?? 0, p50 * ratio));
}

/** 사는 도시 → 지역 묶음(수도권·광역시·그 외 — balance.part_time.region_groups) */
export function regionGroup(data, cityId) {
  const city = data['defs/regions']?.cities.find((c) => c.id === cityId);
  return city ? H(data).region_groups[city.region] ?? null : null;
}

/** 월 소득 { hours, night, rate, gross, costs, net }(만 원). job = { wage, hours, night?, main?, months? } */
export function hourlyMonthly(data, kind, job, { region = null } = {}) {
  const B = H(data);
  const r = kindRates(data, kind);
  const [s0, s1] = B.full_time.skill;
  const skill = job.main ? s0 + (s1 - s0) * Math.min(1, (job.months ?? 0) / 12) : 1;
  const rate = job.wage * (r.region[region] ?? 1) * skill;
  const hours = job.hours ?? 0;
  const night = Math.min(hours, job.night ?? 0);
  const weekly = rate * (hours + night * r.night + Math.max(0, hours - B.full_time.week_hours) * r.overtime);
  const holiday = r.employee && hours >= B.holiday.min_hours ? B.holiday.mult : 1;
  const gross = round1(weekly * B.weeks_per_month * holiday);
  const costs = round1(gross * r.cost);
  return { hours, night, rate: round2(rate), gross, costs, net: round1(gross - costs) };
}

/**
 * 시간형 본업의 1년 부담 배수(DESIGN 14.18-3): 주 low_hours 이하 low, high_hours 이상 high, 사이는 smoothstep으로 잇는다.
 * 종류 기본 부담(defs/part_time burden, 주 slot_hours시간당)의 건강 쪽에 곱한다. strain 없으면 1.
 */
export function strainMult(data, hours) {
  const S = H(data).full_time.strain;
  if (!S) return 1;
  const t = Math.min(1, Math.max(0, (hours - S.low_hours) / (S.high_hours - S.low_hours)));
  return S.low + (S.high - S.low) * t * t * (3 - 2 * t);
}

/** 시간형 본업 1년 건강·스트레스 변화 { health, stress } (종류 기본 부담 × 시간 + 장시간 배수, 연장 스트레스) */
export function hourlyStrain(data, kind, hours) {
  const B = H(data);
  const F = B.full_time;
  const scale = hours / B.slot_hours;
  const over = Math.max(0, hours - F.week_hours);
  return {
    health: round2((kind.burden?.health ?? 0) * scale * strainMult(data, hours) + (F.overwork.health ?? 0) * over),
    stress: round2((kind.burden?.stress ?? 0) * scale + (F.overwork.stress ?? 0) * over),
  };
}
