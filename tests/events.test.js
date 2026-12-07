// 세션 5-1: 이벤트 엔진 — 스키마 검증, 쿨다운·once, 가중치, 체인(촘촘 모드), 대상 지정, 성공 판정, 자동 결정, 대기 선택
import { describe, it, expect } from 'vitest';
import { makeGame, data } from './helpers.js';
import { createGame } from '../src/engine/game.js';
import { daysBetween } from '../src/engine/core/dates.js';
import { readFileSync } from 'node:fs';

/** 이벤트 파일을 test 하나로 바꾼 데이터(발생률은 rate로) */
function withEvents(events, { perYear = 0, balance = {} } = {}) {
  const d = Object.fromEntries(Object.entries(data).filter(([k]) => !k.startsWith('events/')));
  d['events/test'] = { events };
  // 판정 하한·상한은 끈다(0~1) — 하한·상한 테스트는 따로
  d.balance = { ...data.balance, events: { ...data.balance.events, rate: [{ when: {}, per_year: perYear }], chance_min: 0, chance_max: 1, ...balance } };
  return d;
}
function game(events, opts, seed = 7) {
  const g = createGame({ data: withEvents(events, opts) });
  g.newGame({ seed });
  return g;
}
const simple = (id, extra = {}) => ({ id, title: id, text: '무슨 일', ...extra });

describe('이벤트 데이터 검증', () => {
  it('샘플 이벤트 20개 이상, 스키마 통과, 나이대·관계 체인 포함', () => {
    const g = makeGame(1);
    expect(g.dataErrors).toEqual([]);
    const all = g.select('events.all');
    expect(all.length).toBeGreaterThanOrEqual(20);
    expect(all.filter((e) => e.chain === 'romance_start').length).toBe(3);
    expect(all.filter((e) => e.chain === 'friend_fight').length).toBe(2);
  });

  it('docs/EVENTS.md의 예시 이벤트가 스키마를 통과한다', () => {
    const md = readFileSync(new URL('../docs/EVENTS.md', import.meta.url), 'utf8');
    const ex = JSON.parse(md.match(/```json\n([\s\S]*?)\n```/)[1]);
    expect(createGame({ data: withEvents([ex]) }).dataErrors).toEqual([]);
  });

  it('없는 조건·효과 키, 없는 next ID, 없는 역할, 잘못된 치환, check 짝 누락을 잡아낸다', () => {
    const bad = [
      simple('evt_bad_cond', { when: { nope: 1 } }),
      simple('evt_bad_effect', { effect: { zap: 1 } }),
      simple('evt_bad_next', { choices: [{ id: 'a', text: 'a', result: { next: 'evt_missing' } }] }),
      simple('evt_bad_role', { text: '{npc}', npc: { role: ['wizard'] } }),
      simple('evt_bad_text', { text: '{hero}는 웃었다' }),
      simple('evt_no_npc', { text: '{npc}{과/와} 놀았다' }),
      simple('evt_bad_check', { choices: [{ id: 'a', text: 'a', check: { stats: { logic: 1 }, difficulty: 50 }, success: {} }] }),
      simple('evt_bad_stat', { choices: [{ id: 'a', text: 'a', check: { stats: { magic: 1 }, difficulty: 50 }, success: {}, fail: {} }] }),
      simple('BAD_ID'),
    ];
    const errs = createGame({ data: withEvents(bad) }).dataErrors.join('\n');
    expect(errs).toMatch(/알 수 없는 조건 키 nope/);
    expect(errs).toMatch(/알 수 없는 효과 키 zap/);
    expect(errs).toMatch(/존재하지 않는 event ID 'evt_missing'/);
    expect(errs).toMatch(/존재하지 않는 npc_role ID 'wizard'/);
    expect(errs).toMatch(/알 수 없는 치환 \{hero\}/);
    expect(errs).toMatch(/evt_no_npc: 문구에 \{npc\}가 있으면 npc 규칙이 필요/);
    expect(errs).toMatch(/success와 fail 둘 다 필요/);
    expect(errs).toMatch(/없는 능력치·계열 magic/);
    expect(errs).toMatch(/id 형식/);
  });
});

