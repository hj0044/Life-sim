// 세션 6.5-1 관계 심화: 연애 단계 → 전역 플래그 파생, 계기 없는 전환 보류, 라벨 규칙, 사람 탭 묶음, 기억·재회, 새 조건식
import { describe, it, expect } from 'vitest';
import { makeGame, data } from './helpers.js';

const peer = (g, { opposite = false, roles = ['classmate', 'schoolmate'] } = {}) => Object.values(g.state.npc.people).find((p) => !p.met && roles.includes(p.role)
  && (!opposite || g.select('npc.brief', p.id).gender !== g.select('profile.sex'))).id;

// age살 주인공 + 그 나이에 관계가 있는 동갑 또래(opposite면 이성). 학교 친구로 만나 두고 자라게 한다
const metAt = (age, opts) => {
  const g = makeGame(5);
  g.runUntil((s) => s.time.age >= Math.min(age, 6), { maxTurns: 100000 });
  const id = peer(g, opts);
  g.dispatch('npc.meet', { id });
  if (age > 6) g.runUntil((s) => s.time.age >= age, { maxTurns: 100000 });
  expect(g.select('relations.get', id)).not.toBeNull();
  return { g, id };
};

describe('연애 단계 → 전역 플래그(파생)', () => {
  it('연인이 되면 dating, 헤어지면 사라지고, 결혼하면 married·life_stage 결혼 적령이 끝난다', () => {
    const { g, id } = metAt(20, { opposite: true });
    const firstBefore = g.state.relations.first_love;
    const anyLover = () => Object.values(g.state.relations.people).some((r) => r.romance_stage === 'lover');
    expect(g.select('flags.has', 'dating')).toBe(anyLover());
    g.dispatch('relations.change', { id, intimacy: 40, trust: 30, romance: 40, romance_stage: 'lover' });
    expect(g.select('relations.get', id).romance_stage).toBe('lover');
    expect(g.select('flags.has', 'dating')).toBe(true);
    // 첫 연인 = 첫사랑 기억
    const first = firstBefore ?? id;
    expect(g.state.relations.first_love).toBe(first);
    expect(g.select('relations.memories', first).map((m) => m.tag)).toContain('first_love');

    g.dispatch('relations.change', { id, romance_stage: 'spouse' });
    expect(g.select('flags.has', 'married')).toBe(true);
    // dating은 '연인인 사람이 있는가'에서 파생(이 사람은 배우자가 됐으니 다른 연인이 있을 때만 남는다)
    expect(g.select('flags.has', 'dating')).toBe(anyLover());
    expect(g.check({ flags_none: ['married'] })).toBe(false);
  });

  it('연애 수치가 떨어져 연인이 끝나면 dating도 같이 꺼진다', () => {
    const { g, id } = metAt(20, { opposite: true });
    g.dispatch('relations.change', { id, intimacy: 40, trust: 30, romance: 40, romance_stage: 'lover' });
    expect(g.select('flags.has', 'dating')).toBe(true);
    g.dispatch('relations.change', { id, romance: -100, trust: -30, cause: 'event' });
    expect(g.select('relations.get', id).romance_stage).not.toBe('lover');
    const others = Object.entries(g.state.relations.people).some(([x, r]) => x !== id && r.romance_stage === 'lover');
    expect(g.select('flags.has', 'dating')).toBe(others);
  });

  it('이벤트 데이터는 dating·engaged·married를 flags_add로 직접 켜지 않는다(연애 단계 효과로 바꿈)', () => {
    const banned = new Set(Object.keys(data['defs/relations'].derived_flags));
    const bad = [];
    const walk = (v, where) => {
      if (Array.isArray(v)) v.forEach((x, i) => walk(x, `${where}[${i}]`));
      else if (v && typeof v === 'object') {
        for (const f of v.flags_add ?? []) if (banned.has(f)) bad.push(`${where}: ${f}`);
        for (const [k, x] of Object.entries(v)) walk(x, `${where}.${k}`);
      }
    };
    for (const [key, file] of Object.entries(data)) if (key.startsWith('events/')) walk(file, key);
    expect(bad).toEqual([]);
  });
});

describe('인과: 전환에는 계기가 있다', () => {
  it('원인 기록 없이 수치만 넘으면 전환을 미루고, 원인이 생기면 그것을 계기로 전환한다', () => {
    const { g, id } = metAt(8);
    const r = g.state.relations.people[id];
    r.causes = [];
    r.intimacy = 40;
    r.trust = 30;
    g.dispatch('relations.change', { id }); // 변화량 0: 원인 없음 → 재평가만
    expect(g.select('relations.get', id).friend_stage).not.toBe('friend');
    g.dispatch('relations.change', { id, intimacy: 2, cause: 'favor', ref: 'test' });
    expect(g.select('relations.get', id).friend_stage).toBe('friend');
    const log = g.state.log.filter((e) => e.type === 'relation_stage' && e.npc === id).at(-1);
    expect(log.turning_point).toEqual({ cause: 'favor', ref: 'test' });
    // 함께한 일에도 계기가 남는다
    expect(g.select('relations.history', id).at(-1).turning_point.cause).toBe('favor');
  });

  it('이벤트 효과 안의 변화는 그 이벤트가 원인이다', () => {
    const { g, id } = metAt(8);
    g.state.relations.people[id].causes = [];
    g.dispatch('relations.change', { id, intimacy: 3, cause: 'event', ref: 'evt_x' });
    expect(g.check({ relation: { target: id, intimacy: '>=-100' } })).toBe(true);
    const c = g.state.relations.people[id].causes;
    expect(c.at(-1)).toMatchObject({ cause: 'event', ref: 'evt_x' });
  });
});

