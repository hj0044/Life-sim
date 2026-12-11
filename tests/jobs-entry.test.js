// 세션 7② [A]: 전문 트랙(13.4)·진입 경로(14.5)·진로(14.12-1)·첫 연봉
import { describe, it, expect } from 'vitest';
import { data, makeGame } from './helpers.js';
import { createGame } from '../src/engine/game.js';
import { pickTrack, pickGradTrack, licensePass, trackDef } from '../src/engine/systems/education.js';
import { checkRequires } from '../src/engine/jobs/requires.js';
import { applicantZ, offerChance, examChance, firstSalary } from '../src/engine/jobs/entry.js';
import * as Seek from '../src/engine/jobs/seek.js';

const defs = data['defs/education'];
const cfg = data.balance.education.track;
const job = (id) => data.jobs.jobs.find((j) => j.id === id);

/** 진입 판정을 쉽게(합격률 높게) 바꾼 데이터 */
function easyData(mut) {
  const d = structuredClone(data);
  const E = d.balance.jobs.entry;
  for (const k of Object.keys(E.type_base)) E.type_base[k] = 0.85;
  E.routes.open_recruit.max = 1;
  E.routes.open_recruit.min = 1;
  mut?.(d);
  return d;
}
const gameWith = (d, seed) => {
  const g = createGame({ data: d });
  g.newGame({ seed });
  return g;
};
/** 자동 결정 없이(취업 행동은 플레이어 몫) 진행: 선택 이벤트는 첫 선택지로 넘긴다 */
function manual(g, pred, maxTurns = 100000) {
  for (let n = 0; !pred(g.state); n++) {
    if (n >= maxTurns) throw new Error(`manual: ${maxTurns}턴 안에 끝나지 않음`);
    const p = g.state.events.pending[0];
    if (p) {
      const c = g.select('events.choices', p.uid).find((x) => x.available) ?? g.select('events.choices', p.uid)[0];
      g.dispatch('events.choose', { uid: p.uid, choice: c.id });
      continue;
    }
    g.nextTurn({});
  }
}
/** 학교를 마치고(자동 결정 끄고) 구직자가 될 때까지 */
function toSeeker(g) {
  g.runUntil((s) => s.time.age >= 17, { maxTurns: 100000 });
  manual(g, () => ['job_seeking', 'unemployed'].includes(g.select('jobs.status')));
  return g;
}

describe('전문 트랙(13.4)', () => {
  it('데이터: 의·치·한·약 6년, 교대·간호·사범 4년, 로스쿨은 대학원 3년 · 국가시험 합격률이 데이터에 있다', () => {
    const ids = defs.tracks.map((t) => t.id);
    expect(ids).toEqual(expect.arrayContaining(['medicine', 'dentistry', 'oriental_medicine', 'pharmacy', 'education_univ', 'nursing', 'teaching', 'law_school']));
    for (const id of ['medicine', 'dentistry', 'oriental_medicine', 'pharmacy']) expect(trackDef(defs, id).years).toBe(6);
    expect(trackDef(defs, 'law_school').stage).toBe('graduate');
    expect(trackDef(defs, 'law_school').years).toBe(3);
    expect(trackDef(defs, 'medicine').license.pass_rate).toBeGreaterThan(0.8);
  });

  it('컷 아래면 못 가고, 컷 위면 희망이 있을 때 훨씬 잘 간다', () => {
    const draws = Object.fromEntries(defs.tracks.map((t) => [t.id, 0.7]));
    expect(pickTrack(defs, cfg, { pct: 90, big5: {}, wishTracks: ['medicine'] }, draws)).not.toBe('medicine');
    expect(pickTrack(defs, cfg, { pct: 99.5, big5: {}, wishTracks: ['medicine'] }, draws)).toBe('medicine');
    expect(pickTrack(defs, cfg, { pct: 99.5, big5: {}, wishTracks: [] }, draws)).not.toBe('medicine');
    // 로스쿨: 대학 등급·논리 요건
    const g = Object.fromEntries(defs.tracks.map((t) => [t.id, 0.01]));
    expect(pickGradTrack(defs, cfg, { tier: 'junior', stats: { logic: 40 }, big5: {} }, g)).toBeNull();
    expect(pickGradTrack(defs, cfg, { tier: 'sky', stats: { logic: 40 }, big5: {} }, g)).toBe('law_school');
  });

  it('국가시험 합격률은 지성 z로 조금 오르내리고 [0.02, 0.995] 안', () => {
    const t = trackDef(defs, 'law_school');
    expect(licensePass(cfg, t, 1)).toBeGreaterThan(licensePass(cfg, t, -1));
    expect(licensePass(cfg, t, 100)).toBeLessThanOrEqual(0.995);
  });

  it('NPC도 같은 규칙: 인물 풀 일부가 트랙에 들어가고, 트랙 인물만 트랙 직업 요건을 채운다', () => {
    const g = makeGame(5);
    g.runUntil((s) => s.time.age >= 30, { maxTurns: 100000 });
    const ids = Object.keys(g.state.npc.people);
    const withTrack = ids.filter((id) => g.select('education.tracks', id).length);
    expect(withTrack.length).toBeGreaterThan(0);
    const nurse = job('job_nurse');
    for (const id of ids) {
      const p = g.select('jobs.person', id);
      if (!p) continue;
      if (!p.tracks.includes('nursing')) expect(checkRequires(data, nurse.requires, p).ok).toBe(false);
    }
  });
});

