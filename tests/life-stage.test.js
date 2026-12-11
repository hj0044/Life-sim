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

  it('결혼 적령 체인: 연인이 있으면 프러포즈 → 결혼식 → 배우자 단계 + 육아로 이어질 수 있다', () => {
    // 연인을 만들어 두고 체인을 직접 띄운다
    const g = makeGame(11);
    g.runUntil((s) => s.time.age >= 31, { maxTurns: 100000 });
    // 이 테스트의 결혼으로 첫 출산 조건이 열리도록 이전 자동 진행의 육아 상태를 비운다.
    g.state.flags = g.state.flags.filter((f) => f !== 'parent');
    delete g.state.events.seen.evt_stage_first_cry;
    const sex = g.select('profile.sex');
    const id = Object.keys(g.state.relations.people).find((pid) => {
      const p = g.select('npc.brief', pid);
      return p && p.gender !== sex && g.select('npc.role', pid)?.axes?.includes('romance');
    });
    expect(id, '연애 가능한 인물').toBeTruthy();
    g.dispatch('relations.change', { id, romance: 80, intimacy: 60, trust: 40, flags_add: ['dating'] });
    expect(g.select('relations.stage', id, 'romance').id).toBe('lover');
    g.state.events.pending.length = 0; // 앞서 자연히 뜬 선택 대기는 치운다(체인만 본다)
    g.dispatch('events.trigger', { id: 'evt_stage_my_pace', npc: id });
    const p = g.state.events.pending.at(-1);
    expect(g.select('events.choices', p.uid).find((c) => c.id === 'propose').available).toBe(true);
    // 앞서 어떤 이벤트가 뽑혔는지와 무관하게 프러포즈 성공 경로를 검사한다(첫 추첨 약 1.2%).
    g.state.rng.a = 7;
    const r = g.dispatch('events.choose', { uid: p.uid, choice: 'propose' });
    expect(r.result).toBe('success');
    {
      // 체인 중엔 하루 턴, 다음 단계는 선택 대기. 사이에 자연히 뜬 다른 이벤트는 치운다(체인만 본다)
      const wedding = () => g.state.events.pending.find((x) => x.id === 'evt_stage_wedding');
      for (let i = 0; i < 200 && !wedding(); i++) {
        g.state.events.pending.length = 0;
        g.nextTurn();
      }
      g.state.events.pending.splice(0, g.state.events.pending.length, ...[wedding()].filter(Boolean));
      expect(g.state.events.pending[0]?.id).toBe('evt_stage_wedding');
      g.dispatch('events.choose', { uid: g.state.events.pending[0].uid, choice: 'simple' });
      expect(g.select('relations.stage', id, 'romance').id).toBe('spouse');
      expect(g.check({ flag: 'married', life_stage: { marriage_age: false } })).toBe(true);
      expect(g.select('events.eligible', 'evt_stage_first_cry')).not.toBeNull();
    }
  });
});
