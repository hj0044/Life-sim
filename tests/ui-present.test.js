// 화면 표현 계층(src/narration/present.js)과 UI 데이터(scenes·assets) 검증. DOM 없이 Node에서 돈다.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { makeGame, data } from './helpers.js';
import {
  validateUiData, intSnapshot, intDiff, highlights, bigChanges, chapterOf, themeOf, moodOf, avatarId,
  countdown, humanSpan, groupTurns, periodTitle, focusLine, josa, fillLine, lifeProgress, periodLine,
  personEvent, personCard, personName, personAvatarId,
} from '../src/narration/present.js';

describe('UI 데이터 검증', () => {
  it('scenes.json·assets.json 스키마 통과', () => {
    makeGame(); // 조건식 키 등록
    expect(validateUiData(data)).toEqual([]);
  });

  it('잘못된 UI 데이터는 오류로 잡는다', () => {
    makeGame();
    const bad = { ...data, scenes: { ...data.scenes, chapters: [{ id: 'x', no: 1, title: 't', when: { nope: 1 } }] } };
    expect(validateUiData(bad).join('\n')).toMatch(/알 수 없는 조건 키 nope/);
  });

  it('assets.json의 모든 ID가 docs/ASSETS.md에 있다', () => {
    const doc = readFileSync(new URL('../docs/ASSETS.md', import.meta.url), 'utf8');
    const missing = data.assets.assets.map((a) => a.id).filter((id) => !doc.includes(`\`${id}\``));
    expect(missing).toEqual([]);
  });

  it('화면이 쓰는 에셋 ID가 assets.json에 있다(활동·아바타·장·탭·일정·기분)', () => {
    const ids = new Set(data.assets.assets.map((a) => a.id));
    const want = [
      ...data['defs/focus'].activities.map((a) => `activity.${a.id}`),
      ...data.scenes.avatars.flatMap((a) => ['m', 'f'].map((s) => `avatar.${a.stage}_${s}`)),
      ...data.scenes.chapters.map((c) => `chapter.${c.id}`),
      ...data.scenes.moods.map((m) => `mood.${m.id}`),
      ...['progress', 'me', 'people', 'album', 'menu'].map((t) => `tab.${t}`),
      ...data.calendar.events.filter((e) => e.log).map((e) => `calendar.${e.id}`),
    ];
    expect(want.filter((id) => !ids.has(id))).toEqual([]);
  });
});

describe('정수 표시와 하이라이트', () => {
  it('스냅샷은 정수만, 변화는 표시 정수가 바뀐 것만', () => {
    const g = makeGame();
    const a = intSnapshot(g);
    for (const v of [...Object.values(a.stats), ...Object.values(a.status), a.height]) expect(Number.isInteger(v)).toBe(true);
    g.nextTurn();
    const b = intSnapshot(g);
    const diffs = intDiff(data, a, b);
    for (const d of diffs) {
      expect(Number.isInteger(d.delta)).toBe(true);
      expect(d.delta).not.toBe(0);
      expect(d.to - d.from).toBe(d.delta);
    }
  });

  it('하이라이트는 최대 result.max개, 큰 변화 우선', () => {
    const diffs = [
      { kind: 'stat', id: 'a', delta: 1 },
      { kind: 'status', id: 'b', delta: -5 },
      { kind: 'stat', id: 'c', delta: 4 },
      { kind: 'height', id: 'h', delta: 3 },
      { kind: 'stat', id: 'd', delta: 2 },
    ];
    const cfg = data.scenes.result;
    const top = highlights(diffs, cfg);
    expect(top.length).toBe(Math.min(cfg.max, diffs.length));
    expect(top[0].id).toBe('c');
    expect(bigChanges(diffs, { ...cfg, toast_stat: 3, toast_status: 5 }).map((d) => d.id)).toEqual(['b', 'c']);
  });
});

describe('장·테마·기분·카운트다운', () => {
  it('나이에 따라 장과 테마가 바뀐다', () => {
    const g = makeGame();
    expect(chapterOf(g).id).toBe('ch_baby');
    expect(themeOf(g).id).toBe('baby');
    g.runUntil((s) => s.time.age >= 8, { maxTurns: 2000 });
    expect(chapterOf(g).id).toBe('ch_elementary');
    expect(themeOf(g).id).toBe('student');
    g.runUntil((s) => s.time.age >= 25, { maxTurns: 5000 });
    expect(themeOf(g).id).toBe('youth');
    expect(moodOf(g)).toBeTruthy();
    expect(avatarId(g)).toMatch(/^avatar\.adult_[mf]$/);
    expect(lifeProgress(g)).toBeGreaterThan(0.3);
  });

  it('카운트다운은 다음 목표까지 남은 기간', () => {
    const g = makeGame();
    const cd = countdown(g);
    expect(cd.label).toBe('초등학교 입학');
    expect(cd.days).toBeGreaterThan(365 * 6);
    expect(humanSpan(170)).toBe('2계절');
    expect(humanSpan(800)).toBe('2년');
    expect(humanSpan(20)).toBe('3주');
  });
});

