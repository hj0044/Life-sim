// 세션 7④ [C]: 직업 27개·진입 갈래(entries)·직급 표시 이름
import { describe, it, expect } from 'vitest';
import { data } from './helpers.js';
import { createGame } from '../src/engine/game.js';
import { entriesOf, entryOf, entryEmployers, entryRequires } from '../src/engine/jobs/entries.js';
import { firstSalary } from '../src/engine/jobs/entry.js';
import { statutoryPay } from '../src/engine/jobs/pay.js';
import { rankLabel } from '../src/engine/jobs/career.js';
import { employerById } from '../src/engine/jobs/employers.js';

const job = (id) => data.jobs.jobs.find((j) => j.id === id);
const NEW = ['job_public_corp', 'job_firefighter', 'job_military', 'job_professor', 'job_pharmacist', 'job_accountant', 'job_teacher_secondary', 'job_designer', 'job_cook', 'job_hairdresser', 'job_parcel_courier'];

/** 자동 결정 없이 학교를 마치고 구직자가 될 때까지(jobs-entry.test.js와 같은 방식) */
function toSeeker(seed = 24680) {
  const g = createGame({ data });
  g.newGame({ seed });
  g.runUntil((s) => s.time.age >= 17, { maxTurns: 100000 });
  for (let n = 0; !['job_seeking', 'unemployed'].includes(g.select('jobs.status')); n++) {
    if (n > 100000) throw new Error('구직자가 되지 않음');
    const p = g.state.events.pending[0];
    if (p) {
      const c = g.select('events.choices', p.uid).find((x) => x.available) ?? g.select('events.choices', p.uid)[0];
      g.dispatch('events.choose', { uid: p.uid, choice: c.id });
    } else g.nextTurn({});
  }
  return g;
}

describe('직업 27개', () => {
  it('기존 16 + 신규 11, 신규마다 요건·진입·근무 형태·소개 1 + 일상 4', () => {
    const live = data.jobs.jobs.filter((j) => !j.deprecated);
    expect(live).toHaveLength(27);
    for (const id of NEW) {
      const j = job(id);
      expect(j, id).toBeTruthy();
      expect(Object.keys(j.requires).length, id).toBeGreaterThan(0);
      expect(entriesOf(j).length, id).toBeGreaterThan(0);
      expect(j.work_style, id).toBeTruthy();
      expect(j.flavor.intro.length, id).toBeGreaterThan(8);
      expect(j.flavor.daily.length, id).toBeGreaterThanOrEqual(4);
    }
  });

  it('갈래 정합: 경로마다 갈래, 갈래마다 갈 수 있는 고용처(창업 제외)', () => {
    for (const j of data.jobs.jobs.filter((x) => !x.deprecated)) {
      for (const e of entriesOf(j)) {
        if (e.route === 'startup') continue;
        expect(entryEmployers(data, j, e).length, `${j.id}/${e.id}`).toBeGreaterThan(0);
      }
    }
  });

  it('스키마: 갈래 경로가 entry에 없거나 시작 직급이 사다리에 없으면 오류', () => {
    const d = structuredClone(data);
    const law = d.jobs.jobs.find((j) => j.id === 'job_lawyer');
    law.entries[0].route = 'exam';
    d.jobs.jobs.find((j) => j.id === 'job_civil9').entries[1].rank = 'grade99';
    d.jobs.jobs.find((j) => j.id === 'job_cook').rank_names.nope = 'x';
    const g = createGame({ data: d });
    const errs = g.dataErrors.join('\n');
    expect(errs).toMatch(/job_lawyer\/large: entry 목록에 없는 경로/);
    expect(errs).toMatch(/grade99/);
    expect(errs).toMatch(/rank_names: 사다리에 없는 직급 nope/);
  });
});

