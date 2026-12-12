// 세션 7② [B]: 연간 사이클(14.6)·사다리 승진·모듈 레지스트리·부모/NPC 직업 대체·직장 관계·조건식
import { describe, it, expect } from 'vitest';
import { data, makeGame } from './helpers.js';
import { createGame } from '../src/engine/game.js';
import { createRng, normalizeSeed } from '../src/engine/core/rng.js';
import * as Career from '../src/engine/jobs/career.js';
import { MODULES, runModules, moduleTags } from '../src/engine/jobs/modules/index.js';
import { evaluate as evaluateCondition } from '../src/engine/core/conditions.js';

const job = (id) => data.jobs.jobs.find((j) => j.id === id);
const rngOf = (s) => createRng({ a: normalizeSeed(String(s)) });
const bankRec = (extra = {}) => ({ job: 'job_banker', rank: 'clerk', rank_years: 0, employer_type: 'large', dept: '가계금융팀', city: 'seoul_junggu', evals: [], ...extra });
const employer = data['defs/employers'].list.find((e) => e.id === 'emp_bank_hanul');

function runCareer(id, years, { rec, seed = 1, age0 = 26, coreZ = 0, cycle = 'normal' } = {}) {
  const j = job(id);
  const r = rec ?? { job: id, rank: Career.ladderOf(data, j)?.ranks[0].id ?? null, rank_years: 0, employer_type: j.employer_types[0], evals: [] };
  const rng = rngOf(seed);
  const hist = [];
  for (let y = 1; y <= years; y++) {
    const res = Career.careerYear(data, { job: j, rec: r, age: age0 + y, years: y, year: 2000 + y, cycle, rng, coreZ, workZ: 0, conscZ: 0, bossZ: 0, employer });
    hist.push({ y, rank: r.rank, ...res });
    if (res.quit) break;
  }
  return { rec: r, hist };
}

describe('사다리 승진(14.3.1)', () => {
  it('은행 계장 → 대리는 입행 3년차에 자동', () => {
    for (let s = 1; s <= 30; s++) {
      const { hist } = runCareer('job_banker', 3, { rec: bankRec(), seed: s });
      const quit = hist.find((h) => h.quit);
      if (quit) continue;
      expect(hist[1].rank).toBe('clerk');
      expect(hist[2].rank).toBe('assistant_manager');
    }
  });

  it('대리 → 과장은 years_in_rank 창(4~10년) 안에서만', () => {
    let promotedAt = [];
    for (let s = 1; s <= 200; s++) {
      const rec = bankRec({ rank: 'assistant_manager', rank_years: 0 });
      const rng = rngOf(`p${s}`);
      for (let y = 1; y <= 12; y++) {
        const p = Career.promoteStep(data, { job: job('job_banker'), rec, years: 3 + y + 4, merit: 0 }, rng);
        rec.rank_years += 1;
        if (p) { promotedAt.push(rec.rank_years - 1); break; }
      }
    }
    expect(promotedAt.length).toBeGreaterThan(150);
    expect(Math.min(...promotedAt)).toBeGreaterThanOrEqual(4);
    // 창 끝(10년)을 넘기면 대부분 승진, 실력이 아주 낮으면 '만년 대리'로 남을 수 있다
    expect(promotedAt.filter((y) => y <= 10).length / promotedAt.length).toBeGreaterThan(0.8);
  });

  it('정원 직급(지점장 이상)은 소수만 — 은행장은 거의 없다', () => {
    const ranks = {};
    for (let s = 1; s <= 300; s++) {
      const { rec } = runCareer('job_banker', 34, { rec: bankRec({ dept: '기업금융팀' }), seed: `q${s}` });
      ranks[rec.rank] = (ranks[rec.rank] ?? 0) + 1;
    }
    expect(ranks.ceo ?? 0).toBeLessThanOrEqual(1);
    expect((ranks.branch_manager ?? 0) + (ranks.division_head ?? 0) + (ranks.vice_president ?? 0)).toBeLessThan(300 * 0.5);
  });

  it('평가 분포는 S~D 목표(대략 10/25/38/20/8%) 근처', () => {
    const rng = rngOf('eval');
    const n = 20000;
    const c = { S: 0, A: 0, B: 0, C: 0, D: 0 };
    for (let i = 0; i < n; i++) c[Career.evaluate(data, { coreZ: rng.normal(0, 1) }, rng).grade]++;
    expect(c.S / n).toBeGreaterThan(0.05);
    expect(c.S / n).toBeLessThan(0.15);
    expect(c.B / n).toBeGreaterThan(0.3);
    expect(c.D / n).toBeLessThan(0.14);
  });

  it('연봉 = 직급 밴드 × 고용처 배수 × 평가 — 같은 직급이면 S가 D보다 높다', () => {
    const band = Career.bandPay(data, job('job_banker'), 'large', 'manager', 10);
    const P = data.balance.jobs.career.eval.pay;
    expect(band * (1 + P.S)).toBeGreaterThan(band * (1 + P.D));
    expect(Career.bandPay(data, job('job_banker'), 'mid', 'manager', 10)).toBeLessThan(band);
  });
});

