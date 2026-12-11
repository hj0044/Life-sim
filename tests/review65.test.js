// 세션 7-1 [A]: 6.5 검수 보완(docs/qa/review-6.5.md) — 엔진 기록·화면 표현(present). DOM은 review65-dom.test.js
import { describe, it, expect } from 'vitest';
import { makeGame, data } from './helpers.js';
import { withScope } from '../src/engine/core/scope.js';
import {
  personEvent, personRomance, personHelps, personDepth, personCard, peopleDigest, choiceBefore, choiceNotes, educationLines,
} from '../src/narration/present.js';

const unmet = (g, { opposite = false } = {}, skip = []) => Object.values(g.state.npc.people).find((p) => !p.met && ['classmate', 'schoolmate'].includes(p.role) && !skip.includes(p.id)
  && (!opposite || g.select('npc.brief', p.id).gender !== g.select('profile.sex'))).id;

function grown(age, { n = 1, opposite = false, seed = 5 } = {}) {
  const g = makeGame(seed);
  g.runUntil((s) => s.time.age >= Math.min(age, 6), { maxTurns: 100000 });
  const ids = [];
  for (let i = 0; i < n; i++) {
    const id = unmet(g, { opposite }, ids);
    g.dispatch('npc.meet', { id });
    ids.push(id);
  }
  if (age > 6) g.runUntil((s) => s.time.age >= age, { maxTurns: 100000 });
  // 픽스처: 자동 진행 중 생긴 연인은 정리하고 시작한다(알바 동료 등 사람 유입에 따라 시드마다 달라짐)
  for (const id of g.select('relations.ids')) if (g.select('relations.get', id)?.flags?.includes('dating')) g.dispatch('romance.breakUp', { id, reason: 'values' });
  return { g, ids };
}
const date = (g, id) => g.dispatch('relations.change', { id, intimacy: 50, trust: 40, romance: 50, romance_stage: 'lover' });
/** 이벤트를 띄우고 고른다 → 그동안 생긴 로그 */
function choose(g, id, npc, choice) {
  const r = g.dispatch('events.trigger', { id, npc });
  const logs = [];
  const off = g.on('log_added', (e) => logs.push(e));
  g.dispatch('events.choose', { uid: r.uid, choice });
  off();
  return logs;
}

describe('A-04 부탁·경조사 기록', () => {
  it('부탁 결과는 승낙·거절과 은혜 변화를 로그·함께한 일에 남기고, 인물 상세 도움 목록이 그 사건으로 이어진다', () => {
    const { g, ids } = grown(25);
    const [id] = ids;
    g.dispatch('relations.change', { id, intimacy: 60, trust: 50 });
    const before = choiceBefore(g, id);
    const logs = choose(g, 'evt_rel_ask_favor', id, 'ask');
    const fav = logs.find((e) => e.type === 'relation_favor');
    expect(fav).toBeTruthy();
    if (fav.granted) expect(fav.favor).toBeLessThan(0);
    else expect(fav.favor).toBe(0);
    const h = g.select('relations.history', id).find((x) => x.kind === 'favor');
    expect(h).toMatchObject({ dir: 'received', granted: fav.granted, event: 'evt_rel_ask_favor' });
    expect(h.date).toEqual(g.state.time.date);
    const helps = personHelps(g, id);
    expect(helps.rows[0].event).toMatchObject({ kind: 'event', id: 'evt_rel_ask_favor', choice: 'ask' });
    expect(helps.rows[0].text).toContain(fav.granted ? '받은 도움' : '거절');
    expect(helps.balance).toMatch(fav.granted ? /내가 갚을 차례/ : /비슷하다/);
    // 선택 결과 한 줄: 들어줬는지·은혜 방향
    const notes = choiceNotes(g, id, before, logs);
    expect(notes.join(' ')).toMatch(fav.granted ? /들어줬다.*내가 갚을 차례/ : /거절했다/);
  });

  it('도와준 일(은혜 +)은 준 도움, 경조사는 참석 여부가 날짜순으로 남는다', () => {
    const { g, ids } = grown(25);
    const [id] = ids;
    const n0 = personHelps(g, id).rows.length; // 자동 진행 중에 이미 생긴 것
    withScope(g.ctx, id, () => g.ctx.applyEffect({ ritual: { kind: 'wedding', attend: true } }));
    const t0 = g.state.turn;
    g.runUntil((s) => s.turn > t0, { maxTurns: 3 });
    g.dispatch('relations.change', { id, favor: 8, cause: 'favor', ref: 'help' });
    withScope(g.ctx, id, () => g.ctx.applyEffect({ ritual: { kind: 'funeral', attend: false } }));
    const { rows: all, balance } = personHelps(g, id);
    const rows = all.slice(n0);
    expect(rows.map((r) => r.text)).toEqual([
      expect.stringMatching(/결혼식에 갔다/),
      expect.stringMatching(/^부탁: 도와줬다 · 준 도움/),
      expect.stringMatching(/장례식에 못 갔다/),
    ]);
    expect(balance).toMatch(/갚을 차례/);
    // 함께한 일 타임라인에는 중복으로 안 나온다(도움 카드에서)
    expect(g.select('relations.history', id).filter((e) => ['favor', 'ritual'].includes(e.kind)).map((e) => personEvent(g, e, id))).toEqual([null, null, null]);
  });
});

