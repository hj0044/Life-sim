// 짧은 전성기(career_window): 연봉 = 창업형 분위(선수 고정 실력 + 올해 운) × 전성기 거리 배수, 바닥 = ventures floor(최저 연봉), 부상(injury) 확률, 은퇴 나이(retire_age 범위)에 은퇴 → 전직
import { ventureIncome, ventureProfile } from '../venture.js';

export default {
  id: 'career_window',
  income: true, // 창업형 소득 모듈(연봉을 payOverride로 정한다)
  eventTags: ['short_career'],
  onYear({ data, job, params, rec, rng, age, out }) {
    const C = data.balance.jobs.career.modules.career_window;
    const [p0, p1] = params.peak_age;
    const dist = age < p0 ? p0 - age : age > p1 ? age - p1 : 0;
    const mem = { z: rec.mod?.career_window?.z };
    const base = ventureIncome(data, job, rng, mem) ?? 0;
    out.payOverride = Math.max(ventureProfile(data, job)?.floor ?? 0, base * Math.max(C.min_mult, 1 - C.fall * dist));
    const retireAt = rec.mod?.career_window?.retire_at ?? Math.round(rng.float(params.retire_age[0], params.retire_age[1]));
    if (rng.chance(params.injury ?? 0)) {
      out.health += C.injury_health;
      out.logs.push({ type: 'job_injury' });
      if (rng.chance(C.injury_retire)) out.quit = 'career_end';
    }
    if (age >= retireAt) out.quit = 'career_end'; // 직종 은퇴(전직 가능) — 노동시장 은퇴(retire)와 구분(S7-03)
    return { retire_at: retireAt, z: mem.z };
  },
};
