import { describe, it, expect } from 'vitest';
import { data, makeGame } from './helpers.js';
import { createNarrator, namesFromData, fill } from '../src/narration/narrate.js';
import { serialize, parseSave } from '../src/engine/save/save.js';

describe('서술', () => {
  const narrate = createNarrator(data['narration/ko'], { names: namesFromData(data) });
  it('템플릿 치환', () => {
    expect(fill('{a.b}-{d:short}', { a: { b: 1 }, d: { year: 2027, month: 3, day: 2 } })).toBe('1-2027.3.2');
    expect(narrate({ type: 'born', date: { year: 2027, month: 1, day: 1 } })).toBe('2027년 1월 1일, 세상에 태어났다.');
    expect(narrate({ type: 'calendar', id: 'birthday', age: 3 })).toBe('3살 생일이다.');
    expect(narrate({ type: 'calendar', id: 'unknown_x', name: '무언가' })).toBe('무언가.');
  });
  it('초점 결과: 활동 이름·증가량', () => {
    expect(narrate({ type: 'focus_result', id: 'player', slots: ['study', 'study', 'play'], gains: { logic: 0.812, stamina: 1.25 } }))
      .toBe('공부×2·놀기 → 논리 +0.81 · 체력 +1.3');
    expect(narrate({ type: 'focus_result', id: 'parent', slots: ['rest'], gains: {} })).toBe('부모님이 정한 일과: 휴식 → 변화 없음');
  });
  it('모든 로그 항목이 문장이 된다', () => {
    const g = makeGame();
    g.runUntil((s) => s.time.age >= 20);
    for (const e of g.state.log) expect(narrate(e)).not.toMatch(/^\[/);
  });
});

describe('세이브', () => {
  it('직렬화/파싱 왕복', () => {
    const g = makeGame();
    g.nextTurn();
    const r = parseSave(serialize(g.state, { savedAt: 1 }));
    expect(r.ok).toBe(true);
    expect(r.state).toEqual(g.state);
  });
  it('버전이 다르거나 깨진 세이브는 거부', () => {
    const g = makeGame();
    const obj = JSON.parse(serialize(g.state));
    obj.schemaVersion = 999;
    expect(parseSave(JSON.stringify(obj))).toMatchObject({ ok: false, reason: 'version' });
    expect(parseSave('{not json')).toMatchObject({ ok: false, reason: 'invalid' });
    expect(parseSave('{"app":"other"}')).toMatchObject({ ok: false, reason: 'invalid' });
  });
  it('로드 시 없는 영역은 initState가 채운다', () => {
    const g = makeGame();
    const s = structuredClone(g.state);
    delete s.flags;
    g.load(s);
    expect(g.state.flags).toEqual([]);
  });
});
