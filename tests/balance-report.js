// 밸런스 리포트: 고정 시드 N개 × 배분 전략 4가지를 목표 나이까지 돌려 계열별 value/talent와 상태값 평균을 낸다.
// tests/balance.test.js가 목표 범위를 검사하고 표를 출력한다(npm run balance = 시드 40개). 이벤트·연애 리포트(eventReport)도 여기.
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

/** 플레이 리포트(플레이테스트 보완)용 전략: 공부·운동·놀기·사람 집중·고스트레스. 'person' = 아직 안 넣은 사람 중 친한 순 */
export const PLAY_STRATEGIES = {
  study: { name: '공부', want: STRATEGIES.study.want },
  exercise: { name: '운동', want: STRATEGIES.exercise.want },
  play: { name: '놀기', want: STRATEGIES.play.want },
  people: { name: '사람 집중', want: ['person', 'person', 'person', 'play', 'rest'] },
  stress: { name: '고스트레스', want: ['academy', 'study', 'academy', 'study', 'study'] },
};

// 외모는 재능 비중이 큰 선천 능력(init_ratio 1)이라 "안 쓴 능력치" 비교에서 뺀다
export const INNATE = ['looks'];

function slotFor(game, id, index) {
  if (id !== 'person') return act(id);
  const t = game.select('focus.options', index).person.targets.find((x) => !x.placed && x.place.ok);
  return t ? { kind: 'person', target: t.id } : null;
}

