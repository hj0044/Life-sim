// 구독자·인지도(audience): 구독자 = 이전 × e^(성장 × 남은 시장) — 성장 ~ N(능력, growth_sd), 드물게 대박(breakout).
// 시장 상한(market_cap): 커질수록 성장이 줄어(로지스틱) 상한을 넘지 않는다(세션 7 검수 S7-02 — 복리 폭증 방지).
// 소득 = 구독자 × 단가(만 원/명/년), pay_knee명을 넘는 몫은 체감(로그) — 큰 채널도 현실 시장 규모 안의 수입.
import { ventureIncome } from '../venture.js';

export function audiencePay(C, subs) {
  const knee = C.pay_knee ?? Infinity;
  const eff = subs <= knee ? subs : knee * (1 + Math.log(subs / knee));
  return Math.round((eff * C.per_sub) / 10) * 10;
}

export default {
  id: 'audience',
  eventTags: ['audience'],
  onYear({ data, params, rec, rng, coreZ, out }) {
    const C = data.balance.jobs.career.modules.audience;
    const prev = rec.mod?.audience?.subs ?? C.start;
    let g = rng.normal(C.drift + C.skill * coreZ, params.growth_sd);
    const breakout = rng.chance(params.breakout ?? 0);
    if (breakout) g += C.breakout_jump;
    const cap = C.market_cap ?? Infinity;
    // 성장 몫만 남은 시장만큼(줄어드는 해는 그대로)
    if (g > 0) g *= Math.max(0, 1 - prev / cap);
    const subs = Math.min(cap, Math.max(10, Math.round(prev * Math.exp(g))));
    const marketIncome = audiencePay(C, subs);
    const sample = ventureIncome(data, { id: 'job_youtuber' }, rng);
    const reach = Math.min(3, Math.max(0.1, subs / (C.start * 4)));
    out.payOverride = sample == null ? marketIncome : Math.min(marketIncome, sample * reach);
    if (breakout) out.logs.push({ type: 'job_breakout', subs });
    if (subs < C.give_up_subs && (rec.mod?.audience?.years ?? 0) >= C.give_up_years) out.quit = 'quit';
    return { subs, years: (rec.mod?.audience?.years ?? 0) + 1 };
  },
};
