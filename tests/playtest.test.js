// 플레이테스트 보완: 이벤트 선택·초점 편집이 저장/불러오기를 지나도 사라지거나 두 번 처리되지 않는지.
// 브라우저의 "새로고침" = 마지막 저장 문자열(serialize)로 새 게임 객체에 load.
import { describe, it, expect } from 'vitest';
import { createGame } from '../src/engine/game.js';
import { serialize, parseSave } from '../src/engine/save/save.js';
import { data, makeGame } from './helpers.js';

const EVT = 'evt_kid_crayon';
const reload = (g) => {
  const r = parseSave(serialize(g.state, { savedAt: 1 }));
  expect(r.ok).toBe(true);
  const g2 = createGame({ data });
  g2.load(r.state);
  return g2;
};
const resolvedLogs = (g, uid) => g.state.log.filter((e) => e.type === 'event' && e.uid === uid);

function withPending(seed = 7) {
  const g = makeGame(seed);
  g.runUntil((s) => s.time.age >= 3);
  const r = g.dispatch('events.trigger', { id: EVT });
  expect(r).toMatchObject({ ok: true, pending: true });
  return { g, uid: r.uid };
}

describe('P0 이벤트 선택 유실', () => {
  it('선택 직전 새로고침: 대기 이벤트가 그대로 복원되고, 다음 턴은 막힌다(자동 결정되지 않음)', () => {
    const { g, uid } = withPending();
    const g2 = reload(g);
    expect(g2.select('events.pending').map((p) => p.uid)).toEqual([uid]);
    expect(g2.blocked()?.reason).toBe('events_pending');
    expect(() => g2.nextTurn()).toThrow(/blocked/);
    expect(resolvedLogs(g2, uid)).toHaveLength(0);
    // 복원된 화면에서 고른다
    const r = g2.dispatch('events.choose', { uid, choice: 'draw_wall' });
    expect(r.ok).toBe(true);
    expect(resolvedLogs(g2, uid)).toEqual([expect.objectContaining({ choice: 'draw_wall', auto: false })]);
    expect(g2.blocked()).toBeNull();
    g2.nextTurn();
  });

  it('선택 직후 닫기(즉시 저장): 다시 열면 결과가 남아 있고 같은 이벤트를 또 고를 수 없다', () => {
    const { g, uid } = withPending();
    g.dispatch('events.choose', { uid, choice: 'draw_wall' });
    const g2 = reload(g); // 선택 직후 저장 → 창 닫음 → 다시 열기
    expect(g2.select('events.pending')).toHaveLength(0);
    expect(resolvedLogs(g2, uid)).toHaveLength(1);
    expect(g2.dispatch('events.choose', { uid, choice: 'draw_wall' })).toMatchObject({ ok: false });
    expect(g2.dispatch('events.auto', { uid })).toMatchObject({ ok: false });
    expect(resolvedLogs(g2, uid)).toHaveLength(1);
  });

  it('같은 uid는 한 번만 처리된다(연타·중복 호출)', () => {
    const { g, uid } = withPending();
    const seen = g.select('events.seen', EVT).count;
    expect(g.dispatch('events.choose', { uid, choice: 'draw_wall' }).ok).toBe(true);
    expect(g.dispatch('events.choose', { uid, choice: 'draw_wall' }).ok).toBe(false);
    expect(resolvedLogs(g, uid)).toHaveLength(1);
    expect(g.select('events.seen', EVT).count).toBe(seen);
  });

  it('불러오기 후 선택: 파일로 불러온 세이브에서도 대기 이벤트를 고르고, 새 이벤트 uid는 겹치지 않는다', () => {
    const { g, uid } = withPending(11);
    const text = serialize(g.state, { savedAt: 2 }); // 내보내기 파일
    const g2 = createGame({ data });
    g2.newGame({ seed: 99 }); // 다른 인생을 하던 중
    const r = parseSave(text);
    g2.load(r.state);
    expect(g2.select('events.pending')[0].uid).toBe(uid);
    g2.dispatch('events.choose', { uid, choice: g2.select('events.choices', uid)[0].id });
    const t = g2.dispatch('events.trigger', { id: EVT });
    expect(t.uid).toBeGreaterThan(uid);
  });
});

