// 세션 5-2: 이벤트 화면 표현(present.js) + 앨범·함께한 일 기록 + 정수 규칙. DOM 없이 Node에서 돈다.
import { describe, it, expect } from 'vitest';
import { makeGame, data } from './helpers.js';
import { createGame } from '../src/engine/game.js';
import {
  eventCard, eventOutcome, eventChanges, relSnapshot, intSnapshot, quietLine, personEvent, groupTurns,
} from '../src/narration/present.js';

/** 친구가 생길 때까지 진행한 게임 */
function withFriend(seed = 3) {
  const g = makeGame(seed);
  g.runUntil(() => g.select('relations.groups').friends.length > 0, { maxTurns: 5000 });
  return { g, friend: g.select('relations.groups').friends[0] };
}

describe('이벤트 카드·결과(present)', () => {
  it('카드: {npc} 치환·조사, 선택지 성공 %, 아이콘', () => {
    const { g, friend } = withFriend();
    const r = g.dispatch('events.trigger', { id: 'evt_friend_fight', npc: friend });
    const c = eventCard(g, r.uid);
    expect(c.text).toContain(g.select('npc.brief', friend).name);
    expect(c.text).not.toMatch(/[{}]/);
    expect(c.icon).toBe('💢');
    expect(c.cont).toBe(false);
    expect(c.choices.map((x) => x.id)).toEqual(['apologize', 'stand', 'cool_off']);
  });

  it('체인 다음 단계: cont + 앞 단계 제목, 결과의 next 표시, 같은 인물', () => {
    const { g, friend } = withFriend();
    const r = g.dispatch('events.trigger', { id: 'evt_friend_fight', npc: friend });
    g.dispatch('events.choose', { uid: r.uid, choice: 'apologize' });
    const e = g.state.log.findLast((x) => x.type === 'event' && x.uid === r.uid);
    expect(eventOutcome(g, e).next).toBe(true);
    g.nextTurn();
    const p = g.select('events.pending')[0];
    expect(p.id).toBe('evt_friend_makeup');
    expect(p.npc).toBe(friend);
    const c = eventCard(g, p.uid);
    expect(c.cont).toBe(true);
    expect(c.prevTitle).toBe('다툼');
  });

  it('결과 하이라이트: 그 사람과의 관계 변화가 들어간다', () => {
    const { g, friend } = withFriend();
    const r = g.dispatch('events.trigger', { id: 'evt_friend_fight', npc: friend });
    const b = intSnapshot(g);
    const rb = relSnapshot(g, friend);
    g.dispatch('events.choose', { uid: r.uid, choice: 'stand' }); // 친밀 -15, 신뢰 -10, 스트레스 +5
    const ch = eventChanges(g, b, intSnapshot(g), rb, relSnapshot(g, friend), friend);
    const rel = ch.filter((x) => x.kind === 'relation');
    expect(rel.length).toBeGreaterThan(0);
    expect(rel.every((x) => x.delta < 0)).toBe(true);
    expect(rel[0].name).toContain(g.select('npc.brief', friend).name);
  });

  it('건너뛴 기간 요약 문구: units > 1일 때만', () => {
    const g = makeGame(1);
    expect(quietLine(g, { units: 1 })).toBeNull();
    expect(quietLine(g, { units: 3 })).toBe('3주가 조용히 지나갔다');
    g.runUntil((s) => s.time.age >= 25);
    const turns = groupTurns(g.state.log).filter((t) => t.period?.units > 1);
    expect(turns.length).toBeGreaterThan(0);
  });
});

describe('기록: 앨범·함께한 일', () => {
  it('album: true 이벤트 결과는 events.album에 남고(로그와 별개), 아닌 건 안 남는다', () => {
    const { g, friend } = withFriend();
    const n0 = g.select('events.album').length; // 앞선 자동 진행에서 쌓인 것
    let r = g.dispatch('events.trigger', { id: 'evt_friend_makeup', npc: friend });
    g.dispatch('events.choose', { uid: r.uid, choice: 'not_yet' });
    r = g.dispatch('events.trigger', { id: 'evt_friend_fight', npc: friend });
    g.dispatch('events.choose', { uid: r.uid, choice: 'stand' });
    const album = g.select('events.album').slice(n0);
    expect(album.map((a) => a.id)).toEqual(['evt_friend_makeup']);
    expect(album[0]).toMatchObject({ npc: friend, choice: 'not_yet', age: g.state.time.age });
  });

  it('자동 진행 한 인생: 앨범이 쌓이고 모두 album 이벤트', () => {
    const g = makeGame(20270101);
    g.runUntil((s) => s.time.age >= 60, { maxTurns: 10000 });
    const album = g.select('events.album');
    expect(album.length).toBeGreaterThan(3);
    for (const a of album) expect(g.select('events.def', a.id).album).toBe(true);
  });

  it('등장 인물의 함께한 일에 이벤트가 남고 화면 문구가 나온다', () => {
    const { g, friend } = withFriend();
    const r = g.dispatch('events.trigger', { id: 'evt_friend_fight', npc: friend });
    g.dispatch('events.choose', { uid: r.uid, choice: 'apologize' });
    const h = g.select('relations.history', friend).at(-1);
    expect(h).toMatchObject({ kind: 'event', id: 'evt_friend_fight', choice: 'apologize' });
    const ev = personEvent(g, h, friend);
    expect(ev.title).toBe('다툼 · 먼저 사과한다');
    expect(ev.icon).toBe('💢');
  });
});

describe('정수 규칙', () => {
  it('사람 초점 비용의 에너지는 정수(데이터·스키마)', () => {
    for (const r of data['defs/npc'].roles) if (r.focus) expect(Number.isInteger(r.focus.cost.energy)).toBe(true);
    const bad = structuredClone(data['defs/npc']);
    bad.roles[0].focus.cost.energy = 0.5;
    expect(createGame({ data: { ...data, 'defs/npc': bad } }).dataErrors.join('\n')).toMatch(/energy/);
  });
});
