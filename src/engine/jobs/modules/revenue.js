// 매출형(창업): 업종 순이익 분위(로그 보간 + 손실 꼬리) — 사업 고정 실력(mem) + 올해 운 + 핵심 능력 가점.
// 폐업은 조건부 생존율(1·3·5년, 없으면 params.survival_5y)에서 나온 그 해 확률. 적자는 가계에서 빠진다(jobs.paySalary).
import { closureChance, ventureIncome, ventureProfile } from '../venture.js';

export default {
  id: 'revenue',
  income: true, // 창업형 소득 모듈(연봉을 payOverride로 정한다)
  eventTags: ['self_employed'],
  onYear({ data, job, params, rec, rng, cycle, coreZ = 0, years, out }) {
    const C = data.balance.jobs.career.modules.revenue;
    const mem = { ...(rec.mod?.revenue ?? {}) };
    const income = ventureIncome(data, job, rng, mem, C.skill * coreZ);
    out.payOverride = income ?? 0;
    const profile = ventureProfile(data, job);
    const hazard = profile?.survival ? closureChance(profile.survival, Math.max(0, years - 1)) : 1 - (params.survival_5y ?? 0.4) ** 0.2;
    if (rng.chance(hazard * (cycle === 'recession' ? C.recession_mult : 1))) {
      out.quit = 'closure';
      out.logs.push({ type: 'job_closure', years: Math.floor(years) });
    }
    return { z: mem.z, income: out.payOverride };
  },
};
