// education: 학기 성적 → 고교 유형 → 수능·재수 → 대학 등급·전공 → 졸업, 군 복무 연결점(세션 6, DESIGN 13).
//
// 주인공과 NPC는 같은 순수 함수(termZ·pctOf·highSchoolPlan·examZ·tierOf·decide·majorFits, 군 복무는 military/rules.js militaryFor)를 쓴다(DESIGN 11.0).
//   - 주인공: 턴마다 진행(학기말 일정이 지나가면 성적, 수능 일정 → 시험, 결과 발표일 → 결정 이벤트).
//   - NPC: 등록할 때(만남·새 게임) 저장된 시드로 같은 함수를 학기 순서대로 돌려 경로 전체를 정해 둔다(능력치는 NPC 규칙: 재능 × 나이 상한 × 발달 비율).
//
// state.education = {
//   hero: 주인공 기록 { terms: [{ ay, term, stage, year, z, pct, grade }], high_type, high_inst, high_options, high_plan,
//          exams: [{ ay, z, pct, grade, tier }], exam_state: null|'waiting'|'deciding', options, plan, retakes, retake_ay,
//          decision: null|'enroll'|'work', tier, institution_id, major, fits, entry, years, military: {start,end}|'exempt'|null, bonus },
//   npc: { [id]: { seed, path } },   path = 같은 모양(terms 대신 ms_pct·hs_pct 요약)
//   share: 이번 턴 공부 칸 비율, acc: { days, study } 학기(재수 기간) 누적, due: [처리할 일 'term:1'|'term:2'|'exam']
// }
// 엔진은 문장을 만들지 않는다: 로그 edu_term · edu_high_school · edu_exam · edu_exam_result · edu_admit · edu_retake · edu_work
//   · edu_major · edu_military · edu_graduated (화면 연출은 present.js + data/scenes.json education).
import { compare, inList } from '../core/conditions.js';
import { interp, clamp, curveSchema } from '../core/curves.js';
import { addDays, addMonths, cmpDate } from '../core/dates.js';
import { createRng } from '../core/rng.js';
import { scopeOf } from '../core/scope.js';
import { normCdf } from '../gen/household.js';
import { capRatio, traitMod } from '../gen/people.js';
import { academicYear, schoolStanding } from './time.js';
import { militaryFor } from '../military/rules.js';

const HERO = 'hero';
const B = (ctx) => ctx.data.balance.education;
const D = (ctx) => ctx.data['defs/education'];
const CAL = (ctx) => ctx.data.calendar.school;
const avg = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);

// ── 순수 계산(주인공·NPC 공통) ─────────────────────────
/** [나이, 평균, 표준편차] 표로 z */
export function refZ(table, age, value) {
  const mean = interp(table.map(([a, m]) => [a, m]), age);
  const sd = interp(table.map(([a, , s]) => [a, s]), age);
  return (value - mean) / Math.max(0.1, sd);
}

/**
 * 학기 점수 z: inputs { intellect, study, school, private, condition } (각각 z), talent(지성 재능 z, 선택), bonus, noise(표준정규 난수)
 * 재능 상한(DESIGN 13.2): cap.terms(지성·공부) 몫의 합이 재능이 정한 상한(ceiling 곡선)을 넘으면 넘는 부분은 soft배만 반영
 */
export function termZ(cfg, inputs, noise, bonus = 0) {
  const cap = cfg.talent_cap;
  let z = 0;
  let effort = 0;
  for (const [k, w] of Object.entries(cfg.weights)) {
    const v = w * clamp(inputs[k] ?? 0, -cfg.clamp, cfg.clamp);
    if (cap && cap.terms.includes(k)) effort += v;
    else z += v;
  }
  if (cap && inputs.talent != null) {
    const ceiling = talentCeiling(cap, inputs.talent);
    if (effort > ceiling) effort = ceiling + cap.soft * (effort - ceiling);
  }
  return z + effort + cfg.noise * noise + bonus;
}

/**
 * 큰 성적표(DESIGN 13.2): 등급 rule.grade_change단계 이상 변동 · rule.always에 든 학년(고3 등) · 특수 고교 판정 학기(apply).
 * 큰 성적표만 '다음 중요 순간까지'를 멈추고 카드로 보이며, 나머지는 요약 한 줄
 */
export function bigReportCard(rule, { stage, year, grade, prev, apply }) {
  if (!rule) return true;
  if (apply && rule.high_school_apply) return true;
  if ((rule.always ?? []).some((a) => a.stage === stage && (a.year == null || a.year === year))) return true;
  return prev != null && Math.abs(prev - grade) >= rule.grade_change;
}

/** 재능 상한(지성·공부 몫의 합, z 단위): 재능 z → 상한 곡선(ceiling — 낮은 재능은 너그럽게, 위로 갈수록 완만하게) */
export const talentCeiling = (cap, talentZ) => interp(cap.ceiling, talentZ);
/** 지성 계열 재능 평균 → z(talent_cap.ref = [평균, 표준편차], 인구 실측) */
export const talentZ = (cap, talentAvg) => (talentAvg - cap.ref[0]) / cap.ref[1];

const totalSd = (cfg) => Math.sqrt(Object.values(cfg.weights).reduce((s, w) => s + w * w, 0) + cfg.noise ** 2);
/** 백분위(0~100, 높을수록 좋음) */
export const pctOf = (cfg, z) => Math.round(1000 * normCdf(z / totalSd(cfg))) / 10;
/** 9등급(1 = 상위 4%) */
export function gradeOf(defs, pct) {
  const top = 100 - pct;
  const i = defs.grades.top_cut.findIndex((cut) => top <= cut);
  return i < 0 ? defs.grades.top_cut.length : i + 1;
}

/** 고교 유형: 지원 가능 목록(options)과 추첨 결과(plan). draws: { [type]: 0~1 } */
export function highSchoolPlan(defs, { pct, decile, big5 }, draws) {
  const options = [];
  let plan = null;
  for (const t of defs.high_schools) {
    if (t.default) continue;
    if (t.pct && !compare(pct, t.pct)) continue;
    if (t.income_decile && !compare(decile, t.income_decile)) continue;
    options.push(t.id);
    const chance = t.chance * (t.income ? interp(t.income, decile) : 1) * traitMod(big5, t.traits);
    if (!plan && (draws[t.id] ?? 1) < chance) plan = t.id;
  }
  const general = defs.high_schools.find((t) => t.default).id;
  return { options: [...options, general], plan: plan ?? general };
}

/** 수능 z: 고교 학기 z(뒤 학기 가중 평균) + 추이 기울기 + 고교 유형 보정 + 잡음 */
export function examZ(cfg, defs, highZs, highType, noise) {
  const w = cfg.recent_weights.slice(-highZs.length);
  const mean = highZs.length ? highZs.reduce((s, z, i) => s + z * w[i], 0) / w.reduce((a, b) => a + b, 0) : 0;
  let slope = 0;
  if (highZs.length > 1) {
    const xm = (highZs.length - 1) / 2;
    const zm = avg(highZs);
    const den = highZs.reduce((s, z, i) => s + (i - xm) ** 2, 0);
    slope = highZs.reduce((s, z, i) => s + (i - xm) * (z - zm), 0) / den;
  }
  const bonus = defs.high_schools.find((t) => t.id === highType)?.exam_bonus ?? 0;
  return cfg.trend * mean + cfg.slope * slope * (highZs.length - 1) + bonus + cfg.noise * noise;
}

/** 시험 z의 백분위(전체 응시자 분포의 표준편차 exam.sd — 리포트로 맞춘 값) */
export const examPct = (cfgExam, z) => Math.round(1000 * normCdf(z / cfgExam.sd)) / 10;

/** 백분위 → 대학 등급 id(진학 기회 없음 = null) */
export function tierOf(defs, pct) {
  const top = 100 - pct;
  return defs.tiers.find((t) => top <= t.top)?.id ?? null;
}
const rankOf = (defs, tier) => defs.tiers.find((t) => t.id === tier)?.rank ?? 0;

