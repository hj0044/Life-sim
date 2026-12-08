// UI_RULES 5: 선택 없는 일반 턴은 진행 화면 복귀까지 3탭 이하. 같은 계기의 장면(생일 + 나이 이정표)은 한 화면.
// 탭 계산은 scenes.playTurn과 같다: '다음 턴'(1) + 장면마다 '계속', 또는 첫 장면에서 '요약으로'(남은 장면 건너뛰고 성장 결과만).
import { describe, it, expect } from 'vitest';
import { makeGame } from './helpers.js';
import { planTurn, intSnapshot, chapterOf, FULL_SCENES } from '../src/narration/present.js';

/** 한 턴 진행 → 계획. 선택 이벤트는 자동 */
function turn(g) {
  while (g.blocked()) for (const p of [...g.select('events.pending')]) g.dispatch('events.auto', { uid: p.uid });
  const before = intSnapshot(g);
  const beforeState = { chapter: chapterOf(g)?.id };
  const entries = [];
  const off = g.on('log_added', (e) => entries.push(e));
  g.nextTurn();
  off();
  return { plan: planTurn(g, { before, beforeState, entries }), pending: g.select('events.pending').length, entries };
}
/** 진행 화면 복귀까지 최소 탭: 다음 턴 1 + (장면 없음 0 | 장면 1개 1 | 요약으로 1 + 성장 결과 1) */
const tapsWithSummary = (scenes) => 1 + (scenes.length === 0 ? 0 : scenes.length === 1 ? 1 : 1 + (scenes.slice(1).some((s) => s.kind === 'result') ? 1 : 0));

describe('턴 장면 탭 수', () => {
  it('선택·순간·사건이 없는 일반 턴은 계속만 눌러도 3탭 이하, 요약으로를 쓰면 어떤 턴도 3탭 이하', () => {
    const g = makeGame(4242);
    let normal = 0;
    for (let i = 0; i < 600 && g.state.time.age < 40; i++) {
      const { plan, pending } = turn(g);
      const scenes = plan.scenes.filter((s) => FULL_SCENES.includes(s.kind));
      if (!pending) expect(tapsWithSummary(scenes), JSON.stringify(scenes.map((s) => s.kind))).toBeLessThanOrEqual(3);
      const special = scenes.some((s) => ['chapter', 'moment', 'event_result'].includes(s.kind));
      if (!pending && !special) {
        normal++;
        expect(1 + scenes.length, JSON.stringify(scenes.map((s) => s.kind))).toBeLessThanOrEqual(3);
      }
    }
    expect(normal).toBeGreaterThan(50);
  }, 60000);

  it('생일 턴의 나이 이정표(첫 생일 등)는 생일 장면에 합쳐 한 화면', () => {
    const g = makeGame(4242);
    let found = null;
    for (let i = 0; i < 40 && !found; i++) {
      const { plan, entries } = turn(g);
      if (entries.some((e) => e.type === 'milestone' && e.id === 'ms_first_birthday')) found = plan;
    }
    expect(found).toBeTruthy();
    const moments = found.scenes.filter((s) => s.kind === 'moment');
    const bday = moments.find((s) => s.also?.some((a) => a.title === '첫 생일'));
    expect(bday, JSON.stringify(moments.map((m) => m.title))).toBeTruthy();
    expect(moments.filter((m) => m.title === '첫 생일')).toEqual([]);
  });
});
