// 교육 경로(세션 6): 성적 계산 · 고교 분기 · 수능·재수 · 대학·전공 · 군 복무 · NPC 같은 규칙 · 조건식·효과식
import { militaryFor } from '../src/engine/military/rules.js';
import { describe, it, expect } from 'vitest';
import { makeGame, data } from './helpers.js';
import {
  termZ, pctOf, gradeOf, highSchoolPlan, decide, tierOf, majorFits, simulatePath, standingOf,
  talentCeiling, enrollIntent, bigReportCard, pickTrack, wishCut,
} from '../src/engine/systems/education.js';
import { createRng } from '../src/engine/core/rng.js';
import { checkIn } from '../src/engine/core/scope.js';
import { fastForward } from '../src/engine/systems/pacing.js';

const G = data.balance.education.grade;
const D = data['defs/education'];
const zero = { intellect: 0, study: 0, school: 0, private: 0, condition: 0 };

/** 비자동 턴으로 진행하며 대기 선택을 처리: pick(pending)이 choice id를 돌려주면 그걸, 아니면 성향대로 */
function playUntil(g, done, pick = () => null, max = 20000) {
  for (let i = 0; i < max && !done(g); i++) {
    const p = g.select('events.pending')[0];
    if (!p) { g.nextTurn(); continue; }
    const c = pick(p);
    if (c) g.dispatch('events.choose', { uid: p.uid, choice: c });
    else g.dispatch('events.auto', { uid: p.uid });
  }
}
const available = (g, p, id) => g.select('events.choices', p.uid).find((c) => c.id === id)?.available;

describe('학기 성적 계산', () => {
  it('입력이 좋을수록 점수가 오르고, 백분위·등급은 같은 표준편차로 바뀐다', () => {
    const base = termZ(G, zero, 0);
    expect(base).toBe(0);
    expect(pctOf(G, base)).toBe(50);
    for (const k of Object.keys(G.weights)) expect(termZ(G, { ...zero, [k]: 1 }, 0)).toBeGreaterThan(base);
    expect(termZ(G, zero, 1)).toBeCloseTo(G.noise);
    // 입력 z는 clamp로 자른다(극단 몰빵이 무한히 오르지 않게)
    expect(termZ(G, { ...zero, study: 99 }, 0)).toBeCloseTo(G.weights.study * G.clamp);
  });

  it('9등급: 상위 4% = 1등급, 중간 = 5등급, 하위 = 9등급', () => {
    expect(gradeOf(D, 97)).toBe(1);
    expect(gradeOf(D, 95)).toBe(2);
    expect(gradeOf(D, 50)).toBe(5);
    expect(gradeOf(D, 2)).toBe(9);
  });

  it('주인공: 중고 6년 학기마다 성적이 남고, 공부 초점을 많이 둔 판이 평균 백분위가 높다', () => {
    const run = (want) => {
      const g = makeGame(31);
      while (g.state.education.hero.terms.length < 12 && g.state.time.age < 20) {
        if (want && g.select('focus.control').playerSlots > 0) {
          g.dispatch('focus.clear');
          const plan = g.select('focus.plan');
          plan.slots.forEach((_, i) => !g.select('focus.isLocked', i) && g.dispatch('focus.setSlot', { index: i, slot: { kind: 'activity', id: want } }));
        }
        g.nextTurn({ auto: true });
      }
      return g.state.education.hero.terms;
    };
    const study = run('study');
    const play = run('play');
    expect(study.length).toBe(12);
    expect(study.every((t) => t.pct >= 0 && t.pct <= 100 && t.grade >= 1 && t.grade <= 9)).toBe(true);
    const avg = (ts) => ts.reduce((s, t) => s + t.pct, 0) / ts.length;
    expect(avg(study)).toBeGreaterThan(avg(play) + 20);
  });
});

