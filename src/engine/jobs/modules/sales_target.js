// 실적 목표(sales_target): 분기(또는 달)마다 실적 = 핵심 능력 z + 경기 + 운 → 목표 대비 %. 한 해 평균이 평가에 더해진다.
// 은행: 부서(가계금융팀·기업금융팀)에 따라 상품(items) 비중이 다르다 — balance.jobs.career.modules.sales_target.dept_weights
const CYC = { boom: 0.08, normal: 0, recession: -0.1 };
export default {
  id: 'sales_target',
  eventTags: ['sales_pressure'],
  onYear({ data, params, rec, rng, cycle, coreZ, out }) {
    const C = data.balance.jobs.career.modules.sales_target;
    const n = params.period === 'month' ? 12 : 4;
    const items = params.items ?? ['실적'];
    const weights = C.dept_weights[rec.dept] ?? null;
    const quarters = [];
    for (let i = 0; i < n; i++) {
      const by = {};
      let total = 0;
      for (const [k, item] of items.entries()) {
        const w = weights ? weights[k] ?? 0 : 1 / items.length;
        const v = 1 + C.skill * coreZ + (CYC[cycle] ?? 0) + rng.normal(0, C.sd);
        by[item] = Math.round(v * 100);
        total += w * v;
      }
      const wsum = weights ? items.reduce((s, _, k) => s + (weights[k] ?? 0), 0) || 1 : 1;
      quarters.push({ pct: Math.round((total / wsum) * 100), by });
    }
    const avg = quarters.reduce((s, q) => s + q.pct, 0) / n;
    out.evalBonus += (avg - 100) / 100 * C.eval_k;
    out.payMult *= 1 + Math.max(0, (avg - 100) / 100) * (params.incentive ?? 0);
    if (avg < C.pressure_below) out.stress += C.pressure_stress;
    out.logs.push({ type: 'job_sales', avg: Math.round(avg), periods: quarters.map((q) => q.pct), period: params.period });
    return { last: quarters, avg: Math.round(avg) };
  },
};
