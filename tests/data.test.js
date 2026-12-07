import { describe, it, expect } from 'vitest';
import { data, makeGame } from './helpers.js';
import { validateAll } from '../src/engine/core/schema.js';
import { dataKeyFromPath } from '../src/engine/core/data.js';

describe('데이터 스키마 검증', () => {
  it('실제 data/ 파일은 오류 없음', () => {
    const game = makeGame();
    expect(game.dataErrors).toEqual([]);
  });

  it('필수 필드·타입·중복 ID·없는 ID 참조를 잡는다', () => {
    const schema = {
      type: 'object',
      required: ['items', 'links'],
      properties: {
        items: { type: 'array', items: { type: 'object', required: ['id', 'n'], properties: { id: { type: 'string', id: 'item' }, n: { type: 'integer', min: 0 } } } },
        links: { type: 'array', items: { type: 'string', ref: 'item' } },
      },
    };
    const errors = validateAll([
      { path: 'x', schema, value: { items: [{ id: 'a', n: 1 }, { id: 'a', n: -1.5 }, { n: 2 }], links: ['a', 'zzz'] } },
    ]);
    const joined = errors.join('\n');
    expect(joined).toMatch(/ID 'a' 중복/);
    expect(joined).toMatch(/정수여야/);
    expect(joined).toMatch(/0 이상/);
    expect(joined).toMatch(/필수 필드 'id'/);
    expect(joined).toMatch(/존재하지 않는 item ID 'zzz'/);
  });

  it('조건식 필드의 알 수 없는 키를 잡는다', () => {
    const errors = validateAll([{ path: 'c', schema: { type: 'condition' }, value: { age: 1, wat: 2 } }]);
    expect(errors[0]).toMatch(/wat/);
  });

  it('잘못된 calendar 데이터는 오류로 보고된다', async () => {
    const { createGame } = await import('../src/engine/game.js');
    const bad = structuredClone(data);
    bad.calendar.events.push({ id: 'new_year', name: 'dup', date: { moon: {} } });
    const game = createGame({ data: bad });
    expect(game.dataErrors.join('\n')).toMatch(/중복/);
    expect(game.dataErrors.join('\n')).toMatch(/moon/);
  });

  it('능력치 정의의 없는 계열·곡선 참조를 잡는다', async () => {
    const { createGame } = await import('../src/engine/game.js');
    const bad = structuredClone(data);
    bad['defs/stats'].stats.push({ id: 'luck', name: '운', group: 'fortune', capacity: 'nope' });
    bad.balance.stats.natural_growth.per_stat.ghost = 1;
    const errors = createGame({ data: bad }).dataErrors.join('\n');
    expect(errors).toMatch(/stat_group ID 'fortune'/);
    expect(errors).toMatch(/capacity_curve ID 'nope'/);
    expect(errors).toMatch(/stat ID 'ghost'/);
  });

  it('서술 템플릿은 모두 문자열', () => {
    for (const [k, v] of Object.entries(data['narration/ko'])) expect(typeof v, k).toBe('string');
  });

  it('경로 → 데이터 키', () => {
    expect(dataKeyFromPath('../../data/calendar.json')).toBe('calendar');
    expect(dataKeyFromPath('../../data/defs/stats.json')).toBe('defs/stats');
  });
});
