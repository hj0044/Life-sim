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
      if (game.select('socialAffinity.rank', id) === rank) society[band].same++;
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
      if (Math.abs(game.select('socialAffinity.rank', p.id) - rank) <= 1) society.romance.same++;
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
    `조합: 소득 하위 30%인데 자가 ${pct(r.lowIncomeOwnHome)} · 소득 상위 30%인데 부채 > 연 소득 3배 ${pct(r.highIncomeBigDebt)}`,
    `부모 소득(로그)↔주인공 재능 평균 상관: ${r.talentCorr.toFixed(3)}`,
  ].join('\n');
}