export function applyStrategy(game, want) {
  if (!want) return; // 자동: 안 고르면 성향 기반 자동 배분
  const plan = game.select('focus.plan');
  if (game.select('focus.control').playerSlots === 0) return;
  game.dispatch('focus.clear');
  const open = plan.slots.map((_, i) => i).filter((i) => !game.select('focus.isLocked', i));
  let k = 0;
  for (const i of open) {
    while (k < want.length && !(slotFor(game, want[k], i) && game.dispatch('focus.setSlot', { index: i, slot: slotFor(game, want[k], i) }).ok)) k++;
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

// ── 이벤트·연애 리포트(세션 5 통합 보완): 고정 시드 N개를 자동 진행으로 0→untilAge ──
// 나이대별 이벤트 수, 이벤트별 평균 횟수, 한 번도 안 뜬 이벤트, 평생 연애 횟수·첫 연애 나이, 선택지별 성공률, 스트레스
export const AGE_BANDS = [
  { id: 'preschool', name: '유아(0~7)', when: (a, st) => st === 'preschool' },
  { id: 'elementary', name: '초등', when: (a, st) => st === 'elementary' },
  { id: 'secondary', name: '중고', when: (a, st) => st === 'middle' || st === 'high' },
  { id: 'twenties', name: '20대', when: (a) => a < 30 },
  { id: 'thirties', name: '30대', when: (a) => a < 40 },
  { id: 'middle_age', name: '40~59', when: (a) => a < 60 },
  { id: 'senior', name: '60+', when: () => true },
];

export function runLife(seed, { untilAge = 80 } = {}) {
  const game = createGame({ data });
  game.newGame({ seed });
  const bands = Object.fromEntries(AGE_BANDS.map((b) => [b.id, 0]));
  const loves = []; // 연인이 된 나이
  const rank = game.select('socialAffinity.rank');
  const society = { rank, elementary: { same: 0, total: 0 }, adult: { same: 0, total: 0 }, romance: { same: 0, total: 0 } };
  const measured = new Set();
  function measureFriends(age, band) {
    if (measured.has(age)) return;
    measured.add(age);
    for (const id of game.select('relations.ids')) {
      const rel = game.select('relations.get', id);
      if (!['friend', 'best_friend'].includes(rel.friend_stage) || game.select('family.isMember', id)) continue;
      society[band].total++;
      // 계층은 연간 가계 결산(세션 6.1)으로 움직인다 → 잴 때의 주인공 계층과 비교
      if (game.select('socialAffinity.rank', id) === game.select('socialAffinity.rank')) society[band].same++;
    }
  }
  const choices = {}; // `${id}.${choice}` → { n, success, chance }
  let somes = 0;
  let stressHigh = 0;
  let stressN = 0;
  let stressMax = 0;
  game.on('event_shown', () => {
    const age = game.state.time.age;
    const st = game.select('time.schoolStage')?.id ?? null;
    const b = AGE_BANDS.find((x) => x.when(age, st));
    bands[b.id]++;
  });
  game.on('event_resolved', (p) => {
    if (!p.choice) return;
    const k = `${p.id}.${p.choice}`;
    const c = (choices[k] ??= { n: 0, success: 0, chance: 0, checks: 0 });
    c.n++;
    if (p.result) {
      c.checks++;
      c.chance += p.chance ?? 0;
      if (p.result === 'success') c.success++;
    }
  });
  game.on('relation_stage_changed', (p) => {
    if (p.axis !== 'romance') return;
    if (p.to === 'lover') {
      loves.push(game.state.time.age);
      society.romance.total++;
      if (Math.abs(game.select('socialAffinity.rank', p.id) - game.select('socialAffinity.rank')) <= 1) society.romance.same++;
    }
    if (p.to === 'some' && p.from === 'none') somes++;
  });
  game.on('turn_ended', () => {
    const age = game.state.time.age;
    if ([10, 12].includes(age)) measureFriends(age, 'elementary');
    if ([25, 35, 45].includes(age)) measureFriends(age, 'adult');
    if (age < 14) return;
    const s = game.state.status.stress;
    stressN++;
    if (s >= 60) stressHigh++;
    stressMax = Math.max(stressMax, s);
  });
  game.runUntil((s) => s.time.age >= untilAge, { maxTurns: 20000 });
  const seen = Object.fromEntries(Object.entries(game.state.events.seen).map(([id, v]) => [id, v.count]));
  return { seen, bands, loves, somes, choices, society, stress: { highShare: stressHigh / Math.max(1, stressN), max: stressMax } };
}

/**
 * 체인 뒷단계 도달 확인: 앞 단계 이벤트에서 이 단계로 이어지는 선택지를 골라 한 판을 진행해 실제로 뜨는지 본다.
 * 드문 체인(예: 자녀가 있어야 시작하는 손주 방문 — 결혼·자녀는 세션 8)의 뒷단계는 자동 판 20개에서 0회가 나올 수 있다.
 * 앞 단계가 뜬 판에서 이어지는 선택을 고르면 반드시 떠야 한다(엔진·데이터 연결 검사). 반환: 뜬 시드 또는 null
 */
export function chainReach(id, { seeds = 60, untilAge = 80 } = {}) {
  const all = Object.keys(data).filter((k) => k.startsWith('events/')).flatMap((k) => data[k].events).filter((e) => !e.deprecated);
  const nextOf = (c) => [c.result?.next, c.success?.next, c.fail?.next, c.next].filter(Boolean);
  const lead = new Map(); // 앞 단계 이벤트 id → 이 단계로 이어지는 선택지 id
  for (const e of all) for (const c of e.choices ?? []) if (nextOf(c).includes(id)) lead.set(e.id, c.id);
  if (!lead.size) return null;
  for (let i = 0; i < seeds; i++) {
    const seed = 2000 + i * 7919;
    const game = createGame({ data });
    game.newGame({ seed });
    let started = false;
    while (game.state.time.age < untilAge) {
      game.nextTurn();
      for (let g = 0; g < 8 && game.select('events.pending').length; g++) {
        for (const p of [...game.select('events.pending')]) {
          if (lead.has(p.id)) { started = true; game.dispatch('events.choose', { uid: p.uid, choice: lead.get(p.id) }); }
          else game.dispatch('events.auto', { uid: p.uid });
        }
      }
      if (game.state.events.seen[id]?.count) return seed;
    }
    if (started) return null; // 앞 단계에서 이어지는 선택을 골랐는데도 안 떴다 → 연결이 끊김
  }
  return null;
}

export function eventReport({ seeds = 20, untilAge = 80 } = {}) {
  const runs = [];
  for (let i = 0; i < seeds; i++) runs.push(runLife(2000 + i * 7919, { untilAge }));
  const all = data && Object.keys(data).filter((k) => k.startsWith('events/')).flatMap((k) => data[k].events).filter((e) => !e.deprecated);
  const perEvent = Object.fromEntries(all.map((e) => [e.id, mean(runs.map((r) => r.seen[e.id] ?? 0))]));
  const never = all.filter((e) => perEvent[e.id] === 0).map((e) => e.id);
  const bands = Object.fromEntries(AGE_BANDS.map((b) => [b.id, mean(runs.map((r) => r.bands[b.id]))]));
  const loveCounts = runs.map((r) => r.loves.length);
  const firsts = runs.filter((r) => r.loves.length).map((r) => r.loves[0]);
  const choices = {};
  for (const r of runs) {
    for (const [k, c] of Object.entries(r.choices)) {
      const t = (choices[k] ??= { n: 0, success: 0, chance: 0, checks: 0 });
      for (const f of ['n', 'success', 'chance', 'checks']) t[f] += c[f];
    }
  }
  const groups = ['elementary', 'adult', 'romance'];
  const social = data.balance.social_affinity;
  const ranks = [...social.background.alternate_ranks, ...Object.values(social.rank_by_class), 'all'];
  const society = Object.fromEntries(ranks.map((rank) => [
    rank, Object.fromEntries(groups.map((key) => [key, { same: 0, total: 0 }])),
  ]));
  for (const { society: sample } of runs) {
    for (const rank of [sample.rank, 'all']) {
      const row = society[rank];
      for (const key of groups) {
        row[key].same += sample[key].same;
        row[key].total += sample[key].total;
      }
    }
  }
  const checkStats = Object.entries(choices)
    .filter(([, c]) => c.checks > 0)
    .map(([k, c]) => ({ key: k, n: c.checks, chance: c.chance / c.checks, rate: c.success / c.checks }))
    .sort((a, b) => a.chance - b.chance);
  return {
    seeds,
    untilAge,
    perEvent,
    never,
    top: Object.entries(perEvent).sort((a, b) => b[1] - a[1]).slice(0, 8),
    bands,
    romance: {
      mean: mean(loveCounts),
      zeroShare: loveCounts.filter((n) => n === 0).length / runs.length,
      firstIn15to30: firsts.length ? firsts.filter((a) => a >= 15 && a <= 30).length / firsts.length : 0,
      firstMean: firsts.length ? mean(firsts) : null,
      somes: mean(runs.map((r) => r.somes)),
      dist: loveCounts,
    },
    checks: checkStats,
    society,
    stress: { highShare: mean(runs.map((r) => r.stress.highShare)), maxMean: mean(runs.map((r) => r.stress.max)), livesOver60: runs.filter((r) => r.stress.max >= 60).length / runs.length },
  };
}

export function formatSocialRow(row) {
  const share = ({ same, total }) => total ? `${(100 * same / total).toFixed(1)}% (${same}/${total})` : '표본 없음';
  return `초등 ${share(row.elementary)} · 성인 ${share(row.adult)} · 연애 ${share(row.romance)}`;
}

export function formatEventReport(rep) {
  const f1 = (x) => (x == null ? '-' : x.toFixed(1));
  const pct = (x) => `${(x * 100).toFixed(0)}%`;
  const L = [`이벤트 리포트 — 시드 ${rep.seeds}개, 0→${rep.untilAge}세 자동 진행`];
  L.push(`나이대별 평균 이벤트 수: ${AGE_BANDS.map((b) => `${b.name} ${f1(rep.bands[b.id])}`).join(' · ')}`);
  L.push(`연애(연인 단계 진입): 평균 ${f1(rep.romance.mean)}회, 0회 판 ${pct(rep.romance.zeroShare)}, 첫 연애 15~30세 ${pct(rep.romance.firstIn15to30)} (평균 ${f1(rep.romance.firstMean)}세), 썸 평균 ${f1(rep.romance.somes)}회`);
  L.push(`  분포: ${[...rep.romance.dist].sort((a, b) => a - b).join(' ')}`);
  L.push(`반복 상위: ${rep.top.map(([id, n]) => `${id} ${f1(n)}`).join(' · ')}`);
  L.push(`한 번도 안 뜬 이벤트: ${rep.never.length ? rep.never.join(', ') : '없음'}`);
  L.push(`스트레스(14세~, 자동): 60 이상 턴 ${pct(rep.stress.highShare)}, 평생 최고 평균 ${f1(rep.stress.maxMean)}, 60을 넘긴 판 ${pct(rep.stress.livesOver60)}`);
  const buckets = [[0, 0.3], [0.3, 0.5], [0.5, 0.7], [0.7, 1.01]];
  L.push(`선택지 성공률 분포(평균 확률): ${buckets.map(([a, b]) => `${pct(a)}~${pct(Math.min(1, b))} ${rep.checks.filter((c) => c.chance >= a && c.chance < b).length}개`).join(' · ')}`);
  for (const c of rep.checks) L.push(`  ${c.key.padEnd(34)} n=${String(c.n).padStart(4)}  확률 ${pct(c.chance).padStart(4)}  실제 ${pct(c.rate).padStart(4)}`);
  L.push('관계 동질성 — 같은 계층 친구(초등·성인), 같은/인접 계층 연인');
  for (const [rank, row] of Object.entries(rep.society)) {
    L.push(`  계층 ${rank}: ${formatSocialRow(row)}`);
  }
  return L.join('\n');
}

// ── 가정환경 리포트(가정환경 세션): 가족 생성만 시드 n개 돌려 분포를 본다(게임 전체를 만들지 않아 빠름) ──
import { createRng, initRngState } from '../src/engine/core/rng.js';
import { generateFamily } from '../src/engine/gen/family.js';
import { rollFinances } from '../src/engine/gen/balance-sheet.js';
import { applyFinances } from '../src/engine/systems/family.js';
import { inheritTalents, rollSex } from '../src/engine/gen/protagonist.js';
import { generateName, protagonistBirthYear } from '../src/engine/gen/names.js';
import { generateHousehold } from '../src/engine/gen/household.js';

/** 일반 시드 표본에서 놓치기 쉬운 계층의 시드를 출생 가정 추첨으로 찾아 따로 진행한다. */
export function rareClassReport({ familyClass = 'chaebol', seeds = 16, maxSeed = 500000 } = {}) {
  const rank = data.balance.social_affinity.rank_by_class[familyClass];
  const row = { elementary: { same: 0, total: 0 }, adult: { same: 0, total: 0 }, romance: { same: 0, total: 0 } };
  let sampled = 0;
  for (let seed = 1; sampled < seeds && seed <= maxSeed; seed++) {
    const ctx = { data, rng: createRng(initRngState(seed)) };
    const sex = rollSex(ctx);
    generateName(ctx, sex, protagonistBirthYear(ctx), { surname: '' });
    if (generateHousehold(ctx).class !== familyClass) continue;
    const life = runLife(seed, { untilAge: 46 }).society;
    if (life.rank !== rank) throw new Error(`시드 ${seed}의 실제 계층이 재생 결과와 다릅니다`);
    for (const [key, total] of Object.entries(row)) {
      total.same += life[key].same;
      total.total += life[key].total;
    }
    sampled++;
  }
  return { sampled, rank, row };
}

const METRO = ['seoul', 'gyeonggi', 'incheon'];
const pearson = (a, b) => {
  const ma = mean(a);
  const mb = mean(b);
  let num = 0;
  let da = 0;
  let db = 0;
  a.forEach((x, i) => {
    num += (x - ma) * (b[i] - mb);
    da += (x - ma) ** 2;
    db += (b[i] - mb) ** 2;
  });
  return num / Math.sqrt(da * db);
};

/** 시드 하나의 가족 + 주인공 재능 평균(부모 유전) */
export function rollHousehold(seed, setup = null) {
  const rng = createRng(initRngState(seed));
  const sex = rng.chance(data.balance.gen.female_ratio) ? 'F' : 'M';
  const ctx = { data, rng, has: (p) => p === 'profile.sex', select: () => sex };
  const fam = generateFamily(ctx, setup);
  // 가계(세션 6.1): 게임과 같은 순서 — 가족 생성 직후 대차대조표를 만들어 요약을 반영(economy.initState → family.setFinances)
  applyFinances(data, fam, rollFinances(data, rng, fam, { heroAge: 0 }).summary);
  const parents = Object.values(fam.members).filter((m) => m.role === 'father' || m.role === 'mother');
  const sd = data.balance.family.inherit.talent_sd;
  const t = inheritTalents(ctx, parents, () => rng.normal(0, sd));
  return { fam, talentMean: mean(Object.values(t)) };
}

export function householdReport({ seeds = 10000 } = {}) {
  const rows = [];
  for (let i = 0; i < seeds; i++) rows.push(rollHousehold(30000 + i * 7919));
  const n = rows.length;
  const share = (fn) => rows.filter((r) => fn(r.fam)).length / n;
  const byKey = (key) => {
    const out = {};
    for (const r of rows) out[r.fam[key]] = (out[r.fam[key]] ?? 0) + 1 / n;
    return out;
  };
  const regions = {};
  for (const r of rows) (regions[r.fam.region] ??= []).push(r.fam.monthly_income);
  const seoul = rows.filter((r) => r.fam.province === 'seoul');
  const H = data['defs/family'].household;
  const apt = new Set(H.housing.types.filter((t) => t.apt).map((t) => t.id));
  return {
    seeds: n,
    birth: { metro: share((f) => METRO.includes(f.province)), seoul: share((f) => f.province === 'seoul') },
    deciles: Array.from({ length: 10 }, (_, i) => share((f) => f.income_decile === i + 1)),
    tiers: { top10: share((f) => f.income_tier !== 'normal'), top1: share((f) => f.income_tier === 'top1' || f.income_tier === 'top01'), top01: share((f) => f.income_tier === 'top01') },
    classes: { local_elite: share((f) => f.class === 'local_elite'), chaebol: share((f) => f.class === 'chaebol') },
    regionIncome: Object.fromEntries(Object.entries(regions).map(([k, v]) => [k, Math.round(mean(v) / 10000)])),
    medianIncome: Math.round(rows.map((r) => r.fam.monthly_income).sort((a, b) => a - b)[Math.floor(n / 2)] / 10000),
    medianAssets: Math.round(rows.map((r) => r.fam.net_assets).sort((a, b) => a - b)[Math.floor(n / 2)] / 10000),
    tenure: { own: share((f) => f.tenure === 'own'), jeonse: share((f) => f.tenure === 'jeonse'), monthly: share((f) => f.tenure === 'monthly') },
    apt: share((f) => apt.has(f.housing)),
    seoulOwn: seoul.filter((r) => r.fam.tenure === 'own').length / Math.max(1, seoul.length),
    housing: byKey('housing'),
    dual: share((f) => f.dual_income),
    selfEmployed: share((f) => f.parents_employment[f.primary_earner] === 'self'),
    onlyChild: share((f) => f.siblings.older + f.siblings.younger === 0),
    single: share((f) => f.type === '한부모'),
    grand: share((f) => f.type === '조손'),
    parenting: byKey('parenting'),
    mood: byKey('mood'),
    care: byKey('care'),
    wealth: byKey('wealth'),
    lowIncomeOwnHome: share((f) => f.income_decile <= 3 && f.tenure === 'own'),
    highIncomeBigDebt: share((f) => f.income_decile >= 8 && f.debt > f.monthly_income * 36),
    ownNegative: share((f) => f.tenure === 'own' && f.net_assets < 0), // 자가 + 순자산 마이너스(세션 6.5 [0], 목표 ≤ 2%)
    talentCorr: pearson(rows.map((r) => Math.log(r.fam.monthly_income)), rows.map((r) => r.talentMean)),
  };
}

export function formatHouseholdReport(r) {
  const pct = (x) => `${(x * 100).toFixed(1)}%`;
  const map = (o) => Object.entries(o).map(([k, v]) => `${k} ${pct(v)}`).join(' · ');
  return [
    `가정환경 리포트 — 시드 ${r.seeds}개`,
    `출생지: 수도권 ${pct(r.birth.metro)} · 서울 ${pct(r.birth.seoul)}`,
    `소득분위 1~10: ${r.deciles.map(pct).join(' ')}`,
    `소득 구간: 상위 10% ${pct(r.tiers.top10)} · 1% ${pct(r.tiers.top1)} · 0.1% ${pct(r.tiers.top01)} | 계층: 지역 유지 ${pct(r.classes.local_elite)} · 재벌급 ${pct(r.classes.chaebol)}`,
    `월 소득 중앙값 ${r.medianIncome}만 원 · 순자산 중앙값 ${r.medianAssets}만 원`,
    `지역별 평균 월 소득(만 원): ${Object.entries(r.regionIncome).map(([k, v]) => `${k} ${v}`).join(' · ')}`,
    `주거: 자가 ${pct(r.tenure.own)} · 전세 ${pct(r.tenure.jeonse)} · 월세 ${pct(r.tenure.monthly)} · 아파트 ${pct(r.apt)} · 서울 자가 ${pct(r.seoulOwn)}`,
    `  유형: ${map(r.housing)}`,
    `맞벌이 ${pct(r.dual)} · 부모 자영업 ${pct(r.selfEmployed)} · 외동 ${pct(r.onlyChild)} · 한부모 ${pct(r.single)} · 조손 ${pct(r.grand)}`,
    `양육: ${map(r.parenting)} | 분위기: ${map(r.mood)} | 돌봄: ${map(r.care)}`,
    `wealth 1~5: ${map(r.wealth)}`,
    `조합: 소득 하위 30%인데 자가 ${pct(r.lowIncomeOwnHome)} · 소득 상위 30%인데 부채 > 연 소득 3배 ${pct(r.highIncomeBigDebt)} · 자가인데 순자산 마이너스 ${pct(r.ownNegative)}`,
    `부모 소득(로그)↔주인공 재능 평균 상관: ${r.talentCorr.toFixed(3)}`,
  ].join('\n');
}

// ── 플레이 리포트(플레이테스트 보완): 사람처럼 플레이 — 선택 이벤트는 선택 화면, 장면은 탭 ──
// 버튼 입력 수 = 다음 턴(또는 하단 '⏭ 중요 순간까지' 1) + 전체 화면 장면 탭 + 선택(고르기 1 + 결과 장면 1).
//  - 'before': 이번 작업 전 흐름(매 턴 다음 턴, 작은 턴도 카드 그대로)
//  - 'turn'  : 지금 기본 모드(작은 턴은 기록 한 줄)
//  - 'forward': '다음 중요 순간까지'만 누르며 진행
import { planTurn, intSnapshot, chapterOf, FULL_SCENES, educationScene } from '../src/narration/present.js';
import { fastForward } from '../src/engine/systems/pacing.js';

const YEAR_DAYS = 365.2425;
const jdAge = (game) => game.select('time.ageExact');

export function playLife(seed, { strategy = null, mode = 'turn', untilAge = 80 } = {}) {
  const game = createGame({ data });
  game.newGame({ seed });
  const want = strategy ? PLAY_STRATEGIES[strategy].want : null;
  let presses = 0;
  let turns = 0;
  const screens = {}; // 이벤트 id → 선택 화면 수
  const uniqueAges = []; // 처음 보는 선택 이벤트가 뜬 나이
  const decadeScreens = Array.from({ length: Math.ceil(untilAge / 10) }, () => 0); // 10년 구간별 선택 화면 수
  let notices = 0;
  const step = () => {
    const before = intSnapshot(game);
    const beforeState = { chapter: chapterOf(game)?.id };
    applyStrategy(game, want);
    let entries;
    let forward = null;
    if (mode === 'forward' || mode === 'birthday') {
      // birthday: 쓸 수 있으면 '다음 생일까지', 아니면(미취학) '다음 중요 순간까지'
      const ffMode = mode === 'birthday' && game.select('pacing.birthdayRule') ? 'birthday' : 'moment';
      forward = fastForward(game, { mode: ffMode, stopWhen: (g) => (chapterOf(g)?.id !== beforeState.chapter ? 'chapter' : null) });
      turns += forward.turns;
      const last = forward.entries.at(-1)?.turn;
      entries = forward.entries.filter((e) => e.turn === last);
      presses += 1;
    } else {
      const from = game.state.log.length;
      const off = game.on('log_added', (e) => entries.push(e));
      entries = [];
      game.nextTurn();
      off();
      turns++;
      presses += 1;
      void from;
    }
    const plan = planTurn(game, { before, beforeState, entries, forward, collapseMinor: mode !== 'before' });
    presses += plan.scenes.filter((x) => FULL_SCENES.includes(x.kind)).length;
    notices += plan.scenes.filter((x) => x.kind === 'notice').length;
    // 선택이 다음 선택을 부를 수 있다(합격 발표 → 전공): 빌 때까지. 선택으로 생긴 교육 장면도 화면 한 장씩(UI pendingEvents와 같게)
    for (let guard = 0; guard < 8 && game.select('events.pending').length; guard++) {
      for (const p of [...game.select('events.pending')]) {
        screens[p.id] = (screens[p.id] ?? 0) + 1;
        const age = jdAge(game);
        decadeScreens[Math.min(decadeScreens.length - 1, Math.floor(age / 10))]++;
        if (screens[p.id] === 1) uniqueAges.push(age);
        const logs = [];
        const off = game.on('log_added', (e) => logs.push(e));
        game.dispatch('events.auto', { uid: p.uid });
        off();
        presses += 2 + logs.filter((e) => { const sc = educationScene(game, e); return sc && sc.kind !== 'notice'; }).length;
      }
    }
  };
  while (game.state.time.age < untilAge) step();
  const total = Object.values(screens).reduce((a, b) => a + b, 0);
  const adult = uniqueAges.filter((a) => a >= 8);
  const gaps = adult.map((a, i) => (i ? a - adult[i - 1] : a - 8));
  const seen = Object.fromEntries(Object.entries(game.state.events.seen).map(([id, v]) => [id, v.count]));
  // 10년 구간별 고유 선택 수(그 판에서 처음 본 선택 이벤트가 뜬 나이로 센다)
  const decadeUnique = Array.from({ length: Math.ceil(untilAge / 10) }, (_, d) => uniqueAges.filter((a) => a >= d * 10 && a < d * 10 + 10).length);
  return {
    presses, turns, total, screens, notices, seen, decadeUnique, decadeScreens,
    maxGap: Math.max(0, ...gaps, untilAge - (adult.at(-1) ?? 8)),
    endGap: untilAge - (uniqueAges.at(-1) ?? 0),
  };
}

/** 플레이 리포트: 버튼 입력 수(이전 흐름 vs 기본 vs 빨리 넘기기) + 전략별 반복 상위·한 이벤트 비중·고유 선택 공백 */
export function playReport({ seeds = 3, pressSeeds = seeds, untilAge = 80, strategies = Object.keys(PLAY_STRATEGIES) } = {}) {
  const seedList = Array.from({ length: seeds }, (_, i) => 3000 + i * 7919);
  // 버튼 입력 수는 판마다 흔들려 따로 더 많은 판(pressSeeds)으로 잰다(앞 seeds판은 같은 시드)
  const pressList = Array.from({ length: Math.max(seeds, pressSeeds) }, (_, i) => 3000 + i * 7919);
  const per = Object.fromEntries(['before', 'turn', 'forward', 'birthday'].map((mode) => [mode, pressList.map((sd) => playLife(sd, { mode, untilAge }).presses)]));
  const presses = Object.fromEntries(Object.entries(per).map(([k, v]) => [k, mean(v)]));
  // 판별 비율(다음 중요 순간까지 / 이전 흐름)의 표준오차 — 경계 판정용
  const ratios = per.forward.map((f, i) => f / per.before[i]);
  const rm = mean(ratios);
  const ratioSe = Math.sqrt(ratios.reduce((a, x) => a + (x - rm) ** 2, 0) / Math.max(1, ratios.length - 1) / ratios.length);
  const byStrategy = {};
  for (const key of strategies) {
    const runs = seedList.map((sd) => playLife(sd, { strategy: key, mode: 'turn', untilAge }));
    const sum = {};
    for (const r of runs) for (const [id, n] of Object.entries(r.screens)) sum[id] = (sum[id] ?? 0) + n;
    const total = runs.reduce((a, r) => a + r.total, 0);
    const top = Object.entries(sum).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([id, n]) => ({ id, mean: n / runs.length, share: n / Math.max(1, total) }));
    byStrategy[key] = {
      name: PLAY_STRATEGIES[key].name,
      screens: total / runs.length,
      top,
      maxShare: top[0]?.share ?? 0,
      maxGap: mean(runs.map((r) => r.maxGap)),
      endGap: mean(runs.map((r) => r.endGap)),
      notices: mean(runs.map((r) => r.notices)),
      // 10년 구간별: 고유 선택 평균·최소(판 중 가장 적은 판), 선택 화면 평균
      decadeUnique: runs[0].decadeUnique.map((_, d) => mean(runs.map((r) => r.decadeUnique[d]))),
      decadeUniqueMin: runs[0].decadeUnique.map((_, d) => Math.min(...runs.map((r) => r.decadeUnique[d]))),
      decadeScreens: runs[0].decadeScreens.map((_, d) => mean(runs.map((r) => r.decadeScreens[d]))),
    };
  }
  return { seeds, pressSeeds: pressList.length, untilAge, presses, ratio: presses.forward / presses.before, ratioSe, birthdayRatio: presses.birthday / presses.before, byStrategy };
}

export function formatPlayReport(r) {
  const f0 = (x) => x.toFixed(0);
  const f1 = (x) => x.toFixed(1);
  const pct = (x) => `${(x * 100).toFixed(0)}%`;
  const L = [`플레이 리포트 — 시드 ${r.seeds}개, 0→${r.untilAge}세(선택은 성향대로, 장면은 모두 탭)`];
  L.push(`버튼 입력 수: 이전 흐름 ${f0(r.presses.before)} · 기본 모드 ${f0(r.presses.turn)} · 다음 중요 순간까지 ${f0(r.presses.forward)} (이전 대비 ${pct(r.ratio)}) · 다음 생일까지 ${f0(r.presses.birthday)} (${pct(r.birthdayRatio)})`);
  for (const s of Object.values(r.byStrategy)) {
    L.push(`[${s.name}] 선택 화면 ${f0(s.screens)}회 · 한 이벤트 최대 비중 ${pct(s.maxShare)} · 고유 선택 최대 공백 ${f1(s.maxGap)}년(마지막 이후 ${f1(s.endGap)}년) · 상태 알림 ${f0(s.notices)}회`);
    L.push(`   반복 상위: ${s.top.map((t) => `${t.id.replace('evt_', '')} ${f1(t.mean)}(${pct(t.share)})`).join(' · ')}`);
    L.push(`   10년 구간 고유 선택(평균/최소): ${s.decadeUnique.map((u, d) => `${d * 10}대 ${f1(u)}/${s.decadeUniqueMin[d]}`).join(' · ')}`);
    L.push(`   10년 구간 선택 화면: ${s.decadeScreens.map((u, d) => `${d * 10}대 ${f1(u)}`).join(' · ')}`);
  }
  return L.join('\n');
}

// ── 교육 리포트(세션 6) ─────────────────────────────
// ① 시드 N개 인구: 가족 생성 + 유전 재능 + 성격 + 발달 비율 → education.simulatePath(NPC와 같은 함수)로 고교·수능·진학 경로
// ② 전략별 실제 플레이(공부형·놀기형·자동): 같은 함수를 턴마다 진행한 주인공의 결과
import { simulatePath } from '../src/engine/systems/education.js';
import { randomPersonality } from '../src/engine/gen/protagonist.js';
import { rollDev } from '../src/engine/gen/people.js';

const EDU = () => data['defs/education'];
const tierRank = (tier) => EDU().tiers.find((t) => t.id === tier)?.rank ?? 0;

export function rollEducation(seed) {
  const rng = createRng(initRngState(seed));
  const sex = rng.chance(data.balance.gen.female_ratio) ? 'F' : 'M';
  const ctx = { data, rng, has: (p) => p === 'profile.sex', select: () => sex };
  const fam = generateFamily(ctx, null);
  const parents = Object.values(fam.members).filter((m) => m.role === 'father' || m.role === 'mother');
  const talents = inheritTalents(ctx, parents, () => rng.normal(0, data.balance.family.inherit.talent_sd));
  const big5 = randomPersonality(ctx).big5;
  const dev = rollDev(ctx, data.balance.npc.value_ratio);
  const path = simulatePath(ctx, { sex, birthYear: data.balance.time.start_date.year, talents, dev, big5, city: fam.city, decile: fam.income_decile }, createRng({ a: rng.int(1, 0x7fffffff) }));
  const intel = data['defs/stats'].stats.filter((d) => d.group === 'intellect');
  return { sex, decile: fam.income_decile, path, talent: mean(intel.map((d) => talents[d.id] ?? 0)) };
}

function eduSummary(paths) {
  const n = paths.length;
  const tiers = Object.fromEntries(EDU().tiers.map((t) => [t.id, 0]));
  let college = 0;
  for (const p of paths) if (p.decision === 'enroll') { college++; tiers[p.tier]++; }
  for (const k of Object.keys(tiers)) tiers[k] /= n;
  const high = {};
  for (const p of paths) high[p.high_type] = (high[p.high_type] ?? 0) + 1 / n;
  return {
    n, college: college / n, tiers, inSeoul: tiers.sky + tiers.seoul_top + tiers.seoul, high,
    retake: paths.filter((p) => p.retakes > 0).length / n,
    // 마지막 수능에서 합격 가능한 대학이 없었던 비율(지원하지 않은 경우 = 진학 의사 없음은 decision으로 따로)
    noOffer: paths.filter((p) => p.exams.length && !p.exams.at(-1).tier).length / n,
    rank: mean(paths.map((p) => (p.decision === 'enroll' ? tierRank(p.tier) : 0))),
  };
}

/** 실제 플레이 한 판(0 → untilAge, 전략 배분) → { path, talent(시작 때 지성 계열 재능 평균) } */
function playEducation(seed, want, untilAge) {
  const game = createGame({ data });
  game.newGame({ seed });
  const talent = game.select('stats.group', 'intellect').talent;
  while (game.state.time.age < untilAge) {
    applyStrategy(game, want);
    game.nextTurn({ auto: true });
  }
  return { path: game.state.education.hero, talent };
}

const quantile = (xs, q) => {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(q * s.length))];
};

