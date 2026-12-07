import { describe, it, expect } from 'vitest';
import { makeGame } from './helpers.js';
import { lunarToSolar } from '../src/engine/core/lunar.js';
import { nthWeekday, addMonths, ageOn } from '../src/engine/core/dates.js';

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
    g.nextTurn();
    expect(g.state.time.date).toEqual({ year: 2028, month: 1, day: 1 });
    expect(g.state.time.age).toBe(1);
    expect(g.state.time.unit).toBe('preschool');
  });

  it('입학 직전엔 3월 1일에서 끊기고, 초등은 계절 단위', () => {
    const g = makeGame();
    g.runUntil((s) => s.time.date.year === 2034);
    expect(g.state.time.date).toEqual({ year: 2034, month: 1, day: 1 });
    g.nextTurn();
    expect(g.state.time.date).toEqual({ year: 2034, month: 3, day: 1 });
    expect(g.select('time.labels').grade).toBe('초1');
    g.nextTurn();
    expect(g.state.time.date).toEqual({ year: 2034, month: 6, day: 1 });
    expect(g.state.time.unit).toBe('elementary');
  });

  it('중고등은 1개월, 성인은 1주(생일에서 끊김)', () => {
    const g = makeGame();
    g.runUntil((s) => g.select('time.schoolStage').id === 'middle');
    expect(g.state.time.date).toEqual({ year: 2040, month: 3, day: 1 });
    expect(g.select('time.labels').grade).toBe('중1');
    g.nextTurn();
    expect(g.state.time.date).toEqual({ year: 2040, month: 4, day: 1 });

    g.runUntil((s) => g.select('time.schoolStage').id === 'adult');
    expect(g.state.time.date).toEqual({ year: 2046, month: 3, day: 1 });
    g.nextTurn();
    expect(g.state.time.date).toEqual({ year: 2046, month: 3, day: 8 });
    g.runUntil((s) => s.time.age === 20);
    expect(g.state.time.date).toEqual({ year: 2047, month: 1, day: 1 });
  });

  it('촘촘 모드(플래그 구조): 켜면 하루 단위, 끄면 복귀', () => {
    const g = makeGame();
    g.dispatch('time.enterDense', { reason: 'exam' });
    expect(g.select('time.isDense')).toBe(true);
    g.nextTurn();
    expect(g.state.time.date).toEqual({ year: 2027, month: 1, day: 2 });
    g.dispatch('time.exitDense', { reason: 'exam' });
    g.nextTurn();
    expect(g.state.time.date).toEqual({ year: 2028, month: 1, day: 1 }); // 생일에서 끊김
  });

  it('캘린더 일정이 로그와 이벤트로 나온다', () => {
    const g = makeGame();
    const seen = [];
    g.on('calendar_event', (p) => seen.push(p.id));
    g.nextTurn();
    expect(seen).toEqual(['seollal', 'school_year_start', 'chuseok', 'christmas', 'year_end', 'new_year', 'birthday']);
    const logged = g.state.log.filter((e) => e.type === 'calendar').map((e) => e.id);
    expect(logged).toEqual(['seollal', 'chuseok', 'new_year', 'birthday']);
  });

  it('수능은 고3 때만', () => {
    const g = makeGame();
    const seen = [];
    g.on('calendar_event', (p) => p.id === 'suneung' && seen.push(p.date));
    g.runUntil((s) => s.time.age >= 25);
    expect(seen).toEqual([{ year: 2045, month: 11, day: 16 }]);
  });
});