/**
 * 진학 의사(0~1) = 고교 유형 college_intent × (1 − 미진학 끌림). 끌림 = 합격 가능 등급의 기본 끌림(전문대일수록 큼, 상위권은 0)
 * × 형편(소득분위 곡선) ÷ 성향 — 성적이 아니라 형편·성향·진로로 미진학을 정한다(DESIGN 13.2). tier 없음(합격 없음)이면 고교 유형만
 */
export function enrollIntent(cfg, defs, { tier, highType, decile, big5 }) {
  const E = cfg.enroll;
  const base = defs.high_schools.find((t) => t.id === highType)?.college_intent ?? 1;
  if (!E || !tier) return base;
  const pull = ((E.pull[tier] ?? 0) * interp(E.income, decile)) / Math.max(0.2, traitMod(big5 ?? {}, E.traits));
  return clamp(base * (1 - pull), 0, 1);
}

/** 희망 직업 트랙(학부)의 수능 컷 중 가장 높은 것 | null */
export function wishCut(defs, wishTracks = []) {
  const cuts = (defs.tracks ?? []).filter((t) => t.stage === 'undergrad' && !t.deprecated && wishTracks.includes(t.id)).map((t) => t.cut);
  return cuts.length ? Math.max(...cuts) : null;
}

/** 결과 뒤 진학·재수·취업 자동 결정(NPC·주인공 자동 결정 공통). draws: { intent, retake }
 *  희망 트랙 컷(wishCut)에 wish_gap 이내로 모자라면 below_wish 확률로 재수(세션 7④ 후속, DESIGN 14.18-1) */
export function decide(cfg, defs, { tier, hope, retakes, highType, decile, big5, pct = null, wishCut: cut = null }, draws) {
  const R = cfg.retake;
  const canRetake = retakes < R.max;
  const incomeMult = interp(R.income, decile);
  if (canRetake && cut != null && pct != null && pct < cut && cut - pct <= (R.wish_gap ?? 0) && draws.retake < (R.below_wish ?? 0) * incomeMult) return 'retake';
  const intent = enrollIntent(cfg, defs, { tier, highType, decile, big5 });
  if (!tier) return canRetake && draws.retake < R.no_offer * incomeMult * intent ? 'retake' : 'work';
  if (draws.intent > intent) return 'work';
  if (canRetake && rankOf(defs, hope) - rankOf(defs, tier) >= R.hope_gap && draws.retake < R.below_hope * incomeMult) return 'retake';
  return 'enroll';
}

/** 전공 적성 순위 [{ id, score }] (재능 z 가중 평균 + 성격) — 등급 제한(min_tier_rank) 반영 */
export function majorFits(defs, talents, big5, tier) {
  const r = rankOf(defs, tier);
  return defs.majors
    .filter((m) => !m.deprecated && (!m.min_tier_rank || r >= m.min_tier_rank))
    .map((m) => {
      const wsum = Object.values(m.talents).reduce((a, b) => a + b, 0);
      let score = Object.entries(m.talents).reduce((s, [k, w]) => s + w * ((talents[k] ?? 50) - 50) / 16, 0) / wsum;
      for (const [k, c] of Object.entries(m.traits ?? {})) score += 0.5 * c * ((big5?.[k] ?? 50) - 50) / 50;
      return { id: m.id, score: Math.round(score * 100) / 100 };
    })
    .sort((a, b) => b.score - a.score);
}

/** 하고 싶은 전공: 성격만으로 고른 1순위(적성 1순위와 다르면) */
export function passionMajor(defs, fits, big5) {
  const ids = new Set(fits.map((f) => f.id));
  const by = defs.majors.filter((m) => ids.has(m.id)).map((m) => ({
    id: m.id, s: Object.entries(m.traits ?? {}).reduce((s, [k, c]) => s + c * ((big5?.[k] ?? 50) - 50), 0) + (m.talents.artistry ?? 0) * 5,
  })).sort((a, b) => b.s - a.s);
  return (by.find((m) => m.id !== fits[0]?.id) ?? by[0])?.id ?? fits[0]?.id;
}

/** 전공 자동 선택(적성 1·2순위·하고 싶은 것 확률) */
export function pickMajor(defs, fits, big5, draw) {
  const P = defs.major_pick;
  if (draw < P.fit1 || fits.length < 2) return fits[0].id;
  if (draw < P.fit1 + P.fit2) return fits[1].id;
  return passionMajor(defs, fits, big5);
}

/** 전문 학교 트랙(DESIGN 13.4): 수능 백분위로 들어갈 수 있는 학부 트랙 중 하나를 고름(cut 높은 것부터, pick × 성격 × 희망 직업).
 *  draws: { [trackId]: 0~1 }, wishTracks: 희망 직업이 요구하는 트랙 id 목록 → trackId | null */
export function pickTrack(defs, cfgTrack, { pct, big5, wishTracks = [], firm = false }, draws) {
  // 희망 트랙을 먼저 본다. 희망 트랙이 있으면 다른 트랙은 pick × other_mult(희망 직업이 있는데 다른 전문 학교로 새지 않게)
  const hasWish = (defs.tracks ?? []).some((t) => wishTracks.includes(t.id));
  const list = (defs.tracks ?? []).filter((t) => t.stage === 'undergrad' && !t.deprecated && pct >= t.cut)
    .sort((a, b) => (wishTracks.includes(b.id) - wishTracks.includes(a.id)) || b.cut - a.cut);
  for (const t of list) {
    const wish = wishTracks.includes(t.id);
    // firm = 직접 고른 희망 직업(주인공) — 성향에서 나온 넓은 희망(NPC 직군 성향)과 달리 wish_floor 이상
    const pw = Math.max(t.pick * cfgTrack.wish_mult, firm ? cfgTrack.wish_floor ?? 0 : 0);
    const p = wish ? Math.min(cfgTrack.wish_cap, pw) : t.pick * traitMod(big5 ?? {}, t.traits) * (hasWish ? cfgTrack.other_mult ?? 1 : 1);
    if ((draws[t.id] ?? 1) < p) return t.id;
  }
  return null;
}

/** 대학원 트랙(로스쿨): 졸업 때 자격(대학 등급 rank·능력치)이 되면 pick × 성격 × 희망 → trackId | null */
export function pickGradTrack(defs, cfgTrack, { tier, stats, big5, wishTracks = [], firm = false }, draws) {
  const r = rankOf(defs, tier);
  for (const t of (defs.tracks ?? []).filter((x) => x.stage === 'graduate' && !x.deprecated)) {
    if (t.min_tier_rank && r < t.min_tier_rank) continue;
    if (Object.entries(t.stat ?? {}).some(([k, v]) => (stats?.[k] ?? 0) < v)) continue;
    const wish = wishTracks.includes(t.id);
    const p = wish ? Math.min(cfgTrack.wish_cap, Math.max(t.pick * cfgTrack.wish_mult, firm ? cfgTrack.wish_floor ?? 0 : 0)) : t.pick * traitMod(big5 ?? {}, t.traits);
    if ((draws[t.id] ?? 1) < p) return t.id;
  }
  return null;
}

/** 국가시험 합격 확률: 기본 합격률 + 지성 z × license_z */
export function licensePass(cfgTrack, track, intellectZ) {
  return clamp(track.license.pass_rate + cfgTrack.license_z * intellectZ, 0.02, 0.995);
}
export const trackDef = (defs, id) => (defs.tracks ?? []).find((t) => t.id === id) ?? null;