/**
 * 교육 리포트(DESIGN 13, 13.2): 인구(NPC와 같은 경로 함수) + 전략별 실제 플레이 + 재능 상위 10%·공부형
 * topSeeds: 지성 재능이 인구 상위 10%인 주인공만 골라 공부형으로 playSeeds만큼(시드를 차례로 훑는다)
 */
export function educationReport({ seeds = 10000, playSeeds = 30, topSeeds = 30, autoSeeds = playSeeds, untilAge = 21 } = {}) {
  const rows = [];
  for (let i = 0; i < seeds; i++) rows.push(rollEducation(50000 + i * 7919));
  const pop = eduSummary(rows.map((r) => r.path));
  pop.incomeCorr = pearson(rows.map((r) => r.decile), rows.map((r) => (r.path.decision === 'enroll' ? tierRank(r.path.tier) : 0)));
  pop.byDecile = Array.from({ length: 10 }, (_, d) => {
    const g = rows.filter((r) => r.decile === d + 1);
    return { college: g.filter((r) => r.path.decision === 'enroll').length / Math.max(1, g.length), inSeoul: g.filter((r) => ['sky', 'seoul_top', 'seoul'].includes(r.path.tier) && r.path.decision === 'enroll').length / Math.max(1, g.length) };
  });
  pop.talentTop10 = quantile(rows.map((r) => r.talent), 0.9);
  const top = rows.filter((r) => r.talent >= pop.talentTop10);
  pop.top10 = eduSummary(top.map((r) => r.path));
  const play = {};
  for (const key of ['study', 'play', 'auto']) {
    const games = [];
    // 자동은 인구와 ±7%p로 비교하므로 표본을 따로(autoSeeds) 크게 잡는다
    const n = key === 'auto' ? autoSeeds : playSeeds;
    for (let i = 0; i < n; i++) games.push(playEducation(2000 + i * 7919, STRATEGIES[key].want, untilAge));
    const paths = games.map((g) => g.path);
    play[key] = { name: STRATEGIES[key].name, ...eduSummary(paths), pct: mean(paths.map((p) => p.exams.at(-1)?.pct ?? 0)) };
  }
  // 재능 상위 10% + 공부형: 시작 재능으로 시드를 거른다(재능은 생성 때 정해져 공부로 바뀌지 않음)
  const topGames = [];
  for (let i = 0; topGames.length < topSeeds && i < topSeeds * 60; i++) {
    const seed = 900001 + i * 104729;
    const probe = createGame({ data });
    probe.newGame({ seed });
    if (probe.select('stats.group', 'intellect').talent < pop.talentTop10) continue;
    topGames.push(playEducation(seed, STRATEGIES.study.want, untilAge));
  }
  const topPaths = topGames.map((g) => g.path);
  play.topStudy = { name: '재능 상위 10%·공부형', ...eduSummary(topPaths), pct: mean(topPaths.map((p) => p.exams.at(-1)?.pct ?? 0)) };
  return { seeds, pop, play, playSeeds, autoSeeds, topSeeds: topGames.length };
}

