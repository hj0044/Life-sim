// 선택지 성공 확률: 화면에 보이는 %(events.choices → present.choice pct)와 실제 판정(events.choose)이
// 같은 함수(chanceOf)·같은 입력(능력치·관계·체인 컨텍스트·나이 난이도)을 쓰는지, 대량 시행에서 차이가 ±5%p 안인지.
// 판정 있는 모든 선택지에 대해: 같은 상태에서 난수만 바꿔 TRIALS번 띄우고 고른다(턴은 진행하지 않음).
import { describe, it, expect, beforeAll } from 'vitest';
import { makeGame, data } from './helpers.js';
import { eventCard } from '../src/narration/present.js';

const TRIALS = Number(process.env.CHANCE_TRIALS ?? 1500);
const TOLERANCE = 0.05;
const events = Object.keys(data).filter((k) => k.startsWith('events/')).flatMap((k) => data[k].events).filter((e) => !e.deprecated);
const checked = events.flatMap((e) => (e.choices ?? []).filter((c) => c.check).map((c) => ({ ev: e, choice: c })));

// 나이대별 기준 판(학교 이벤트는 그 학년, 나머지는 30세)
const bases = {};
const baseFor = (ev) => {
  const st = [].concat(ev.when?.school_stage ?? []);
  const age = st.includes('elementary') ? 10 : st.some((s) => s === 'middle' || s === 'high') ? 16 : 30;
  if (!bases[age]) {
    const g = makeGame(4242);
    g.runUntil((s) => s.time.age >= age, { maxTurns: 100000 });
    bases[age] = g;
  }
  return bases[age];
};
// 등장 인물: 만난 사람 중 규칙의 성별에 맞는 사람(판정의 관계 계수가 실제로 쓰이게 친밀·연애를 조금 올려 둔다)
function personFor(g, ev) {
  if (!ev.npc) return null;
  const sex = g.select('profile.sex');
  const want = ev.npc.gender === 'opposite' ? (sex === 'M' ? 'F' : 'M') : ev.npc.gender === 'same' ? sex : null;
  const ids = g.select('relations.ids').filter((id) => {
    const p = g.select('npc.brief', id);
    return p && (!want || p.gender === want) && g.select('npc.role', id)?.group !== 'family';
  });
  const id = ids[0] ?? g.select('relations.ids')[0];
  if (id) g.dispatch('relations.change', { id, intimacy: 30, trust: 20, romance: want ? 35 : 0 });
  return id ?? null;
}

describe(`선택지 성공 확률: 표시 = 실제 판정 (판정 있는 선택지 ${checked.length}개 × ${TRIALS}회)`, () => {
  const rows = [];
  beforeAll(() => {
    for (const [k, { ev, choice }] of checked.entries()) {
      const g = baseFor(ev);
      const npc = personFor(g, ev);
      let n = 0;
      let shown = 0;
      let success = 0;
      let mismatch = 0;
      for (let i = 0; i < TRIALS; i++) {
        g.state.rng.a = (Math.imul(k + 1, 2654435761) + i * 40503) >>> 0; // 난수만 바꾼다
        g.dispatch('events.trigger', { id: ev.id, npc });
        const p = g.state.events.pending.at(-1);
        const view = g.select('events.choices', p.uid).find((c) => c.id === choice.id);
        if (!view?.available) {
          g.dispatch('events.auto', { uid: p.uid });
          continue;
        }
        const pct = eventCard(g, p.uid).choices.find((c) => c.id === choice.id).pct; // 화면 카드에 보이는 %
        const r = g.dispatch('events.choose', { uid: p.uid, choice: choice.id });
        const logged = g.state.log.findLast((e) => e.type === 'event' && e.uid === p.uid);
        if (logged.chance !== view.chance || Math.round(logged.chance * 100) !== pct) mismatch++;
        n++;
        shown += view.chance;
        success += r.result === 'success' ? 1 : 0;
        g.state.events.queue = []; // 체인 다음 단계 예약은 버린다(턴을 진행하지 않으므로)
      }
      rows.push({ key: `${ev.id}.${choice.id}`, n, shown: shown / Math.max(1, n), rate: success / Math.max(1, n), mismatch });
    }
    const pct = (x) => `${(x * 100).toFixed(1)}%`;
    console.log(rows.map((r) => `${r.key.padEnd(36)} n=${r.n} 표시 ${pct(r.shown)} 실제 ${pct(r.rate)} 차이 ${((r.rate - r.shown) * 100).toFixed(1)}%p`).join('\n'));
  }, 300000);

  it('판정 있는 선택지가 있다', () => {
    expect(checked.length).toBeGreaterThan(10);
  });
  it('매 시행 실제 판정 확률 = 고르기 직전 화면에 보인 확률(같은 함수·같은 입력)', () => {
    expect(rows.filter((r) => r.mismatch).map((r) => `${r.key}: ${r.mismatch}`)).toEqual([]);
  });
  it(`대량 시행에서 표시 확률과 실제 성공률 차이가 ±${TOLERANCE * 100}%p 이내`, () => {
    const tested = rows.filter((r) => r.n >= TRIALS / 2);
    expect(tested.length, '고를 수 있었던 선택지').toBeGreaterThan(checked.length / 2);
    const bad = tested.filter((r) => Math.abs(r.rate - r.shown) > TOLERANCE).map((r) => `${r.key}: 표시 ${r.shown.toFixed(3)} 실제 ${r.rate.toFixed(3)}`);
    expect(bad).toEqual([]);
  });
});
