// 면허·자격(license): 면허가 있어야 일한다(진입 요건 track·license가 거른다). 해마다 유지 — 면허 직업은 구조조정에 덜 흔들린다.
export default {
  id: 'license',
  eventTags: ['licensed'],
  onYear({ data, out }) {
    out.restructureMult = (out.restructureMult ?? 1) * data.balance.jobs.career.modules.license.restructure_mult;
    return undefined;
  },
};