export function formatEducationReport(r) {
  const pct = (x) => `${(x * 100).toFixed(1)}%`;
  const tierLine = (t) => EDU().tiers.map((d) => `${d.name} ${pct(t[d.id])}`).join(' · ');
  const P = r.pop;
  return [
    `교육 리포트 — 인구 시드 ${r.seeds}개(NPC와 같은 경로 함수) · 실제 플레이 전략별 ${r.playSeeds}판 · 재능 상위 10% 공부형 ${r.topSeeds}판`,
    `대학 진학 ${pct(P.college)} · SKY ${pct(P.tiers.sky)} · 인서울 합계 ${pct(P.inSeoul)} · 재수 ${pct(P.retake)} · 합격 없음 ${pct(P.noOffer)}`,
    `  지성 재능 상위 10%(평균 ${P.talentTop10.toFixed(1)} 이상) 인구: 진학 ${pct(P.top10.college)} · SKY ${pct(P.top10.tiers.sky)} · 인서울 ${pct(P.top10.inSeoul)}`,
    `  등급: ${tierLine(P.tiers)}`,
    `  고교: ${Object.entries(P.high).map(([k, v]) => `${EDU().high_schools.find((h) => h.id === k)?.name ?? k} ${pct(v)}`).join(' · ')}`,
    `  부모 소득분위 ↔ 대학 등급(미진학 0) 상관: ${P.incomeCorr.toFixed(3)}`,
    `  분위별 진학/인서울: ${P.byDecile.map((d, i) => `${i + 1}분위 ${Math.round(d.college * 100)}/${Math.round(d.inSeoul * 100)}`).join(' · ')}`,
    ...Object.values(r.play).map((s) => `[${s.name} ${s.n}판] 진학 ${pct(s.college)} · 인서울 ${pct(s.inSeoul)} · 평균 등급 점수 ${s.rank.toFixed(2)} · 수능 백분위 평균 ${s.pct.toFixed(1)} · 재수 ${pct(s.retake)} · 합격 없음 ${pct(s.noOffer)} · ${tierLine(s.tiers)}`),
    `  자동 − 인구: 진학 ${((r.play.auto.college - P.college) * 100).toFixed(1)}%p · 인서울 ${((r.play.auto.inSeoul - P.inSeoul) * 100).toFixed(1)}%p`,
  ].join('\n');
}

// ── 가계 리포트(세션 6.1, DESIGN 15.3): 대차대조표 구성요소 → 합산 분포 ──
//  - 시작: 게임 시작 때 부모 가구(가구주 30대 위주) — 목표 = 전 연령 목표 × 시작 가구 평균 연령 보정 계수(balance_sheet.age_coef)
//  - 전 연령: 가구주 나이를 head_age_dist로 뽑아 같은 함수로 생성 — DESIGN 15.3 표와 바로 비교
//  재벌급(약 0.01%)은 평균을 혼자 움직여서 분포 지표에서 뺀다(별도 행으로 수만 센다).
import { sheetTotals, sheetErrors, ageCoef } from '../src/engine/gen/balance-sheet.js';

function rollEconomy(seed, allAge) {
  const rng = createRng(initRngState(seed));
  const ctx = { data, rng, has: (p) => p === 'profile.sex', select: () => 'M' };
  const B = data['defs/family'].household.balance_sheet;
  let head = null;
  if (allAge) head = rng.weighted(B.head_age_dist.map(([a, weight]) => ({ a, weight }))).a + rng.float(0, 5);
  const fam = generateFamily(ctx, null, generateHousehold(ctx, {}, head != null ? { head_age: head } : {}));
  const r = rollFinances(data, rng, fam, head != null ? { head_age: head } : {});
  const t = sheetTotals(data, r.sheet.comp);
  return { cls: fam.class, income: r.summary.monthly_income / 10000, t, head: r.hh.head_age, comp: r.sheet.comp, required: r.sheet.required, rent: r.sheet.rent, errors: sheetErrors(data, r.hh, { ...r.sheet, head_age: r.hh.head_age }) };
}

const rankOf = (a) => {
  const idx = a.map((v, i) => [v, i]).sort((x, y) => x[0] - y[0]);
  const r = new Array(a.length);
  idx.forEach(([, i], j) => (r[i] = j));
  return r;
};

/** 분포 지표(억 원·비율) */
export function sheetStats(rows) {
  const n = rows.length;
  const eok = (x) => x / 10000;
  const net = rows.map((x) => x.t.net);
  const inc = rows.map((x) => x.income);
  const sorted = [...net].sort((a, b) => a - b);
  const byInc = rows.map((x, i) => [inc[i], net[i]]).sort((a, b) => a[0] - b[0]);
  const k = Math.floor(n / 5);
  const d = Math.floor(n / 10);
  const incRank = rankOf(inc);
  const netRank = rankOf(net);
  const k3 = 0.3 * n;
  return {
    n,
    assets: eok(mean(rows.map((x) => x.t.assets))),
    debts: eok(mean(rows.map((x) => x.t.debts))),
    net: eok(mean(net)),
    under1: net.filter((x) => x < 10000).length / n,
    under3: net.filter((x) => x < 30000).length / n,
    over10: net.filter((x) => x >= 100000).length / n,
    incomeTop20: eok(mean(byInc.slice(-k).map((x) => x[1]))),
    incomeBottom20: eok(mean(byInc.slice(0, k).map((x) => x[1]))),
    netTop10: eok(mean(sorted.slice(-d))),
    netBottom10: eok(mean(sorted.slice(0, d))),
    real: mean(rows.map((x) => x.t.real)) / mean(rows.map((x) => x.t.assets)),
    corr: pearson(incRank, netRank), // 순위 상관(Spearman) — 금액 상관은 꼬리에 끌려 다닌다
    corrValue: pearson(inc, net),
    // 엇갈린 조합: 소득 하위 30%인데 순자산 상위 30% / 소득 상위 30%인데 순자산 하위 30%
    lowIncomeRich: rows.filter((_, i) => incRank[i] < k3 && netRank[i] >= n - k3).length / n,
    highIncomePoor: rows.filter((_, i) => incRank[i] >= n - k3 && netRank[i] < k3).length / n,
    errors: rows.filter((x) => x.errors.length).length,
    errorSamples: rows.filter((x) => x.errors.length).slice(0, 3).map((x) => x.errors.join(' / ')),
  };
}

/** 계층 이동: 실제 게임 n판을 만든 뒤 결산(economy.settle)만 years번 — wealth(1~5)·소득분위·계층이 바뀐 비율 */
export function mobilityReport({ seeds = 1000, years = 20 } = {}) {
  let changed = 0;
  let changed2 = 0;
  let decile3 = 0;
  let yearly = 0;
  let demoted = 0;
  let elite = 0;
  for (let i = 0; i < seeds; i++) {
    const g = createGame({ data });
    g.newGame({ seed: 50000 + i * 104729 });
    const f0 = structuredClone(g.select('family.info'));
    let prev = f0.wealth;
    for (let y = 0; y < years; y++) {
      g.dispatch('economy.settle');
      const w = g.select('family.info').wealth;
      if (w !== prev) yearly++;
      prev = w;
    }
    const f = g.select('family.info');
    if (f.wealth !== f0.wealth) changed++;
    if (Math.abs(f.wealth - f0.wealth) >= 2) changed2++;
    if (Math.abs(f.income_decile - f0.income_decile) >= 3) decile3++;
    if (f0.class !== 'normal') {
      elite++;
      if (f.class === 'normal') demoted++;
    }
  }
  return { seeds, years, changed: changed / seeds, changed2: changed2 / seeds, decile3: decile3 / seeds, yearly: yearly / (seeds * years), elite, demoted };
}

export function economyReport({ seeds = 10000, mobilitySeeds = 1000 } = {}) {
  const start = [];
  const all = [];
  for (let i = 0; i < seeds; i++) {
    start.push(rollEconomy(30000 + i * 7919, false));
    all.push(rollEconomy(90000 + i * 7919, true));
  }
  const plain = (rows) => rows.filter((x) => x.cls !== 'chaebol');
  const startCoef = mean(start.map((x) => ageCoef(data, x.head)));
  const landlords = start.concat(all).filter((x) => x.required.includes('landlord'));
  return {
    seeds,
    startCoef,
    start: sheetStats(plain(start)),
    all: sheetStats(plain(all)),
    chaebol: start.length - plain(start).length + all.length - plain(all).length,
    landlords: {
      n: landlords.length,
      withRealty: landlords.filter((x) => x.comp.realty > 0 && x.rent > 0).length,
    },
    mobility: mobilitySeeds ? mobilityReport({ seeds: mobilitySeeds }) : null,
  };
}

