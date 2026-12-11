// 짧은 전성기(career_window): 전성기 나이(peak_age)에 연봉 배수 최대, 부상(injury) 확률, 은퇴 나이(retire_age 범위)에 은퇴 → 전직
import { ventureIncome } from '../venture.js';

export default {
  id: 'career_window',
  eventTags: ['short_career'],
  onYear({ data, job, params, rec, rng, age, out }) {
    const C = data.balance.jobs.career.modules.career_window;
    const [p0, p1] = params.peak_age;
    const dist = age < p0 ? p0 - age : age > p1 ? age - p1 : 0;
    out.payOverride = Math.max(3000, ventureIncome(data, job ?? { id: 'job_athlete' }, rng) * Math.max(C.min_mult, 1 - C.fall * dist));
    const retireAt = rec.mod?.career_window?.retire_at ?? Math.round(rng.float(params.retire_age[0], params.retire_age[1]));
    if (rng.chance(params.injury ?? 0)) {
      out.health += C.injury_health;
      out.logs.push({ type: 'job_injury' });
      if (rng.chance(C.injury_retire)) out.quit = 'career_end';
    }
    if (age >= retireAt) out.quit = 'career_end'; // 직종 은퇴(전직 가능) — 노동시장 은퇴(retire)와 구분(S7-03)
    return { retire_at: retireAt };
  },
};