describe('진학 분기', () => {
  it('고교 유형: 성적·형편 조건을 통과한 곳만 지원 가능, 추첨으로 정해진다', () => {
    const top = highSchoolPlan(D, { pct: 95, decile: 9, big5: {} }, { special: 0, autonomous: 0, vocational: 0 });
    expect(top.options).toEqual(expect.arrayContaining(['special', 'autonomous', 'general']));
    expect(top.options).not.toContain('vocational');
    expect(top.plan).toBe('special');
    const low = highSchoolPlan(D, { pct: 20, decile: 3, big5: {} }, { vocational: 0.99 });
    expect(low.options).toEqual(['vocational', 'general']);
    expect(low.plan).toBe('general');
    expect(highSchoolPlan(D, { pct: 20, decile: 3, big5: {} }, { vocational: 0 }).plan).toBe('vocational');
  });

  it('대학 등급은 백분위 구간, 진학 기회가 없으면 null', () => {
    expect(tierOf(D, 99.5)).toBe('sky');
    expect(tierOf(D, 50)).toBe('regional');
    // DESIGN 13.2: 하위권도 어딘가에는 합격(전문대 정원) — 합격 없음은 최하위 극소수만
    expect(tierOf(D, 5)).toBe('junior');
    expect(tierOf(D, 0.2)).toBeNull();
  });

  it('재능 상한(DESIGN 13.2): 공부를 아무리 해도 지성·공부 몫은 재능이 정한 상한 근처에서 멈추고, 재능이 높을수록 상한이 높다', () => {
    const cap = G.talent_cap;
    const max = { ...zero, intellect: 99, study: 99 };
    const raw = (G.weights.intellect + G.weights.study) * G.clamp;
    const at = (tz) => termZ(G, { ...max, talent: tz }, 0);
    expect(at(0)).toBeLessThan(raw);
    expect(at(0)).toBeCloseTo(talentCeiling(cap, 0) + cap.soft * (raw - talentCeiling(cap, 0)));
    expect(at(1.5)).toBeGreaterThan(at(0));
    expect(at(0)).toBeGreaterThan(at(-1.5));
    // 상한 아래면 그대로(평범한 노력은 재능과 상관없이 같은 점수)
    const mild = { ...zero, intellect: 0.2, study: 0.2 };
    expect(termZ(G, { ...mild, talent: -1 }, 0)).toBeCloseTo(termZ(G, mild, 0));
    // 상한은 나머지 입력(학군·사교육·컨디션)과 잡음에는 걸리지 않는다
    expect(termZ(G, { ...max, school: 1, talent: 0 }, 0) - at(0)).toBeCloseTo(G.weights.school);
  });

  it('진학 의사(DESIGN 13.2): 상위권은 형편과 상관없이 진학, 전문대 합격선에서는 형편·성향이 미진학을 정한다', () => {
    const B = data.balance.education;
    const at = (tier, decile, c = 50) => enrollIntent(B, D, { tier, highType: 'general', decile, big5: { conscientiousness: c, openness: 50 } });
    expect(at('sky', 1)).toBeCloseTo(at('sky', 10));
    expect(at('junior', 1)).toBeLessThan(at('junior', 10));
    expect(at('junior', 5, 80)).toBeGreaterThan(at('junior', 5, 20));
    expect(at('junior', 5)).toBeLessThan(at('seoul', 5));
    expect(enrollIntent(B, D, { tier: 'junior', highType: 'vocational', decile: 5 })).toBeLessThan(at('junior', 5));
  });

  it('큰 성적표(DESIGN 13.2): 등급 2단계 이상 변동 · 고3 · 특수 고교 판정만', () => {
    const R = data.balance.education.report_card;
    expect(bigReportCard(R, { stage: 'middle', year: 2, grade: 4, prev: 5 })).toBe(false);
    expect(bigReportCard(R, { stage: 'middle', year: 2, grade: 3, prev: 5 })).toBe(true);
    expect(bigReportCard(R, { stage: 'middle', year: 2, grade: 7, prev: 5 })).toBe(true);
    expect(bigReportCard(R, { stage: 'high', year: 3, grade: 5, prev: 5 })).toBe(true);
    expect(bigReportCard(R, { stage: 'middle', year: 3, grade: 5, prev: 5, apply: true })).toBe(true);
    expect(bigReportCard(R, { stage: 'middle', year: 1, grade: 5, prev: null })).toBe(false);
  });

  it('결정: 기회 없음 → 재수/취업, 기대보다 낮음 → 재수, 재수는 1회까지, 특성화고는 취업 경향', () => {
    const B = data.balance.education;
    const args = { tier: 'seoul', hope: 'seoul', retakes: 0, highType: 'general', decile: 5 };
    expect(decide(B, D, args, { intent: 0, retake: 0 })).toBe('enroll');
    expect(decide(B, D, { ...args, tier: null }, { intent: 0, retake: 0 })).toBe('retake');
    expect(decide(B, D, { ...args, tier: null }, { intent: 0, retake: 0.99 })).toBe('work');
    expect(decide(B, D, { ...args, tier: 'regional', hope: 'sky' }, { intent: 0, retake: 0 })).toBe('retake');
    expect(decide(B, D, { ...args, tier: 'regional', hope: 'sky', retakes: 1 }, { intent: 0, retake: 0 })).toBe('enroll');
    expect(decide(B, D, { ...args, highType: 'vocational' }, { intent: 0.6, retake: 0.9 })).toBe('work');
  });

  it('전공 적성: 재능이 높은 계열이 1순위, 등급 제한 전공은 낮은 등급에서 빠진다', () => {
    const talents = Object.fromEntries(data['defs/stats'].stats.map((s) => [s.id, 50]));
    const fits = majorFits(D, { ...talents, artistry: 90, creativity: 85 }, {}, 'seoul');
    expect(fits[0].id).toBe('arts');
    expect(majorFits(D, talents, {}, 'junior').some((m) => m.id === 'medical')).toBe(false);
  });
});