describe('모듈 레지스트리(9종)', () => {
  it('9개 모듈이 등록되고 16개 직업의 모듈은 모두 레지스트리에 있다', () => {
    expect([...MODULES.keys()].sort()).toEqual(['audience', 'career_window', 'exam_track', 'license', 'revenue', 'rotation', 'sales_target', 'shift', 'tenure']);
    const used = new Set(data.jobs.jobs.flatMap((j) => (j.modules ?? []).map((m) => m.id)));
    for (const id of used) expect(MODULES.has(id)).toBe(true);
    expect(used.size).toBe(9);
  });

  it('모든 직업이 40년 사이클을 에러 없이 돈다', () => {
    for (const j of data.jobs.jobs) {
      for (let s = 1; s <= 5; s++) expect(() => runCareer(j.id, 40, { seed: `${j.id}${s}` })).not.toThrow();
    }
  });

  it('sales_target: 은행 부서별 항목 가중치로 분기 실적을 낸다', () => {
    const rec = bankRec({ dept: '기업금융팀' });
    const out = runModules({ data, job: job('job_banker'), rec, rng: rngOf('s'), cycle: 'normal', coreZ: 0, years: 2, employer });
    const log = out.logs.find((l) => l.type === 'job_sales');
    expect(log.periods).toHaveLength(4);
    expect(out.rec.sales_target.last[0].by).toHaveProperty('대출');
    // 경기가 좋으면 평균 실적이 오른다(같은 시드)
    const avg = (cycle) => {
      let s = 0;
      for (let i = 0; i < 50; i++) s += runModules({ data, job: job('job_banker'), rec: bankRec(), rng: rngOf(`c${i}`), cycle, coreZ: 0, years: 2, employer }).rec.sales_target.avg;
      return s / 50;
    };
    expect(avg('boom')).toBeGreaterThan(avg('recession'));
  });

  it('rotation: 영업점 2~3년마다 발령, 도시가 바뀌면 주거 훅만 보내고 이사를 강제하지 않는다', () => {
    const rec = bankRec();
    const rng = rngOf('rot');
    const moves = [];
    let hooks = 0;
    for (let y = 1; y <= 30; y++) {
      const out = runModules({ data, job: job('job_banker'), rec, rng, cycle: 'normal', coreZ: 0, years: y, employer });
      for (const [k, v] of Object.entries(out.rec)) (rec.mod ??= {})[k] = v;
      if (out.transfer) {
        moves.push(y);
        rec.dept = out.transfer.dept;
        rec.city = out.transfer.city;
        if (out.emits.some(([n]) => n === 'housing_choice_hook')) hooks++;
        expect(out.emits.find(([n]) => n === 'job_transfer')).toBeTruthy();
      }
    }
    expect(moves.length).toBeGreaterThanOrEqual(6);
    const gaps = moves.slice(1).map((m, i) => m - moves[i]);
    expect(Math.min(...gaps)).toBeGreaterThanOrEqual(2);
    expect(hooks).toBeGreaterThan(0);
    expect(hooks).toBeLessThan(moves.length);
  });

  it('shift·license·tenure·exam_track·revenue·audience·career_window 효과', () => {
    const r = (id, extra = {}) => runModules({ data, job: job(id), rec: { mod: {}, ...extra }, rng: rngOf(id), cycle: 'recession', coreZ: 0, years: 3, age: 30, employer: null });
    expect(r('job_nurse').stress).toBeGreaterThan(0);
    expect(r('job_nurse').restructureMult).toBeLessThan(1);
    expect(r('job_civil9').restructureMult).toBeLessThan(0.1);
    expect(r('job_cafe_owner').payOverride).toBeGreaterThan(0);
    // 창업형(세션 7④): 순이익 분포에 손실 꼬리가 있다 — 바닥(P10 × tail.loss) 아래로는 안 내려간다
    expect(r('job_youtuber').payOverride).toBeGreaterThanOrEqual(-120 * data.balance.jobs.venture.tail.loss);
    expect(r('job_youtuber', { mod: {} }).quit).toBeNull();
    // 선수: 정해진 은퇴 나이가 지나면 은퇴
    const old = runModules({ data, job: job('job_athlete'), rec: { mod: { career_window: { retire_at: 31 } } }, rng: rngOf('a'), cycle: 'normal', coreZ: 0, years: 10, age: 33, employer: null });
    expect(old.quit).toBeTruthy();
    // 시험 승진: exam_track 지정 직급은 merit가 높을수록 합격률이 높다
    const ex = job('job_civil9').modules.find((m) => m.id === 'exam_track');
    const rank = ex.params.ranks[0];
    expect(MODULES.get('exam_track').examChance(ex.params, rank, 1)).toBeGreaterThan(MODULES.get('exam_track').examChance(ex.params, rank, -1));
    expect(moduleTags(job('job_banker'))).toEqual(expect.arrayContaining(['rotation', 'transfer', 'sales_target', 'sales_pressure']));
  });
});