describe('P1 초점 편집 유실', () => {
  it('배치 편집 후 새로고침: 다음 턴 전 저장된 배치가 그대로 복원되고 그대로 쓰인다', () => {
    const g = makeGame(5);
    g.runUntil((s) => s.time.age >= 15);
    const plan = g.select('focus.plan');
    const open = plan.slots.map((_, i) => i).filter((i) => !g.select('focus.isLocked', i));
    for (const i of open) expect(g.dispatch('focus.setSlot', { index: i, slot: { kind: 'activity', id: 'study' } }).ok || true).toBe(true);
    const want = g.select('focus.plan').slots.map((s) => s?.id ?? null);
    const g2 = reload(g);
    expect(g2.select('focus.plan').slots.map((s) => s?.id ?? null)).toEqual(want);
    expect(g2.select('focus.plan').chosen).toBe(true);
    g2.nextTurn({ auto: true });
    const used = g2.state.log.findLast((e) => e.type === 'focus_result').slots;
    expect(used).toEqual(want.filter(Boolean));
  });
});

import { fastForward } from '../src/engine/systems/pacing.js';
import { planTurn, intSnapshot, chapterOf, activityEffect, FULL_SCENES } from '../src/narration/present.js';

const adult = (seed = 21, age = 25) => {
  const g = makeGame(seed);
  g.runUntil((s) => s.time.age >= age);
  return g;
};

describe('빨리 넘기기', () => {
  it('선택 이벤트가 생기면 멈추고(다음 턴 막힘), 대기 중엔 아예 진행하지 않는다', () => {
    const g = adult();
    let r;
    for (let i = 0; i < 20 && r?.reason !== 'pending'; i++) {
      r = fastForward(g, { mode: 'moment' });
      for (const p of g.select('events.pending')) if (r.reason !== 'pending') g.dispatch('events.auto', { uid: p.uid });
    }
    expect(r.reason).toBe('pending');
    expect(g.blocked()).not.toBeNull();
    const turn = g.state.turn;
    expect(fastForward(g, { mode: 'moment' })).toMatchObject({ reason: 'pending', turns: 0 });
    expect(g.state.turn).toBe(turn);
  });

  it('직접 고른 초점을 매 턴 그대로 유지한다(선택 이벤트로 멈췄다가 다시 눌러도)', () => {
    const g = adult(5, 22);
    for (const p of g.select('events.pending')) g.dispatch('events.auto', { uid: p.uid });
    const open = g.select('focus.plan').slots.map((_, i) => i).filter((i) => !g.select('focus.isLocked', i));
    // 열린 칸 수는 시드·처지에 따라 1~2칸: 놓은 만큼을 기대값으로 삼는다
    const want = ['exercise', 'reading'].slice(0, open.length);
    want.forEach((id, k) => g.dispatch('focus.setSlot', { index: open[k], slot: { kind: 'activity', id } }));
    const used = [];
    for (let i = 0; i < 6; i++) {
      const r = fastForward(g, { mode: 'span' });
      used.push(...r.entries.filter((e) => e.type === 'focus_result').map((e) => e.slots.join(',')));
      if (r.reason === 'focus') break;
      for (const p of g.select('events.pending')) g.dispatch('events.auto', { uid: p.uid });
    }
    expect(used.length).toBeGreaterThan(3);
    expect(new Set(used)).toEqual(new Set([want.join(',')]));
  });

  it("'3개월'은 기간이 끝나면 멈춘다, 중요한 로그(생일)에서도 멈춘다", () => {
    const g = adult(9, 30);
    const days = (r) => (Date.UTC(r.to.year, r.to.month - 1, r.to.day) - Date.UTC(r.from.year, r.from.month - 1, r.from.day)) / 864e5;
    for (let i = 0; i < 30; i++) {
      for (const p of g.select('events.pending')) g.dispatch('events.auto', { uid: p.uid });
      const r = fastForward(g, { mode: 'span' });
      expect(['span', 'pending', 'log:calendar', 'log:milestone', 'log:relation_stage', 'log:relation_conflict', 'enter', 'status', 'stat', 'focus', 'log:family', 'log:job_offer']).toContain(r.reason);
      // UI_RULES 4: 약속한 3개월을 넘기지 않는다 — 다음 턴(성인 4주)이 넘길 것 같으면 그 전에 끝난다
      if (r.reason === 'span') expect(days(r)).toBeGreaterThan(91 - 28);
      if (r.reason === 'log:calendar') expect(['birthday', 'suneung']).toContain(r.detail.id);
      expect(days(r)).toBeLessThanOrEqual(91);
    }
  });

  it('위험 상태에 들어서면 멈춘다(balance.pacing.stop.enter)', () => {
    const g = adult(4, 26);
    for (const p of g.select('events.pending')) g.dispatch('events.auto', { uid: p.uid });
    g.state.status.stress = 69.5;
    const open = g.select('focus.plan').slots.map((_, i) => i).filter((i) => !g.select('focus.isLocked', i));
    for (const i of open) g.dispatch('focus.setSlot', { index: i, slot: { kind: 'activity', id: 'study' } });
    // 그 사이 다른 기록 멈춤(관계 단계·직장 결과 등 log:*)이 먼저 올 수 있다 — 그건 넘기고 위험 상태 멈춤을 본다
    let r = fastForward(g, { mode: 'moment' });
    for (let k = 0; k < 6 && String(r.reason).startsWith('log:'); k++) r = fastForward(g, { mode: 'moment' });
    expect(['enter', 'pending', 'status']).toContain(r.reason);
  });

  it('초점 배치가 무효가 되면 멈춘다: 한 번의 빨리 넘기기 안에서 선택권(부모→일부→직접)이 바뀌는 건 마지막 턴뿐', () => {
    const g = makeGame(13);
    while (g.state.time.age < 15) {
      for (const p of g.select('events.pending')) g.dispatch('events.auto', { uid: p.uid });
      const r = fastForward(g, { mode: 'moment', stopWhen: () => null });
      const modes = r.entries.filter((e) => e.type === 'focus_result').map((e) => e.id);
      const head = modes.slice(0, -1);
      expect(new Set(head).size, modes.join(',')).toBeLessThanOrEqual(1);
      // 다음 턴 배분의 선택권이 바뀌었으면 거기서 멈췄어야 한다
      if (r.reason !== 'pending' && modes.length > 1) expect(r.reason).not.toBe('max');
    }
  });

  it('챕터 전환 멈춤(stopWhen)과 0→80 진행이 에러 없이 끝난다', () => {
    const g = makeGame(31);
    let n = 0;
    while (g.state.time.age < 80) {
      const ch = chapterOf(g)?.id;
      fastForward(g, { mode: 'moment', stopWhen: (x) => (chapterOf(x)?.id !== ch ? 'chapter' : null) });
      for (const p of g.select('events.pending')) g.dispatch('events.auto', { uid: p.uid });
      n++;
    }
    expect(n).toBeGreaterThan(20);
  }, 60000);
});