describe('A-02 양다리·바람: 선택 결과와 인물 상세', () => {
  it('흔들림에서 선을 넘으면 결과에 새 단계와 기존 연인, 인물 상세에 바람 상태(발각 전→후)와 상처 영향이 보인다', () => {
    const { g, ids } = grown(24, { n: 2, opposite: true });
    const [partner, other] = ids;
    date(g, partner);
    g.dispatch('relations.change', { id: other, intimacy: 40, romance: 20, attraction: 0.6 });
    const before = choiceBefore(g, other);
    const logs = choose(g, 'evt_rel_temptation', other, 'cross');
    const notes = choiceNotes(g, other, before, logs).join(' / ');
    expect(notes).toContain('연인');
    expect(notes).toContain(`${g.select('npc.brief', partner).name}`);
    expect(notes).toContain('양다리');
    // 상세: 숨긴 바람
    const pName = g.select('npc.brief', partner).name;
    expect(personRomance(g, partner).map((x) => x.v).join(' ')).toMatch(/몰래 만나는 중 · .*아직 모른다/);
    expect(personRomance(g, other).map((x) => x.v).join(' ')).toContain(pName);
    expect(personCard(g, other).marks.map((m) => m.label)).toContain('양다리 중(몰래)');
    // 함께한 일에 시작 기록
    expect(g.select('relations.history', partner).some((e) => e.kind === 'cheating' && e.id === 'started')).toBe(true);
    // 발각 뒤
    const c = g.select('romance.cheating').find((x) => x.by === 'hero' && !x.ended);
    g.dispatch('romance.discover', { id: c.id });
    const rows = personRomance(g, partner).map((x) => x.v).join(' ');
    expect(rows).toMatch(/살에 .*들켰다/);
    const disc = g.select('relations.history', partner).findLast((e) => e.kind === 'cheating');
    expect(personEvent(g, disc, partner)).toMatchObject({ key: 'cheating.hero' });
    const wdisc = g.select('relations.history', other).findLast((e) => e.kind === 'cheating');
    expect(personEvent(g, wdisc, other)).toMatchObject({ key: 'cheating.with' });
  });

  it('이별 사유와 상처의 다음 연애 영향(신뢰 상한)이 상세에 나온다', () => {
    const { g, ids } = grown(24, { n: 2, opposite: true });
    const [a, b] = ids;
    date(g, a);
    withScope(g.ctx, a, () => g.ctx.applyEffect({ break_up: 'distance' }));
    expect(personRomance(g, a).map((x) => x.v).join(' ')).toMatch(/이별 · 사유 거리/);
    date(g, b);
    const cap = g.select('romance.trustCap');
    expect(cap).toBeLessThan(100);
    expect(personRomance(g, b).map((x) => x.v).join(' ')).toContain(`최대 ${cap}`);
  });
});

describe('A-03 한쪽 마음 표시', () => {
  it('내가/상대가 마음을 두는 중을 같은 형식(마크·상세)으로, 한쪽 마음이면 썸 라벨을 쓰지 않는다', () => {
    const { g, ids } = grown(20, { n: 2, opposite: true });
    const [me, them] = ids;
    const r = g.select('relations.get', me);
    g.dispatch('relations.change', { id: me, intimacy: 30, romance: 40, their_romance: -r.their.romance, attraction: 0.6 });
    expect(g.select('relations.oneSided', me)).toBe('me');
    expect(personDepth(g, me).heart).toBe('내가 마음을 두는 중');
    expect(personCard(g, me).marks.map((m) => m.label)).toContain('내가 마음을 두는 중');
    if (g.select('relations.get', me).romance_stage === 'some') expect(g.select('relations.label', me)).not.toMatch(/^썸/);
    const r2 = g.select('relations.get', them);
    g.dispatch('relations.change', { id: them, intimacy: 40, romance: -r2.romance, their_romance: 50 - (r2.their?.romance ?? 0) });
    expect(g.select('relations.oneSided', them)).toBe('them');
    expect(personDepth(g, them).heart).toBe('상대가 마음을 두는 중');
    expect(personCard(g, them).marks.map((m) => m.label)).toContain('상대가 마음을 두는 중');
  });
});