describe('부모·NPC 직업 대체(14.8)', () => {
  it('부모 직업명 → 사다리·직급(연차), 경력 단계 인터페이스 유지', () => {
    const earner = { job: '은행원', status: 'working' };
    const c = Career.ensureEarnerCareer(data, earner, 45, rngOf('e'));
    expect(c.ladder).toBe('bank');
    expect(c.years).toBe(45 - data.balance.jobs.career.npc.start_age);
    expect(['manager', 'deputy_gm', 'team_leader', 'assistant_manager', 'branch_manager']).toContain(c.rank);
    expect(Career.ensureEarnerCareer(data, earner, 50, rngOf('x'))).toBe(c); // 처음 한 번만
    const y = Career.earnerLadderYear(data, earner, 46, 'normal', rngOf('y'));
    expect(y).toHaveProperty('promoted');
    expect(Career.earnerLadderYear(data, earner, 61, 'normal', rngOf('z')).retire).toBe(true);
    expect(Career.ensureEarnerCareer(data, { job: '없는직업' }, 40, rngOf('n'))).toBeNull();
  });

  it('게임 진행 중 부모 earner에 직급이 붙고 해마다 바뀔 수 있다', () => {
    const g = makeGame(3);
    g.runUntil((s) => s.time.date.year - g.select('time.birth').year >= 6, { maxTurns: 2000, auto: true });
    const earners = g.select('economy.household').earners.filter((e) => e.status === 'working');
    const withCareer = earners.filter((e) => e.career);
    for (const e of withCareer) expect(g.select('jobs.earnerRank', e.career)).toBeTruthy();
    expect(earners.length === 0 || withCareer.length + earners.filter((e) => e.career === null).length === earners.length).toBe(true);
  });

  it('NPC: 일하는 성인은 career_tendency로 직업·직급이 생기고 같은 해엔 같은 답', () => {
    const g = makeGame(7);
    g.runUntil((s) => s.time.date.year - g.select('time.birth').year >= 25, { maxTurns: 5000, auto: true });
    const ids = Object.keys(g.state.npc.people ?? {});
    const jobs = ids.map((id) => [id, g.select('jobs.npcJob', id)]).filter(([, j]) => j);
    expect(jobs.length).toBeGreaterThan(3);
    for (const [id, j] of jobs.slice(0, 10)) {
      expect(j.name).toBeTruthy();
      expect(g.select('jobs.npcJob', id)).toEqual(j);
    }
  });
});