const inWindow = (w, date) => w && typeof w === 'object' && cmpDate(date, w.start) >= 0 && cmpDate(date, w.end) < 0;
/** 대학 학년 계산에서 빼는 복무 학년도 수(entry ≤ y < ay, 복무 기간과 겹치는 학년도) */
function servedYears(cal, w, entry, ay) {
  if (!w || typeof w !== 'object') return 0;
  const from = academicYear(cal, w.start);
  const to = academicYear(cal, addDays(w.end, -1));
  return Math.max(0, Math.min(to, ay - 1) - Math.max(from, entry) + 1);
}
/** 휴학(세션 7④ — 선수 입단 등): rec.leaves [{ start, end | null, kind }] */
const onLeave = (rec, date) => (rec.leaves ?? []).some((w) => cmpDate(date, w.start) >= 0 && (!w.end || cmpDate(date, w.end) < 0));
/** 휴학으로 빠진 학년도: 학년도 첫날(calendar school.year_start)을 휴학 중에 맞은 해(entry ≤ y < ay — 군 복무와 같이 끝난 학년도만, 지금 학년도는 stalledNow) — 학기 중에 잠깐 쉰 것은 빼지 않는다 */
function leaveYears(cal, w, entry, ay) {
  let n = 0;
  for (let y = Math.max(entry, academicYear(cal, w.start)); y < ay; y++) {
    const first = { year: y, month: cal.year_start.month, day: cal.year_start.day };
    if (cmpDate(first, w.start) >= 0 && (!w.end || cmpDate(first, w.end) < 0)) n++;
  }
  return n;
}
/** 학년 계산에서 빼는 학년도(끝난 학년도 entry ≤ y < ay): 군 복무 + 휴학 */
function pausedYears(cal, rec, entry, ay) {
  return servedYears(cal, rec.military, entry, ay) + (rec.leaves ?? []).reduce((a, w) => a + leaveYears(cal, w, entry, ay), 0);
}
/** 지금 학년도 첫날을 휴학 중에 맞았고 바로 앞 학년도는 다닌 해면 1 — 그해 학년이 오르지 않는다(지난해 학년 그대로).
 *  앞 학년도가 이미 쉰 해(복무 등)면 오를 학년이 없으니 0(세션 8-1 회귀: 전역 뒤 휴학이 학년을 두 번 깎던 것) */
function stalledNow(cal, rec, entry, ay) {
  if (ay - 1 < entry) return 0;
  const first = { year: ay, month: cal.year_start.month, day: cal.year_start.day };
  if (!(rec.leaves ?? []).some((w) => cmpDate(first, w.start) >= 0 && (!w.end || cmpDate(first, w.end) < 0))) return 0;
  return pausedYears(cal, rec, ay - 1, ay) > 0 ? 0 : 1;
}

/** 지금 소속(affiliation이 묻는다): 특수 고교·재수·군 복무·대학 | false(학생 아님) | undefined(기본 학제에 맡김) */
export function standingOf(defs, cal, rec, birthYear, date) {
  if (!rec) return undefined;
  const ay = academicYear(cal, date);
  const idx = ay - (birthYear + cal.entry_year_offset);
  const school = cal.stages.reduce((s, st) => s + st.years, 0);
  const highStart = school - cal.stages.at(-1).years;
  if (idx < highStart) return undefined;
  if (idx < school) {
    return rec.high_type && rec.high_inst ? { type: 'high', grade: idx - highStart + 1, institution_id: rec.high_inst, school_type: rec.high_type } : undefined;
  }
  if (inWindow(rec.military, date)) return { type: 'military', grade: null };
  if (onLeave(rec, date)) return false; // 휴학 중: 학생이 아니다(소속은 직장 등 다른 쪽)
  if (rec.retake_ay === ay) return { type: 'retake', grade: null };
  if (rec.decision === 'enroll' && rec.entry != null && ay >= rec.entry) {
    const done = ay - rec.entry - pausedYears(cal, rec, rec.entry, ay) - stalledNow(cal, rec, rec.entry, ay);
    if (done < rec.years) return { type: 'university', grade: done + 1, institution_id: rec.institution_id, tier: rec.tier, track: rec.track ?? null };
  }
  // 대학원 트랙(로스쿨): 졸업 뒤 entry 학년도부터 years년
  if (rec.grad && ay >= rec.grad.entry && ay - rec.grad.entry < rec.grad.years) {
    return { type: 'university', grade: ay - rec.grad.entry + 1, institution_id: rec.institution_id, tier: rec.tier, track: rec.grad.track };
  }
  return rec.decision || rec.exam_state || rec.exams?.length ? false : undefined;
}

/** 대학 고르기: 등급 안에서 같은 시·도(local 등급) 우선, 없으면 등급 전체 */
function pickUniversity(ctx, tier, province, draw) {
  const all = ctx.data['defs/institutions'].institutions.filter((i) => i.type === 'university' && i.tier === tier && !i.deprecated);
  const tierDef = D(ctx).tiers.find((t) => t.id === tier);
  const cityProv = (id) => ctx.data['defs/regions'].cities.find((c) => c.id === id)?.province;
  const near = all.filter((i) => cityProv(i.city) === province);
  const pool = (tierDef?.local || tier === 'flagship') && near.length ? near : all;
  return pool[Math.floor(draw * pool.length) % pool.length]?.id ?? null;
}

/** 특수 고교 고르기: 특성화고는 같은 도시, 특목·자사는 같은 시·도 */
function pickHighSchool(ctx, type, city, draw) {
  const all = ctx.data['defs/institutions'].institutions.filter((i) => i.type === 'high' && i.school_type === type && !i.deprecated);
  const cities = ctx.data['defs/regions'].cities;
  const prov = cities.find((c) => c.id === city)?.province;
  const same = all.filter((i) => i.city === city);
  const near = all.filter((i) => cities.find((c) => c.id === i.city)?.province === prov);
  const pool = same.length ? same : near.length ? near : all;
  return pool.length ? pool[Math.floor(draw * pool.length) % pool.length].id : null;
}

// 학기 순서(학교 단계 인덱스·학기) → 그 학기 끝의 대략 나이(출생 3월 학제 기준)
const termAge = (cal, idx, term) => idx + cal.entry_year_offset + (term === 1 ? 0.4 : 0.8);
function termStages(ctx) {
  const cal = CAL(ctx);
  const out = [];
  let start = 0;
  for (const st of cal.stages) {
    if (D(ctx).terms.stages.includes(st.id)) for (let y = 0; y < st.years; y++) for (const term of [1, 2]) out.push({ stage: st.id, idx: start + y, year: y + 1, term });
    start += st.years;
  }
  return out;
}

// ── NPC 경로(등록 시 한 번, 같은 함수) ─────────────────
function npcInputs(state, ctx, id) {
  const v = ctx.select('npc.person', id);
  if (!v) return null;
  const home = ctx.select('family.isMember', id) ? ctx.select('family.info') : ctx.select('npc.home', id) ?? {};
  const heroBirth = state.time?.birth ?? ctx.data.balance.time.start_date;
  return {
    sex: v.gender, birthYear: heroBirth.year - v.age_offset, talents: v.talents, dev: v.dev, big5: v.personality?.big5 ?? {},
    city: home.city, decile: home.income_decile ?? 5,
    wishTracks: ctx.has('jobs.wishTracks') ? ctx.select('jobs.wishTracks', id) : [],
    healthZ: ctx.has('military.healthZ') ? ctx.select('military.healthZ', id) : 0,
  };
}

/** 졸업 학년도: entry부터 복무 학년도를 빼고 years년을 채운 다음 학년도 */
function graduationAy(cal, rec) {
  let ay = rec.entry;
  while (ay - rec.entry - pausedYears(cal, rec, rec.entry, ay) < rec.years) ay++;
  return ay;
}

/** NPC 트랙 뒤처리(같은 규칙): 로스쿨 진학·국가시험(합격 학년도·응시 횟수) */
function npcTrackAfter(ctx, rec, p, talent, rng) {
  const defs = D(ctx);
  const TR = B(ctx).track;
  const cal = CAL(ctx);
  if (rec.decision !== 'enroll') return;
  let gradAy = graduationAy(cal, rec);
  if (!rec.track) {
    const stats = Object.fromEntries(ctx.data['defs/stats'].stats.map((d) => [d.id, Math.round((p.talents[d.id] ?? 0) * capRatio(ctx, d, 24) * (p.dev?.[d.id] ?? 0.6))]));
    const draws = Object.fromEntries((defs.tracks ?? []).map((t) => [t.id, rng.float()]));
    const g = pickGradTrack(defs, TR, { tier: rec.tier, stats, big5: p.big5, wishTracks: p.wishTracks }, draws);
    if (g) {
      rec.grad = { track: g, entry: gradAy, years: trackDef(defs, g).years, graduated: null };
      gradAy += rec.grad.years;
    }
  }
  const t = trackDef(defs, rec.grad?.track ?? rec.track);
  if (t?.license) {
    rec.license = { track: t.id, passed: null, tries: 0 };
    for (let k = 0; k < t.license.retry; k++) {
      rec.license.tries++;
      if (rng.float() < licensePass(TR, t, talent ?? 0)) { rec.license.passed = gradAy + k; break; }
    }
  }
}