describe('요건(트랙·면허)', () => {
  const base = { age: 26, level: 'flagship', stats: {}, enrolled: true, military: 'done', big5: {} };
  it('트랙이 없으면 track 실패, 트랙만 있고 면허가 없으면 license 실패', () => {
    const doc = job('job_doctor').requires;
    expect(checkRequires(data, doc, { ...base, tracks: [], license: [] }).fails.map((f) => f.key)).toContain('track');
    expect(checkRequires(data, doc, { ...base, tracks: ['medicine'], license: [] }).fails.map((f) => f.key)).toEqual(['license']);
    expect(checkRequires(data, doc, { ...base, tracks: ['medicine'], license: ['medicine'] }).ok).toBe(true);
  });
});

describe('진입 판정(14.5)', () => {
  it('공채: 능력 z가 높을수록, 호황일수록, 추천·알바 경험이 있을수록 잘 붙는다', () => {
    const p = (z, cycle = 'normal', bonus = {}) => offerChance(data, { route: 'open_recruit', employerType: 'large', z, cycle, bonus });
    expect(p(1)).toBeGreaterThan(p(0));
    expect(p(0, 'boom')).toBeGreaterThan(p(0, 'recession'));
    expect(p(0, 'normal', { favor: 0.1 })).toBeGreaterThan(p(0));
    expect(p(0, 'normal', { exp: 0.03 })).toBeGreaterThan(p(0));
    // 중소기업이 대기업보다 붙기 쉽다
    expect(offerChance(data, { route: 'open_recruit', employerType: 'small', z: 0 })).toBeGreaterThan(p(0));
  });

  it('지원자 점수: 학력·대학 등급이 높으면 대기업에서 더 유리', () => {
    const j = job('job_office_large');
    const stats = { logic: 30, language: 30, charisma: 25 };
    const hi = applicantZ(data, j, { stats, level: 'sky' }, 'large');
    const lo = applicantZ(data, j, { stats, level: 'seoul' }, 'large');
    expect(hi).toBeGreaterThan(lo);
  });

  it('시험: 준비할수록 합격률이 오르고 한 해 합격률은 데이터 근처', () => {
    const j = job('job_civil9');
    expect(examChance(data, j, { z: 0, prep: 1 })).toBeGreaterThan(examChance(data, j, { z: 0, prep: 0.3 }));
    expect(examChance(data, j, { z: 0, prep: 1 })).toBeCloseTo(j.entry_exam.pass_rate, 2);
  });

  it('첫 연봉 = 첫 직급 밴드 × 고용처 배수(대기업 > 중소)', () => {
    const j = job('job_developer');
    expect(firstSalary(data, j, 'large')).toBeGreaterThan(firstSalary(data, j, 'small'));
  });
});

