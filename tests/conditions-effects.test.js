import { describe, it, expect } from 'vitest';
import { evaluate, compare, registerCondition, unknownConditionKeys } from '../src/engine/core/conditions.js';
import { apply, registerEffect } from '../src/engine/core/effects.js';
import { makeGame } from './helpers.js';

describe('compare', () => {
  it('숫자·범위·문자열 비교', () => {
    expect(compare(5, 5)).toBe(true);
    expect(compare(5, [1, 5])).toBe(true);
    expect(compare(6, [1, 5])).toBe(false);
    expect(compare(6, [3, null])).toBe(true);
    expect(compare(50, '>=50')).toBe(true);
    expect(compare(49, '>=50')).toBe(false);
    expect(compare(3, '<3')).toBe(false);
    expect(compare(3, '!=2')).toBe(true);
    expect(compare(-1, '> -2')).toBe(true);
  });
});

describe('조건식', () => {
  const game = makeGame();
  const { state, ctx } = game;

  it('빈 조건은 참, 알 수 없는 키는 에러', () => {
    expect(evaluate(null, state, ctx)).toBe(true);
    expect(evaluate({}, state, ctx)).toBe(true);
    expect(() => evaluate({ nope: 1 }, state, ctx)).toThrow(/unknown condition/);
    expect(unknownConditionKeys({ age: 1, any: [{ nope: 1 }] })).toEqual(['nope']);
  });

  it('time 핸들러: age / school_stage / dense / month / season', () => {
    expect(game.check({ age: 0 })).toBe(true);
    expect(game.check({ age: [1, 5] })).toBe(false);
    expect(game.check({ school_stage: 'preschool' })).toBe(true);
    expect(game.check({ month: 1, season: 'winter' })).toBe(true);
    expect(game.check({ dense: false })).toBe(true);
  });

  it('조합자 all / any / not', () => {
    expect(game.check({ any: [{ age: 5 }, { age: 0 }] })).toBe(true);
    expect(game.check({ all: [{ age: 0 }, { not: { age: 0 } }] })).toBe(false);
  });

  it('flags 핸들러와 효과식', () => {
    game.ctx.applyEffect({ flags_add: ['a', 'b'] });
    expect(game.check({ flag: ['a', 'b'] })).toBe(true);
    expect(game.check({ flags_any: ['x', 'a'] })).toBe(true);
    game.ctx.applyEffect({ flags_remove: 'a' });
    expect(game.check({ flag: 'a' })).toBe(false);
    expect(game.check({ flags_none: ['a'] })).toBe(true);
    expect(state.flags).toEqual(['b']);
  });

  it('핸들러 등록으로 확장', () => {
    registerCondition('test_weather', (s, arg) => arg === 'sunny');
    expect(game.check({ test_weather: 'sunny' })).toBe(true);
    registerEffect('test_mark', (s, arg) => {
      s.flags.push(`mark_${arg}`);
    });
    apply({ test_mark: 1, log: { type: 'custom' } }, state, ctx);
    expect(state.flags).toContain('mark_1');
    expect(state.log.at(-1)).toMatchObject({ type: 'custom' });
    expect(() => apply({ nope: 1 }, state, ctx)).toThrow(/unknown effect/);
  });
});