/** NPC(또는 같은 입력의 생성 인물) 경로 전체 — 리포트도 이 함수를 쓴다 */
export function simulatePath(ctx, p, rng) {
  const G = B(ctx).grade;
  const defs = D(ctx);
  const cal = CAL(ctx);
  const city = ctx.data['defs/regions'].cities.find((c) => c.id === p.city);
  const fixed = {
    study: (p.big5[G.study.npc_trait] ?? G.study.trait_mean) - G.study.trait_mean,
    school: ((city?.school ?? G.school_ref[0]) - G.school_ref[0]) / G.school_ref[1],
    private: interp(G.private, p.decile),
    condition: 0,
  };
  fixed.study /= G.study.trait_sd;
  // 지성 계열 현재값(NPC 규칙 = gen/people currentStats와 같은 식, 계열 능력치만)
  const intel = ctx.data['defs/stats'].stats.filter((d) => d.group === 'intellect');
  const talent = G.talent_cap ? talentZ(G.talent_cap, intel.reduce((s, d) => s + (p.talents[d.id] ?? 0), 0) / intel.length) : null;
  const intellectAt = (age) => refZ(G.intellect_ref.npc, age, intel.reduce((s, d) => s + Math.round((p.talents[d.id] ?? 0) * capRatio(ctx, d, age) * (p.dev?.[d.id] ?? 0.6) * 10) / 10, 0) / intel.length);
  const terms = termStages(ctx).map((t) => {
    const z = termZ(G, { ...fixed, talent, intellect: intellectAt(termAge(cal, t.idx, t.term)) }, rng.normal());
    return { ...t, z, pct: pctOf(G, z) };
  });
  const ms = terms.filter((t) => t.stage !== 'high');
  const hs = terms.filter((t) => t.stage === 'high');
  const msPct = avg(ms.slice(-4).map((t) => t.pct));
  const draws = Object.fromEntries(defs.high_schools.map((t) => [t.id, rng.float()]));
  const { plan: high_type } = highSchoolPlan(defs, { pct: msPct, decile: p.decile, big5: p.big5 }, draws);
  const examYear = p.birthYear + cal.entry_year_offset + cal.stages.reduce((s, st) => s + st.years, 0) - 1;
  const rec = {
    birth_year: p.birthYear, ms_pct: Math.round(msPct), hs_pct: Math.round(avg(hs.map((t) => t.pct))), high_type,
    high_inst: high_type === defs.high_schools.find((t) => t.default).id ? null : pickHighSchool(ctx, high_type, p.city, rng.float()),
    exams: [], retakes: 0, retake_ay: null, decision: null, tier: null, institution_id: null, major: null, entry: null, years: null, military: null,
    track: null, grad: null, license: null,
  };
  const hope = tierOf(defs, avg(hs.map((t) => t.pct)));
  let z = examZ(B(ctx).exam, defs, hs.map((t) => t.z), high_type, rng.normal());
  for (let ay = examYear; ; ay++) {
    const pct = examPct(B(ctx).exam, z);
    const tier = tierOf(defs, pct);
    rec.exams.push({ ay, pct, grade: gradeOf(defs, pct), tier });
    const choice = decide(B(ctx), defs, { tier, hope, retakes: rec.retakes, highType: high_type, decile: p.decile, big5: p.big5, pct, wishCut: wishCut(defs, p.wishTracks) }, { intent: rng.float(), retake: rng.float() });
    if (choice === 'retake') {
      rec.retakes++;
      rec.retake_ay = ay + 1;
      const R = B(ctx).retake;
      z += R.gain + R.study * clamp(fixed.study, -G.clamp, G.clamp) + R.noise * rng.normal();
      continue;
    }
    rec.decision = choice;
    if (choice === 'enroll') {
      rec.tier = tier;
      rec.entry = ay + 1;
      rec.years = defs.tiers.find((t) => t.id === tier).years;
      rec.institution_id = pickUniversity(ctx, tier, city?.province, rng.float());
      rec.major = pickMajor(defs, majorFits(defs, p.talents, p.big5, tier), p.big5, rng.float());
      const tdraws = Object.fromEntries((defs.tracks ?? []).map((t) => [t.id, rng.float()]));
      rec.track = pickTrack(defs, B(ctx).track, { pct, big5: p.big5, wishTracks: p.wishTracks }, tdraws);
      if (rec.track) {
        const t = trackDef(defs, rec.track);
        rec.years = t.years;
        if (t.major) rec.major = t.major;
      }
    }
    break;
  }
  // 군 복무(세션 7③): 주인공과 같은 규칙(defs/military — 건강 판정 → 면제·보충역·현역, 입대 시기 가중치)
  rec.military = militaryFor(ctx.data['defs/military'], { sex: p.sex, birthYear: p.birthYear, entry: rec.decision === 'enroll' ? rec.entry : null, years: rec.years ?? 4, healthZ: p.healthZ ?? 0 }, { judge: rng.normal(), plan: rng.float() });
  npcTrackAfter(ctx, rec, p, talent, rng);
  return rec;
}

function registerNpc(state, ctx, id) {
  if (id === HERO || state.education.npc[id]?.path) return;
  const seed = state.education.npc[id]?.seed ?? ctx.rng.int(1, 0x7fffffff);
  const p = npcInputs(state, ctx, id);
  state.education.npc[id] = { seed, path: p ? simulatePath(ctx, p, createRng({ a: seed })) : null };
}

// ── 주인공 진행 ────────────────────────────────────
function heroRec(state) {
  return state.education.hero;
}
function schoolIdx(state, ctx) {
  const cal = CAL(ctx);
  return academicYear(cal, state.time.date) - (state.time.birth.year + cal.entry_year_offset);
}
function heroInputs(state, ctx, studyShare) {
  const G = B(ctx).grade;
  const fam = ctx.select('family.info');
  const city = ctx.select('family.city');
  return {
    intellect: refZ(G.intellect_ref.hero, ctx.select('time.ageExact'), ctx.select('stats.group', 'intellect').value),
    study: interp(G.study.curve, studyShare),
    school: ((city?.school ?? G.school_ref[0]) - G.school_ref[0]) / G.school_ref[1],
    private: interp(G.private, fam.income_decile ?? 5),
    condition: interp(G.condition, ctx.select('status.value', 'stress') ?? 30),
    talent: G.talent_cap ? talentZ(G.talent_cap, ctx.select('stats.group', 'intellect').talent) : null,
  };
}
const accShare = (acc) => (acc.days > 0 ? acc.study / acc.days : 0);

function heroTerm(state, ctx, term) {
  const rec = heroRec(state);
  const G = B(ctx).grade;
  const defs = D(ctx);
  const stand = schoolStanding(CAL(ctx), state.time.birth.year, state.time.date);
  if (!defs.terms.stages.includes(stand.id)) return;
  const ay = academicYear(CAL(ctx), state.time.date);
  if (rec.terms.some((t) => t.ay === ay && t.term === term)) return;
  const share = accShare(state.education.acc);
  const z = termZ(G, heroInputs(state, ctx, share), ctx.rng.normal(), rec.bonus ?? 0);
  const pct = pctOf(G, z);
  const prev = rec.terms.at(-1);
  const t = { ay, term, stage: stand.id, year: stand.grade, z: Math.round(z * 1000) / 1000 || 0, pct, grade: gradeOf(defs, pct), study: Math.round(share * 100) / 100 };
  rec.terms.push(t);
  rec.bonus = 0;
  state.education.acc = { days: 0, study: 0 };
  // 중3 2학기 성적이 나오면 고교 원서
  const last = CAL(ctx).stages.find((s) => s.id === stand.id);
  const nextIsHigh = CAL(ctx).stages[CAL(ctx).stages.indexOf(last) + 1]?.id === 'high';
  const apply = nextIsHigh && stand.grade === last.years && term === 2 && !rec.high_type;
  const big = bigReportCard(B(ctx).report_card, { stage: t.stage, year: t.year, grade: t.grade, prev: prev?.grade ?? null, apply });
  ctx.log({ type: 'edu_term', stage: t.stage, year: t.year, term, pct, grade: t.grade, prev: prev?.grade ?? null, big });
  ctx.emit('edu_term', { ...t, big });
  if (apply) highSchoolApply(state, ctx);
}

