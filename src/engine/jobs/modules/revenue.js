// 매출(revenue): 자영업 소득 = 창업 자본 × margin × (경기·능력·운) → 연 소득. 폐업 위험은 survival_5y에서 연 위험률(1 − s^(1/5)) × 경기 × 능력.
const CYC = { boom: 0.1, normal: 0, recession: -0.15 };
export default {
  id: 'revenue',
  eventTags: ['self_employed'],
  onYear({ data, params, rec, rng, cycle, coreZ, years, out }) {
    const C = data.balance.jobs.career.modules.revenue;
    const cost = rec.capital?.total ?? params.startup_cost[0];
    const luck = rng.normal(0, C.sd);
    const factor = Math.max(0.05, 1 + C.skill * coreZ + (CYC[cycle] ?? 0) + luck + Math.min(years, C.grow_years) * C.grow);
    const sales = cost * C.turnover * factor;
    const income = Math.max(0, Math.round(sales * (params.margin ?? 0.15) / 10) * 10);
    out.payOverride = income;
    const s = params.survival_5y ?? 0.4;
    const hazard = (1 - Math.pow(s, 1 / 5)) * (cycle === 'recession' ? C.recession_mult : 1) * Math.exp(-C.skill_hazard * coreZ - C.age_hazard * Math.min(years, 5));
    if (rng.chance(Math.min(0.9, hazard))) {
      out.quit = 'closure';
      out.logs.push({ type: 'job_closure', years: Math.floor(years) });
    }
    return { sales: Math.round(sales), income };
  },
};
