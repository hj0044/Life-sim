import { describe, expect, it } from 'vitest';
import { makeGame } from './helpers.js';
import { compensationBand } from '../src/engine/jobs/pay.js';
import { hourlyMonthly, hourlyStrain, personalWage, strainMult } from '../src/engine/jobs/hourly.js';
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

  it('9급 1년차는 법정 경로 + 초과근무 수당으로 3,300~3,500만 원', () => {
    const v = median('job_civil9', 'emp_public_city_hall', 'grade9');
    expect(v).toBeGreaterThanOrEqual(3300);
    expect(v).toBeLessThanOrEqual(3500);
  });

  it('시간형 본업은 알바 시스템 전업 기록이고, 초점 근무 칸이 시간·총수입·비용에 반영된다', () => {
    const play = makeGame(24680);
    play.runUntil((s) => s.time.age >= 25, { auto: true, maxTurns: 5000 });
    play.dispatch('jobs.employ', { job: 'job_rider' });
    const rec = play.select('jobs.job');
    expect(rec.rank).toBeNull();
    const main = play.state.part_time.jobs.find((j) => j.main);
    expect(main.kind).toBe('pt_delivery');
    expect(play.select('jobs.card').hourly.hours).toBe(data.balance.part_time.full_time.base_hours);
    main.wage = 1.83;
    main.months = 12;
    play.ctx.emit('focus_committed', { slots: Array.from({ length: 2 }, () => ({ kind: 'activity', id: 'hourly_shift' })) });
    const v = play.select('partTime.main');
    expect(v.hours).toBe(48);
    // 배달 전업(주 48시간·P50 시급) 총수입 월 380~420만 원, 비용 25%
    expect(v.gross).toBeGreaterThanOrEqual(380 * 0.95);
    expect(v.gross).toBeLessThanOrEqual(420 * 1.05);
    expect(v.costs / v.gross).toBeCloseTo(0.25, 2);
    expect(play.select('jobs.card').salary).toBe(Math.round(v.net * 12));
  });

  it('배달 장시간 상위(P90 시급 × 최대 시간)는 총수입 월 600~700만 원', () => {
    const F = data.balance.part_time.full_time;
    const kind = data['defs/part_time'].kinds.find((k) => k.id === 'pt_delivery');
    const at = (z, hours) => hourlyMonthly(data, kind, { wage: personalWage(data, kind, z), hours, main: true, months: 12 });
    expect(at(1.2816, F.max_hours).gross).toBeGreaterThanOrEqual(600);
    expect(at(1.2816, F.max_hours).gross).toBeLessThanOrEqual(700);
    expect(at(0, F.card_hours).gross).toBeGreaterThanOrEqual(380); // 전업 P50(주 48시간)
    expect(at(0, F.card_hours).gross).toBeLessThanOrEqual(420);
  });

  it('장시간 근무는 건강을 더 깎고 사고(일 못 함·치료비)가 더 잦다', () => {
    const F = data.balance.part_time.full_time;
    const run = (seed, shifts) => {
      const play = makeGame(seed);
      play.runUntil((s) => s.time.age >= 25, { auto: true, maxTurns: 5000 });
      play.dispatch('jobs.employ', { job: 'job_rider' });
      const injuries = [];
      const spent = [];
      play.on('log_added', (e) => { if (e.type === 'hourly_injury') injuries.push(e); });
      play.on('money_spent', (e) => { if (e.source === 'work_injury') spent.push(e.amount); });
      const h0 = play.state.status.health;
      let hours = 0;
      while (play.state.time.age < 27) {
        const n = play.select('focus.plan').slots.length;
        for (let i = 0, placed = 0; i < n && placed < shifts; i++) {
          const slot = { kind: 'activity', id: 'hourly_shift' };
          if (play.select('focus.canPlace', i, slot).ok) { play.dispatch('focus.setSlot', { index: i, slot }); placed++; }
        }
        play.state.events.pending = []; // 이 테스트는 근무 시간만 본다
        play.nextTurn({});
        hours = play.select('partTime.main').hours;
      }
      return { hours, drop: h0 - play.state.status.health, injuries: injuries.length, spent: spent.length };
    };
    const seeds = [24680, 11, 12, 13, 14, 15];
    const long = seeds.map((s) => run(s, 3));
    const card = seeds.map((s) => run(s, 2));
    const sum = (xs, k) => xs.reduce((a, x) => a + x[k], 0);
    expect(long.every((x) => x.hours === F.max_hours)).toBe(true);
    expect(card.every((x) => x.hours === F.card_hours)).toBe(true);
    expect(sum(long, 'drop')).toBeGreaterThan(sum(card, 'drop'));
    expect(sum(long, 'injuries')).toBeGreaterThan(sum(card, 'injuries'));
    expect(sum(long, 'spent')).toBe(sum(long, 'injuries')); // 사고마다 치료비
  }, 60000);
  it('시간형 장시간 부담 배수: 48시간 이하 약하게, 55시간 이상 크게, 사이는 매끄럽게(DESIGN 14.18-3)', () => {
    const S = data.balance.part_time.full_time.strain;
    expect(strainMult(data, 40)).toBe(S.low);
    expect(strainMult(data, S.low_hours)).toBe(S.low);
    expect(strainMult(data, S.high_hours)).toBe(S.high);
    expect(strainMult(data, 60)).toBe(S.high);
    let prev = S.low;
    for (let h = S.low_hours + 1; h < S.high_hours; h++) {
      const m = strainMult(data, h);
      expect(m).toBeGreaterThan(prev);
      expect(m - prev).toBeLessThan((S.high - S.low) * 0.3); // 한 시간에 크게 뛰지 않음
      prev = m;
    }
    const kind = data['defs/part_time'].kinds.find((k) => k.id === 'pt_delivery');
    const y = [40, 48, 52, 57].map((h) => hourlyStrain(data, kind, h).health);
    expect(y[0]).toBeGreaterThan(y[1]);
    expect(y[1]).toBeGreaterThan(y[2]);
    expect(y[2]).toBeGreaterThan(y[3]);
  });

  it('시간형 본업 2년 누적 건강: 48시간 약 −8~10, 57시간은 세션 7④ 리뷰 수준(약 −28) 이상', () => {
    const F = data.balance.part_time.full_time;
    const run = (seed, base, shifts) => {
      const keep = F.base_hours;
      F.base_hours = base;
      try {
        const play = makeGame(seed);
        play.runUntil((s) => s.time.age >= 25, { auto: true, maxTurns: 5000 });
        play.dispatch('jobs.employ', { job: 'job_rider' });
        // 출발 건강·스트레스를 같게 둔다(건강은 평형으로 돌아가므로, 출발값이 다르면 '감소폭'이 시드 잡음을 탄다)
        Object.assign(play.state.status, { health: 80, stress: 40 });
        const h0 = play.state.status.health;
        let hours = 0;
        while (play.state.time.age < 27) {
          const n = play.select('focus.plan').slots.length;
          for (let i = 0, placed = 0; i < n && placed < shifts; i++) {
            const slot = { kind: 'activity', id: 'hourly_shift' };
            if (play.select('focus.canPlace', i, slot).ok) { play.dispatch('focus.setSlot', { index: i, slot }); placed++; }
          }
          play.state.events.pending = [];
          play.nextTurn({});
          hours = play.select('partTime.main').hours;
        }
        return { hours, drop: h0 - play.state.status.health };
      } finally {
        F.base_hours = keep;
      }
    };
    const seeds = [24680, 11, 12, 13, 14, 15];
    // 주 시간 = base_hours + 12 × 근무 칸: 40 = 28+12, 48 = 24+24, 52 = 28+24, 57 = 24+36(상한)
    const at = (base, shifts, hours) => {
      const r = seeds.map((s) => run(s, base, shifts));
      expect(r.every((x) => x.hours === hours)).toBe(true);
      return r.reduce((a, x) => a + x.drop, 0) / r.length;
    };
    const d40 = at(28, 1, 40);
    const d48 = at(24, 2, 48);
    const d52 = at(28, 2, 52);
    const d57 = at(24, 3, 57);
    expect(d48).toBeGreaterThanOrEqual(7);
    expect(d48).toBeLessThanOrEqual(11);
    expect(d40).toBeLessThanOrEqual(d48);
    expect(d52).toBeGreaterThan(d48);
    expect(d57).toBeGreaterThan(d52);
    expect(d57).toBeGreaterThanOrEqual(28);
  }, 120000);
});