function highSchoolApply(state, ctx) {
  const rec = heroRec(state);
  const defs = D(ctx);
  const ms = rec.terms.filter((t) => t.stage !== 'high');
  const pct = avg(ms.slice(-4).map((t) => t.pct));
  const draws = Object.fromEntries(defs.high_schools.map((t) => [t.id, ctx.rng.float()]));
  const r = highSchoolPlan(defs, { pct, decile: ctx.select('family.info').income_decile ?? 5, big5: ctx.select('personality.big5') }, draws);
  rec.high_options = r.options;
  rec.high_plan = r.plan;
  rec.high_pct = Math.round(pct);
  if (!trigger(ctx, 'evt_edu_highschool_apply')) setHighSchool(state, ctx, 'plan');
}

function setHighSchool(state, ctx, want) {
  const rec = heroRec(state);
  const defs = D(ctx);
  if (rec.high_type) return;
  const general = defs.high_schools.find((t) => t.default).id;
  let type = want === 'plan' ? rec.high_plan : want;
  if (!rec.high_options?.includes(type)) type = general;
  let ok = true;
  // 직접 지원한 경쟁 학교: 추첨에서 이미 붙었으면 합격, 아니면 한 번 더 판정(같은 확률)
  const def = defs.high_schools.find((t) => t.id === type);
  if (type !== rec.high_plan && def.chance != null && type !== 'vocational') {
    const decile = ctx.select('family.info').income_decile ?? 5;
    ok = ctx.rng.float() < def.chance * (def.income ? interp(def.income, decile) : 1) * traitMod(ctx.select('personality.big5'), def.traits);
  }
  if (!ok) type = general;
  rec.high_type = type;
  rec.high_inst = type === general ? null : pickHighSchool(ctx, type, ctx.select('family.city')?.id, ctx.rng.float());
  ctx.log({ type: 'edu_high_school', id: type, want: want === 'plan' ? rec.high_plan : want, ok, institution: rec.high_inst });
  ctx.emit('edu_high_school', { type, ok });
}

function heroExam(state, ctx) {
  const rec = heroRec(state);
  const defs = D(ctx);
  const ay = academicYear(CAL(ctx), state.time.date);
  if (rec.exams.some((e) => e.ay === ay) || rec.decision) return;
  let z;
  if (rec.retake_ay === ay && rec.exams.length) {
    const R = B(ctx).retake;
    const G = B(ctx).grade;
    const studyZ = interp(G.study.curve, accShare(state.education.acc));
    z = rec.exams.at(-1).z + R.gain + R.study * studyZ + R.noise * ctx.rng.normal();
  } else {
    const hs = rec.terms.filter((t) => t.stage === 'high').map((t) => t.z);
    z = examZ(B(ctx).exam, defs, hs, rec.high_type ?? 'general', ctx.rng.normal());
  }
  const pct = examPct(B(ctx).exam, z);
  rec.exams.push({ ay, z: Math.round(z * 1000) / 1000 || 0, pct, grade: gradeOf(defs, pct), tier: tierOf(defs, pct) });
  rec.exam_state = 'waiting';
  ctx.log({ type: 'edu_exam', pct, grade: gradeOf(defs, pct), retake: rec.retakes > 0 });
  ctx.emit('edu_exam', { pct });
}

function heroResult(state, ctx) {
  const rec = heroRec(state);
  const defs = D(ctx);
  const ex = rec.exams.at(-1);
  const hope = tierOf(defs, avg(rec.terms.filter((t) => t.stage === 'high').map((t) => t.pct)));
  rec.options = [...(ex.tier ? ['enroll'] : []), ...(rec.retakes < B(ctx).retake.max ? ['retake'] : []), 'work'];
  rec.plan = decide(B(ctx), defs, { tier: ex.tier, hope, retakes: rec.retakes, highType: rec.high_type ?? 'general', decile: ctx.select('family.info').income_decile ?? 5, big5: ctx.select('personality.big5'), pct: ex.pct, wishCut: wishCut(defs, heroWishTracks(ctx)) },
    { intent: ctx.rng.float(), retake: ctx.rng.float() });
  rec.hope = hope;
  rec.exam_state = 'deciding';
  ctx.log({ type: 'edu_exam_result', pct: ex.pct, grade: ex.grade, tier: ex.tier, hope, retake: rec.retakes > 0 });
  ctx.emit('edu_exam_result', { pct: ex.pct, tier: ex.tier });
  if (!trigger(ctx, 'evt_edu_exam_result')) decideHero(state, ctx, 'plan');
}

function decideHero(state, ctx, want) {
  const rec = heroRec(state);
  if (rec.exam_state !== 'deciding') return;
  const defs = D(ctx);
  let choice = want === 'plan' ? rec.plan : want;
  if (!rec.options.includes(choice)) choice = rec.options.includes(rec.plan) ? rec.plan : rec.options[0];
  const ex = rec.exams.at(-1);
  rec.exam_state = null;
  rec.plan = null;
  state.education.acc = { days: 0, study: 0 };
  if (choice === 'retake') {
    rec.retakes++;
    rec.retake_ay = ex.ay + 1;
    ctx.log({ type: 'edu_retake', pct: ex.pct, tier: ex.tier });
    ctx.emit('edu_decided', { choice });
    return;
  }
  rec.decision = choice;
  const fam = ctx.select('family.city');
  if (choice === 'enroll') {
    rec.tier = ex.tier;
    rec.entry = ex.ay + 1;
    rec.years = defs.tiers.find((t) => t.id === ex.tier).years;
    rec.institution_id = pickUniversity(ctx, ex.tier, fam?.province, ctx.rng.float());
    const talents = Object.fromEntries(ctx.data['defs/stats'].stats.map((s) => [s.id, ctx.select('stats.talent', s.id)]));
    rec.fits = majorFits(defs, talents, ctx.select('personality.big5'), ex.tier).slice(0, 3);
    rec.major = rec.fits[0].id;
    const tdraws = Object.fromEntries((defs.tracks ?? []).map((t) => [t.id, ctx.rng.float()]));
    rec.track_options = (defs.tracks ?? []).filter((t) => t.stage === 'undergrad' && !t.deprecated && ex.pct >= t.cut).map((t) => t.id);
    setTrack(state, ctx, pickTrack(defs, B(ctx).track, { pct: ex.pct, big5: ctx.select('personality.big5'), wishTracks: heroWishTracks(ctx), firm: true }, tdraws));
  }
  // 군 복무 기간은 military 시스템이 판정·입대 시기 선택 뒤 education.setMilitary로 넣는다(세션 7③)
  if (choice === 'enroll') {
    ctx.log({ type: 'edu_admit', tier: rec.tier, institution: rec.institution_id, major: rec.major });
    ctx.emit('edu_decided', { choice, tier: rec.tier });
    trigger(ctx, 'evt_edu_major');
  } else {
    ctx.log({ type: 'edu_work', pct: ex.pct, tier: ex.tier });
    ctx.emit('edu_decided', { choice });
  }
}

const heroWishTracks = (ctx) => (ctx.has('jobs.wishTracks') ? ctx.select('jobs.wishTracks') : []);
const heroTalentZ = (ctx) => (B(ctx).grade.talent_cap ? talentZ(B(ctx).grade.talent_cap, ctx.select('stats.group', 'intellect').talent) : 0);

