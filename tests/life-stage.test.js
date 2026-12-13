// 인생 단계 태그(lifeStage)와 단계별 대표 체인
import { describe, it, expect } from 'vitest';
import { makeGame, data } from './helpers.js';

const stageIds = new Set(data['defs/life_stages'].stages.map((s) => s.id));
const eventFiles = Object.keys(data).filter((k) => k.startsWith('events/'));
const allEvents = eventFiles.flatMap((k) => data[k].events);

// 데이터 어디서든 조건식 life_stage가 가리키는 단계 id를 모은다
function stageRefs(node, out = []) {
  if (Array.isArray(node)) node.forEach((n) => stageRefs(n, out));
  else if (node && typeof node === 'object') {
    for (const [k, v] of Object.entries(node)) {
      if (k === 'life_stage') {
        if (typeof v === 'string') out.push(v);
        else if (Array.isArray(v)) out.push(...v);
        else out.push(...Object.keys(v));
      } else stageRefs(v, out);
    }
  }
  return out;
}

describe('인생 단계 태그', () => {
  it('6단계가 정의되어 있고, 이벤트가 참조하는 단계 id는 모두 존재한다', () => {
    for (const id of ['marriage_age', 'parenting', 'midlife', 'retirement', 'elder_health', 'farewell']) expect(stageIds.has(id), id).toBe(true);
    const bad = allEvents.flatMap((e) => stageRefs(e).filter((id) => !stageIds.has(id)).map((id) => `${e.id}: ${id}`));
    expect(bad).toEqual([]);
  });

  it('조건식 형태: 문자열 · 목록(하나라도) · 객체(각각)', () => {
    const g = makeGame(5);
    g.runUntil((s) => s.time.age >= 45, { maxTurns: 100000 });
    expect(g.check({ life_stage: 'midlife' })).toBe(true);
    expect(g.check({ life_stage: 'retirement' })).toBe(false);
    expect(g.check({ life_stage: ['retirement', 'midlife'] })).toBe(true);
    expect(g.check({ life_stage: { midlife: true, retirement: false } })).toBe(true);
    expect(g.check({ life_stage: { midlife: false } })).toBe(false);
    expect(() => g.check({ life_stage: 'nope' })).toThrow(/알 수 없는 단계/);
    expect(g.select('lifeStage.active')).toContain('midlife');
  });

  it('턴 끝에 들어선 단계를 로그로 남기고 처음 들어선 나이를 기억한다', () => {
    const g = makeGame(5);
    const seen = [];
    g.on('life_stage_changed', (p) => seen.push(p));
    g.runUntil((s) => s.time.age >= 62, { maxTurns: 100000 });
    const entered = seen.filter((p) => p.entered).map((p) => p.id);
    expect(entered).toEqual(expect.arrayContaining(['midlife', 'farewell', 'retirement']));
    expect(seen.some((p) => p.id === 'midlife' && !p.entered)).toBe(true); // 50세에 중년 위기는 끝
    expect(g.select('lifeStage.since', 'midlife')).toBeGreaterThanOrEqual(40);
    expect(g.select('lifeStage.since', 'midlife')).toBeLessThan(41);
    expect(g.state.log.some((e) => e.type === 'life_stage')).toBe(true);
  });

  it('단계별 대표 체인: 첫 단계는 그 단계 안에서만 뜬다', () => {
    const entries = allEvents.filter((e) => e.id.startsWith('evt_stage_') && e.start !== false);
    expect(entries.length).toBe(6);
    const g = makeGame(5);
    g.runUntil((s) => s.time.age >= 45, { maxTurns: 100000 });
    expect(g.select('events.eligible', 'evt_stage_last_workday')).toBeNull(); // 은퇴 전
    if (!g.select('events.seen', 'evt_stage_midlife_mirror')) expect(g.select('events.eligible', 'evt_stage_midlife_mirror')).not.toBeNull();
  });

  it('결혼 적령 체인: 결혼 이야기는 관계만 올리고, 약혼·결혼식은 결혼 시스템(단일 출처) → 배우자 단계 + 육아로 이어질 수 있다', () => {
    const g = makeGame(11);
    g.runUntil((s) => s.time.age >= 31, { maxTurns: 100000 });
    const sex = g.select('profile.sex');
    const id = Object.keys(g.state.relations.people).find((pid) => {
      const p = g.select('npc.brief', pid);
      return p && p.gender !== sex && g.select('npc.role', pid)?.axes?.includes('romance') && !g.state.relations.people[pid].flags.includes('married');
    });
    expect(id, '연애 가능한 인물').toBeTruthy();
    // 이미 결혼한 판이면 정리(이 시드의 자동 진행 결과와 무관하게 체인만 본다)
    if (g.state.marriage.stage === 'married') g.dispatch('marriage.divorce', { kind: 'agreement' });
    g.state.marriage.pending = null;
    g.dispatch('relations.change', { id, romance: 80, intimacy: 60, trust: 40, romance_stage: 'lover' });
    expect(g.select('relations.stage', id, 'romance').id).toBe('lover');
    g.state.events.pending.length = 0;
    g.dispatch('events.trigger', { id: 'evt_stage_my_pace', npc: id });
    const p = g.state.events.pending.at(-1);
    expect(g.select('events.choices', p.uid).find((c) => c.id === 'propose').available).toBe(true);
    g.state.rng.a = 7;
    g.dispatch('events.choose', { uid: p.uid, choice: 'propose' });
    // 결혼 이야기만으로는 약혼하지 않는다(약혼 플래그는 결혼 시스템의 청혼 수락으로만)
    expect(g.check({ flag: 'engaged' })).toBe(false);
    g.dispatch('marriage.engage', { id });
    g.state.events.pending.length = 0;
    g.state.marriage.pending = null;
    expect(g.check({ flag: 'engaged' })).toBe(true);
    if (!g.select('marriage.prep')) g.dispatch('marriage.decide', { choice: 'force' });
    expect(g.select('marriage.prep').cost.total).toBeGreaterThan(0);
    g.dispatch('marriage.wedding');
    expect(g.select('relations.stage', id, 'romance').id).toBe('spouse');
    expect(g.check({ flag: 'married', life_stage: { marriage_age: false } })).toBe(true);
    // 육아 체인 첫 단계의 조건(결혼·나이)을 연다(이 시드에서 이미 본 1회성 이벤트면 eligible은 막히므로 조건으로 본다)
    const cry = g.ctx.data['events/life_stages'].events.find((e) => e.id === 'evt_stage_first_cry');
    expect(g.check({ ...cry.when, flags_none: [] })).toBe(true);
  });
});