describe('취업 활동(주인공)', () => {
  it('공채 지원 → 결과(약 45일 뒤) → 합격 → 입사: 연봉은 공고 연봉, 소속도 일하는 중', () => {
    const g = toSeeker(gameWith(easyData(), 24680));
    manual(g, () => g.select('jobs.season')?.open, 100000);
    const open = g.select('jobs.postings').filter((p) => p.route === 'open_recruit' && p.ok);
    expect(open.length).toBeGreaterThan(0);
    const r = g.dispatch('jobs.apply', { id: open[0].id });
    expect(r.ok).toBe(true);
    expect(g.select('jobs.postings').find((p) => p.id === open[0].id).reasons.map((x) => x.key)).toContain('applied');
    manual(g, () => g.select('jobs.offers').length > 0, 1000);
    const offer = g.select('jobs.offers')[0];
    expect(g.state.log.some((e) => e.type === 'job_result' && e.pass)).toBe(true);
    g.dispatch('jobs.accept', { id: offer.posting.id });
    expect(g.select('jobs.status')).toBe('employed');
    expect(g.select('jobs.job').pay).toBe(offer.posting.salary);
    expect(g.select('jobs.working')).toBe(true);
  });

  it('합격 기한을 넘기면 가장 나은 곳에 자동 입사(멈춰 있지 않게)', () => {
    const g = toSeeker(gameWith(easyData(), 24680));
    manual(g, () => g.select('jobs.season')?.open, 100000);
    for (const p of g.select('jobs.postings').filter((x) => x.route === 'open_recruit' && x.ok).slice(0, 3)) g.dispatch('jobs.apply', { id: p.id });
    manual(g, () => g.select('jobs.status') === 'employed', 2000);
    expect(g.select('jobs.job')).toBeTruthy();
  });

  it('시험: 준비(초점) → 시험 달 1일 응시 → 합격하면 합격 목록 → 입사', () => {
    const d = easyData((x) => { x.jobs.jobs.find((j) => j.id === 'job_civil9').entry_exam.pass_rate = 0.95; x.balance.jobs.entry.exam.max = 0.99; });
    const g = toSeeker(gameWith(d, 24680));
    const p = g.select('jobs.postings').find((x) => x.route === 'exam' && x.job === 'job_civil9');
    expect(p.ok, JSON.stringify(p.reasons)).toBe(true);
    g.dispatch('jobs.apply', { id: p.id });
    expect(g.select('jobs.prep').job).toBe('job_civil9');
    expect(g.check({ job_prep: 'job_civil9' })).toBe(true);
    manual(g, () => g.state.log.some((e) => e.type === 'job_exam'), 5000);
    const ex = g.state.log.find((e) => e.type === 'job_exam');
    if (ex.pass) {
      const o = g.select('jobs.offers')[0];
      g.dispatch('jobs.accept', { id: o.posting.id });
      expect(g.select('jobs.job').job).toBe('job_civil9');
    } else expect(g.select('jobs.prep').tries).toBe(1);
  });

  it('창업: 자본(내 돈 + 집 지원 + 대출)이 되면 바로 사장, 모자라면 이유가 나온다', () => {
    const poor = easyData((x) => { x.balance.jobs.entry.startup.loan_max = 0; x.balance.jobs.entry.startup.family_share = 0; });
    const g1 = toSeeker(gameWith(poor, 24680));
    const c1 = g1.select('jobs.postings').find((x) => x.route === 'startup' && x.job === 'job_cafe_owner');
    expect(c1.reasons.map((r) => r.key)).toContain('capital');
    const rich = easyData((x) => { x.balance.jobs.entry.startup.loan_max = 20000; });
    const g = toSeeker(gameWith(rich, 24680));
    manual(g, (s) => s.time.age >= 22); // 카페 창업 나이 요건
    const cash0 = g.select('economy.person').cash;
    const c = g.select('jobs.postings').find((x) => x.route === 'startup' && x.job === 'job_cafe_owner');
    expect(c.ok, JSON.stringify(c.reasons)).toBe(true);
    g.dispatch('jobs.apply', { id: c.id });
    expect(g.select('jobs.job').route).toBe('startup');
    expect(g.select('jobs.job').capital.total).toBeGreaterThan(0);
    expect(g.select('economy.person').cash).toBeLessThanOrEqual(cash0);
  });

  it('졸업 예정자가 붙으면 졸업 뒤 3월 1일 첫 출근', () => {
    const g = gameWith(easyData((x) => { for (const j of x.jobs.jobs) { delete j.requires.stats; delete j.requires.age; } }), 24680);
    g.runUntil((s) => s.time.age >= 17, { maxTurns: 100000 });
    manual(g, () => g.select('jobs.seekStatus').kind === 'graduating' && g.select('jobs.season')?.open, 100000);
    const open = g.select('jobs.postings').filter((p) => p.route === 'open_recruit' && p.ok);
    expect(g.dispatch('jobs.apply', { id: open[0].id }).ok).toBe(true);
    manual(g, () => g.select('jobs.offers').length > 0, 1000);
    g.dispatch('jobs.accept', { id: g.select('jobs.offers')[0].posting.id });
    expect(g.select('jobs.seek').pending.start).toMatchObject({ month: 3, day: 1 });
    expect(g.select('jobs.status')).toBe('student');
    manual(g, () => !!g.select('jobs.job'), 2000);
    expect(g.state.time.date).toMatchObject({ month: 3 });
  });

  it('오래 구하면 스트레스가 쌓이고 부모와 서먹해진다', () => {
    const g = toSeeker(gameWith(data, 24680));
    const parent = g.select('family.members').find((m) => ['father', 'mother'].includes(m.role) && g.state.relations.people[m.id]);
    const before = g.state.relations.people[parent.id].intimacy;
    manual(g, () => g.state.jobs.seek.months >= 10, 5000);
    expect(g.check({ job_seek: { months: '>=10' } })).toBe(true);
    expect(g.state.relations.people[parent.id].intimacy).toBeLessThan(before);
  });

  it('일자리 소개(은혜 job_referral)를 받으면 기한 안 공채 합격률 가점', () => {
    const g = toSeeker(gameWith(data, 24680));
    manual(g, () => g.select('jobs.season')?.open, 100000);
    const before = g.select('jobs.postings').find((p) => p.route === 'open_recruit');
    Seek.onFavor(g.state, g.ctx, { id: Object.keys(g.state.relations.people)[0], kind: 'job_referral', granted: true });
    const after = g.select('jobs.postings').find((p) => p.id === before.id);
    expect(after.chance).toBeGreaterThan(before.chance);
    expect(g.state.log.at(-1).type).toBe('job_referral');
  });
});

