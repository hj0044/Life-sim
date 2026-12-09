// 직업·아르바이트 요건(requires) 공통 판정 — 주인공과 NPC가 같은 함수(DESIGN 11.0·14.1).
// 요건 키(이 목록만, 스키마가 검사): age [min, max] · education_min(학력 단계 id) · majors[전공 id] ·
//   stats { 능력치 id: 최솟값 } · enrolled('university_or_grad' — 대학 재학 이상 또는 졸업) · military_done(true)
//   · track[전문 트랙 id](13.4, 다닌 트랙 중 하나) · license(true — 그 트랙 국가시험 합격, 세션 7②)
// 사람 요약 person: { age, level(학력 단계 id), major, stats { id: 값 }, enrolled(bool), military('done'|'exempt'|...), tracks[], license[] }
// 학력 단계: none(고교 미졸업) < high(고졸) < 대학 등급(defs/education tiers의 역순: junior … sky)
export const REQUIRE_KEYS = ['age', 'education_min', 'majors', 'stats', 'enrolled', 'military_done', 'track', 'license'];

/** 학력 단계 순서(낮음 → 높음) */
export function educationLevels(data) {
  const tiers = data['defs/education'].tiers.map((t) => t.id).reverse();
  return ['none', 'high', ...tiers];
}

/** 요건 판정 → { ok, fails: [{ key, need, have }] } */
export function checkRequires(data, req = {}, person) {
  const fails = [];
  if (req.age) {
    const [lo, hi] = req.age;
    if (person.age < lo || person.age > hi) fails.push({ key: 'age', need: req.age, have: person.age });
  }
  if (req.education_min) {
    const order = educationLevels(data);
    if (order.indexOf(person.level ?? 'none') < order.indexOf(req.education_min)) fails.push({ key: 'education_min', need: req.education_min, have: person.level ?? 'none' });
  }
  if (req.majors && !req.majors.includes(person.major)) fails.push({ key: 'majors', need: req.majors, have: person.major ?? null });
  for (const [id, min] of Object.entries(req.stats ?? {})) {
    const v = person.stats?.[id] ?? 0;
    if (v < min) fails.push({ key: 'stats', stat: id, need: min, have: Math.floor(v) });
  }
  if (req.enrolled === 'university_or_grad' && !person.enrolled) fails.push({ key: 'enrolled', need: req.enrolled, have: false });
  if (req.military_done && !['done', 'exempt', 'none'].includes(person.military)) fails.push({ key: 'military_done', need: true, have: person.military });
  if (req.track && !req.track.some((t) => (person.tracks ?? []).includes(t))) fails.push({ key: 'track', need: req.track, have: person.tracks ?? [] });
  if (req.license) {
    const passed = person.license ?? [];
    const ok = req.track ? req.track.some((t) => passed.includes(t)) : passed.length > 0;
    if (!ok) fails.push({ key: 'license', need: req.track ?? true, have: false });
  }
  return { ok: !fails.length, fails };
}
