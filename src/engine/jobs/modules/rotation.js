// 순환 발령(rotation): 영업점 every_years, 본부 hq_every_years마다 부서·근무지 이동. 근무 도시가 바뀌면 주거 선택 훅(15B — 이사는 세션 7③, 강제 이사 없음).
export default {
  id: 'rotation',
  eventTags: ['transfer'],
  onYear({ data, params, rec, state, rng, years, out, employer }) {
    const C = data.balance.jobs.career.modules.rotation;
    const since = state.post_years ?? 0;
    const hq = (rec.dept ?? '').includes(C.hq_word);
    const [lo, hi] = (hq && params.hq_every_years) || params.every_years;
    const next = since + 1;
    if (next < lo || (next < hi && !rng.chance(C.p_between))) return { post_years: next };
    const depts = (employer?.depts ?? []).filter((d) => d !== rec.dept);
    const dept = depts.length ? rng.pick(depts) : rec.dept;
    const moveCity = rng.chance(params.city_change ?? 0);
    let city = rec.city;
    if (moveCity) {
      const pool = (data['defs/regions']?.cities ?? []).map((c) => c.id).filter((c) => c !== rec.city);
      if (pool.length) city = rng.pick(pool);
    }
    out.transfer = { dept, city, from_city: rec.city, city_changed: !!(city && city !== rec.city) };
    out.logs.push({ type: 'job_transfer', dept, city, city_changed: out.transfer.city_changed, years });
    out.emits.push(['job_transfer', { dept, city, city_changed: out.transfer.city_changed }]);
    if (out.transfer.city_changed) out.emits.push(['housing_choice_hook', { reason: 'job_transfer', city, from: rec.city }]);
    return { post_years: 0 };
  },
};
