import { describe, expect, it } from 'vitest';
import { makeGame } from './helpers.js';
import { compensationBand } from '../src/engine/jobs/pay.js';
import { closureChance, ventureDraw, ventureProfile } from '../src/engine/jobs/venture.js';

describe('세션 7④ 소득 기준', () => {
  const g = makeGame(19);
  const { data } = g.ctx;
  const median = (jobId, empId, rankId, years = 0) => {
    const job = data.jobs.jobs.find((j) => j.id === jobId);
    const employer = data['defs/employers'].list.find((e) => e.id === empId);
    const rank = data['defs/ladders'].ladders[job.ladder].ranks.find((r) => r.id === rankId);
    return compensationBand(data, job, employer, rank, years).mid;
  };

  it.each([
    ['job_banker', 'emp_bank_hanul', 'clerk', 7500],
    ['job_banker', 'emp_bank_hanul', 'assistant_manager', 10000],
    ['job_banker', 'emp_bank_hanul', 'manager', 13000],
    ['job_banker', 'emp_bank_hanul', 'deputy_gm', 18000],
    ['job_banker', 'emp_bank_hanul', 'branch_manager', 23500],
    ['job_office_large', 'emp_corp_saebit', 'assistant_manager', 10000],
    ['job_office_large', 'emp_corp_saebit', 'deputy_gm', 18000],
    ['job_office_large', 'emp_corp_haneul', 'staff', 5250],
    ['job_office_large', 'emp_corp_mirae_parts', 'staff', 3050],
    ['job_civil9', 'emp_public_city_hall', 'grade9', 3428],
    ['job_doctor', 'emp_hosp_hanmaeum', 'intern', 6900],
    ['job_nurse', 'emp_hosp_hanmaeum', 'staff_nurse', 4900],
    ['job_lawyer', 'emp_firm_jeongui', 'associate', 15500],
  ])('%s, %s, %s의 기준 중앙값은 %s만 원', (job, emp, rank, amount) => {
    expect(median(job, emp, rank)).toBeCloseTo(amount, 0);
  });

  it('시중은행과 단일 유형이더라도 은행 개별 등급을 적용한다', () => {
    expect(median('job_banker', 'emp_bank_ibk', 'clerk')).toBeCloseTo(6075);
    expect(median('job_banker', 'emp_bank_sbi', 'clerk')).toBeCloseTo(4650);
  });

  it('카페 손실과 1·3·5년 생존 앵커를 보존한다', () => {
    const profile = ventureProfile(data, { id: 'job_cafe_owner' });
    expect(ventureDraw(profile.quantiles, 0.1, profile.loss)).toBe(-1500);
    expect(ventureDraw(profile.quantiles, 0.5, profile.loss)).toBe(2160);
    let survival = 1;
    const expected = { 1: 0.672, 3: 0.396, 5: 0.278 };
    for (let year = 0; year < 5; year++) {
      survival *= 1 - closureChance(profile.survival, year);
      if (expected[year + 1]) expect(survival).toBeCloseTo(expected[year + 1], 6);
    }
  });

  it('시간형 본업은 직급이 없고 초점 근무 시간이 실수령과 비용에 반영된다', () => {
    const play = makeGame(24680);
    play.runUntil((s) => s.time.age >= 25, { auto: true, maxTurns: 5000 });
    play.dispatch('jobs.employ', { job: 'job_rider' });
    const rec = play.select('jobs.job');
    const ctx = play.ctx;
    expect(rec.rank).toBeNull();
    expect(play.select('jobs.card').hourly.hours).toBe(16);
    const income = [];
    play.on('income_earned', (p) => income.push(p));
    play.state.part_time.main.rate = 1.25;
    play.state.part_time.committed = Array.from({ length: 4 }, () => ({ kind: 'activity', id: 'hourly_shift' }));
    ctx.dispatch('partTime.workMain', { rec, from: rec.start, to: { ...rec.start, year: rec.start.year + 1 } });
    const p = income.find((row) => row.source === rec.job);
    expect(p.receipts).toBeGreaterThan(5200);
    expect(p.gross).toBeCloseTo(p.receipts - p.costs, 0);
    expect(p.costs / p.receipts).toBeCloseTo(0.25);
  });
});