describe('진입 갈래', () => {
  it('일반직 공무원: 9·7·5급 시험 갈래, 시작 직급과 첫 연봉이 다르다(직접 임용은 직급 차를 처음엔 일부만)', () => {
    const j = job('job_civil9');
    expect(j.name).toBe('일반직 공무원');
    expect(entriesOf(j).map((e) => e.id)).toEqual(['grade9', 'grade7', 'grade5']);
    const s9 = firstSalary(data, j, employerById(data, j.employers[0]), 'grade9');
    const s7 = firstSalary(data, j, employerById(data, j.employers[0]), 'grade7');
    const s5 = firstSalary(data, j, employerById(data, j.employers[0]), 'grade5');
    expect(s9).toBeGreaterThanOrEqual(3300);
    expect(s9).toBeLessThanOrEqual(3500);
    expect(s7).toBeGreaterThan(s9);
    expect(s7).toBeLessThan(4300);
    expect(s5).toBeGreaterThan(s7);
    expect(s5).toBeLessThan(6000);
    // 10년 뒤엔 직급 P50 차가 다 들어간다
    expect(statutoryPay(data, 'job_civil9', 'grade5', 10)).toBeGreaterThan(statutoryPay(data, 'job_civil9', 'grade5', 0) + 1500);
  });

  it('7·5급 갈래는 덧붙는 요건이 있다(능력치)', () => {
    const j = job('job_civil9');
    expect(entryRequires(j, entryOf(j, 'grade5')).stats.comprehension).toBeGreaterThan(entryRequires(j, entryOf(j, 'grade9')).stats.comprehension);
    expect(entryRequires(j, entryOf(j, 'grade9')).education_min).toBe('high');
  });

  it('변호사: 대형·중형·소형·사내 갈래는 그 등급 고용처만, 개업은 경력 3년', () => {
    const j = job('job_lawyer');
    for (const [id, tier] of [['large', 'law_large'], ['mid', 'law_mid'], ['small', 'law_small'], ['inhouse', 'law_inhouse']]) {
      const list = entryEmployers(data, j, entryOf(j, id));
      expect(list.length, id).toBeGreaterThan(0);
      expect(list.every((e) => e.tier === tier), id).toBe(true);
    }
    expect(entryOf(j, 'solo')).toMatchObject({ route: 'startup', experience: 3 });
    // 대형 로펌 첫 연봉 > 소형
    const big = firstSalary(data, j, entryEmployers(data, j, entryOf(j, 'large'))[0]);
    const small = firstSalary(data, j, entryEmployers(data, j, entryOf(j, 'small'))[0]);
    expect(big).toBeGreaterThanOrEqual(14000);
    expect(small).toBeLessThan(big / 1.5);
  });

  it('초등·중등 교사: 공립은 임용시험, 사립은 채용 — 고용처가 갈린다', () => {
    for (const id of ['job_teacher_elem', 'job_teacher_secondary']) {
      const j = job(id);
      const pub = entryEmployers(data, j, entryOf(j, 'public'));
      const pri = entryEmployers(data, j, entryOf(j, 'private'));
      expect(entryOf(j, 'public').route).toBe('exam');
      expect(entryOf(j, 'private').route).toBe('open_recruit');
      expect(pub.every((e) => e.tier === 'school_public'), id).toBe(true);
      expect(pri.every((e) => e.tier === 'school_private'), id).toBe(true);
    }
  });

  it('의사: 봉직(면허)과 개원(창업·경력 5년·큰 대출) / 개발자는 자기 사다리', () => {
    const j = job('job_doctor');
    expect(entryOf(j, 'employed').route).toBe('license');
    expect(entryOf(j, 'clinic')).toMatchObject({ route: 'startup', experience: 5 });
    expect(entryOf(j, 'clinic').loan).toBeGreaterThan(data.balance.jobs.entry.startup.loan_max);
    expect(job('job_developer').ladder).toBe('developer');
  });

  it('공고: 시험 직업은 갈래마다 한 장, 경력이 모자란 개업은 이유가 나온다', () => {
    const g = toSeeker();
    const list = g.select('jobs.postings');
    const civil = list.filter((p) => p.job === 'job_civil9' && p.route === 'exam');
    expect(civil.map((p) => p.entry).sort()).toEqual(['grade5', 'grade7', 'grade9']);
    expect(civil.find((p) => p.entry === 'grade7').start_rank).toBe('grade7');
    const clinic = list.find((p) => p.job === 'job_doctor' && p.entry === 'clinic');
    expect(clinic.reasons.map((r) => r.key)).toContain('experience');
  });

  it('요리사·미용사는 같은 서비스 사다리지만 자기 직함으로 보인다', () => {
    expect(rankLabel(data, job('job_cook'), 'store_manager')).toBe('셰프');
    expect(rankLabel(data, job('job_hairdresser'), 'senior_crew')).toBe('디자이너');
    expect(rankLabel(data, job('job_sales'), 'staff')).toBe('사원');
  });

  it('택배기사: 시간형(택배 알바 종류), 플랫폼 고용처', () => {
    const j = job('job_parcel_courier');
    expect(j.pay_model).toBe('hourly');
    expect(j.part_time).toEqual(['pt_parcel']);
    expect(entryEmployers(data, j, entryOf(j, 'instant')).every((e) => e.tier === 'platform_parcel')).toBe(true);
    const s = firstSalary(data, j, null);
    expect(s).toBeGreaterThan(3000);
  });
});