describe('수능·재수·대학 (주인공 실제 진행)', () => {
  it('결과 발표 → 재수 → 두 번째 수능 → 진학(전공 선택)·재수 선택지는 1회 뒤 사라진다', () => {
    let g;
    let retaken = false;
    for (const seed of [5, 8, 13, 21, 34]) {
      g = makeGame(seed);
      playUntil(g, (x) => x.select('events.pending')[0]?.id === 'evt_edu_exam_result');
      const p = g.select('events.pending')[0];
      if (!available(g, p, 'retake')) continue;
      g.dispatch('events.choose', { uid: p.uid, choice: 'retake' });
      retaken = true;
      break;
    }
    expect(retaken).toBe(true);
    const rec = g.state.education.hero;
    expect(rec.retakes).toBe(1);
    // 재수 기간 소속 = 재수생, 조건식 exam_retake
    playUntil(g, (x) => x.select('affiliation.of').type === 'retake');
    expect(g.check({ exam_retake: true })).toBe(true);
    expect(g.check({ exam_retake: '>=1' })).toBe(true);
    playUntil(g, (x) => x.select('events.pending')[0]?.id === 'evt_edu_exam_result');
    expect(rec.exams.length).toBe(2);
    const p = g.select('events.pending')[0];
    expect(available(g, p, 'retake')).toBe(false);
    const choice = available(g, p, 'enroll') ? 'enroll' : 'work';
    g.dispatch('events.choose', { uid: p.uid, choice });
    if (choice === 'enroll') {
      expect(rec.decision).toBe('enroll');
      expect(g.state.log.some((e) => e.type === 'edu_admit')).toBe(true);
      const m = g.select('events.pending').find((x) => x.id === 'evt_edu_major'); // 같은 턴의 다른 이벤트가 앞에 있을 수 있다
      expect(m?.id).toBe('evt_edu_major');
      g.dispatch('events.choose', { uid: m.uid, choice: 'fit2' });
      expect(rec.major).toBe(rec.fits[1].id);
      expect(g.check({ university_tier: 'any' })).toBe(true);
      expect(g.check({ major_field: rec.major })).toBe(true);
      playUntil(g, (x) => x.select('affiliation.of').type === 'university');
      const aff = g.select('affiliation.of');
      expect(aff.institution_id).toBe(rec.institution_id);
      expect(g.select('affiliation.institution', aff.institution_id).tier).toBe(rec.tier);
    } else expect(rec.decision).toBe('work');
  });

  it('자동 진행: 80세까지 에러 없이, 고교 유형·수능·결정이 모두 정해진다', () => {
    const g = makeGame(2027);
    g.runUntil((s) => s.time.age >= 30, { maxTurns: 100000 });
    const rec = g.state.education.hero;
    expect(rec.terms.length).toBe(12);
    expect(rec.high_type).toBeTruthy();
    expect(rec.exams.length).toBeGreaterThanOrEqual(1);
    expect(['enroll', 'work']).toContain(rec.decision);
    if (rec.decision === 'enroll') expect(rec.graduated).toBeTruthy();
  });

  it('효과식 term_bonus: 다음 학기 점수에 더해지고 상한이 있다', () => {
    const g = makeGame(3);
    g.ctx.applyEffect({ education: { term_bonus: 0.3 } });
    expect(g.state.education.hero.bonus).toBeCloseTo(0.3);
    g.ctx.applyEffect({ education: { term_bonus: 5 } });
    expect(g.state.education.hero.bonus).toBe(G.term_bonus_max);
  });
});