describe('턴 요약 문구', () => {
  it('조사(을/를)와 부모님 문구', () => {
    expect(josa('공부', '을/를')).toBe('를');
    expect(josa('운동', '을/를')).toBe('을');
    expect(fillLine('부모님이 {acts}{을/를} 시켰어요', { acts: '놀기·휴식' })).toBe('부모님이 놀기·휴식을 시켰어요');
  });

  it('로그를 턴별로 묶고 기간 이름·한 줄 서술을 만든다(엔진 RNG 미사용)', () => {
    const g = makeGame();
    g.nextTurn();
    const turns = groupTurns(g.state.log).filter((t) => t.period);
    expect(turns.length).toBe(1);
    const t = turns[0];
    expect(periodTitle(t.period, data)).toMatch(/살의 한 해/);
    expect(focusLine(g, t.focus)).toMatch(/^부모님이 /);
    const before = JSON.stringify(g.state);
    expect(periodLine(g, t.turn)).toBeTruthy();
    expect(JSON.stringify(g.state)).toBe(before); // 표현 계층은 상태를 바꾸지 않는다
  });
});

describe('사람 화면(세션 4-2)', () => {
  it('조사: 받침·ㄹ받침(으로/로)', () => {
    expect(fillLine('{a}{과/와} 만났다', { a: '김도현' })).toBe('김도현과 만났다');
    expect(fillLine('{a}{과/와} 만났다', { a: '어머니' })).toBe('어머니와 만났다');
    expect(fillLine('{a}{으로/로}', { a: '친구' })).toBe('친구로');
    expect(fillLine('{a}{으로/로}', { a: '절친' })).toBe('절친으로');
    expect(josa('서울', '으로/로')).toBe('로');
  });

  it('사람 로그는 턴 묶음의 people에 들어가고, 연출 문구·아바타가 만들어진다', () => {
    const g = makeGame(5);
    g.runUntil((s) => s.time.age >= 12, { maxTurns: 5000 });
    const turns = groupTurns(g.state.log);
    const people = turns.flatMap((t) => t.people);
    expect(people.some((e) => e.type === 'npc_met')).toBe(true);
    const met = people.find((e) => e.type === 'npc_met');
    const ev = personEvent(g, met);
    expect(ev.title).toContain(g.select('npc.brief', met.npc).name);
    expect(ev.full).toBe(true);
    expect(personAvatarId(g, met.npc)).toMatch(/^avatar\.(baby|child|teen|adult|middle|senior)_[mf]$/);
    // 모든 사람 로그·함께한 일은 템플릿이 있다
    for (const e of people) expect(personEvent(g, e), JSON.stringify(e)).not.toBeNull();
    for (const id of g.select('relations.ids')) for (const e of g.select('relations.history', id)) expect(personEvent(g, e, id), JSON.stringify(e)).not.toBeNull();
  });

  it('인물 카드: 가족은 역할 이름·소개는 scenes.people.family, 풀 인물은 npcs.json hook', () => {
    const g = makeGame(5);
    const mom = personCard(g, 'fam_mother');
    expect(mom.name).toBe('어머니');
    expect(mom.hook).toBe(data.scenes.people.family.mother.hook);
    expect(mom.axes.map((a) => a.id)).toEqual(['intimacy', 'trust', 'romance']);
    g.runUntil((s) => s.time.age >= 10, { maxTurns: 5000 });
    const d = data.npcs.npcs.find((n) => g.select('npc.brief', n.id)?.tier != null);
    g.dispatch('npc.meet', { id: d.id });
    const npc = d.id;
    expect(personCard(g, npc).hook).toBe(d.hook);
    expect(personCard(g, npc).gender).toBe(d.gender);
    expect(personCard(g, npc).genderLabel).toBe(data['defs/body'].sex[d.gender]);
    expect(personCard(g, 'fam_mother').genderLabel).toBe(data['defs/body'].sex.F);
    expect(personName(g, npc)).toBe(d.name);
  });

  it('초점 한 줄: 사람 칸은 "○○와 시간을 보냈다"', () => {
    const g = makeGame(5);
    expect(focusLine(g, { id: 'player', slots: ['study', 'person:fam_mother'] })).toBe('공부를 하며 보냈다 · 어머니와 시간을 보냈다');
    expect(focusLine(g, { id: 'parent', slots: ['person:fam_father'] })).toBe('아버지와 시간을 보냈다');
  });
});

describe('사건 상세(P1-07)', () => {
  it('고른 결과의 효과식에서 주요 변화를 읽는다: 상태값(state)·능력치, 1 미만은 조금, 스트레스 증가는 나쁜 변화', async () => {
    const { eventDetail } = await import('../src/narration/present.js');
    const g = makeGame(5);
    const d = eventDetail(g, { id: 'evt_kid_crayon', choice: 'draw_wall', result: null, npc: null, chance: null });
    expect(d.choice).toBe('벽에 그린다');
    const by = Object.fromEntries(d.changes.map((c) => [c.name, c]));
    expect(by['스트레스']).toMatchObject({ delta: 3, good: false, small: false });
    expect(Object.values(by).some((c) => c.small)).toBe(true);
    expect(eventDetail(g, { id: 'no_such_event' })).toBeNull();
  });
});
