// 밸런스 리포트: 고정 시드 N개 × 배분 전략 4가지를 목표 나이까지 돌려 계열별 value/talent와 상태값 평균을 낸다.
// tests/balance.test.js(목표 범위 검사)와 scripts/balance.js(npm run balance, 표 출력)가 같이 쓴다.
import { createGame } from '../src/engine/game.js';
import { data } from '../src/data/bundle.js';

const act = (id) => ({ kind: 'activity', id });

/** 플레이어 칸에 넣을 활동(앞에서부터 우선). 못 넣는 건(돈·최대 칸·해금) 건너뛴다. null = 자동 배분 */
export const STRATEGIES = {
  study: { name: '공부형', want: ['study', 'academy', 'study', 'study', 'reading'], focused: ['comprehension', 'logic', 'language'] },
  exercise: { name: '운동형', want: ['exercise', 'exercise', 'rest', 'rest', 'rest'], focused: ['stamina', 'athletics'] },
  play: { name: '놀기형', want: ['play', 'play', 'rest', 'play', 'rest'], focused: ['empathy', 'charisma'] },
  auto: { name: '자동', want: null, focused: [] },
};

// 외모는 재능 비중이 큰 선천 능력(init_ratio 1)이라 "안 쓴 능력치" 비교에서 뺀다
export const INNATE = ['looks'];

function applyStrategy(game, want) {
  if (!want) return; // 자동: 안 고르면 성향 기반 자동 배분
  const plan = game.select('focus.plan');
  if (game.select('focus.control').playerSlots === 0) return;
  game.dispatch('focus.clear');
  const open = plan.slots.map((_, i) => i).filter((i) => !game.select('focus.isLocked', i));
  let k = 0;
  for (const i of open) {
    while (k < want.length && !game.dispatch('focus.setSlot', { index: i, slot: act(want[k]) }).ok) k++;
    k++;
  }
  // 하나도 못 넣었으면 chosen=true인 빈 배분이 되므로 표시만 유지
}

export function runOne(seed, strategy, { untilAge = 35, statusFromAge = 14 } = {}) {
  const game = createGame({ data });
  game.newGame({ seed });
  const st = STRATEGIES[strategy];
  const statusSum = {};
  let statusN = 0;
  while (game.state.time.age < untilAge) {
    applyStrategy(game, st.want);
    game.nextTurn({ auto: true });
    if (game.state.time.age >= statusFromAge) {
      for (const [k, v] of Object.entries(game.state.status)) statusSum[k] = (statusSum[k] ?? 0) + v;
      statusN++;
    }
  }
  const ratio = {};
  for (const [id, s] of Object.entries(game.state.stats)) ratio[id] = s.talent > 0 ? s.value / s.talent : 0;
  const status = Object.fromEntries(Object.entries(statusSum).map(([k, v]) => [k, v / statusN]));
  return { ratio, status };
}

const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;

export function report({ seeds = 10, untilAge = 35, strategies = Object.keys(STRATEGIES) } = {}) {
  const defs = data['defs/stats'];
  const out = {};
  for (const key of strategies) {
    const runs = [];
    for (let i = 0; i < seeds; i++) runs.push(runOne(1000 + i * 7919, key, { untilAge }));
    const statIds = defs.stats.map((d) => d.id);
    const perStat = Object.fromEntries(statIds.map((id) => [id, mean(runs.map((r) => r.ratio[id]))]));
    const groups = Object.fromEntries(
      defs.groups.map((g) => [g.id, mean(defs.stats.filter((d) => d.group === g.id).map((d) => perStat[d.id]))]),
    );
    const focused = STRATEGIES[key].focused;
    const unfocused = statIds.filter((id) => !focused.includes(id) && !INNATE.includes(id));
    out[key] = {
      name: STRATEGIES[key].name,
      groups,
      perStat,
      focused: focused.length ? mean(focused.map((id) => perStat[id])) : null,
      unfocused: STRATEGIES[key].want ? mean(unfocused.map((id) => perStat[id])) : null,
      all: mean(statIds.filter((id) => !INNATE.includes(id)).map((id) => perStat[id])),
      status: Object.fromEntries(Object.keys(runs[0].status).map((k) => [k, mean(runs.map((r) => r.status[k]))])),
    };
  }
  return out;
}

export function formatReport(rep, { seeds, untilAge }) {
  const pct = (x) => (x == null ? '  -  ' : `${(x * 100).toFixed(0).padStart(3)}%`);
  const groups = data['defs/stats'].groups;
  const lines = [`밸런스 리포트 — 시드 ${seeds}개, ${untilAge}세 (value/talent 평균, 상태값은 14세~ 평균)`];
  lines.push(['전략  ', ...groups.map((g) => g.name), '| 집중', '비집중', '전체 ', '| 건강', '행복', '스트레스'].join('  '));
  for (const r of Object.values(rep)) {
    lines.push(
      [r.name.padEnd(4, ' '), ...groups.map((g) => pct(r.groups[g.id])), '|', pct(r.focused), pct(r.unfocused), pct(r.all), '|',
        ...['health', 'happiness', 'stress'].map((k) => r.status[k].toFixed(0).padStart(4))].join('  '),
    );
  }
  return lines.join('\n');
}
