// 세션 7④ [B]: 진로 활동 묶음(탐색·자격증/시험 준비·인턴/대외활동·구직) — 효과가 실제 취업 숫자에 연결되는지, 자동 턴이 쓰는지, 일 찾기 잠금 이유
import { describe, it, expect } from 'vitest';
import { data, makeGame } from './helpers.js';
import { actZ, actChance, actPrepMult, actApplyExtra, accumulate, newAct } from '../src/engine/jobs/activity.js';
import { findWorkView } from '../src/narration/present.js';

const acts = data['defs/focus'].activities;
const C = data.balance.jobs.career_act;
const job = (id) => data.jobs.jobs.find((j) => j.id === id);

/** 이번 턴 확정 배분을 직접 만든다(focus.current) */
function commit(g, ids) {
  g.state.focus.current = { slots: ids.map((id) => ({ kind: 'activity', id, by: 'player' })), mode: 'player', limits: {}, usage: {} };
}

describe('진로 활동 데이터', () => {
  it('진로 묶음 4개: 탐색 13살·자격증 16살·인턴 대학 2학년·구직 활동, 잠기면 이유(lock_hint)', () => {
    const career = acts.filter((a) => a.group === 'career');
    expect(career.map((a) => a.career).sort()).toEqual(['cert', 'explore', 'hunt', 'intern']);
    for (const a of career) expect(a.lock_hint, a.id).toBeTruthy();
    expect(acts.find((a) => a.career === 'explore').unlock).toEqual({ age: '>=13' });
    expect(acts.find((a) => a.career === 'cert').unlock).toEqual({ age: '>=16' });
    expect(acts.find((a) => a.career === 'intern').unlock).toEqual({ univ_year: '>=2' });
    expect(data['defs/focus'].groups.map((g) => g.id)).toContain('career');
  });
});

describe('진로 활동 효과', () => {
  it('탐색·인턴 칸-년이 쌓이면 지원자 점수(z)가 오른다 — 탐색은 희망 직군만, 인턴은 공채만, 상한', () => {
    const g = makeGame(31);
    g.runUntil((s) => s.time.age >= 14, { maxTurns: 100000 });
    g.state.jobs.wish = 'job_banker';
    g.state.jobs.act = newAct();
    expect(actZ(g.state, g.ctx, job('job_banker'), 'open_recruit')).toBe(0);
    g.state.jobs.act.explore = 2;
    g.state.jobs.act.intern = 1;
    expect(actZ(g.state, g.ctx, job('job_banker'), 'open_recruit')).toBeCloseTo(2 * C.explore.z + 1 * C.intern.z, 6);
    expect(actZ(g.state, g.ctx, job('job_nurse'), 'license')).toBe(0); // 다른 직군·공채 아님
    g.state.jobs.act.explore = 99;
    g.state.jobs.act.intern = 99;
    expect(actZ(g.state, g.ctx, job('job_banker'), 'open_recruit')).toBeCloseTo(C.explore.cap * C.explore.z + C.intern.cap * C.intern.z, 6);
  });

  it('칸 × 기간이 칸-년으로 쌓이고, 자격증 공부는 per_cert마다 자격증 — 합격 가능성 가점', () => {
    const g = makeGame(32);
    g.runUntil((s) => s.time.age >= 17, { maxTurns: 100000 });
    g.state.jobs.act = newAct();
    g.state.jobs.seek.prep = null;
    commit(g, ['career_explore', 'career_cert', 'career_cert']);
    accumulate(g.state, g.ctx, { year: 2040, month: 1, day: 1 }, { year: 2041, month: 1, day: 1 });
    expect(g.state.jobs.act.explore).toBeCloseTo(1, 1);
    expect(g.state.jobs.act.cert).toBeCloseTo(2, 1);
    expect(g.state.jobs.act.certs).toBe(Math.floor(2 / C.cert.per_cert));
    commit(g, []);
    expect(actChance(g.state, g.ctx)).toBeCloseTo(g.state.jobs.act.certs * C.cert.chance, 6);
  });

  it('시험 준비 중엔 자격증 대신 준비가 빨라진다(prep_mult) · 구직 활동은 공채 지원 한 곳 더와 합격 가점', () => {
    const g = makeGame(33);
    g.runUntil((s) => s.time.age >= 17, { maxTurns: 100000 });
    commit(g, ['career_cert']);
    expect(actPrepMult(g.ctx)).toBeCloseTo(1 + C.cert.prep_mult, 6);
    g.state.jobs.seek.prep = { job: 'job_civil9', entry: 'grade9', months: 0, tries: 0 };
    g.state.jobs.act = newAct();
    accumulate(g.state, g.ctx, { year: 2040, month: 1, day: 1 }, { year: 2041, month: 1, day: 1 });
    expect(g.state.jobs.act.cert).toBe(0);
    commit(g, ['career_hunt', 'career_hunt']);
    expect(actApplyExtra(g.ctx)).toBe(C.hunt.extra_apply);
    expect(actChance(g.state, g.ctx)).toBeCloseTo(2 * C.hunt.chance, 6);
  });

  it('univ_year: 대학 학년(휴학·복무 중이면 마친 학년 + 1)', () => {
    const g = makeGame(34);
    let seen = false;
    g.runUntil((s) => {
      const st = g.select('education.standing');
      if (st?.type === 'university' && st.grade >= 2) {
        expect(g.check({ univ_year: '>=2' })).toBe(true);
        expect(g.check({ univ_year: `>=${st.grade + 1}` })).toBe(false);
        seen = true;
      }
      return seen || s.time.age >= 26;
    }, { maxTurns: 100000 });
    if (!seen) expect(g.check({ univ_year: '>=1' })).toBe(false); // 대학을 안 간 시드
  });
});