export function formatEconomyReport(r) {
  const pct = (x) => `${(x * 100).toFixed(1)}%`;
  const e = (x) => `${x.toFixed(2)}억`;
  const row = (s) => [
    `  자산 ${e(s.assets)} · 부채 ${e(s.debts)} · 순자산 ${e(s.net)}`,
    `  순자산 1억 미만 ${pct(s.under1)} · 3억 미만 ${pct(s.under3)} · 10억 이상 ${pct(s.over10)}`,
    `  소득 상위 20% 평균 순자산 ${e(s.incomeTop20)} · 하위 20% ${e(s.incomeBottom20)}`,
    `  순자산 상위 10% 평균 ${e(s.netTop10)} · 하위 10% ${e(s.netBottom10)} · 실물자산 비중 ${pct(s.real)}`,
    `  소득↔순자산 상관(순위) ${s.corr.toFixed(3)} (금액 ${s.corrValue.toFixed(3)}) · 엇갈린 조합: 소득 하위 30%·순자산 상위 30% ${pct(s.lowIncomeRich)} / 소득 상위 30%·순자산 하위 30% ${pct(s.highIncomePoor)}`,
    `  정합성 오류 ${s.errors}건${s.errorSamples.length ? ` — ${s.errorSamples.join(' | ')}` : ''}`,
  ].join('\n');
  const m = r.mobility;
  return [
    `가계 리포트 — 시드 ${r.seeds}개 × 2 (재벌급 ${r.chaebol}가구는 분포에서 제외)`,
    `시작(연령 보정, 평균 계수 ${r.startCoef.toFixed(3)} → 목표 순자산 약 ${(4.7 * r.startCoef).toFixed(2)}억):`,
    row(r.start),
    '전 연령 환산(DESIGN 15.3 표):',
    row(r.all),
    `건물주·토지·건물형(landlord 규칙) ${r.landlords.n}가구 중 투자 부동산·임대소득 있음 ${r.landlords.withRealty}`,
    m ? `계층 이동(실제 게임 ${m.seeds}판 × 결산 ${m.years}년): wealth 바뀜 ${pct(m.changed)} · 2단계 이상 ${pct(m.changed2)} · 소득분위 3칸 이상 ${pct(m.decile3)} · 해마다 wealth 바뀌는 비율 ${pct(m.yearly)} · 지역 유지/재벌 ${m.elite}가구 중 강등 ${m.demoted}` : '',
  ].filter(Boolean).join('\n');
}

// ── 관계 리포트(세션 6.5): 사람 탭 기본 표시 인원·계기 없는 전환·라벨 분포·짝사랑·라이벌·재회 ──
const REL_TRANSITIONS = new Set(['relation_stage', 'relation_conflict', 'relation_sentiment']);
export function relationLife(seed, { ages = [10, 20, 30, 40, 60, 80] } = {}) {
  const g = createGame({ data });
  g.newGame({ seed });
  const out = { visible: {}, labels30: {}, transitions: 0, untriggered: 0, reunions: {}, rival: 0, crush: 0, peers: 0, opposite: 0,
    // 세션 6.5-2: 이별 사유·바람·발각·모임·소문·소개·부탁
    breakups: {}, cheatHero: 0, cheatPartner: 0, foundHero: 0, foundPartner: 0, circles: 0, rumors: { pos: 0, neg: 0, other: 0 }, introductions: 0, favors: 0, granted: 0 };
  g.on('romance_breakup', (p) => { out.breakups[p.reason] = (out.breakups[p.reason] ?? 0) + 1; });
  g.on('cheating_started', (p) => { p.by === 'hero' ? out.cheatHero++ : out.cheatPartner++; });
  g.on('cheating_discovered', (p) => { p.by === 'hero' ? out.foundHero++ : out.foundPartner++; });
  g.on('circle_opened', () => { out.circles++; });
  g.on('rumor_started', (p) => { if (p.about === 'hero') p.tone > 0 ? out.rumors.pos++ : p.tone < 0 ? out.rumors.neg++ : 0; else out.rumors.other++; });
  g.on('favor_asked', (p) => { out.favors++; if (p.granted) out.granted++; });
  g.on('log_added', (e) => { if (e.type === 'circle_introduction') out.introductions++; });
  let lastTurn = -1;
  const scan = () => {
    for (const e of g.state.log) {
      if (e.turn <= lastTurn) continue;
      if (REL_TRANSITIONS.has(e.type)) {
        out.transitions++;
        if (!e.turning_point?.cause) out.untriggered++;
      }
      if (e.type === 'relation_reunion') out.reunions[e.trigger] = (out.reunions[e.trigger] ?? 0) + 1;
    }
    lastTurn = g.state.turn - 1;
  };
  for (const age of ages) {
    g.runUntil((s) => { scan(); return s.time.age >= age; }, { maxTurns: 100000 });
    const b = g.select('relations.board');
    out.visible[age] = Object.keys(b.labels).length;
    if (age === 30) {
      for (const l of Object.values(b.labels)) out.labels30[l] = (out.labels30[l] ?? 0) + 1;
      const sex = g.select('profile.sex');
      for (const [id, r] of Object.entries(g.state.relations.people)) {
        if (g.select('npc.role', id)?.group === 'family') continue;
        out.peers++;
        if (r.sentiment === 'rival') out.rival++;
        if (g.select('npc.brief', id)?.gender !== sex) {
          out.opposite++;
          if (r.romance_peak && r.romance_peak !== 'none' && g.select('relations.oneSided', id)) out.crush++;
        }
      }
    }
  }
  scan();
  return out;
}

/**
 * 주인공 바람·발각 표본(세션 7-1, review-6.5 항목 10): 관계 리포트 8판으로는 주인공 바람이 1건뿐이라 발각 0이 나왔다 → 판을 늘려 따로 센다.
 * 반환 { seeds, cheats, found, endedHidden, share } — share = 발각 / 바람
 */
export function heroCheatReport({ seeds = 24, untilAge = 45 } = {}) {
  let cheats = 0;
  let found = 0;
  for (let i = 0; i < seeds; i++) {
    const g = createGame({ data });
    g.newGame({ seed: 7919 * (i + 1) });
    g.on('cheating_started', (p) => { if (p.by === 'hero') cheats++; });
    g.on('cheating_discovered', (p) => { if (p.by === 'hero') found++; });
    g.runUntil((st) => st.time.age >= untilAge, { maxTurns: 100000 });
  }
  return { seeds, cheats, found, share: cheats ? found / cheats : 0 };
}

export function relationReport({ seeds = 40 } = {}) {
  const lives = Array.from({ length: seeds }, (_, i) => relationLife(70000 + i * 104729));
  const ages = Object.keys(lives[0].visible).map(Number);
  const labels = {};
  for (const l of lives) for (const [k, v] of Object.entries(l.labels30)) labels[k] = (labels[k] ?? 0) + v;
  const reunions = {};
  for (const l of lives) for (const [k, v] of Object.entries(l.reunions)) reunions[k] = (reunions[k] ?? 0) + v;
  const sum = (f) => lives.reduce((a, l) => a + f(l), 0);
  return {
    seeds,
    visible: Object.fromEntries(ages.map((a) => [a, mean(lives.map((l) => l.visible[a]))])),
    visibleRange30: [Math.min(...lives.map((l) => l.visible[30])), Math.max(...lives.map((l) => l.visible[30]))],
    // 30살 평균의 표준오차(판 사이 표준편차 / √판 수) — 경계 판정용
    visibleSe30: (() => { const v = lives.map((l) => l.visible[30]); const m = mean(v); return Math.sqrt(v.reduce((a, x) => a + (x - m) ** 2, 0) / Math.max(1, v.length - 1) / v.length); })(),
    transitions: sum((l) => l.transitions),
    untriggered: sum((l) => l.untriggered),
    labels,
    rivalRate: sum((l) => l.rival) / Math.max(1, sum((l) => l.peers)),
    rivalLives: lives.filter((l) => l.rival > 0).length / seeds,
    crushRate: sum((l) => l.crush) / Math.max(1, sum((l) => l.opposite)),
    crushLives: lives.filter((l) => l.crush > 0).length / seeds,
    reunionsPerLife: sum((l) => Object.values(l.reunions).reduce((a, b) => a + b, 0)) / seeds,
    reunions,
    breakups: lives.reduce((acc, l) => { for (const [k, v] of Object.entries(l.breakups)) acc[k] = (acc[k] ?? 0) + v; return acc; }, {}),
    perLife: Object.fromEntries(['cheatHero', 'cheatPartner', 'foundHero', 'foundPartner', 'circles', 'introductions', 'favors', 'granted'].map((k) => [k, sum((l) => l[k]) / seeds])),
    rumors: { pos: sum((l) => l.rumors.pos) / seeds, neg: sum((l) => l.rumors.neg) / seeds, other: sum((l) => l.rumors.other) / seeds },
  };
}

/** 전략별 연애(0→untilAge): 판당 연인·이별·바람(주인공/상대)·발각, 연애 중 기간 비율 — 6.5-2 리포트 */
export function romanceByStrategy({ seeds = 8, untilAge = 50 } = {}) {
  const out = {};
  for (const [key, st] of Object.entries(STRATEGIES)) {
    const t = { lovers: 0, breakups: 0, cheatHero: 0, cheatPartner: 0, foundHero: 0, foundPartner: 0, adult: 0, dating: 0 };
    for (let i = 0; i < seeds; i++) {
      const g = createGame({ data });
      g.newGame({ seed: 90000 + i * 7919 });
      g.on('log_added', (e) => { if (e.type === 'relation_stage' && e.id === 'romance' && e.to === 'lover') t.lovers++; });
      g.on('romance_breakup', () => { t.breakups++; });
      g.on('cheating_started', (p) => { p.by === 'hero' ? t.cheatHero++ : t.cheatPartner++; });
      g.on('cheating_discovered', (p) => { p.by === 'hero' ? t.foundHero++ : t.foundPartner++; });
      while (g.state.time.age < untilAge) {
        applyStrategy(g, st.want);
        g.nextTurn({ auto: true });
        for (const p of [...g.select('events.pending')]) g.dispatch('events.auto', { uid: p.uid });
        if (g.state.time.age >= 18) { t.adult++; if (['dating', 'engaged', 'married'].some((f) => g.state.flags.includes(f))) t.dating++; }
      }
    }
    out[key] = { name: st.name, ...Object.fromEntries(Object.entries(t).filter(([k]) => !['adult', 'dating'].includes(k)).map(([k, v]) => [k, v / seeds])), datingShare: t.dating / Math.max(1, t.adult) };
  }
  return { seeds, untilAge, byStrategy: out };
}

export function formatRomanceByStrategy(r) {
  const f = (x) => x.toFixed(2);
  return [`전략별 연애 (시드 ${r.seeds}개, 0→${r.untilAge}세, 판당)`,
    ...Object.values(r.byStrategy).map((s) => `  ${s.name}: 연인 ${f(s.lovers)} · 이별 ${f(s.breakups)} · 바람(주인공 ${f(s.cheatHero)}/상대 ${f(s.cheatPartner)}) · 발각(주인공 ${f(s.foundHero)}/상대 ${f(s.foundPartner)}) · 연애 중 ${(s.datingShare * 100).toFixed(0)}%`)].join('\n');
}

export function formatRelationReport(r) {
  const pct = (x) => `${(x * 100).toFixed(1)}%`;
  const top = Object.entries(r.labels).sort((a, b) => b[1] - a[1]).slice(0, 14).map(([k, v]) => `${k} ${(v / r.seeds).toFixed(1)}`).join(' · ');
  return [
    `관계 리포트 (시드 ${r.seeds}개)`,
    `사람 탭 기본 표시 인원(평균): ${Object.entries(r.visible).map(([a, v]) => `${a}살 ${v.toFixed(1)}`).join(' · ')} — 30살 범위 ${r.visibleRange30.join('~')}`,
    `전환 ${r.transitions}건 중 계기 없는 전환 ${r.untriggered}건 (${pct(r.untriggered / Math.max(1, r.transitions))})`,
    `30살 라벨 분포(판당): ${top}`,
    `라이벌: 아는 사람 중 ${pct(r.rivalRate)}, 라이벌이 있는 판 ${pct(r.rivalLives)} · 짝사랑(연애 감정 있었던 이성 중 한쪽만): ${pct(r.crushRate)}, 있는 판 ${pct(r.crushLives)}`,
    `재회: 판당 ${r.reunionsPerLife.toFixed(1)}회 (${Object.entries(r.reunions).map(([k, v]) => `${k} ${v}`).join(' · ')})`,
    `이별 사유(전체 판 합): ${Object.entries(r.breakups).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join(' · ') || '없음'}`,
    `판당: 바람 주인공 ${r.perLife.cheatHero.toFixed(2)} / 상대 ${r.perLife.cheatPartner.toFixed(2)} · 발각 주인공 ${r.perLife.foundHero.toFixed(2)} / 상대 ${r.perLife.foundPartner.toFixed(2)} · 모임 ${r.perLife.circles.toFixed(1)} · 소개 ${r.perLife.introductions.toFixed(1)} · 부탁 ${r.perLife.favors.toFixed(1)}(들어줌 ${r.perLife.granted.toFixed(1)})`,
    `내 소문(판당): 좋은 ${r.rumors.pos.toFixed(1)} · 나쁜 ${r.rumors.neg.toFixed(1)} · 순(좋은−나쁜) ${(r.rumors.pos - r.rumors.neg).toFixed(1)} · 남의 소문 ${r.rumors.other.toFixed(1)}`,
  ].join('\n');
}