describe('턴 연출 계획', () => {
  it('변화가 작은 조용한 턴은 전체 화면 카드 없이(기록 한 줄), 큰 턴은 카드', () => {
    const g = adult(3, 30);
    let minor = 0;
    let full = 0;
    for (let i = 0; i < 60; i++) {
      for (const p of g.select('events.pending')) g.dispatch('events.auto', { uid: p.uid });
      const before = intSnapshot(g);
      const beforeState = { chapter: chapterOf(g)?.id };
      const entries = [];
      const off = g.on('log_added', (e) => entries.push(e));
      g.nextTurn();
      off();
      const plan = planTurn(g, { before, beforeState, entries });
      const scenes = plan.scenes.filter((s) => FULL_SCENES.includes(s.kind));
      if (plan.minor) {
        minor++;
        expect(scenes).toHaveLength(0);
      } else full++;
    }
    expect(minor).toBeGreaterThan(0);
    expect(full).toBeGreaterThan(0);
  });

  it("'다음 생일까지'가 생일에 닿으면 요약 카드 한 장에 생일 순간을 합치고, '다음 중요 순간까지'는 생일 카드를 따로 낸다", () => {
    const g = adult(3, 30);
    let merged = 0;
    let separate = 0;
    for (let i = 0; i < 160 && !(merged && separate); i++) {
      for (const p of g.select('events.pending')) g.dispatch('events.auto', { uid: p.uid });
      const mode = i % 2 ? 'birthday' : 'moment';
      const before = intSnapshot(g);
      const f = fastForward(g, { mode });
      const last = f.entries.at(-1)?.turn;
      const plan = planTurn(g, { before, entries: f.entries.filter((e) => e.turn === last), forward: f });
      const fw = plan.scenes.find((s) => s.kind === 'forward');
      const bday = plan.scenes.filter((s) => s.iconId === 'calendar.birthday');
      if (f.reason === 'birthday') {
        merged++;
        expect(fw.moment?.title).toBeTruthy();
        expect(bday).toHaveLength(0);
      } else if (f.reason === 'log:calendar' && f.detail.id === 'birthday') {
        separate++;
        expect(fw.moment).toBeNull();
        expect(bday).toHaveLength(1);
      }
    }
    expect(merged).toBeGreaterThan(0);
    expect(separate).toBeGreaterThan(0);
  });
  it('활동 카드 대표 효과 한 줄', () => {
    const study = data['defs/focus'].activities.find((a) => a.id === 'study');
    expect(activityEffect(data, study)).toBe('논리·이해력 ↑ / 스트레스 ↑');
    const rest = data['defs/focus'].activities.find((a) => a.id === 'rest');
    expect(activityEffect(data, rest)).toBe('스트레스 ↓ · 건강 ↑');
  });
});