describe('직장 관계·일 초점·조건식', () => {
  function employed(seed = 11, mut) {
    const d = structuredClone(data);
    mut?.(d);
    const g = createGame({ data: d });
    g.newGame({ seed });
    g.runUntil((s) => s.time.age >= 18, { maxTurns: 4000, auto: true });
    g.dispatch('jobs.employ', { job: 'job_banker' });
    return g;
  }

  // 세션 7④(DESIGN 14.17-8): 직장 관계 = 대표 동료 1명(인물) + 나머지(상사 포함)는 직장 모임 1칸의 인원
  it('입사하면 대표 동료 1명을 만나고, 상사·나머지 동료는 직장 모임 인원으로 묶인다(아는 사람 상한 없음)', () => {
    const g = employed(11, (d) => { d.balance.jobs.career.workplace.network_cap = 0; });
    if (!g.state.jobs.job) return;
    const ws = Object.entries(g.state.jobs.npc ?? {}).filter(([, r]) => r.workplace);
    const type = g.ctx.data['defs/employers'].list.find((e) => e.id === g.state.jobs.job.employer)?.type;
    if (type === 'self' || type === 'platform' || !type) return;
    expect(ws.length).toBe(1);
    expect(g.state.jobs.job.boss).toBeUndefined();
    const [lo, hi] = g.ctx.data.balance.jobs.career.workplace.team_size[type] ?? g.ctx.data.balance.jobs.career.workplace.team_size.default;
    expect(g.select('jobs.circleOthers')).toBeGreaterThanOrEqual(lo);
    expect(g.select('jobs.circleOthers')).toBeLessThanOrEqual(hi);
    const members = g.select('jobs.circleMembers', g.select('jobs.circleKey'));
    expect(members).toEqual(g.state.jobs.job.people);
  });

  it('아는 사람이 상한(network_cap) 이상이면 직장 사람을 새로 만들지 않는다', () => {
    const g = employed(11, (d) => { d.balance.jobs.career.workplace.network_cap = 1; });
    if (!g.state.jobs.job) return;
    expect(Object.values(g.state.jobs.npc ?? {}).filter((r) => r.workplace)).toHaveLength(0);
  });

  it('조건식: job_family · rank{min} · employer_type · evaluation · job_module', () => {
    const g = makeGame(4);
    g.state.jobs.job = { ...bankRec({ rank: 'manager', evals: [{ year: 2030, grade: 'A' }] }), start: { ...g.state.time.date }, employer: 'emp_bank_hanul' };
    const c = (x) => evaluateCondition(x, g.state, g.ctx);
    expect(c({ job_family: 'finance' })).toBe(true);
    expect(c({ rank: { min: 'assistant_manager' } })).toBe(true);
    expect(c({ rank: { min: 'deputy_gm' } })).toBe(false);
    expect(c({ employer_type: 'large' })).toBe(true);
    expect(c({ evaluation: ['S', 'A'] })).toBe(true);
    expect(c({ job_module: 'transfer' })).toBe(true);
    expect(c({ job_module: 'night_shift' })).toBe(false);
  });

  it('일 더 하기는 근무 중에만 열리고 평가 z를 올린다', () => {
    const g = employed(12);
    if (!g.state.jobs.job) return;
    expect(evaluateCondition(data['defs/focus'].activities.find((a) => a.id === 'work_more').unlock, g.state, g.ctx)).toBe(true);
    const E = data.balance.jobs.career.eval;
    const hi = Career.evaluate(data, { workZ: 2 }, rngOf('w'));
    const lo = Career.evaluate(data, { workZ: -2 }, rngOf('w'));
    expect(hi.z).toBeGreaterThan(lo.z);
    expect(E.w.work).toBeGreaterThan(0);
  });
});
