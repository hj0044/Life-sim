// 구독자·인지도(audience): 구독자 = 이전 × e^(성장) — 성장 ~ N(능력, growth_sd), 드물게 대박(breakout). 소득 = 구독자 × 단가(만 원/명/년)
export default {
  id: 'audience',
  eventTags: ['audience'],
  onYear({ data, params, rec, rng, coreZ, out }) {
    const C = data.balance.jobs.career.modules.audience;
    const prev = rec.mod?.audience?.subs ?? C.start;
    let g = rng.normal(C.drift + C.skill * coreZ, params.growth_sd);
    const breakout = rng.chance(params.breakout ?? 0);
    if (breakout) g += C.breakout_jump;
    const subs = Math.max(10, Math.round(prev * Math.exp(g)));
    out.payOverride = Math.round(subs * C.per_sub / 10) * 10;
    if (breakout) out.logs.push({ type: 'job_breakout', subs });
    if (subs < C.give_up_subs && (rec.mod?.audience?.years ?? 0) >= C.give_up_years) out.quit = 'quit';
    return { subs, years: (rec.mod?.audience?.years ?? 0) + 1 };
  },
};