// ── 직업 리포트(세션 7②, DESIGN 14.11): 자동 진행 인생에서 취업·첫 직장·이직·연봉, 사이클 함수로 은행 직급 나이·창업 생존 ──
import * as Career from '../src/engine/jobs/career.js';
import { createRng, normalizeSeed } from '../src/engine/core/rng.js';

const monthsBetween = (a, b) => (b.year - a.year) * 12 + (b.month - a.month) + (b.day - a.day) / 30;
const median = (xs) => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[Math.floor(s.length / 2)] : null; };
const EMP_RANK = { public: 4, large: 4, hospital: 3, school: 4, firm: 3, team: 2, mid: 2, startup: 2, small: 1, self: 1, platform: 0 };

/** 한 인생(자동) → 직업 지표 */
export function careerLife(seed, { untilAge = 45 } = {}) {
  const g = createGame({ data });
  g.newGame({ seed });
  const out = { seed, seekStart: null, firstJob: null, firstAge: null, firstEmployer: null, firstEnd: null, jobs: 0, quits: {}, employedAt: {}, payAt: {}, nonWageAt40: null, level: null, tier: null, track: null, prep: null, examPass: null, evals: {} };
  g.on('work_status_changed', (p) => { if (p.to === 'job_seeking' && !out.seekStart && !out.firstJob) out.seekStart = { ...g.state.time.date }; });
  g.on('job_started', (p) => {
    out.jobs++;
    if (out.firstJob && !out.firstEnd) out.firstEnd = { ...g.state.time.date }; // 바로 옮긴 이직(move)도 첫 직장의 끝
    if (!out.firstJob) { out.firstJob = { ...g.state.time.date }; out.firstAge = g.state.time.age; out.firstEmployer = g.state.jobs.job?.employer_type ?? null; out.firstJobId = p.job; }
  });
  g.on('job_ended', (p) => {
    out.quits[p.reason] = (out.quits[p.reason] ?? 0) + 1;
    if (!out.firstEnd && out.firstJob) out.firstEnd = { ...g.state.time.date };
  });
  g.on('job_prep_changed', (p) => { if (p.on && !out.examPass) out.prep = { ...g.state.time.date }; });
  g.on('job_exam', (p) => { if (p.pass && out.prep && !out.examPass) out.examPass = monthsBetween(out.prep, g.state.time.date); });
  g.on('job_evaluated', (p) => { out.evals[p.grade] = (out.evals[p.grade] ?? 0) + 1; });
  g.on('edu_track', (p) => { out.track ??= p.track; });
  // 생활 시스템(세션 7③): 군 복무·독립·주거 선택·첫 집·순자산·번아웃
  out.sex = g.state.profile?.sex ?? null;
  out.moveChoices = [];
  g.on('home_choice', (p) => { if (p.kind === 'move') out.moveChoices.push(p.choice); });
  for (const age of [27, 30, 35, 40, untilAge]) {
    g.runUntil((s) => s.time.age >= age, { maxTurns: 100000, auto: true });
    if (age === 30) out.date30 = { ...g.state.time.date };
    const rec = g.state.jobs.job;
    out.employedAt[age] = !!rec || (g.state.partTime?.jobs?.length ?? 0) > 0;
    // 고용 지표 구분(14.17-8): 상용·단기(시간형 본업·알바만)·비임금
    (out.kindAt ??= {})[age] = rec ? g.select('jobs.employmentKind') : (g.state.partTime?.jobs?.length ?? 0) > 0 ? 'short' : null;
    if (rec) out.payAt[age] = rec.pay ?? g.select('jobs.card')?.salary ?? null;
    if (age === 40) out.nonWageAt40 = rec ? ['self', 'platform'].includes(rec.employer_type) : null;
  }
  const h = g.state.education?.hero;
  out.tier = h?.decision === 'enroll' ? h.tier ?? null : null;
  const mil = g.ctx.has('military.summary') ? g.select('military.summary') : null;
  out.military = mil ? { kind: mil.kind, plan: mil.plan } : null;
  const hs = g.ctx.has('housing.summary') ? g.select('housing.summary') : null;
  out.independentAge = hs?.independent_age ?? null;
  out.firstOwnAge = hs?.first_own_age ?? null;
  out.netWorth = g.ctx.has('money.netWorth') ? g.select('money.netWorth') : null;
  out.burnoutPeak = g.ctx.has('health.burnoutPeak') ? g.select('health.burnoutPeak') : null;
  out.chronic = g.ctx.has('health.conditions') ? g.select('health.conditions').filter((c) => c.kind === 'chronic').length : null;
  out.supportAge = g.ctx.has('money.first') ? g.select('money.first').support_age : null;
  out.creditAge = g.ctx.has('money.first') ? g.select('money.first').credit_age : null;
  return out;
}

/** 생활 리포트(세션 7③): 직업 리포트와 같은 판(lives)에서 */
export function lifeReport(lives) {
  const count = (xs) => xs.reduce((a, x) => ((a[x] = (a[x] ?? 0) + 1), a), {});
  const men = lives.filter((l) => l.sex === 'M');
  const nw = lives.map((l) => l.netWorth).filter((x) => x != null).sort((a, b) => a - b);
  const q = (p) => nw[Math.min(nw.length - 1, Math.floor(nw.length * p))] ?? null;
  const indep = lives.map((l) => l.independentAge).filter((x) => x != null);
  const own = lives.map((l) => l.firstOwnAge).filter((x) => x != null);
  return {
    n: lives.length, men: men.length,
    militaryKind: count(men.map((l) => l.military?.kind ?? 'none')),
    militaryPlan: count(men.filter((l) => l.military?.plan).map((l) => l.military.plan)),
    independent: indep.length / lives.length, independentAge: { median: median(indep), p25: [...indep].sort((a, b) => a - b)[Math.floor(indep.length * 0.25)] ?? null, p75: [...indep].sort((a, b) => a - b)[Math.floor(indep.length * 0.75)] ?? null },
    moveChoices: count(lives.flatMap((l) => l.moveChoices)),
    owned: own.length / lives.length, firstOwnAge: median(own),
    netWorth: { p10: q(0.1), median: q(0.5), p90: q(0.9), under1: nw.filter((x) => x < 10000).length / (nw.length || 1), n: nw.length },
    burnout: lives.filter((l) => (l.burnoutPeak ?? 0) >= 2).length / lives.length,
    burnoutAny: lives.filter((l) => (l.burnoutPeak ?? 0) >= 1).length / lives.length,
    chronic: lives.filter((l) => (l.chronic ?? 0) > 0).length / lives.length,
    support: lives.filter((l) => l.supportAge != null).length / lives.length,
    credit: lives.filter((l) => l.creditAge != null).length / lives.length,
  };
}

export function formatLifeReport(r) {
  const obj = (o) => Object.entries(o).map(([k, v]) => `${k} ${v}`).join(' · ') || '-';
  return [
    `생활 리포트(세션 7③) — 직업 리포트와 같은 ${r.n}판(남 ${r.men})`,
    `병역: ${obj(r.militaryKind)} · 입대 시기 ${obj(r.militaryPlan)}`,
    `독립: ${pctTxt(r.independent)} · 나이 중앙 ${r.independentAge.median ?? '-'} (p25 ${r.independentAge.p25 ?? '-'} · p75 ${r.independentAge.p75 ?? '-'}) (참고: 20~34세 부모 동거 약 50~60%)`,
    `근무지 변경 때 주거 선택: ${obj(r.moveChoices)}`,
    `첫 내 집: ${pctTxt(r.owned)} · 나이 중앙 ${r.firstOwnAge ?? '-'} (참고: 생애 첫 주택 구입 평균 30대 후반)`,
    `45살 개인 순자산(만 원): p10 ${r.netWorth.p10} · 중앙 ${r.netWorth.median} · p90 ${r.netWorth.p90} · 1억 미만 ${pctTxt(r.netWorth.under1)} (n=${r.netWorth.n})`,
    `번아웃(2단계 이상) 경험 ${pctTxt(r.burnout)} · 지침 이상 ${pctTxt(r.burnoutAny)} · 만성 질환 ${pctTxt(r.chronic)} · 부모 지원 받음 ${pctTxt(r.support)} · 신용대출 ${pctTxt(r.credit)}`,
  ].join('\n');
}

function corr(xs, ys) {
  const n = xs.length, mx = xs.reduce((a, b) => a + b, 0) / n, my = ys.reduce((a, b) => a + b, 0) / n;
  let sxy = 0, sx = 0, sy = 0;
  for (let i = 0; i < n; i++) { sxy += (xs[i] - mx) * (ys[i] - my); sx += (xs[i] - mx) ** 2; sy += (ys[i] - my) ** 2; }
  return sx && sy ? sxy / Math.sqrt(sx * sy) : 0;
}

/** 은행원 직급 도달 나이(사이클 함수, 입행 26살·실력 정규분포) */
export function bankRankAges({ seeds = 2000, entryAge = 26 } = {}) {
  const job = data.jobs.jobs.find((j) => j.id === 'job_banker');
  const emp = data['defs/employers'].list.find((e) => e.id === 'emp_bank_hanul');
  const ages = {};
  const final = {};
  for (let s = 0; s < seeds; s++) {
    const rng = createRng({ a: normalizeSeed(`bank:${s}`) });
    const coreZ = rng.normal(0, 1);
    const rec = { job: job.id, rank: 'clerk', rank_years: 0, employer_type: 'large', dept: '가계금융팀', evals: [] };
    for (let y = 1; entryAge + y <= 60; y++) {
      const res = Career.careerYear(data, { job, rec, age: entryAge + y, years: y, year: y, cycle: 'normal', rng, coreZ, workZ: 0, conscZ: rng.normal(0, 0.5), bossZ: 0, employer: emp });
      if (res.promoted) (ages[res.promoted] ??= []).push(entryAge + y);
      if (res.quit && res.quit !== 'retire') break; // 구조조정으로 나간 사람은 거기서 끝
      if (res.quit) break;
    }
    final[rec.rank] = (final[rec.rank] ?? 0) + 1;
  }
  return { median: Object.fromEntries(Object.entries(ages).map(([k, v]) => [k, median(v)])), reach: Object.fromEntries(Object.entries(ages).map(([k, v]) => [k, v.length / seeds])), final };
}