describe('선발: 쿨다운·once·가중치·발생 수', () => {
  it('쿨다운 동안은 다시 나오지 않고, once는 한 번만', () => {
    const g = game([simple('evt_cd', { cooldown_days: 100 }), simple('evt_once', { once: true })]);
    g.dispatch('events.trigger', { id: 'evt_cd' });
    g.dispatch('events.trigger', { id: 'evt_once' });
    expect(g.select('events.eligible', 'evt_cd')).toBeNull();
    expect(g.select('events.eligible', 'evt_once')).toBeNull();
    g.nextTurn(); // 미취학 1년 > 100일
    expect(g.select('events.eligible', 'evt_cd')).not.toBeNull();
    expect(g.select('events.eligible', 'evt_once')).toBeNull();
  });

  it('가중치에 비례해 뽑히고 weight 0·조건 불통과·start:false는 안 나온다', () => {
    const g = game(
      [
        simple('evt_heavy', { weight: 9, cooldown_days: 0 }),
        simple('evt_light', { weight: 1, cooldown_days: 0 }),
        simple('evt_zero', { weight: 0, cooldown_days: 0 }),
        simple('evt_never', { when: { age: '>=200' }, cooldown_days: 0 }),
        simple('evt_step2', { start: false, cooldown_days: 0 }),
      ],
      { perYear: 200, balance: { max_per_turn: 1 } },
    );
    g.runUntil((s) => s.time.age >= 30);
    const n = (id) => g.select('events.seen', id)?.count ?? 0;
    expect(n('evt_zero') + n('evt_never') + n('evt_step2')).toBe(0);
    const ratio = n('evt_heavy') / (n('evt_heavy') + n('evt_light'));
    expect(ratio).toBeGreaterThan(0.8);
    expect(ratio).toBeLessThan(0.97);
  });

  it('한 턴 발생 수는 max_per_turn 이하, 기간이 길수록 많다', () => {
    const evs = Array.from({ length: 10 }, (_, i) => simple(`evt_n${i}`, { cooldown_days: 0 }));
    const g = game(evs, { perYear: 3, balance: { max_per_turn: 2 } });
    const perTurn = new Map();
    g.on('event_shown', () => perTurn.set(g.state.turn, (perTurn.get(g.state.turn) ?? 0) + 1));
    g.runUntil((s) => s.time.age >= 40);
    expect(Math.max(...perTurn.values())).toBeLessThanOrEqual(2);
    expect(perTurn.size).toBeGreaterThan(0);
  });
});

describe('체인', () => {
  const chain = [
    simple('evt_c1', { chain: 'c', choices: [{ id: 'go', text: '간다', result: { next: 'evt_c2' } }, { id: 'stop', text: '만다', result: {} }] }),
    simple('evt_c2', { chain: 'c', start: false, choices: [{ id: 'go', text: '간다', result: { next: 'evt_c3', next_delay_days: 2 } }] }),
    simple('evt_c3', { chain: 'c', start: false, effect: { flags_add: ['chain_done'] } }),
  ];

  it('next로 다음 단계 예약 → 촘촘 모드(하루 턴) → 마지막 단계에서 해제', () => {
    const g = game(chain);
    g.runUntil((s) => s.time.age >= 21);
    const r = g.dispatch('events.trigger', { id: 'evt_c1' });
    expect(r.pending).toBe(true);
    expect(g.select('events.quiet')).toBe(false);
    g.dispatch('events.choose', { uid: r.uid, choice: 'go' });
    expect(g.select('time.isDense')).toBe(true);
    const d0 = g.state.time.date;
    g.nextTurn();
    expect(daysBetween(d0, g.state.time.date)).toBe(1); // 하루 턴
    const p2 = g.select('events.pending')[0];
    expect(p2.id).toBe('evt_c2');
    g.dispatch('events.choose', { uid: p2.uid, choice: 'go' });
    g.nextTurn(); // 1일차: 아직(2일 뒤)
    expect(g.select('flags.has', 'chain_done')).toBe(false);
    g.nextTurn(); // 2일차: c3(선택지 없음) 발생 → 체인 끝
    expect(g.select('flags.has', 'chain_done')).toBe(true);
    expect(g.select('time.isDense')).toBe(false);
    expect(g.select('events.quiet')).toBe(true);
  });

  it('체인을 멈추는 선택이면 촘촘 모드가 켜지지 않는다 / 다음 단계 조건이 안 맞으면 끊기고 해제', () => {
    const g = game([...chain.slice(0, 2).map((e) => ({ ...e })), simple('evt_c3', { chain: 'c', start: false, when: { age: '>=200' } })]);
    g.runUntil((s) => s.time.age >= 21);
    let r = g.dispatch('events.trigger', { id: 'evt_c1' });
    g.dispatch('events.choose', { uid: r.uid, choice: 'stop' });
    expect(g.select('time.isDense')).toBe(false);
    r = g.dispatch('events.trigger', { id: 'evt_c1' });
    g.dispatch('events.choose', { uid: r.uid, choice: 'go' });
    g.nextTurn();
    g.dispatch('events.choose', { uid: g.select('events.pending')[0].uid, choice: 'go' });
    g.nextTurn();
    g.nextTurn();
    expect(g.state.log.some((e) => e.type === 'event_chain_broken' && e.id === 'evt_c3')).toBe(true);
    expect(g.select('time.isDense')).toBe(false);
  });
});

