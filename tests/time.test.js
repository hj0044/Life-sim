import { describe, it, expect } from 'vitest';
import { makeGame, data } from './helpers.js';
import { lunarToSolar } from '../src/engine/core/lunar.js';
import { nthWeekday, addMonths, ageOn, daysBetween } from '../src/engine/core/dates.js';

describe('날짜 유틸', () => {
  it('음력 → 양력(한국 기준 설·추석)', () => {
    expect(lunarToSolar(2025, 1, 1)).toEqual({ year: 2025, month: 1, day: 29 });
    expect(lunarToSolar(2025, 8, 15)).toEqual({ year: 2025, month: 10, day: 6 });
    expect(lunarToSolar(2026, 1, 1)).toEqual({ year: 2026, month: 2, day: 17 });
    expect(lunarToSolar(2026, 8, 15)).toEqual({ year: 2026, month: 9, day: 25 });
    // 2027 설날: 중국은 2/6, 한국은 2/7 (시간대 차이)
    expect(lunarToSolar(2027, 1, 1)).toEqual({ year: 2027, month: 2, day: 7 });
  });
  it('n번째 요일·월 더하기·만 나이', () => {
    expect(nthWeekday(2026, 11, 3, 4)).toEqual({ year: 2026, month: 11, day: 19 });
    expect(addMonths({ year: 2027, month: 1, day: 31 }, 1)).toEqual({ year: 2027, month: 2, day: 28 });
    expect(ageOn({ year: 2027, month: 5, day: 10 }, { year: 2030, month: 5, day: 9 })).toBe(2);
  });
});

describe('time 시스템', () => {
  it('2027-01-01 0세로 시작', () => {
    const g = makeGame();
    expect(g.state.time.date).toEqual({ year: 2027, month: 1, day: 1 });
    expect(g.state.time.age).toBe(0);
    expect(g.select('time.labels').grade).toBe('미취학');
    expect(g.state.log.map((e) => e.type)).toEqual(['game_new', 'born', 'milestone']);
  });

  it('미취학은 1년 단위', () => {
    const g = makeGame();
    g.nextTurn({ auto: true });
    expect(g.state.time.date).toEqual({ year: 2028, month: 1, day: 1 });
    expect(g.state.time.age).toBe(1);
    expect(g.state.time.unit).toBe('preschool');
  });

  it('입학 직전엔 3월 1일에서 끊기고, 초등은 계절 단위', () => {
    const g = makeGame();
    g.runUntil((s) => s.time.date.year === 2034);
    expect(g.state.time.date).toEqual({ year: 2034, month: 1, day: 1 });
    g.nextTurn({ auto: true });
    expect(g.state.time.date).toEqual({ year: 2034, month: 3, day: 1 });
    expect(g.select('time.labels').grade).toBe('초1');
    g.nextTurn({ auto: true });
    expect(g.state.time.date).toEqual({ year: 2034, month: 6, day: 1 });
    expect(g.state.time.unit).toBe('elementary');
  });

  it('중고등은 1개월, 성인은 1주(생일에서 끊김)', () => {
    const g = makeGame();
    g.runUntil((s) => g.select('time.schoolStage').id === 'middle');
    expect(g.state.time.date).toEqual({ year: 2040, month: 3, day: 1 });
    expect(g.select('time.labels').grade).toBe('중1');
    g.nextTurn({ auto: true });
    expect(g.state.time.date).toEqual({ year: 2040, month: 4, day: 1 });

    g.runUntil((s) => g.select('time.schoolStage').id === 'adult');
    expect(g.state.time.date).toEqual({ year: 2046, month: 3, day: 1 });
    // 체인 예약이 있으면(별일 있음) 기본 단위 1주 — 마침 진행 중인 실제 체인(촘촘 모드·하루 단위)은 걷어 내고 본다
    g.state.events.queue = [];
    g.state.time.dense = [];
    g.state.events.queue.push({ id: 'evt_test', npc: null, chain: 'test', due: 1e9 });
    g.nextTurn({ auto: true });
    expect(g.state.time.date).toEqual({ year: 2046, month: 3, day: 8 });
    g.state.events.queue = [];
    g.runUntil((s) => s.time.age === 20);
    expect(g.state.time.date).toEqual({ year: 2047, month: 1, day: 1 });
  });

  it('별일 없는 성인 기간은 여러 주를 한 번에(최대 skip), 기록되는 일정 앞에서 멈춤', () => {
    const g = makeGame();
    g.runUntil((s) => s.time.age >= 21);
    const skip = data.balance.time.turn_units.find((u) => u.id === 'adult').skip;
    const periods = [];
    const off = g.on('log_added', (e) => e.type === 'period' && periods.push(e));
    for (let i = 0; i < 60; i++) g.nextTurn({ auto: true });
    off();
    for (const p of periods) {
      expect(p.units).toBeGreaterThanOrEqual(1);
      expect(p.units).toBeLessThanOrEqual(skip);
    }
    expect(periods.some((p) => p.units > 1)).toBe(true);
    // 새해(기록되는 일정)를 지나쳐 건너뛰지 않는다: 1월 1일이 들어간 턴은 그 주에서 끝나거나 그 단위가 마지막
    const ny = periods.filter((p) => p.to.year > p.from.year);
    for (const p of ny) expect(daysBetween({ year: p.to.year, month: 1, day: 1 }, p.to)).toBeLessThan(7);
  });

  it('촘촘 모드(플래그 구조): 켜면 하루 단위, 끄면 복귀', () => {
    const g = makeGame();
    g.dispatch('time.enterDense', { reason: 'exam' });
    expect(g.select('time.isDense')).toBe(true);
    g.nextTurn({ auto: true });
    expect(g.state.time.date).toEqual({ year: 2027, month: 1, day: 2 });
    g.dispatch('time.exitDense', { reason: 'exam' });
    g.nextTurn({ auto: true });
    expect(g.state.time.date).toEqual({ year: 2028, month: 1, day: 1 }); // 생일에서 끊김
  });

  it('캘린더 일정이 로그와 이벤트로 나온다', () => {
    const g = makeGame();
    const seen = [];
    g.on('calendar_event', (p) => seen.push(p.id));
    g.nextTurn({ auto: true });
    expect(seen).toEqual(['seollal', 'school_year_start', 'chuseok', 'christmas', 'year_end', 'new_year', 'birthday']);
    const logged = g.state.log.filter((e) => e.type === 'calendar').map((e) => e.id);
    expect(logged).toEqual(['seollal', 'chuseok', 'new_year', 'birthday']);
  });

  it('수능은 고3 때만', () => {
    const g = makeGame();
    const seen = [];
    g.on('calendar_event', (p) => p.id === 'suneung' && seen.push(p.date));
    g.runUntil((s) => s.time.age >= 25);
    // 첫 수능은 고3 해, 그 뒤는 재수한 해에만(calendar suneung when: school_year 11 또는 exam_retake)
    expect(seen[0]).toEqual({ year: 2045, month: 11, day: 16 });
    const h = g.state.education.hero;
    expect(seen.length).toBe(1 + h.retakes);
    expect(seen.map((d) => d.year)).toEqual(h.exams.map((e) => e.ay));
  });
});