/** 창업(카페) 5년 생존율(사이클 함수, 경기 섞음) */
export function startupSurvival({ seeds = 4000, jobId = 'job_cafe_owner' } = {}) {
  const job = data.jobs.jobs.find((j) => j.id === jobId);
  const cycles = ['boom', 'normal', 'normal', 'recession'];
  let alive5 = 0;
  for (let s = 0; s < seeds; s++) {
    const rng = createRng({ a: normalizeSeed(`startup:${s}`) });
    const coreZ = rng.normal(0, 1);
    const rec = { job: job.id, rank: Career.ladderOf(data, job).ranks[0].id, rank_years: 0, employer_type: 'self', evals: [] };
    let ok = true;
    for (let y = 1; y <= 5; y++) {
      const res = Career.careerYear(data, { job, rec, age: 35 + y, years: y, year: y, cycle: rng.pick(cycles), rng, coreZ, employer: null });
      if (res.quit) { ok = false; break; }
    }
    if (ok) alive5++;
  }
  return alive5 / seeds;
}

/** 14.11 직업 리포트 */
export function careerReport({ seeds = 40, untilAge = 45 } = {}) {
  const lives = [];
  for (let s = 1; s <= seeds; s++) lives.push(careerLife(7000 + s, { untilAge }));
  const share = (f, base = lives) => (base.length ? base.filter(f).length / base.length : 0);
  const waits = lives.filter((l) => l.seekStart && l.firstJob).map((l) => Math.max(0, monthsBetween(l.seekStart, l.firstJob)));
  // 청년층 부가조사처럼 15~29세 기준: 30살 전에 시작한 첫 직장의 근속(30살에서 자름, 다니는 중이면 30살까지)
  const tenure = lives.filter((l) => l.firstJob && l.firstAge < 30).map((l) => {
    const end = l.firstEnd && monthsBetween(l.firstEnd, l.date30) > 0 ? l.firstEnd : l.date30;
    return Math.max(0, monthsBetween(l.firstJob, end));
  });
  const withFirst = lives.filter((l) => l.firstEmployer);
  const tiers = data['defs/education'].tiers.map((t) => t.id);
  const eduX = withFirst.map((l) => (l.tier ? tiers.length - tiers.indexOf(l.tier) : 0)); // 대학 서열(고졸 0)
  const empY = withFirst.map((l) => EMP_RANK[l.firstEmployer] ?? 1);
  const pays40 = lives.map((l) => l.payAt[40]).filter((x) => x != null);
  const evals = lives.reduce((a, l) => { for (const [k, v] of Object.entries(l.evals)) a[k] = (a[k] ?? 0) + v; return a; }, {});
  const evalN = Object.values(evals).reduce((a, b) => a + b, 0) || 1;
  const quits = lives.reduce((a, l) => { for (const [k, v] of Object.entries(l.quits)) a[k] = (a[k] ?? 0) + v; return a; }, {});
  return {
    seeds, untilAge, lives,
    employed27: share((l) => l.employedAt[27]),
    employed35: share((l) => l.employedAt[35]),
    // 27세 고용 구분(14.17-8): 상용 · 단기(시간형 본업·알바) · 비임금
    kind27: { regular: share((l) => l.kindAt?.[27] === 'regular'), short: share((l) => l.kindAt?.[27] === 'short'), self: share((l) => l.kindAt?.[27] === 'self') },
    everJob: share((l) => l.firstJob),
    firstWait: { mean: waits.length ? waits.reduce((a, b) => a + b, 0) / waits.length : null, median: median(waits), n: waits.length },
    firstAge: median(lives.filter((l) => l.firstAge).map((l) => l.firstAge)),
    firstTenure: { median: median(tenure), mean: tenure.length ? tenure.reduce((a, b) => a + b, 0) / tenure.length : null },
    nonWage40: share((l) => l.nonWageAt40 === true, lives.filter((l) => l.nonWageAt40 != null)),
    firstSmall: share((l) => ['small', 'platform', 'self'].includes(l.firstEmployer), withFirst),
    eduEmployerCorr: withFirst.length > 3 ? corr(eduX, empY) : 0,
    prepMonths: median(lives.map((l) => l.examPass).filter((x) => x != null)),
    prepMean: (() => { const x = lives.map((l) => l.examPass).filter((v) => v != null); return x.length ? x.reduce((a, b) => a + b, 0) / x.length : null; })(),
    prepN: lives.filter((l) => l.examPass != null).length,
    trackRate: share((l) => l.track),
    pay40: { median: median(pays40), p10: [...pays40].sort((a, b) => a - b)[Math.floor(pays40.length * 0.1)] ?? null, p90: [...pays40].sort((a, b) => a - b)[Math.floor(pays40.length * 0.9)] ?? null, n: pays40.length },
    jobsPerLife: lives.reduce((a, l) => a + l.jobs, 0) / lives.length,
    quits,
    evalN,
    evalShare: Object.fromEntries(['S', 'A', 'B', 'C', 'D'].map((k) => [k, (evals[k] ?? 0) / evalN])),
    bank: bankRankAges(),
    startup5: startupSurvival(),
  };
}

const pctTxt = (x) => `${(x * 100).toFixed(1)}%`;
export function formatCareerReport(r) {
  return [
    `직업 리포트(14.11) — 자동 진행 ${r.seeds}판 0→${r.untilAge}세`,
    `고용(본업·알바): 27살 ${pctTxt(r.employed27)} · 35살 ${pctTxt(r.employed35)} · 본업 경험 ${pctTxt(r.everJob)} (목표: 25~29세 고용률 71.8%, 2025)`,
    `첫 취업까지: 평균 ${r.firstWait.mean?.toFixed(1)}개월 · 중앙 ${r.firstWait.median?.toFixed(1)}개월(n=${r.firstWait.n}) · 첫 직장 나이 중앙 ${r.firstAge} (목표 11.3개월, 2025.5 청년층 부가조사)`,
    `첫 직장 근속: 중앙 ${r.firstTenure.median?.toFixed(1)}개월 · 평균 ${r.firstTenure.mean?.toFixed(1)}개월 (15~29세 기준 — 30살에서 자름, 목표 평균 18.4개월) · 한 인생 직장 수 ${r.jobsPerLife.toFixed(2)}`,
    `비임금(자영업·플랫폼) 40살 ${pctTxt(r.nonWage40)} (목표 22.6%, 2025.8) · 첫 직장 소기업·플랫폼·자영 ${pctTxt(r.firstSmall)}`,
    `학력 ↔ 첫 고용처 규모 상관 ${r.eduEmployerCorr.toFixed(2)} (목표 양의 상관 0.2~0.6)`,
    `시험 준비 → 합격 평균 ${r.prepMean?.toFixed(1) ?? '-'} · 중앙 ${r.prepMonths?.toFixed(1) ?? '-'}개월(n=${r.prepN}) (목표 평균 17~20개월, 시험은 해마다 한 번) · 전문 트랙 진입 ${pctTxt(r.trackRate)}`,
    `40살 연봉(본업): 중앙 ${r.pay40.median}만 · p10 ${r.pay40.p10} · p90 ${r.pay40.p90} (n=${r.pay40.n}) (참고: 임금근로자 월평균 360.6만 원, 2025)`,
    `인사평가: ${Object.entries(r.evalShare).map(([k, v]) => `${k} ${pctTxt(v)}`).join(' · ')} · 퇴사 사유 ${Object.entries(r.quits).map(([k, v]) => `${k} ${v}`).join(' · ')}`,
    `은행 직급 도달 나이(중앙): ${Object.entries(r.bank.median).map(([k, v]) => `${Career.rankName(data, 'bank', k)} ${v}(${pctTxt(r.bank.reach[k])})`).join(' · ')}`,
    `카페 창업 5년 생존 ${pctTxt(r.startup5)} (목표: 숙박·음식점 약 20%, 전체 신생기업 36.5%)`,
  ].join('\n');
}

// ── 세션 7④ 소득 리포트: DESIGN 14.17 연봉 기준표 대비 직급·근속별 연 소득 분포(사이클 함수 careerYear, 실력 정규분포) ──
/** 기준표 사례: ranks = 직급별 [P10 근처, P90 근처, 중심?], years = 근속 연차별 [하단, 상단, 중심?](0 = 입사 연봉 — 초임·인턴처럼 첫해 뒤 바로 바뀌는 값). statutory = 법정 산식(±10%) */
export const INCOME_CASES = [
  { id: '시중은행', job: 'job_banker', employer: 'emp_bank_hanul', ranks: { clerk: [7000, 8000], assistant_manager: [9000, 11000], manager: [12000, 14000], deputy_gm: [16000, 19000, 18000], team_leader: [19000, 22000], branch_manager: [22000, 25000] } },
  { id: '대기업 최상위 사원', job: 'job_office_large', employer: 'emp_corp_saebit', ranks: { staff: [7000, 9000] } },
  { id: '대기업 일반 사원', job: 'job_office_large', employer: 'emp_corp_haneul', ranks: { staff: [5000, 5500] } },
  { id: '중견 사원', job: 'job_office_large', employer: 'emp_corp_dongbang', ranks: { staff: [3750, 4125] } },
  { id: '중소 사원', job: 'job_office_large', employer: 'emp_corp_mirae_parts', ranks: { staff: [2800, 3300] } },
  { id: '개발자 대형 IT', job: 'job_developer', employer: 'emp_corp_naver', years: { 1: [5500, 7000], 5: [8000, 10000], 10: [10000, 15000] } },
  { id: '개발자 중소', job: 'job_developer', employer: 'emp_corp_chuncheon_web', years: { 1: [3200, 3800], 10: [6000, 7500] } },
  { id: '생산직 대기업', job: 'job_factory', employer: 'emp_corp_saebit', years: { 1: [6000, 7000], 15: [9000, 12000] } },
  { id: '생산직 중소', job: 'job_factory', employer: 'emp_corp_mirae_parts', years: { 1: [3000, 3500], 15: [4500, 5500] } },
  { id: '공기업', job: 'job_public_corp', employer: 'emp_public_power', years: { 1: [4700, 4700], 16: [9600, 9600] } },
  { id: '9급 공무원', job: 'job_civil9', employer: 'emp_public_city_hall', statutory: true, years: { 0: [3300, 3500] } },
  { id: '의사 상급종합', job: 'job_doctor', employer: 'emp_hosp_hanmaeum', years: { 0: [6800, 7000] }, ranks: { resident: [7300, 8000], specialist: [18000, 22000] } },
  { id: '의사 종합병원', job: 'job_doctor', employer: 'emp_hosp_saesoon', ranks: { specialist: [22000, 28000] } },
  { id: '의사 병원급', job: 'job_doctor', employer: 'emp_hosp_regional', ranks: { specialist: [30000, 40000] } },
  { id: '간호사 상급종합', job: 'job_nurse', employer: 'emp_hosp_hanmaeum', years: { 1: [4800, 5000] }, ranks: { head_nurse: [8000, 9000] } },
  { id: '간호사 종합·병원급', job: 'job_nurse', employer: 'emp_hosp_local_jeonju', years: { 1: [3000, 3600] } },
  { id: '근무약사', job: 'job_pharmacist', employer: 'emp_pharmacy_wonju', ranks: { employed_pro: [6000, 8000] } },
  { id: '변호사 대형 로펌', job: 'job_lawyer', employer: 'emp_law_kimchang', years: { 1: [14000, 17000] }, ranks: { partner: [50000, 100000] } },
  { id: '변호사 중소 로펌', job: 'job_lawyer', employer: 'emp_law_small_jeonju', years: { 1: [6000, 8500] } },
  { id: '사내변호사', job: 'job_lawyer', employer: 'emp_law_inhouse', years: { 1: [7000, 10000] } },
  { id: '회계사 빅4', job: 'job_accountant', employer: 'emp_account_samil', years: { 1: [5500, 6500] } },
  { id: '회계사 중소', job: 'job_accountant', employer: 'emp_account_local_pohang', years: { 1: [4000, 4800] } },
  { id: '교수', job: 'job_professor', employer: 'emp_univ_chungnam', ranks: { assistant_prof: [7000, 9000], associate_prof: [9000, 11000], full_prof: [11000, 15000] } },
  { id: '디자이너 중소', job: 'job_designer', employer: 'emp_corp_incheon_design', years: { 1: [2800, 3500] } },
  { id: '디자이너 대기업', job: 'job_designer', employer: 'emp_corp_kakao', years: { 1: [5000, 6000] } },
  { id: '요리사', job: 'job_cook', employer: 'emp_shop_jeju_cook', ranks: { crew: [2700, 3200], store_manager: [4500, 6000] } },
  { id: '미용사', job: 'job_hairdresser', employer: 'emp_shop_gumi_hair', ranks: { crew: [2400, 2800], senior_crew: [3500, 6000] } },
];

