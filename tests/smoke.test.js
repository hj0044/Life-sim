import { describe, it, expect } from 'vitest';
import { makeGame } from './helpers.js';
import { cmpDate } from '../src/engine/core/dates.js';
import { serialize, parseSave } from '../src/engine/save/save.js';
import { createGame } from '../src/engine/game.js';
import { data } from '../src/data/bundle.js';

describe('스모크: 고정 시드로 0세 → 80세 자동 진행', () => {
  // CI(느린 머신)에서도 넉넉하게: 0→80세 전체 진행
  const SLOW = 30000;
  it('에러 없이 80세에 도달하고 날짜가 단조 증가한다', () => {
    const game = makeGame(20270101);
    expect(game.dataErrors).toEqual([]);
    let prev = { ...game.state.time.date };
    let turns = 0;
    const off = game.on('date_changed', ({ from, to }) => {
      expect(cmpDate(to, from)).toBeGreaterThan(0);
      expect(cmpDate(from, prev)).toBe(0);
      prev = to;
      turns++;
    });
    // 매 턴 능력치 범위 검증: 0 ≤ value ≤ 실효상한 ≤ 재능 ≤ 100, 상태값 0~100
    const statIds = data['defs/stats'].stats.map((d) => d.id);
    let checks = 0;
    const offStats = game.on('turn_ended', () => {
      for (const id of statIds) {
        const { talent, value } = game.state.stats[id];
        const cap = game.select('stats.cap', id);
        expect(Number.isFinite(value)).toBe(true);
        expect(value).toBeGreaterThanOrEqual(0);
        expect(value).toBeLessThanOrEqual(cap + 1e-9);
        expect(cap).toBeLessThanOrEqual(talent + 1e-9);
        expect(talent).toBeGreaterThanOrEqual(0);
        expect(talent).toBeLessThanOrEqual(100);
      }
      for (const v of Object.values(game.state.status)) expect(v >= 0 && v <= 100).toBe(true);
      checks++;
    });
    // 초점: 매 턴 자동 배분(부모/성향)이 자원 한도 안에서 확정되고 결과가 반영된다
    let committed = 0;
    let applied = 0;
    const offFocus = game.on('focus_committed', ({ slots }) => {
      const u = game.select('focus.usage', slots);
      const L = game.select('focus.limits');
      expect(u.time).toBeLessThanOrEqual(L.time);
      expect(u.money).toBeLessThanOrEqual(L.money);
      expect(u.energy).toBeLessThanOrEqual(L.energy + 1e-9); // 자동 배분은 에너지 초과 안 함
      expect(slots.filter(Boolean).length).toBeGreaterThan(0);
      committed++;
    });
    const offApplied = game.on('focus_applied', () => applied++);
    // 관계·NPC: 매 턴 3축 범위, 만난 인물만 관계가 있고 등급은 핵심/주변
    const offRel = game.on('turn_ended', () => {
      for (const [id, r] of Object.entries(game.state.relations.people)) {
        for (const k of ['intimacy', 'trust', 'romance']) expect(r[k] >= -100 && r[k] <= 100).toBe(true);
        const tier = game.select('npc.tier', id);
        expect(['core', 'side']).toContain(tier);
      }
    });
    const n = game.runUntil((s) => s.time.age >= 80, { maxTurns: 10000 });
    off();
    offStats();
    offFocus();
    offApplied();
    offRel();
    // 80세: 가족 2명 + 만난 인물들의 관계가 있고, 만남·단계 변화가 로그로 남았다
    const met = Object.values(game.state.npc.people).filter((p) => p.met);
    expect(game.select('family.parents')).toHaveLength(2);
    expect(met.length).toBeGreaterThan(0);
    expect(Object.keys(game.state.relations.people).length).toBe(game.select('family.members').length + met.length);
    for (const p of met) expect(game.select('npc.person', p.id).stats).not.toBeNull();
    expect(checks).toBe(n);
    expect(committed).toBe(n);
    expect(applied).toBe(n);
    // 80세: 키는 최종키, 신체 계열은 노화로 실효상한 아래
    expect(game.select('body.height')).toBeCloseTo(game.state.body.adult_height, 5);
    expect(game.state.stats.stamina.value).toBeLessThan(game.state.stats.stamina.talent * 0.5);
    // 이벤트: 여러 종류가 발생했고, 체인·촘촘 모드·대기 선택이 남아 있지 않다
    const seen = game.state.events.seen;
    expect(Object.keys(seen).length).toBeGreaterThanOrEqual(8);
    expect(Object.values(seen).reduce((a, v) => a + v.count, 0)).toBeGreaterThan(50); // 로그는 log_max로 잘리므로 seen으로 센다
    expect(game.state.events.queue).toEqual([]);
    expect(game.state.events.pending).toEqual([]);
    expect(game.select('time.isDense')).toBe(false);
    expect(n).toBe(turns);
    expect(game.state.time.age).toBe(80);
    expect(game.state.time.date).toEqual({ year: 2107, month: 1, day: 1 });
    expect(game.state.log.length).toBeLessThanOrEqual(data.balance.core.log_max);
    // state는 직렬화 가능한 순수 데이터
    expect(JSON.parse(JSON.stringify(game.state))).toEqual(game.state);
  }, SLOW);

  it('같은 시드면 같은 결과(재현성), 세이브 후 이어서 해도 같다', () => {
    const a = makeGame(7);
    a.runUntil((s) => s.time.age >= 30);
    for (let i = 0; i < 5; i++) a.ctx.rng.next();

    const b = makeGame(7);
    b.runUntil((s) => s.time.age >= 15);
    const saved = parseSave(serialize(b.state));
    expect(saved.ok).toBe(true);
    const c = createGame({ data });
    c.load(saved.state);
    c.runUntil((s) => s.time.age >= 30);
    for (let i = 0; i < 5; i++) c.ctx.rng.next();

    expect(c.state).toEqual(a.state);
  }, SLOW);
});