describe('대상 지정', () => {
  it('역할·조건(스코프)에 맞는 사람을 잡고, 효과의 relation(대상 생략)은 그 사람', () => {
    const ev = simple('evt_pal', {
      text: '{npc}{과/와} 놀았다',
      npc: { role: ['classmate'], where: { relation: { intimacy: '>=0' } } },
      choices: [{ id: 'ok', text: '좋아', result: { effect: { relation: { intimacy: 7 } } } }],
    });
    const g = game([ev]);
    g.runUntil((s) => g.select('npc.list', { role: 'classmate', met: true }).length > 0, { maxTurns: 5000 });
    const before = Object.fromEntries(g.select('relations.ids').map((id) => [id, g.select('relations.get', id).intimacy]));
    const r = g.dispatch('events.trigger', { id: 'evt_pal', npc: g.select('npc.list', { role: 'classmate', met: true })[0] });
    const entry = g.select('events.pending').find((p) => p.uid === r.uid);
    expect(g.select('npc.role', entry.npc).id).toBe('classmate');
    g.dispatch('events.choose', { uid: r.uid, choice: 'ok' });
    for (const id of g.select('relations.ids')) {
      const d = g.select('relations.get', id).intimacy - before[id];
      if (id === entry.npc) expect(d).toBeCloseTo(7, 5);
      else expect(d).toBe(0);
    }
  });

  it('후보가 없으면 이벤트가 안 나오고(required 기본), 풀 선발 때 후보 중 하나를 고른다', () => {
    const ev = simple('evt_pal2', { text: '{npc}', npc: { role: ['classmate'] }, cooldown_days: 0 });
    const g = game([ev], { perYear: 50 });
    expect(g.select('events.eligible', 'evt_pal2')).toBeNull(); // 0살: 반 친구 없음
    const picked = new Set();
    g.on('event_shown', (p) => picked.add(p.npc));
    g.runUntil((s) => s.time.age >= 14, { maxTurns: 5000 });
    expect(picked.size).toBeGreaterThan(0);
    for (const id of picked) expect(g.select('npc.role', id).id).toBe('classmate');
  });

  it('from: focus = 이번 턴 사람 초점을 받은 사람만', () => {
    const ev = simple('evt_focus', { text: '{npc}', npc: { from: 'focus' }, cooldown_days: 0 });
    const g = game([ev]);
    expect(g.select('events.eligible', 'evt_focus')).toBeNull();
    g.runUntil((s) => s.time.age >= 10);
    const focused = g.select('relations.ids').filter((id) => g.select('relations.get', id).last_focus === g.state.turn);
    expect(g.select('events.eligible', 'evt_focus')?.npcs ?? []).toEqual(focused);
    for (let i = 0; i < g.select('focus.plan').slots.length; i++) if (!g.select('focus.isLocked', i)) g.dispatch('focus.setSlot', { index: i, slot: null });
    const free = g.select('focus.plan').slots.findIndex((s, i) => !g.select('focus.isLocked', i));
    g.dispatch('focus.setSlot', { index: free, slot: { kind: 'person', target: 'fam_mother' } });
    g.nextTurn();
    // 다음 턴 시작 전(같은 턴)의 판정은 turn_ended에서 이미 끝났다 → last_focus로 확인
    expect(g.select('relations.get', 'fam_mother').last_focus).toBe(g.state.turn);
    expect(g.select('events.eligible', 'evt_focus').npcs).toContain('fam_mother');
  });
});

