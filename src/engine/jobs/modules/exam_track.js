// 시험 승진(exam_track): params.ranks 직급은 승진 시험 합격으로만(합격률 pass_rate × 능력). 승진 판정(career.js)이 이 모듈 값을 읽는다.
export default {
  id: 'exam_track',
  eventTags: ['promotion_exam'],
  /** 이 직급이 시험으로 오르는지 → 한 해 합격 확률 | null */
  examChance(params, rankId, meritZ) {
    if (!(params.ranks ?? []).includes(rankId)) return null;
    return Math.max(0.01, Math.min(0.9, (params.pass_rate ?? 0.2) * Math.exp(0.5 * meritZ)));
  },
  onYear() { return undefined; },
};