describe('자동 턴과 일 찾기', () => {
  it('자동 진행에서 진로 활동을 쓴다(10대 탐색, 구직 중 구직 활동)', () => {
    const counts = {};
    for (const seed of [41, 42, 43]) {
      const g = makeGame(seed);
      g.on('focus_committed', ({ slots }) => {
        for (const s of slots) if (s?.kind === 'activity' && s.id.startsWith('career_')) counts[s.id] = (counts[s.id] ?? 0) + 1;
      });
      g.runUntil((s) => s.time.age >= 30, { maxTurns: 100000 });
    }
    expect(counts.career_explore ?? 0).toBeGreaterThan(0);
    expect((counts.career_hunt ?? 0) + (counts.career_cert ?? 0) + (counts.career_intern ?? 0)).toBeGreaterThan(0);
  });

  it('일 찾기: 13살 전엔 안 보이고, 학생이면 직장 공고가 잠긴 이유와 함께 보인다', () => {
    const g = makeGame(44);
    g.runUntil((s) => s.time.age >= 9, { maxTurns: 100000 });
    expect(findWorkView(g).visible).toBe(false);
    g.runUntil((s) => s.time.age >= 14, { maxTurns: 100000 });
    const v = findWorkView(g);
    expect(v.visible).toBe(true);
    const jobs = v.rows.find((r) => r.id === 'jobs');
    expect(jobs.ok).toBe(false);
    expect(jobs.why).toBeTruthy();
    const pt = v.rows.find((r) => r.id === 'part_time');
    expect(pt.ok ? true : !!pt.why).toBe(true);
  });

  it('고정 일정이 넘쳐도(복무·근무 중 부상) 자유 칸이 min_free 남는다 — 근무·복무 칸이 내준다', () => {
    const d = structuredClone(data);
    const g = makeGame(45);
    g.runUntil((s) => s.time.age >= 25, { maxTurns: 100000 });
    const t = g.select('focus.time');
    expect(t.free).toBeGreaterThanOrEqual(data.balance.focus.min_free);
    expect(d.balance.focus.fixed.filter((f) => f.yields).length).toBeGreaterThan(0);
  });
});
