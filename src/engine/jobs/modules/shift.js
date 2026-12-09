// 교대 근무(shift): 밤 근무 비중만큼 스트레스·건강 부담(해마다), 연애 접촉은 이벤트 조건(job_module: shift)으로
export default {
  id: 'shift',
  eventTags: ['night_shift'],
  onYear({ data, params, out }) {
    const C = data.balance.jobs.career.modules.shift;
    const night = params.night_share ?? C.default_night;
    out.stress += C.stress * night;
    out.health += C.health * night;
    return undefined;
  },
};
