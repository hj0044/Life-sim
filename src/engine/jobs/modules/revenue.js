// 매출형: 업종별 순이익 분위와 조건부 생존율을 따른다. 적자는 가계 소득에서 차감한다.
import { closureChance, ventureIncome, ventureProfile } from '../venture.js';

export default {
  id: 'revenue',
  eventTags: ['self_employed'],
  onYear({ data, job, params, rng, cycle, coreZ, years, out }) {
    const income = ventureIncome(data, job, rng);
    const skill = Math.max(0.75, Math.min(1.3, 1 + 0.08 * coreZ));
    out.payOverride = income == null ? 0 : Math.round(income * (income >= 0 ? skill : 1 / skill));
    const profile = ventureProfile(data, job);
    const fallback = 1 - (params.survival_5y ?? 0.4) ** 0.2;
    const hazard = profile?.survival ? closureChance(profile.survival, Math.max(0, years - 1)) : fallback;
    if (rng.chance(hazard * (cycle === 'recession' ? 1.15 : 1))) {
      out.quit = 'closure';
      out.logs.push({ type: 'job_closure', years: Math.floor(years) });
    }
    return { income: out.payOverride };
  },
};