describe('진로(14.12-1)', () => {
  it('희망 직업 → 트랙 안내 · 희망이 없으면 능력·성격 추천 · 조건식 job_wish', () => {
    const g = makeGame(24680);
    manual(g, (s) => s.time.age >= 16, 100000);
    expect(g.select('jobs.recommend', 3).length).toBe(3);
    g.dispatch('jobs.setWish', { job: 'job_doctor' });
    expect(g.check({ job_wish: 'job_doctor' })).toBe(true);
    expect(g.check({ job_wish: { family: 'medical' } })).toBe(true);
    const gd = g.select('jobs.guide');
    expect(gd.tracks[0].id).toBe('medicine');
    expect(gd.tracks[0].cut).toBeGreaterThan(90);
    expect(g.select('jobs.wishTracks')).toEqual(['medicine']);
  });

  it('자동 결정: 16살부터 희망 직업을 정하고, 성인이 되면 대부분 일자리를 얻는다', () => {
    let employed = 0;
    for (const seed of [3, 4, 5, 6]) {
      const g = makeGame(seed);
      g.runUntil((s) => s.time.age >= 29, { maxTurns: 100000 });
      expect(g.select('jobs.wish'), String(seed)).toBeTruthy();
      // 이직·자발적 퇴사가 있어 29살 한 시점보다 '본업을 가져 봤는지'로 본다(고용률 자체는 직업 리포트가 검사)
      if (g.select('jobs.job') || g.select('jobs.past').length) employed++;
    }
    expect(employed).toBeGreaterThanOrEqual(3);
  });
});