describe('선택지: 성공 판정·자동 결정·대기', () => {
  const checkEv = simple('evt_chk', {
    choices: [
      {
        id: 'try', text: '도전', auto: { extraversion: 1 },
        check: { stats: { logic: 1 }, difficulty: 50, luck: 10 },
        success: { effect: { flags_add: ['won'] } }, fail: { effect: { flags_add: ['lost'] } },
      },
      { id: 'pass', text: '포기', auto: { extraversion: -1 }, result: { effect: { flags_add: ['passed'] } } },
    ],
  });

  it('확률 = (점수 + luck − 난이도) / 2luck, 능력치를 올리면 오른다', () => {
    const g = game([checkEv]);
    g.runUntil((s) => s.time.age >= 10);
    const r = g.dispatch('events.trigger', { id: 'evt_chk' });
    const logic = g.state.stats.logic.value;
    const c0 = g.select('events.choices', r.uid).find((c) => c.id === 'try').chance;
    expect(c0).toBeCloseTo(Math.max(0, Math.min(1, (logic + 10 - 50) / 20)), 6);
    expect(g.select('events.choices', r.uid).find((c) => c.id === 'pass').chance).toBeNull();
    g.state.stats.logic.value = 55;
    expect(g.select('events.choices', r.uid).find((c) => c.id === 'try').chance).toBeCloseTo(0.75, 6);
  });

  it('성공/실패 효과가 나뉜다(확률 1·0이면 결정적)', () => {
    const g = game([checkEv]);
    g.runUntil((s) => s.time.age >= 10);
    g.state.stats.logic.value = 0;
    let r = g.dispatch('events.trigger', { id: 'evt_chk' });
    expect(g.dispatch('events.choose', { uid: r.uid, choice: 'try' }).result).toBe('fail');
    expect(g.select('flags.has', 'lost')).toBe(true);
    g.state.stats.logic.value = 70;
    r = g.dispatch('events.trigger', { id: 'evt_chk' });
    expect(g.dispatch('events.choose', { uid: r.uid, choice: 'try' }).result).toBe('success');
    expect(g.select('flags.has', 'won')).toBe(true);
  });

  it('자동 결정은 성향을 따른다(외향 100 → 도전, 0 → 포기가 많음)', () => {
    const count = (extra) => {
      const g = game([checkEv]);
      g.runUntil((s) => s.time.age >= 10);
      g.state.personality.big5.extraversion = extra;
      const picks = { try: 0, pass: 0 };
      for (let i = 0; i < 200; i++) {
        const r = g.dispatch('events.trigger', { id: 'evt_chk' });
        const out = g.dispatch('events.auto', { uid: r.uid });
        picks[out.result ? 'try' : 'pass']++;
      }
      return picks;
    };
    const hi = count(100);
    const lo = count(0);
    expect(hi.try).toBeGreaterThan(hi.pass);
    expect(lo.pass).toBeGreaterThan(lo.try);
  });

  it('플레이어 턴엔 대기 → 고르기 전엔 다음 턴이 막히고, 자동 결정 턴에서만 성향대로 정해진다(auto 로그)', () => {
    const g = game([simple('evt_wait', { cooldown_days: 0, choices: [{ id: 'a', text: 'a', result: { effect: { flags_add: ['answered'] } } }] })], { perYear: 500 });
    g.runUntil((s) => s.time.age >= 10);
    g.nextTurn(); // 플레이어 턴(auto 아님)
    const p = g.select('events.pending');
    expect(p.length).toBeGreaterThan(0);
    const uid = p[0].uid;
    const resolved = () => g.state.log.filter((e) => e.type === 'event' && e.uid === uid);
    expect(resolved()).toHaveLength(0); // 앞선 자동 진행에서 붙은 플래그와 구분하려고 로그로 확인
    const turn = g.state.turn;
    expect(g.blocked()).toMatchObject({ system: 'events', reason: 'events_pending' });
    expect(() => g.nextTurn()).toThrow(/blocked/);
    expect(g.state.turn).toBe(turn); // 진행하지 않았다
    expect(resolved()).toHaveLength(0);
    g.nextTurn({ auto: true });
    expect(resolved()).toHaveLength(1);
    expect(resolved()[0]).toMatchObject({ auto: true, choice: 'a' });
  });

  it('고를 수 없는 선택지(if 불통과)는 거부되고 자동 결정에서도 빠진다', () => {
    const g = game([simple('evt_if', { choices: [{ id: 'rich', text: '부자만', if: { age: '>=200' }, result: {} }, { id: 'any', text: '아무나', result: {} }] })]);
    g.runUntil((s) => s.time.age >= 5);
    const r = g.dispatch('events.trigger', { id: 'evt_if' });
    expect(g.select('events.choices', r.uid).find((c) => c.id === 'rich').available).toBe(false);
    expect(g.dispatch('events.choose', { uid: r.uid, choice: 'rich' })).toMatchObject({ ok: false });
    g.dispatch('events.auto', { uid: r.uid });
    expect(g.state.log.at(-1)).toMatchObject({ type: 'event', choice: 'any' });
  });
});