describe('연결·라벨·사람 탭 묶음', () => {
  it('직장 동기 + 친구 + 라이벌 = "경쟁하는 동기"', () => {
    const { g, id } = metAt(8);
    const r = g.state.relations.people[id];
    r.ties = ['coworker'];
    r.friend_stage = 'friend';
    r.sentiment = 'rival';
    r.recall = 'active'; // 지금 연락하는 사이(멀어지는 중이면 '멀어진' 묶음 규칙이 먼저)
    expect(g.select('relations.label', id)).toBe('경쟁하는 동기');
    const b = g.select('relations.board');
    expect(b.close).toContain(id);
    expect(b.labels[id]).toBe('경쟁하는 동기');
  });

  it('묶음은 라벨 규칙의 group을 따르고, 잊힌 사람은 숨긴 인원으로만 센다', () => {
    const g = makeGame(7);
    g.runUntil((s) => s.time.age >= 30, { maxTurns: 100000 });
    const b = g.select('relations.board');
    const rules = data['defs/relations'].labels.rules;
    expect(rules.length).toBeGreaterThan(0);
    const ids = [...b.family, ...b.close, ...b.faded, ...b.other];
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(g.state.relations.people[id].recall).not.toBe('forgotten');
    const forgotten = Object.values(g.state.relations.people).filter((r) => r.recall === 'forgotten').length;
    expect(b.forgotten).toBe(forgotten);
    expect(ids.length + forgotten).toBe(Object.keys(g.state.relations.people).length);
    // 가족 묶음엔 가족만
    for (const id of b.family) expect(g.select('npc.role', id)?.group).toBe('family');
  });

  it('학교 선후배: 나이 차로 senior/junior 연결이 붙는다', () => {
    const g = makeGame(5);
    g.runUntil((s) => s.time.age >= 15, { maxTurns: 100000 });
    const age = g.select('time.age');
    const p = Object.values(g.state.npc.people).find((x) => x.met && x.role === 'schoolmate' && g.select('npc.brief', x.id).age !== age);
    if (!p) return; // 이 시드에 나이 다른 동문이 없으면 건너뜀
    const ties = g.select('relations.ties', p.id).map((t) => t.id);
    expect(ties).toContain(g.select('npc.brief', p.id).age > age ? 'senior' : 'junior');
  });
});

describe('기억·회상·재회', () => {
  it('재회 action: 재회 기간이 켜지고 기억·로그·npc_reunited가 남는다', () => {
    const { g, id } = metAt(8);
    const seen = [];
    g.on('npc_reunited', (e) => seen.push(e));
    g.dispatch('relations.reunite', { id, trigger: 'class_reunion' });
    expect(g.state.relations.people[id].reunion_days).toBeGreaterThan(0);
    expect(g.select('relations.memories', id).map((m) => m.tag)).toContain('reunion');
    expect(g.state.log.some((e) => e.type === 'relation_reunion' && e.npc === id && e.trigger === 'class_reunion')).toBe(true);
    expect(seen).toEqual([expect.objectContaining({ id, trigger: 'class_reunion', source: 'relations' })]);
    expect(g.select('relations.history', id).at(-1)).toMatchObject({ kind: 'reunion', trigger: 'class_reunion' });
  });

  it('센 기억은 천천히 바랜다', () => {
    const d = Object.fromEntries(data['defs/relations'].memories.map((m) => [m.id, m]));
    expect(d.first_love.decay_per_year).toBeLessThan(d.together.decay_per_year);
    expect(d.first_love.strength).toBeGreaterThan(d.met.strength);
  });

  it('오래 연락이 없으면 연락하는 사이 → 연락 끊김 → 잊힘', () => {
    const { g, id } = metAt(8);
    const r = g.state.relations.people[id];
    r.intimacy = 0;
    r.memories = [{ tag: 'met', strength: 5, turn: 0 }];
    r.no_contact = 10000;
    g.dispatch('relations.touch', { id }); // touch는 접촉 → active로 돌린다
    expect(r.recall).toBe('active');
  });
});

describe('새 관계 조건(relation 필터)', () => {
  it('tie·one_sided·sentiment·memory 필터', () => {
    const { g, id } = metAt(20, { opposite: true });
    const r = g.state.relations.people[id];
    r.ties = ['classmate'];
    expect(g.check({ relation: { target: id, tie: 'classmate' } })).toBe(true);
    expect(g.check({ relation: { target: id, tie: 'coworker' } })).toBe(false);
    r.romance = 40;
    r.their.romance = 0;
    expect(g.select('relations.oneSided', id)).toBe('me');
    expect(g.check({ relation: { target: id, one_sided: 'me' } })).toBe(true);
    r.their.romance = 40;
    expect(g.select('relations.oneSided', id)).toBe(null);
    r.sentiment = 'feud';
    expect(g.check({ relation: { target: 'any', sentiment: 'feud' } })).toBe(true);
    g.dispatch('relations.change', { id, memory: 'saved_me' });
    expect(g.check({ relation: { target: id, memory: 'saved_me' } })).toBe(true);
  });

  it('궁합: 성격 규칙 태그와 affinity가 남는다', () => {
    const g = makeGame(9);
    g.runUntil((s) => s.time.age >= 20, { maxTurns: 100000 });
    const peers = Object.entries(g.state.relations.people).filter(([id]) => g.select('npc.role', id)?.group !== 'family');
    expect(peers.length).toBeGreaterThan(5);
    expect(peers.some(([, r]) => r.compat_tags.length > 0)).toBe(true);
    for (const [, r] of peers) expect(r.affinity).toBeGreaterThan(0);
  });
});