describe('NPC 같은 규칙', () => {
  it('만난 인물·가족의 경로는 저장된 시드로 같은 함수(simulatePath)를 돌린 결과와 같다', () => {
    const g = makeGame(77);
    const start = structuredClone(g.select('family.info')); // 가족 경로는 새 게임 때의 가정으로 정해진다
    g.runUntil((s) => s.time.age >= 12, { maxTurns: 100000 });
    // 경로는 만날 때 정해진다 — 이사(npc 자율 사건)한 인물은 지금 도시가 그때와 다를 수 있어 뺀다
    const entries = Object.entries(g.state.education.npc).filter(([id, v]) => v.path && !g.state.npc.people[id]?.life?.moved);
    expect(entries.length).toBeGreaterThan(5);
    for (const [id, { seed, path }] of entries.slice(0, 6)) {
      const v = g.select('npc.person', id);
      // 경로는 만날 때의 가정(결산 전 소득분위)으로 정해진다 — 연간 가계 결산(세션 6.1)이 바꾼 값은 빼고 본다
      const rec = g.state.npc.people[id];
      const econ = rec?.econ;
      if (rec) delete rec.econ;
      const home = g.select('family.isMember', id) ? start : g.select('npc.home', id);
      if (rec && econ) rec.econ = econ;
      const again = simulatePath(g.ctx, {
        sex: v.gender, birthYear: g.state.time.birth.year - v.age_offset, talents: v.talents, dev: v.dev, big5: v.personality.big5, city: home.city, decile: home.income_decile ?? 5,
      }, createRng({ a: seed }));
      expect(again).toEqual(path);
      for (const ex of path.exams) expect(ex.tier).toBe(tierOf(D, ex.pct));
      // 대학 진학 자율 사건도 경로를 따른다
      expect(g.select('education.npcCollege', id)).toBe(path.decision === 'enroll');
    }
  });

  it('NPC 소속: 대학 재학·군 복무 기간이 교육 경로와 맞고, 조건식은 이벤트 인물(스코프)의 경로를 본다', () => {
    const cal = data.calendar.school;
    const rec = { exams: [{}], decision: 'enroll', tier: 'seoul', institution_id: 'uni_seoul_1', entry: 2040, years: 4, military: { start: { year: 2041, month: 3, day: 1 }, end: { year: 2042, month: 9, day: 1 } } };
    const at = (y, m) => standingOf(D, cal, rec, 2021, { year: y, month: m, day: 15 });
    expect(at(2040, 5)).toMatchObject({ type: 'university', grade: 1 });
    expect(at(2041, 5).type).toBe('military');
    expect(at(2043, 5)).toMatchObject({ type: 'university', grade: 2 });
    expect(at(2045, 5)).toMatchObject({ type: 'university', grade: 4 });
    expect(at(2046, 5)).toBe(false);
    const g = makeGame(77);
    g.runUntil((s) => s.time.age >= 12, { maxTurns: 100000 });
    const [id, { path }] = Object.entries(g.state.education.npc).find(([, v]) => v.path?.decision === 'enroll') ?? [];
    expect(id).toBeTruthy();
    expect(g.select('education.record', id)).toBe(path);
    expect(checkIn(g.ctx, id, { university_tier: path.tier })).toBe(true);
    expect(checkIn(g.ctx, id, { school_type: path.high_type })).toBe(true);
  });

  it('휴학이 학년도 첫날에 걸리면 그해 학년은 지난해 그대로, 다음 해부터 오른다 — 전역 뒤 휴학은 두 번 깎지 않는다(세션 8-1 회귀)', () => {
    const cal = data.calendar.school;
    const base = { exams: [{}], decision: 'enroll', tier: 'seoul', institution_id: 'uni_seoul_1', entry: 2040, years: 4 };
    const leave = { start: { year: 2042, month: 1, day: 1 }, end: { year: 2042, month: 4, day: 3 }, kind: 'job' };
    const at = (rec, y, m) => standingOf(D, cal, rec, 2021, { year: y, month: m, day: 15 });
    // 보통: 2041학년도 2학년 → 2042년 3월을 휴학 중에 맞음 → 2042학년도도 2학년, 2043학년도 3학년
    const r1 = { ...base, leaves: [leave] };
    expect(at(r1, 2041, 5).grade).toBe(2);
    expect(at(r1, 2042, 5).grade).toBe(2);
    expect(at(r1, 2043, 5).grade).toBe(3);
    // 전역(2042년 9월) 뒤 2043년 1~4월 휴학: 2042학년도는 이미 복무로 쉰 해라 2043학년도 학년을 또 깎지 않는다
    const r2 = { ...base, entry: 2040, military: { start: { year: 2041, month: 3, day: 1 }, end: { year: 2042, month: 9, day: 1 } }, leaves: [{ ...leave, start: { year: 2043, month: 1, day: 1 }, end: { year: 2043, month: 4, day: 3 } }] };
    const before = at(r2, 2042, 12).grade; // 전역 뒤 복학한 학년(휴학 전)
    expect(before).toBe(2);
    expect(at(r2, 2043, 5).grade).toBe(before);
    expect(at(r2, 2044, 5).grade).toBe(before);
    expect(at(r2, 2045, 5).grade).toBe(before + 1);
  });

  it('군 복무: 남자만, 대학생은 계획(1·2학년 뒤/졸업 후), 기간은 data(military/rules)', () => {
    const M = data['defs/military'];
    const active = M.kinds.find((k) => k.id === 'active');
    // 건강 z 높고 잡음 0 → 현역, 계획 뽑기 0 → 첫 대학생 계획(year1)
    const w = militaryFor(M, { sex: 'M', birthYear: 2027, entry: 2046, healthZ: 1 }, { judge: 0, plan: 0 });
    expect(w.kind).toBe('active');
    expect(w.start).toEqual({ year: 2047, month: M.start_month, day: 1 });
    expect((w.end.year - w.start.year) * 12 + w.end.month - w.start.month).toBe(active.months);
    expect(militaryFor(M, { sex: 'F', birthYear: 2027, entry: 2046 }, { judge: 0, plan: 0 })).toBeNull();
    expect(militaryFor(M, { sex: 'M', birthYear: 2027, entry: null, healthZ: -3 }, { judge: -3, plan: 0 })).toBe('exempt');
  });
});