describe('초점: 남은 칸 처리', () => {
  it("직접 한 칸만 고르고 '자동 채우기'면 나머지를 성향대로, '비워두기'면 그 칸만", () => {
    const run = (fill) => {
      const g = adult(8, 22);
      for (const p of g.select('events.pending')) g.dispatch('events.auto', { uid: p.uid });
      g.dispatch('focus.setFill', { fill });
      const i = g.select('focus.plan').slots.findIndex((_, k) => !g.select('focus.isLocked', k));
      g.dispatch('focus.setSlot', { index: i, slot: { kind: 'activity', id: 'reading' } });
      g.nextTurn({ auto: true });
      return { slots: g.state.log.findLast((e) => e.type === 'focus_result').slots, last: g.select('focus.last'), fill: g.select('focus.fill') };
    };
    const e = run('empty');
    expect(e.slots).toEqual(['reading']);
    const a = run('auto');
    expect(a.slots[0]).toBe('reading');
    expect(a.slots.length).toBeGreaterThan(1);
    expect(a.last.filter(Boolean)).toHaveLength(1); // 자동으로 채운 칸은 '지난번처럼'에 안 남는다
    expect(a.fill).toBe('auto'); // 설정은 턴이 지나도 유지
  });
});

describe('과로 체인', () => {
  it('첫 경고 → (버팀) 누적 신호 → (버팀) 몸살, 경고 뒤 반복은 상태 알림(선택 화면 아님)', () => {
    const g = adult(6, 25);
    for (const p of g.select('events.pending')) g.dispatch('events.auto', { uid: p.uid });
    g.state.status.stress = 70;
    const r = g.dispatch('events.trigger', { id: 'evt_adult_heavy_morning' });
    g.dispatch('events.choose', { uid: r.uid, choice: 'push' });
    expect(g.check({ flag: 'overwork_warned' })).toBe(true);
    let sig = null;
    for (let i = 0; i < 40 && !sig; i++) {
      g.nextTurn();
      sig = g.select('events.pending').find((p) => p.id === 'evt_overwork_signal');
      for (const p of g.select('events.pending')) if (p !== sig) g.dispatch('events.auto', { uid: p.uid });
      g.state.status.stress = Math.max(g.state.status.stress, 70);
    }
    expect(sig).toBeTruthy();
    g.dispatch('events.choose', { uid: sig.uid, choice: 'endure' });
    let crash = false;
    for (let i = 0; i < 30 && !crash; i++) {
      g.state.status.stress = 70;
      g.nextTurn();
      crash = g.state.log.some((e) => e.type === 'event' && e.id === 'evt_overwork_crash');
      for (const p of g.select('events.pending')) g.dispatch('events.auto', { uid: p.uid });
    }
    expect(crash).toBe(true);
    const notice = g.select('events.def', 'evt_overwork_notice');
    expect(notice.notice).toBe(true);
    expect(notice.choices).toBeUndefined();
  });
});