describe('A-01 여러 턴 요약의 사람 소식', () => {
  it('기간 로그 전체에서 첫 만남·재회·소개·발각을 모으고(한 사람·종류 한 번), 중요한 것부터', () => {
    const { g, ids } = grown(24, { n: 3, opposite: true });
    const [a, b, c] = ids;
    const entries = [];
    const off = g.on('log_added', (e) => entries.push(e));
    g.dispatch('relations.reunite', { id: a, trigger: 'chance' });
    g.dispatch('relations.reunite', { id: a, trigger: 'chance' });
    date(g, b);
    date(g, c);
    const cheat = g.select('romance.cheating').find((x) => x.by === 'hero' && !x.ended);
    g.dispatch('romance.discover', { id: cheat.id });
    off();
    const d = peopleDigest(g, entries);
    expect(d.rows[0].kind).toBe('cheating.hero');
    expect(d.rows.filter((r) => r.kind === 'reunion' && r.npc === a)).toHaveLength(1);
    expect(d.rows.find((r) => r.kind === 'reunion').text).toContain('우연히');
  });

  it('선택 결과 속 재회는 함께 다시 만난 사람도 한 줄로', () => {
    const { g, ids } = grown(24, { n: 2 });
    const [a, b] = ids;
    const before = choiceBefore(g, a);
    const logs = [{ type: 'relation_reunion', npc: b, trigger: 'ritual' }, { type: 'relation_reunion', npc: a, trigger: 'ritual' }];
    const notes = choiceNotes(g, a, before, logs);
    expect(notes).toHaveLength(1);
    expect(notes[0].startsWith(g.select('npc.brief', b).name)).toBe(true);
    expect(notes[0]).toMatch(/도 다시 만났다$/);
  });
});

describe('A-07·B-05 모임 이름과 재회 표시', () => {
  it('같은 이름의 모임은 언제 생겼는지로 구별하고, 재회 기간의 사람은 표시가 붙는다', () => {
    const { g, ids } = grown(20, { n: 1 });
    const C = g.state.circles.list;
    C['chat:x1'] = { id: 'chat:x1', kind: 'chat', key: 'x1', name: '단톡방', members: [], since: 1, since_age: 15, active: true, closed_at: null, reputation: 0, parent: null };
    C['chat:x2'] = { id: 'chat:x2', kind: 'chat', key: 'x2', name: '단톡방', members: [], since: 2, since_age: 19, active: true, closed_at: null, reputation: 0, parent: null };
    const labels = g.select('circles.list').filter((c) => c.name === '단톡방').map((c) => c.label).sort();
    expect(labels).toEqual(['단톡방 · 15살부터', '단톡방 · 19살부터']);
    g.dispatch('relations.reunite', { id: ids[0], trigger: 'sns' });
    expect(personCard(g, ids[0]).marks.map((m) => m.label)).toContain('다시 만난 사람');
  });
});

describe('B-06 학업 백분위 정수', () => {
  it('플레이 화면의 성적·수능 백분위는 정수', () => {
    const g = makeGame(20317);
    g.runUntil((s) => s.time.age >= 20, { maxTurns: 100000 });
    const text = educationLines(g).map((l) => l.v).join(' ');
    expect(text).not.toMatch(/(상위|백분위) \d+\.\d/);
    expect(text).toMatch(/상위 \d+%/);
  });
});

describe('10 주인공 바람 발각 경로', () => {
  // 자연 진행에서는 둘 중 한 관계가 먼저 끝나 발각 전에 바람이 끝나기도 한다(권태기 이벤트 등) — 판 단위 비율은 밸런스 테스트(관계 리포트)
  it('주인공이 숨긴 바람은 월 점검에서 발각된다(두 관계를 붙잡아 두면 몇 년 안에)', () => {
    let found = 0;
    for (const seed of [5, 6, 7]) {
      const { g, ids } = grown(24, { n: 2, opposite: true, seed });
      const [partner, other] = ids;
      date(g, partner);
      date(g, other);
      let hit = false;
      const off = g.on('cheating_discovered', (p) => { if (p.by === 'hero') hit = true; });
      g.runUntil((s) => {
        for (const id of [partner, other]) {
          const r = g.select('relations.get', id);
          if (r && r.romance < 40 && !r.conflict) g.dispatch('relations.change', { id, romance: 10, intimacy: 5, contact: true });
        }
        return hit || g.select('romance.cheating').every((c) => c.ended != null) || s.time.age >= 30;
      }, { maxTurns: 100000 });
      off();
      if (hit) found++;
    }
    expect(found).toBeGreaterThan(0);
  });
});

it('데이터: 새 샘플 이벤트(준 도움)와 화면 문구가 있다', () => {
  const ev = data['events/relations_deep'].events.find((e) => e.id === 'evt_rel_helped_friend');
  expect(ev).toMatchObject({ notice: true, max_times: 1 });
  for (const k of ['marks', 'romance_card', 'helps', 'choice_notes', 'digest']) expect(data.scenes.people[k], k).toBeTruthy();
});