describe('조건식', () => {
  it('grade · school_type · university_tier · major_field · exam_retake · military · edu_option', () => {
    const g = makeGame(9);
    const rec = g.state.education.hero;
    expect(g.check({ grade: '<=9' })).toBe(false); // 아직 성적 없음
    rec.terms.push({ ay: 2040, term: 1, stage: 'high', year: 1, z: 1, pct: 92, grade: 2 });
    expect(g.check({ grade: '<=2' })).toBe(true);
    expect(g.check({ grade: { pct: '>=90' } })).toBe(true);
    expect(g.check({ school_type: 'none' })).toBe(true);
    rec.high_type = 'special';
    expect(g.check({ school_type: ['special', 'autonomous'] })).toBe(true);
    expect(g.check({ university_tier: 'none' })).toBe(true);
    Object.assign(rec, { decision: 'enroll', tier: 'sky', major: 'natural' });
    expect(g.check({ university_tier: 'sky' })).toBe(true);
    expect(g.check({ university_tier: 'any' })).toBe(true);
    expect(g.check({ major_field: ['natural', 'engineering'] })).toBe(true);
    expect(g.check({ exam_retake: false })).toBe(true);
    expect(g.check({ military: 'none' })).toBe(true);
    rec.military = 'exempt';
    expect(g.check({ military: 'exempt' })).toBe(true);
    Object.assign(rec, { exam_state: 'deciding', options: ['enroll', 'work'], plan: 'enroll' });
    expect(g.check({ edu_option: 'enroll' })).toBe(true);
    expect(g.check({ edu_option: 'retake' })).toBe(false);
    expect(g.check({ edu_option: { plan: 'enroll' } })).toBe(true);
  });

  it('교육 이벤트 샘플 10개가 있고, 결정 이벤트는 풀에서 뽑히지 않는다', () => {
    const evs = data['events/education'].events;
    expect(evs.length).toBeGreaterThanOrEqual(10);
    for (const id of ['evt_edu_highschool_apply', 'evt_edu_exam_result', 'evt_edu_major']) expect(evs.find((e) => e.id === id).start).toBe(false);
  });
});