/** 학부 트랙 정하기(진학 결정 때·이벤트 효과). null이면 일반 학과 */
function setTrack(state, ctx, id) {
  const rec = heroRec(state);
  if (rec.decision !== 'enroll' || rec.graduated) return;
  const defs = D(ctx);
  const t = id ? trackDef(defs, id) : null;
  if (t && (t.stage !== 'undergrad' || !(rec.track_options ?? []).includes(t.id))) return;
  rec.track = t?.id ?? null;
  rec.years = t?.years ?? defs.tiers.find((x) => x.id === rec.tier).years;
  if (t?.major) rec.major = t.major;
  if (t) {
    ctx.log({ type: 'edu_track', id: t.id, name: t.name, years: t.years });
    ctx.emit('edu_track', { track: t.id });
  }
}

/** 국가시험 응시(트랙 수료 학년도부터 해마다, retry번까지) */
function licenseAttempt(state, ctx, ay) {
  const rec = heroRec(state);
  const L = rec.license;
  if (!L || L.passed || L.last_ay === ay) return;
  const t = trackDef(D(ctx), L.track);
  if (!t?.license || L.tries >= t.license.retry) return;
  L.tries++;
  L.last_ay = ay;
  const ok = ctx.rng.float() < licensePass(B(ctx).track, t, heroTalentZ(ctx));
  if (ok) L.passed = ay;
  ctx.log({ type: 'edu_license', id: ok ? 'pass' : 'fail', track: t.id, name: t.license.name, ok, tries: L.tries, left: t.license.retry - L.tries });
  ctx.emit('edu_license', { track: t.id, ok, tries: L.tries });
}

/** 학부 졸업 뒤: 트랙 국가시험 또는 대학원 트랙(로스쿨) 진학 */
function afterGraduation(state, ctx, ay) {
  const rec = heroRec(state);
  const defs = D(ctx);
  const t = trackDef(defs, rec.track);
  if (t?.license) {
    rec.license = { track: t.id, passed: null, tries: 0, last_ay: null };
    licenseAttempt(state, ctx, ay);
    return;
  }
  if (rec.track) return;
  const stats = Object.fromEntries(ctx.data['defs/stats'].stats.map((d) => [d.id, ctx.select('stats.value', d.id)]));
  const draws = Object.fromEntries((defs.tracks ?? []).map((x) => [x.id, ctx.rng.float()]));
  const g = pickGradTrack(defs, B(ctx).track, { tier: rec.tier, stats, big5: ctx.select('personality.big5'), wishTracks: heroWishTracks(ctx), firm: true }, draws);
  if (!g) return;
  const gd = trackDef(defs, g);
  rec.grad = { track: g, entry: ay, years: gd.years, graduated: null };
  ctx.log({ type: 'edu_track', id: g, name: gd.name, years: gd.years, grad: true });
  ctx.emit('edu_track', { track: g, grad: true });
}

function setMajor(state, ctx, want) {
  const rec = heroRec(state);
  if (rec.decision !== 'enroll' || !rec.fits?.length) return;
  const defs = D(ctx);
  const big5 = ctx.select('personality.big5');
  const id = want === 'fit1' ? rec.fits[0].id
    : want === 'fit2' ? (rec.fits[1] ?? rec.fits[0]).id
      : want === 'passion' ? passionMajor(defs, majorFits(defs, Object.fromEntries(ctx.data['defs/stats'].stats.map((s) => [s.id, ctx.select('stats.talent', s.id)])), big5, rec.tier), big5)
        : defs.majors.some((m) => m.id === want) ? want : rec.major;
  if (id === rec.major) return;
  rec.major = id;
  ctx.log({ type: 'edu_major', id });
}

/** 결정 이벤트 띄우기(데이터에 없으면 false → 자동 결정) */
function trigger(ctx, id) {
  if (!ctx.has('events.pending')) return false;
  return !!ctx.dispatch('events.trigger', { id })?.ok;
}

function crossed(from, to, d) {
  return d && cmpDate(d, from) > 0 && cmpDate(d, to) <= 0;
}

/** 날짜가 넘어갈 때 지나간 일(입대·전역·졸업) */
function milestones(state, ctx, from, to) {
  const rec = heroRec(state);
  const w = rec.military;
  if (w && typeof w === 'object') {
    if (crossed(from, to, w.start)) ctx.log({ type: 'edu_military', id: 'start', months: (w.end.year - w.start.year) * 12 + w.end.month - w.start.month, kind: w.kind ?? 'active' });
    if (crossed(from, to, w.end)) ctx.log({ type: 'edu_military', id: 'end' });
  }
  const cal = CAL(ctx);
  const ay = academicYear(cal, to);
  if (rec.decision === 'enroll' && rec.entry != null && !rec.graduated && ay !== academicYear(cal, from)
    && ay - rec.entry - pausedYears(cal, rec, rec.entry, ay) >= rec.years) {
    rec.graduated = ay;
    ctx.log({ type: 'edu_graduated', tier: rec.tier, institution: rec.institution_id, major: rec.major, track: rec.track ?? null });
    ctx.emit('edu_graduated', { tier: rec.tier, track: rec.track ?? null });
    afterGraduation(state, ctx, ay);
  }
  const g = rec.grad;
  if (g && !g.graduated && ay !== academicYear(cal, from) && ay - g.entry >= g.years) {
    g.graduated = ay;
    const t = trackDef(D(ctx), g.track);
    ctx.log({ type: 'edu_graduated', tier: rec.tier, institution: rec.institution_id, major: rec.major, track: g.track });
    ctx.emit('edu_graduated', { tier: rec.tier, track: g.track });
    if (t?.license) rec.license = { track: t.id, passed: null, tries: 0, last_ay: null };
  }
  if (rec.license && !rec.license.passed && ay !== academicYear(cal, from)) licenseAttempt(state, ctx, ay);
}

const newHero = () => ({
  terms: [], bonus: 0, high_type: null, high_inst: null, high_options: null, high_plan: null,
  exams: [], exam_state: null, options: null, plan: null, retakes: 0, retake_ay: null,
  decision: null, tier: null, institution_id: null, major: null, fits: null, entry: null, years: null, military: null, graduated: null,
  track: null, track_options: null, grad: null, license: null,
});

// ── 조회(스코프: 이벤트 인물이면 그 NPC 경로) ─────────
function recOf(state, ctx, id) {
  if (!state.education) return null;
  if (!id || id === HERO) return state.education.hero;
  return state.education.npc[id]?.path ?? null;
}
const scoped = (state, ctx) => recOf(state, ctx, scopeOf(ctx));
const lastGrade = (rec) => (rec?.terms?.length ? rec.terms.at(-1) : rec?.hs_pct != null ? { pct: rec.hs_pct, grade: null } : null);


const str = { type: 'string' };
const cmpSpec = { type: 'any' };