import { firstSalary } from '../src/engine/jobs/entry.js';
const quant = (xs, p) => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[Math.min(s.length - 1, Math.floor(s.length * p))] : null; };

/** 사례 하나 → { ranks: { id: { p10, p50, p90, n } }, years: { y: {...} } } */
export function incomeCase(c, { seeds = 600, entryAge = 27, maxYears = 32 } = {}) {
  const job = data.jobs.jobs.find((j) => j.id === c.job);
  const emp = data['defs/employers'].list.find((e) => e.id === c.employer);
  const lad = Career.ladderOf(data, job);
  const byRank = {};
  const byYear = {};
  for (let s = 0; s < seeds; s++) {
    const rng = createRng({ a: normalizeSeed(`income:${c.id}:${s}`) });
    const coreZ = rng.normal(0, 1);
    const rec = { job: job.id, employer: emp.id, rank: lad.ranks[0].id, rank_years: 0, employer_type: emp.type, dept: emp.depts?.[0] ?? null, evals: [] };
    (byYear[0] ??= []).push(firstSalary(data, job, emp, lad.ranks[0].id)); // 입사 연봉(공고) = 0년차
    for (let y = 1; y <= maxYears && entryAge + y < 62; y++) {
      const res = Career.careerYear(data, { job, rec, age: entryAge + y, years: y, year: y, cycle: 'normal', rng, coreZ, workZ: 0, conscZ: rng.normal(0, 0.5), bossZ: 0, employer: emp });
      if (res.pay != null) {
        (byRank[rec.rank] ??= []).push(res.pay);
        (byYear[y] ??= []).push(res.pay);
      }
      if (res.quit) break;
    }
  }
  const dist = (xs) => ({ p10: quant(xs, 0.1), p50: quant(xs, 0.5), p90: quant(xs, 0.9), n: xs.length });
  return {
    ranks: Object.fromEntries(Object.keys(c.ranks ?? {}).map((r) => [r, dist(byRank[r] ?? [])])),
    years: Object.fromEntries(Object.keys(c.years ?? {}).map((y) => [y, dist(byYear[y] ?? [])])),
    curve: Object.fromEntries(CURVE_YEARS.map((y) => [y, quant(byYear[y] ?? [], 0.5)])),
  };
}

/** 근속 곡선 표본 연차(지시서: 1·5·10·20·30년차) */
export const CURVE_YEARS = [1, 5, 10, 20, 30];

/** 기준 판정: P50 vs 중심 ±tol(법정 ±10%), P10·P90 vs 범위 양끝 ±30%(범위가 한 점이면 P50만) */
export function incomeCheck(c, r, { tol = 0.2, tolStat = 0.1, tolTail = 0.3 } = {}) {
  const out = [];
  const one = (label, [lo, hi, center], d) => {
    const mid = center ?? (lo + hi) / 2;
    const t = c.statutory ? tolStat : tol;
    const fails = [];
    if (!d.n) fails.push('표본 없음');
    else {
      if (Math.abs(d.p50 / mid - 1) > t) fails.push(`P50 ${d.p50} (기준 ${mid} ±${t * 100}%)`);
      if (hi > lo && Math.abs(d.p10 / lo - 1) > tolTail) fails.push(`P10 ${d.p10} (기준 ${lo} ±${tolTail * 100}%)`);
      if (hi > lo && Math.abs(d.p90 / hi - 1) > tolTail) fails.push(`P90 ${d.p90} (기준 ${hi} ±${tolTail * 100}%)`);
    }
    out.push({ case: c.id, label, target: [lo, hi, center ?? null], ...d, ok: !fails.length, fails });
  };
  for (const [rank, t] of Object.entries(c.ranks ?? {})) one(rank, t, r.ranks[rank]);
  for (const [y, t] of Object.entries(c.years ?? {})) one(`${y}년차`, t, r.years[y]);
  return out;
}

/** 반환 { rows: 기준 판정 행, curves: [{ case, curve: { 연차: P50 } }] } */
export function incomeReport(opts) {
  const rows = [];
  const curves = [];
  for (const c of INCOME_CASES) {
    const r = incomeCase(c, opts);
    rows.push(...incomeCheck(c, r));
    curves.push({ case: c.id, curve: r.curve });
  }
  return { rows, curves };
}

export function formatIncomeReport({ rows, curves }) {
  const curveTxt = curves.map((x) => `  ${x.case}: ${CURVE_YEARS.map((y) => `${y}년 ${x.curve[y] ?? '-'}`).join(' · ')}`).join('\n');
  return rows.map((x) => `${x.ok ? '  ' : '✗ '}${x.case} · ${x.label}: P10 ${x.p10} / P50 ${x.p50} / P90 ${x.p90} (n ${x.n}) — 기준 ${x.target[0]}~${x.target[1]}${x.target[2] ? `(중심 ${x.target[2]})` : ''}${x.fails.length ? `  ${x.fails.join(', ')}` : ''}`).join('\n') + `\n근속 곡선(P50, 만원):\n${curveTxt}`;
}

// ── 희망 직업 도달률(DESIGN 14.17-4·14.18-1) ─────────────────
// 표적 봇(tools/sim career --target-job)과 같은 정책으로, 희망 직업에 들어가면 그 판을 끝낸다(관찰 상한: 직업 나이 상한 + 1, 최대 50살).
// fit = true: 그 직업 재능 요건을 갖춘 표본(커스텀 생성 포인트 범위 — tools/sim/bots.mjs fitTalents), false: 무작위 재능 표본
import { chooseActions, resolveChoices, createPreset } from '../tools/sim/bots.mjs';
export const REACH_JOBS = () => data.jobs.jobs.filter((j) => !j.deprecated && j.family !== 'transition').map((j) => j.id);
export function reachReport({ jobs = REACH_JOBS(), n = 6, seed = 613, fit = true } = {}) {
  const rows = [];
  for (const job of jobs) {
    const def = data.jobs.jobs.find((j) => j.id === job);
    const until = Math.min(50, (def.requires?.age?.[1] ?? 49) + 1);
    let got = 0;
    for (let s = seed; s < seed + n; s++) {
      const preset = createPreset(data, 'career', s, createRng(initRngState(`setup:${s}`)), { fitJob: fit ? job : null });
      const g = createGame({ data });
      g.newGame({ seed: s, preset });
      const rng = createRng(initRngState(`bot:${s}`));
      while (g.state.time.age < until) {
        chooseActions(g, 'career', rng, job);
        resolveChoices(g, 'career', rng, null, job);
        g.nextTurn();
        resolveChoices(g, 'career', rng, null, job);
        if (g.state.jobs.job?.job === job) { got++; break; }
      }
    }
    rows.push({ job, name: def.name, got, n, rate: got / n });
  }
  const got = rows.reduce((a, r) => a + r.got, 0);
  const total = rows.reduce((a, r) => a + r.n, 0);
  return { rows, got, total, rate: got / total };
}
export function formatReachReport(r, label) {
  return `${label}: ${r.got}/${r.total} = ${(100 * r.rate).toFixed(1)}%\n` + r.rows.map((x) => `  ${x.job} ${x.name} ${x.got}/${x.n}`).join('\n');
}

// ── 가족 리포트(세션 8, docs/FAMILY_SOURCES.md 대조) ─────────────────
// 자동 진행으로 0→untilAge. 8-1: 초혼 연령(성별)·50세 미혼·평생 이혼(결혼한 사람 중)·재혼 비율·결혼 비용·이혼 사유·맞벌이
export function familyLife(seed, { untilAge = 85 } = {}) {
  const g = createGame({ data });
  g.newGame({ seed });
  const r = { sex: g.select('profile.sex'), first: null, weddings: 0, divorces: 0, causes: [], cost: [], fights: 0, dual: [] };
  g.on('log_added', (e) => {
    if (e.type === 'family_wedding') { r.weddings++; r.first ??= g.select('time.ageExact'); r.cost.push(e.total_won); r.dual.push(g.state.marriage.income_mode === 'dual' ? 1 : 0); }
    if (e.type === 'family_divorced') { r.divorces++; r.causes.push(e.fault ?? 'conflict'); }
    if (e.type === 'family_fight') r.fights++;
  });
  while (g.state.time.age < untilAge && !g.state.ended) {
    g.nextTurn({ auto: true });
    for (const p of [...g.select('events.pending')]) g.dispatch('events.auto', { uid: p.uid });
  }
  return r;
}

export function familyReport({ seeds = 100, untilAge = 85, seed0 = 50000 } = {}) {
  const lives = [];
  for (let i = 0; i < seeds; i++) lives.push(familyLife(seed0 + i * 7919, { untilAge }));
  const sex = {};
  for (const s of ['M', 'F']) {
    const l = lives.filter((r) => r.sex === s);
    const wed = l.filter((r) => r.first != null && r.first < 50);
    sex[s] = { n: l.length, firstAge: wed.length ? mean(wed.map((r) => r.first)) : NaN, neverAt50: l.length ? 1 - wed.length / l.length : NaN, never50k: l.length - wed.length };
  }
  const married = lives.filter((r) => r.weddings);
  const weddings = lives.reduce((a, r) => a + r.weddings, 0);
  const causes = {};
  for (const r of lives) for (const c of r.causes) causes[c] = (causes[c] ?? 0) + 1;
  const costs = lives.flatMap((r) => r.cost);
  return {
    seeds, untilAge, sex,
    married: married.length,
    divorced: married.filter((r) => r.divorces).length,
    divorceRate: married.length ? married.filter((r) => r.divorces).length / married.length : NaN,
    weddings,
    remarriages: weddings - married.length,
    remarriageShare: weddings ? (weddings - married.length) / weddings : NaN,
    causes,
    cost: costs.length ? { mean: mean(costs), p10: quantile(costs, 0.1), p90: quantile(costs, 0.9) } : null,
    dualShare: mean(lives.flatMap((r) => r.dual)),
    fightsPerMarried: married.length ? mean(married.map((r) => r.fights)) : 0,
  };
}

export function formatFamilyReport(r) {
  const f = (x, d = 1) => (Number.isFinite(x) ? x.toFixed(d) : '-');
  const p = (x) => (Number.isFinite(x) ? `${(100 * x).toFixed(1)}%` : '-');
  return [
    `가족 리포트 (자동 진행 ${r.seeds}판, 0→${r.untilAge}세)`,
    ...['M', 'F'].map((s) => `  ${s === 'M' ? '남' : '여'} ${r.sex[s].n}명: 초혼 ${f(r.sex[s].firstAge)}세 · 50세 미혼 ${p(r.sex[s].neverAt50)}`),
    `  결혼한 사람 ${r.married}명 중 이혼 경험 ${p(r.divorceRate)} · 결혼 ${r.weddings}건 중 재혼 ${p(r.remarriageShare)} · 이혼 사유 ${JSON.stringify(r.causes)}`,
    `  결혼 비용(주거 제외) 평균 ${f(r.cost?.mean, 0)}만 (P10 ${f(r.cost?.p10, 0)} · P90 ${f(r.cost?.p90, 0)}) · 맞벌이 ${p(r.dualShare)} · 결혼한 사람당 큰 다툼 ${f(r.fightsPerMarried)}회`,
  ].join('\n');
}
