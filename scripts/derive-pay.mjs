// 연구 자료(data/real/income.json, data/real/employers.json) → 런타임 정의(data/defs/pay.json의 derived, data/defs/employers.json 실명).
// 엔진은 data/real/*을 읽지 않는다(번들에서 빠진다 — src/engine/core/data.js RESEARCH_ONLY). 자료가 바뀌면 `npm run derive`.
// 순수 함수(derivePay, deriveEmployers)는 tests/pay-derive.test.js가 커밋된 결과와 같은지 확인한다.
import { readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const round1 = (v) => Math.round(v * 10) / 10;
/** 손으로 쓴 defs 파일과 같은 모양(깊이 2부터 한 줄, `{ "k": v }`) — diff가 작게 */
function inline(v) {
  if (Array.isArray(v)) return `[${v.map(inline).join(', ')}]`;
  if (v && typeof v === 'object') {
    const e = Object.entries(v);
    return e.length ? `{ ${e.map(([k, x]) => `${JSON.stringify(k)}: ${inline(x)}`).join(', ')} }` : '{}';
  }
  return JSON.stringify(v);
}
export function pretty(v, depth = 0, maxDepth = 2) {
  if (v === null || typeof v !== 'object' || depth >= maxDepth) return inline(v);
  const pad = '  '.repeat(depth + 1);
  const close = '  '.repeat(depth);
  if (Array.isArray(v)) return `[\n${v.map((x) => pad + pretty(x, depth + 1, maxDepth)).join(',\n')}\n${close}]`;
  return `{\n${Object.entries(v).map(([k, x]) => `${pad}${JSON.stringify(k)}: ${pretty(x, depth + 1, maxDepth)}`).join(',\n')}\n${close}}`;
}
const round3 = (v) => Math.round(v * 1000) / 1000;

/** 법정 경로(공무원·교사·경찰·소방·군·교수): 기준 경로 총보수 [근속년차, 만 원], 경로 직급, 직급별 1호봉 총보수, 직급별 성과상여금(S~C) */
function statutory(job) {
  const L = job.ladder;
  const path = L?.path_details?.value?.reference;
  if (!path) return null;
  const byName = new Map(L.rank_bands.map((b) => [b.rank, b.rank_id]));
  const points = Object.values(path).sort((a, b) => a.elapsed_years - b.elapsed_years);
  const out = {
    path: points.map((p) => [p.elapsed_years + 1, round1(p.compensation.total)]),
    path_rank: points.map((p) => [p.elapsed_years + 1, byName.get(p.rank) ?? null]),
    rank_entry: Object.fromEntries(L.rank_bands.map((b) => [b.rank_id, round1(b.annual_pay_percentiles.value.p50.total)])),
  };
  const sched = job.anchors?.bonus_schedule_3_years;
  if (sched) {
    const last = sched[Object.keys(sched).sort().at(-1)].value;
    out.perf_bonus = Object.fromEntries(Object.entries(last).map(([rank, v]) => [rank, v.grades]));
  }
  return out;
}

/** 근속 총보수 곡선(공시 평균 — 공기업 등) [근속년차, 만 원] */
function seniority(job) {
  const v = job.ladder?.seniority_annual_pay?.value;
  if (!v) return null;
  const pts = Object.entries(v).filter(([, c]) => c?.total != null).map(([y, c]) => [Number(y), round1(c.total)]);
  // 연속 같은 값(상한 미공개 구간)은 마지막 공개 점까지만
  return pts.filter((p, i) => i === 0 || p[1] !== pts[i - 1][1]);
}

function venture(job) {
  const v = job.venture;
  const q = v?.annual_net_profit_percentiles?.value;
  if (!q) return null;
  return {
    quantiles: Object.fromEntries(Object.entries(q).map(([k, c]) => [k, c.total])),
    loss: v.loss_fraction?.value ?? null,
    survival: v.survival_1_3_5_years?.value ?? null,
  };
}

function hourly(job) {
  const h = job.hourly;
  const w = h?.hourly_won_percentiles?.value;
  if (!w) return null;
  const legal = h.overtime_night_premium?.value ?? null;
  const tod = h.time_of_day_rate_multipliers?.value ?? {};
  const night = tod['심야'] ?? tod['새벽'] ?? null;
  return {
    wage: [w.p10, w.p50, w.p90].map((x) => round3(x / 10000)),
    floor: h.floor?.value != null ? round3(h.floor.value / 10000) : null,
    region: h.regional_rate_multipliers?.value ?? {},
    night_mult: night,
    legal: legal ? { overtime: legal.overtime, night: legal.night_22_to_06 } : null,
    cost_share: h.cost_shares_of_gross?.value?.total ?? 0,
    weekly_hours: Object.values(h.weekly_hours_percentiles?.value ?? {}),
  };
}

export function derivePay(income) {
  const out = { _note: 'scripts/derive-pay.mjs가 data/real/income.json에서 만든다. 손으로 고치지 않는다(npm run derive).', source: income.researched_on ?? null,
    statutory: {}, seniority: {}, ventures: {}, hourly: {} };
  for (const job of income.jobs) {
    const s = statutory(job);
    if (s) out.statutory[job.id] = s;
    const t = !s && seniority(job);
    if (t) out.seniority[job.id] = t;
    const v = venture(job);
    if (v) out.ventures[job.id] = v;
    const h = hourly(job);
    if (h) out.hourly[job.id] = h;
  }
  return out;
}

/** 고용처 실명 오버레이: defs 항목에 real_name(실명), name(게임 속 이름 — 자료의 fictional_name), tier(등급) */
export function deriveEmployers(real, defs) {
  const byId = new Map(real.list.map((e) => [e.id, e]));
  return {
    ...defs,
    list: defs.list.map((e) => {
      const r = byId.get(e.id);
      if (!r) return e;
      const { real_name: _drop, ...rest } = e;
      return { ...rest, name: r.fictional_name ?? e.name, ...(r.real_name ? { real_name: r.real_name } : {}), tier: r.tier ?? e.tier };
    }),
  };
}

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (isMain) {
  const root = join(dirname(fileURLToPath(import.meta.url)), '..', 'data');
  const read = (p) => JSON.parse(readFileSync(join(root, p), 'utf8'));
  const write = (p, v, depth) => writeFileSync(join(root, p), `${pretty(v, 0, depth)}\n`);
  const pay = read('defs/pay.json');
  pay.derived = derivePay(read('real/income.json'));
  write('defs/pay.json', pay, 4);
  write('defs/employers.json', deriveEmployers(read('real/employers.json'), read('defs/employers.json')));
  console.log('derived: defs/pay.json(derived), defs/employers.json(real_name)');
}
