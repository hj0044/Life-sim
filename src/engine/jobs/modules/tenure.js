// 정년 보장·호봉(tenure): 구조조정이 거의 없고(restructure_mult), 해마다 호봉(step_per_year) 만큼 오른다, 정년 retire_age
export default {
  id: 'tenure',
  eventTags: ['tenure'],
  retireAge: (params) => params.retire_age,
  onYear({ data, params, out }) {
    const C = data.balance.jobs.career.modules.tenure;
    out.restructureMult = (out.restructureMult ?? 1) * C.restructure_mult;
    out.payMult *= 1 + (params.step_per_year ?? 1) * C.step_pay;
    return undefined;
  },
};
