// 구독자·인지도(audience): 구독자 = 이전 × e^(성장 × 남은 시장) — 성장 ~ N(능력, growth_sd), 드물게 대박(breakout).
// 시장 상한(market_cap): 커질수록 성장이 줄어(로지스틱) 상한을 넘지 않는다(세션 7 검수 S7-02 — 복리 폭증 방지).
// 소득 = min(구독자 × 단가(pay_knee명을 넘는 몫은 체감 — 상한 유지), 창업형 순이익 분위 × 도달 배수(reach: 구독자 / (start × reach.ref), [min, max]))
//   순이익 분위는 채널 고정 실력(mem) + 올해 운(세션 7④ — 실제 크리에이터 순이익 분포).
import { ventureIncome } from '../venture.js';

export function audiencePay(C, subs) {
  const knee = C.pay_knee ?? Infinity;
  const eff = subs <= knee ? subs : knee * (1 + Math.log(subs / knee));
  return Math.round((eff * C.per_sub) / 10) * 10;
}

export default {
  id: 'audience',
  income: true, // 창업형 소득 모듈(연봉을 payOverride로 정한다)
  eventTags: ['audience'],
  onYear({ data, job, params, rec, rng, coreZ, out }) {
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
    const mem = { z: rec.mod?.audience?.z };
    const sample = ventureIncome(data, job, rng, mem);
    const R = C.reach;
    const reach = Math.min(R.max, Math.max(R.min, subs / (C.start * R.ref)));
    // 손실(장비·제작비)은 도달 배수와 상관없다 — 이익만 채널 규모를 따른다
    out.payOverride = sample == null ? marketIncome : sample < 0 ? sample : Math.min(marketIncome, sample * reach);
    if (breakout) out.logs.push({ type: 'job_breakout', subs });
    if (subs < C.give_up_subs && (rec.mod?.audience?.years ?? 0) >= C.give_up_years) out.quit = 'quit';
    return { subs, z: mem.z, years: (rec.mod?.audience?.years ?? 0) + 1 };
  },
};