export default {
  id: 'education',
  order: 180,
  schemas: {
    'defs/education': {
      type: 'object', required: ['terms', 'grades', 'high_schools', 'tiers', 'majors', 'major_pick'],
      properties: {
        terms: { type: 'object', required: ['stages', 'end_calendar'], properties: { stages: { type: 'array', items: str }, end_calendar: { type: 'object', values: { type: 'integer', min: 1, max: 2 } } } },
        grades: { type: 'object', required: ['top_cut'], properties: { top_cut: { type: 'array', items: { type: 'number', min: 0, max: 100 } } } },
        high_schools: {
          type: 'array',
          items: { type: 'object', required: ['id', 'name', 'exam_bonus', 'college_intent'], properties: {
            id: { type: 'string', id: 'school_type' }, name: str, short: str, default: { type: 'boolean' }, pct: cmpSpec, income_decile: cmpSpec,
            chance: { type: 'number', min: 0, max: 1 }, income: curveSchema, traits: { type: 'object', keyRef: 'big5', values: { type: 'number' } },
            exam_bonus: { type: 'number' }, college_intent: { type: 'number', min: 0, max: 1 }, deprecated: { type: 'boolean' },
          } },
          custom: (v) => (v.filter((t) => t.default).length === 1 ? null : '기본 고교 유형(default: true)은 하나'),
        },
        tiers: {
          type: 'array',
          items: { type: 'object', required: ['id', 'name', 'top', 'years', 'rank'], properties: {
            id: { type: 'string', id: 'university_tier' }, name: str, long: str, top: { type: 'number', min: 0, max: 100 },
            years: { type: 'integer', min: 1, max: 6 }, rank: { type: 'integer', min: 1 }, local: { type: 'boolean' }, deprecated: { type: 'boolean' },
          } },
          custom: (v) => (v.every((t, i) => !i || t.top > v[i - 1].top) ? null : 'tiers는 top(상위 누적 %) 오름차순'),
        },
        majors: {
          type: 'array',
          items: { type: 'object', required: ['id', 'name', 'talents'], properties: {
            id: { type: 'string', id: 'major_field' }, name: str, talents: { type: 'object', keyRef: 'stat', values: { type: 'number', min: 0 } },
            traits: { type: 'object', keyRef: 'big5', values: { type: 'number' } }, min_tier_rank: { type: 'integer', min: 1 }, deprecated: { type: 'boolean' },
          } },
        },
        major_pick: { type: 'object', required: ['fit1', 'fit2', 'passion'], properties: { _note: str, fit1: { type: 'number', min: 0, max: 1 }, fit2: { type: 'number', min: 0, max: 1 }, passion: { type: 'number', min: 0, max: 1 } } },
        tracks_note: str,
        tracks: { type: 'array', items: { type: 'object', required: ['id', 'name', 'stage', 'pick', 'years', 'jobs'], properties: {
          id: { type: 'string', id: 'edu_track' }, name: str, long: str, stage: { type: 'string', enum: ['undergrad', 'graduate'] },
          cut: { type: 'number', min: 0, max: 100 }, pick: { type: 'number', min: 0, max: 1 }, years: { type: 'integer', min: 1, max: 8 },
          major: { type: 'string', ref: 'major_field' }, min_tier_rank: { type: 'integer', min: 1 }, stat: { type: 'object', keyRef: 'stat', values: { type: 'number' } },
          traits: { type: 'object', keyRef: 'big5', values: { type: 'number' } },
          license: { type: 'object', required: ['name', 'pass_rate', 'retry'], properties: { name: str, pass_rate: { type: 'number', min: 0, max: 1 }, retry: { type: 'integer', min: 1 } } },
          jobs: { type: 'array', items: { type: 'string', ref: 'job' } }, deprecated: { type: 'boolean' },
        }, custom: (t) => (t.stage === 'undergrad' && t.cut == null ? '학부 트랙은 cut(수능 백분위)이 필요' : null) } },
      },
    },
    balance: {
      type: 'object', required: ['education'],
      properties: {
        education: { type: 'object', required: ['grade', 'exam', 'retake', 'track'], properties: {
          grade: { type: 'object', required: ['weights', 'noise', 'intellect_ref', 'study', 'school_ref', 'private', 'condition', 'clamp', 'term_bonus_max'], properties: {
            weights: { type: 'object', required: ['intellect', 'study', 'school', 'private', 'condition'], values: { type: 'number', min: 0 } },
            noise: { type: 'number', min: 0 }, private: curveSchema, condition: curveSchema, clamp: { type: 'number', min: 0 }, term_bonus_max: { type: 'number', min: 0 },
            intellect_ref: { type: 'object', required: ['hero', 'npc'], values: { type: 'array', items: { type: 'array', items: { type: 'number' } } } },
          } },
          exam: { type: 'object', required: ['trend', 'recent_weights', 'slope', 'noise', 'sd', 'result_date'] },
          retake: { type: 'object', required: ['max', 'gain', 'study', 'noise', 'no_offer', 'below_hope', 'hope_gap', 'income'], properties: { income: curveSchema, max: { type: 'integer', min: 0 }, wish_gap: { type: 'number', min: 0 }, below_wish: { type: 'number', min: 0, max: 1 } } },
          track: { type: 'object', required: ['wish_mult', 'wish_cap', 'license_z'], properties: { wish_mult: { type: 'number', min: 1 }, wish_cap: { type: 'number', min: 0, max: 1 }, license_z: { type: 'number', min: 0 }, other_mult: { type: 'number', min: 0, max: 1 }, wish_floor: { type: 'number', min: 0, max: 1 } } },
        } },
      },
    },
  },

  initState(state) {
    state.education ??= { hero: null, npc: {}, share: 0, acc: { days: 0, study: 0 }, due: [] };
    state.education.hero ??= newHero();
    state.education.npc ??= {};
    state.education.acc ??= { days: 0, study: 0 };
    state.education.due ??= [];
  },

  on: {
    game_started(state, payload, ctx) {
      for (const id of Object.keys(state.npc?.people ?? {})) if (state.npc.people[id].met) registerNpc(state, ctx, id);
      for (const m of ctx.select('family.members')) registerNpc(state, ctx, m.id);
    },
    game_loaded(state, payload, ctx) {
      for (const id of Object.keys(state.npc?.people ?? {})) if (state.npc.people[id].met) registerNpc(state, ctx, id);
    },
    npc_met(state, { id }, ctx) {
      registerNpc(state, ctx, id);
    },
    // 직장 때문에 휴학했으면(선수 입단 — 세션 7④) 그 일을 그만둘 때 복학
    job_ended(state, payload, ctx) {
      const rec = heroRec(state);
      if ((rec.leaves ?? []).some((w) => !w.end && w.kind === 'job')) ctx.dispatch('education.leave', { on: false, kind: 'job' });
    },
    focus_committed(state, { slots }, ctx) {
      const acts = B(ctx).grade.study.activities;
      let s = 0;
      for (const x of slots) if (x?.kind === 'activity' && acts[x.id]) s += acts[x.id];
      state.education.share = slots.length ? s / slots.length : 0;
    },
    date_changed(state, { from, to }, ctx) {
      const days = (Date.UTC(to.year, to.month - 1, to.day) - Date.UTC(from.year, from.month - 1, from.day)) / 864e5;
      const acc = state.education.acc;
      acc.days += days;
      acc.study += state.education.share * days;
      milestones(state, ctx, from, to);
    },
    calendar_event(state, { id }, ctx) {
      const term = D(ctx).terms.end_calendar[id];
      if (term) state.education.due.push(`term:${term}`);
      if (id === 'suneung') state.education.due.push('exam');
    },
    turn_ended(state, payload, ctx) {
      const E = state.education;
      const rec = E.hero;
      const due = E.due;
      E.due = [];
      for (const d of due) {
        if (d.startsWith('term:')) heroTerm(state, ctx, Number(d.slice(5)));
        else if (d === 'exam' && (schoolIdx(state, ctx) === 11 || rec.retake_ay === academicYear(CAL(ctx), state.time.date))) heroExam(state, ctx);
      }
      // 결과 발표일
      if (rec.exam_state === 'waiting') {
        const ex = rec.exams.at(-1);
        const rd = B(ctx).exam.result_date;
        if (cmpDate(state.time.date, { year: ex.ay, month: rd.month, day: rd.day }) >= 0) heroResult(state, ctx);
      }
      // 안전장치: 결정·원서 없이 새 학년도가 시작되면 자동 결정
      const idx = schoolIdx(state, ctx);
      const waiting = ctx.has('events.pending') && ctx.select('events.pending').length > 0;
      if (rec.exam_state === 'deciding' && idx >= 12 && !waiting) decideHero(state, ctx, 'plan');
      if (!rec.high_type && rec.high_plan && idx >= 9 && !waiting) setHighSchool(state, ctx, 'plan');
    },
  },

  selectors: {
    /** 주인공(또는 NPC id) 교육 기록 — 읽기 전용 */
    record: (state, ctx, id) => recOf(state, ctx, id),
    /** 소속 계산용: 특수 고교·재수·군 복무·대학 | false | undefined */
    standing(state, ctx, id = HERO, date = state.time?.date) {
      const rec = recOf(state, ctx, id);
      if (!rec || !date || !state.time) return undefined;
      return standingOf(D(ctx), CAL(ctx), rec, id === HERO ? state.time.birth.year : rec.birth_year, date);
    },
    /** NPC 대학 진학 여부(npc 자율 사건 '대학 진학'이 쓴다): true/false | null(경로 없음) */
    npcCollege: (state, ctx, id) => {
      const p = state.education?.npc[id]?.path;
      return p ? p.decision === 'enroll' : null;
    },
    /** 가장 최근 학기 { pct, grade } | null */
    latest: (state, ctx, id) => lastGrade(recOf(state, ctx, id)),
    tierDef: (state, ctx, id) => D(ctx).tiers.find((t) => t.id === id) ?? null,
    majorDef: (state, ctx, id) => D(ctx).majors.find((m) => m.id === id) ?? null,
    schoolTypeDef: (state, ctx, id) => D(ctx).high_schools.find((t) => t.id === id) ?? null,
    /** 전문 트랙 id(학부 트랙, 또는 대학원 트랙이 있으면 그것) | null */
    track: (state, ctx, id) => { const r = recOf(state, ctx, id); return r?.grad?.track ?? r?.track ?? null; },
    /** 다닌·다니는 트랙 전부 [id] */
    tracks: (state, ctx, id) => { const r = recOf(state, ctx, id); return [r?.track, r?.grad?.track].filter(Boolean); },
    /** 국가시험 { track, passed(학년도|null), tries } | null. 지금 기준(NPC는 경로의 합격 학년도가 지났는지) */
    license(state, ctx, id) {
      const r = recOf(state, ctx, id);
      const L = r?.license;
      if (!L) return null;
      const ay = academicYear(CAL(ctx), state.time.date);
      return { ...L, passed: L.passed != null && L.passed <= ay ? L.passed : null };
    },
    trackDef: (state, ctx, id) => trackDef(D(ctx), id),
    trackDefs: (state, ctx) => (D(ctx).tracks ?? []).filter((t) => !t.deprecated),
  },

  actions: {
    /** 진학 결정 { choice: 'enroll'|'retake'|'work'|'plan' } */
    decide: (state, { choice }, ctx) => decideHero(state, ctx, choice),
    highSchool: (state, { type }, ctx) => setHighSchool(state, ctx, type),
    major: (state, { major }, ctx) => setMajor(state, ctx, major),
    /** 군 복무 기간 { window: { start, end, kind } | 'exempt' | null } — military 시스템만 부른다(세션 7③) */
    setMilitary(state, { window }) {
      heroRec(state).military = window;
    },
    /** 휴학 { on, kind } — 대학 재학 중에만 시작. 끝내면 다음 학년도부터 이어 다닌다(세션 7④: 선수 입단 → 퇴단하면 복학) */
    leave(state, { on = true, kind = 'personal' } = {}, ctx) {
      const rec = heroRec(state);
      const date = state.time.date;
      if (on) {
        if (ctx.select('education.standing')?.type !== 'university' || onLeave(rec, date)) return { ok: false };
        (rec.leaves ??= []).push({ start: { ...date }, end: null, kind });
        ctx.log({ type: 'edu_leave', id: 'start', kind });
      } else {
        const w = (rec.leaves ?? []).find((x) => !x.end && (kind == null || x.kind === kind));
        if (!w) return { ok: false };
        w.end = { ...date };
        ctx.log({ type: 'edu_leave', id: 'end', kind: w.kind });
      }
      return { ok: true };
    },
  },

  conditions: {
    // { "grade": "<=3" } 최근 학기 등급 · { "grade": { "pct": ">=80", "grade": "<=2" } }
    grade(state, arg, ctx) {
      const g = lastGrade(scoped(state, ctx));
      if (!g) return false;
      if (typeof arg !== 'object') return g.grade != null && compare(g.grade, arg);
      return Object.entries(arg).every(([k, spec]) => g[k] != null && compare(g[k], spec));
    },
    // { "school_type": "special" } / ["special", "autonomous"]
    school_type: (state, arg, ctx) => inList(arg, scoped(state, ctx)?.high_type ?? 'none'),
    // { "university_tier": "sky" } / ["sky", "seoul_top"] / "any" / "none"
    university_tier(state, arg, ctx) {
      const r = scoped(state, ctx);
      const tier = r?.decision === 'enroll' ? r.tier : null;
      if (arg === 'any') return !!tier;
      if (arg === 'none') return !tier;
      return inList(arg, tier);
    },
    // { "major_field": ["natural", "engineering"] }
    major_field: (state, arg, ctx) => inList(arg, scoped(state, ctx)?.major ?? null),
    // { "exam_retake": true } 지금 재수 중 · { "exam_retake": ">=1" } 재수 횟수
    exam_retake(state, arg, ctx) {
      const r = scoped(state, ctx);
      if (!r) return false;
      if (typeof arg === 'boolean') return (r.retake_ay === academicYear(CAL(ctx), state.time.date)) === arg;
      return compare(r.retakes ?? 0, arg);
    },
    // { "edu_option": "special" } 지금 고를 수 있는 진로(원서·결과 발표 결정 중) · { "edu_option": { "plan": "enroll" } } 자동 결정이면 이것
    edu_option(state, arg) {
      const r = state.education?.hero;
      if (!r) return false;
      const deciding = r.exam_state === 'deciding';
      const opts = deciding ? r.options : !r.high_type ? r.high_options : null;
      const plan = deciding ? r.plan : !r.high_type ? r.high_plan : null;
      if (typeof arg === 'object' && !Array.isArray(arg)) return inList(arg.plan, plan);
      return !!opts && [].concat(arg).some((x) => opts.includes(x));
    },
    // { "edu_track": "medicine" } / ["medicine", "dentistry"] / "any" / "none" — 다닌·다니는 전문 트랙(13.4)
    edu_track(state, arg, ctx) {
      const r = scoped(state, ctx);
      const ts = [r?.track, r?.grad?.track].filter(Boolean);
      if (arg === 'any') return ts.length > 0;
      if (arg === 'none') return !ts.length;
      return [].concat(arg).some((x) => ts.includes(x));
    },
    // { "univ_year": ">=2" } 대학 학년(학부·대학원 트랙). 휴학(복무) 중이면 마친 학년 + 1로 본다(세션 7④ 인턴·대외활동)
    univ_year(state, arg, ctx) {
      const r = scoped(state, ctx);
      if (!r || r.decision !== 'enroll' || r.entry == null) return false;
      const cal = CAL(ctx);
      const st = standingOf(D(ctx), cal, r, scopeOf(ctx) === HERO ? state.time.birth.year : r.birth_year, state.time.date);
      if (st?.type === 'university') return compare(st.grade, arg);
      const ay = academicYear(cal, state.time.date);
      if ((st?.type !== 'military' && !onLeave(r, state.time.date)) || ay < r.entry) return false;
      const done = ay - r.entry - pausedYears(cal, r, r.entry, ay);
      return done < r.years && compare(done + 1, arg);
    },
    // { "edu_license": true } 국가시험 합격(지금까지)
    edu_license(state, arg, ctx) {
      const r = scoped(state, ctx);
      const ay = academicYear(CAL(ctx), state.time.date);
      return (r?.license?.passed != null && r.license.passed <= ay) === arg;
    },
    // { "military": "serving" } serving / done / exempt / none(대상 아님·아직)
    military(state, arg, ctx) {
      const r = scoped(state, ctx);
      const w = r?.military;
      const d = state.time.date;
      const st = w === 'exempt' ? 'exempt' : !w ? 'none' : inWindow(w, d) ? 'serving' : cmpDate(d, w.end) >= 0 ? 'done' : 'none';
      return inList(arg, st);
    },
  },

  effects: {
    // { "education": { "decide": "enroll" } } · { "high_school": "special" } · { "major": "fit2" } · { "term_bonus": 0.3 }
    education(state, arg, ctx) {
      if (arg.decide) decideHero(state, ctx, arg.decide);
      if (arg.high_school) setHighSchool(state, ctx, arg.high_school);
      if (arg.major) setMajor(state, ctx, arg.major);
      if (arg.track !== undefined) setTrack(state, ctx, arg.track);
      if (arg.term_bonus) {
        const max = B(ctx).grade.term_bonus_max;
        const rec = state.education.hero;
        rec.bonus = clamp((rec.bonus ?? 0) + arg.term_bonus, -max, max);
      }
    },
  },
};