describe('성적표 멈춤 규칙(DESIGN 13.2)', () => {
  /** 12→19세를 빨리 넘기기로: 멈춘 이유 목록. 선택은 자동 */
  const stops = (mode, seed = 424242) => {
    const g = makeGame(seed);
    g.runUntil((s) => s.time.age >= 12, { maxTurns: 20000 });
    const out = [];
    while (g.state.time.age < 19) {
      if (g.select('events.pending').length) { for (const p of [...g.select('events.pending')]) g.dispatch('events.auto', { uid: p.uid }); continue; }
      out.push(fastForward(g, { mode: mode === 'birthday' && g.select('pacing.birthdayRule') ? 'birthday' : 'moment' }));
    }
    return out;
  };
  it("'다음 생일까지'는 성적표에서 멈추지 않고, '다음 중요 순간까지'는 큰 성적표에서만 멈춘다", () => {
    // 큰 성적표가 다른 멈춤(선택 이벤트 등)과 같은 턴에 겹치면 사유가 그쪽으로 잡힌다 → 성적표 멈춤이 있는 판이 나올 때까지 시드 몇 개(시드 자체는 우연)
    let moment = [];
    for (const seed of [424242, 7, 31337, 2024, 99]) {
      expect(stops('birthday', seed).filter((r) => r.reason === 'log:edu_term')).toEqual([]);
      moment = stops('moment', seed).filter((r) => r.reason === 'log:edu_term');
      for (const r of moment) expect(r.detail.big).toBe(true);
      if (moment.length) break;
    }
    expect(moment.length).toBeGreaterThan(0);
  }, 120000);
});

// 세션 7④ 후속(DESIGN 14.18-1): 희망 트랙 우선·다른 트랙 감쇠·직접 고른 희망 하한·희망 트랙 컷 재수
describe('희망 직업 트랙 선발', () => {
  const defs = data['defs/education'];
  const cfg = data.balance.education.track;
  const R = data.balance.education.retake;
  const all = (v) => Object.fromEntries(defs.tracks.map((t) => [t.id, v]));
  it('희망 트랙을 컷 높은 다른 트랙보다 먼저 본다', () => {
    // 모든 추첨이 아슬아슬하게 통과하는 값: 희망(약대)이 의대·치대보다 먼저 뽑힌다
    expect(pickTrack(defs, cfg, { pct: 99.5, big5: {}, wishTracks: ['pharmacy'] }, all(0.01))).toBe('pharmacy');
  });
  it('희망 트랙이 있으면 다른 트랙은 pick × other_mult', () => {
    const t = defs.tracks.find((x) => x.id === 'nursing');
    const draw = t.pick * cfg.other_mult + 0.005; // 감쇠 뒤 확률보다 살짝 큼 → 안 뽑힘, 감쇠 전이면 뽑힘
    const draws = { ...all(1), nursing: draw };
    expect(pickTrack(defs, cfg, { pct: 50, big5: {}, wishTracks: [] }, draws)).toBe('nursing');
    expect(pickTrack(defs, cfg, { pct: 50, big5: {}, wishTracks: ['education_univ'] }, draws)).toBe(null);
  });
  it('직접 고른 희망(firm)은 wish_floor 이상, 성향 희망은 pick × wish_mult', () => {
    const t = defs.tracks.find((x) => x.id === 'education_univ');
    expect(t.pick * cfg.wish_mult).toBeLessThan(cfg.wish_floor);
    const draws = { ...all(1), education_univ: cfg.wish_floor - 0.01 };
    expect(pickTrack(defs, cfg, { pct: 90, big5: {}, wishTracks: ['education_univ'], firm: true }, draws)).toBe('education_univ');
    expect(pickTrack(defs, cfg, { pct: 90, big5: {}, wishTracks: ['education_univ'] }, draws)).toBe(null);
  });
  it('희망 트랙 컷에 wish_gap 이내로 모자라면 재수, 그 밖이면 기존 규칙', () => {
    const cut = wishCut(defs, ['medicine']);
    expect(cut).toBe(defs.tracks.find((x) => x.id === 'medicine').cut);
    const base = { tier: 'sky', hope: 'sky', retakes: 0, highType: 'general', decile: 5, big5: {} };
    const draws = { intent: 0, retake: R.below_wish - 0.01 };
    expect(decide(data.balance.education, defs, { ...base, pct: cut - 1, wishCut: cut }, draws)).toBe('retake');
    expect(decide(data.balance.education, defs, { ...base, pct: cut - R.wish_gap - 1, wishCut: cut }, draws)).toBe('enroll');
    expect(decide(data.balance.education, defs, { ...base, pct: cut + 0.1, wishCut: cut }, draws)).toBe('enroll');
    expect(decide(data.balance.education, defs, { ...base, retakes: R.max, pct: cut - 1, wishCut: cut }, draws)).toBe('enroll');
  });
});
