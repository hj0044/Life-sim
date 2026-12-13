import { checkSetup, creationIdentity, talentCost } from '../../src/engine/gen/custom.js';
import { normCdf } from '../../src/engine/gen/household.js';

// ── 요건 충족 표본(DESIGN 14.18-1): 희망 직업의 재능 요건을 갖춘 주인공 ──
// 커스텀 생성(포인트 모드)의 재능 배분 범위 안에서만 만든다(치트 없음 — checkSetup 통과).
//   필요 백분위: 학부 트랙 cut / 대학원 트랙의 최소 대학 등급 / education_min 대학 등급 → 지성 계열 재능 평균
//                = ref 평균 + ref sd × (Φ⁻¹(백분위) + FIT.margin_z) (balance.education.grade.talent_cap.ref — 인구 실측)
//   능력치 요건(requires.stats·트랙 stat) → 재능 ≥ 요건 ÷ FIT.value_ratio(성인 능력치/재능 — 자동 진행 실측 약 0.5)
//   핵심 능력치(core_stats) → 기본값 + FIT.core_plus
//   남는 포인트는 필요한 능력치에, 모자라면 필요 없는 능력치를 낮춰(환급) 맞춘다.
export const FIT = { margin_z: 0.8, value_ratio: 0.55, core_plus: 6, jitter: 3 };
const invNorm = (p) => {
  let lo = -6;
  let hi = 6;
  for (let i = 0; i < 60; i++) { const m = (lo + hi) / 2; if (normCdf(m) < p) lo = m; else hi = m; }
  return (lo + hi) / 2;
};
/** 직업 요건이 요구하는 수능 백분위(없으면 null) */
export function fitPercentile(data, job) {
  const E = data['defs/education'];
  const tierPct = (id) => { const t = E.tiers.find((x) => x.id === id); return t ? 100 - t.top : null; };
  const byRank = (rank) => { const t = [...E.tiers].filter((x) => x.rank >= rank).sort((a, b) => a.rank - b.rank)[0]; return t ? 100 - t.top : null; };
  const pcts = [];
  const req = job.requires ?? {};
  if (req.education_min) pcts.push(tierPct(req.education_min));
  for (const id of req.track ?? []) {
    const t = E.tracks.find((x) => x.id === id);
    if (!t) continue;
    if (t.stage === 'undergrad') pcts.push(t.cut);
    else if (t.min_tier_rank) pcts.push(byRank(t.min_tier_rank));
  }
  const v = pcts.filter((x) => x != null);
  return v.length ? Math.max(...v) : null;
}
/** 요건 충족 재능 { id: 값 } — 포인트 모드 예산 안 */
export function fitTalents(data, job, rng) {
  const T = data.balance.custom.talent;
  const ref = data.balance.education.grade.talent_cap?.ref ?? [50, 10.7];
  const defs = data['defs/stats'].stats;
  const ids = defs.map((d) => d.id);
  const need = {};
  const want = (id, v) => { need[id] = Math.min(T.max, Math.max(need[id] ?? 0, Math.ceil(v))); };
  const pct = fitPercentile(data, job);
  if (pct != null && pct > 50) {
    const z = invNorm(Math.min(0.999, pct / 100)) + FIT.margin_z;
    for (const d of defs.filter((x) => x.group === 'intellect')) want(d.id, ref[0] + ref[1] * z);
  }
  const statReq = { ...(job.requires?.stats ?? {}) };
  for (const id of job.requires?.track ?? []) Object.assign(statReq, data['defs/education'].tracks.find((x) => x.id === id)?.stat ?? {});
  for (const [id, v] of Object.entries(statReq)) want(id, v / FIT.value_ratio);
  for (const id of job.core_stats ?? []) want(id, T.base + FIT.core_plus);
  for (const id of Object.keys(need)) need[id] = Math.min(T.max, need[id] + rng.int(0, FIT.jitter));
  const talents = Object.fromEntries(ids.map((id) => [id, need[id] ?? T.base]));
  const budget = data.balance.custom.talent_points;
  const free = ids.filter((id) => need[id] == null);
  // 넘치면: 필요 없는 능력치를 높은 것부터 낮춘다(환급) → 그래도 넘치면 필요한 것도 고르게
  for (let guard = 0; talentCost(data, talents) > budget && guard < 5000; guard++) {
    const pool = free.filter((id) => talents[id] > T.min);
    const from = pool.length ? pool : ids.filter((id) => talents[id] > T.min);
    const top = Math.max(...from.map((id) => talents[id]));
    talents[rng.pick(from.filter((id) => talents[id] === top))]--;
  }
  // 남으면: 필요한 능력치에 고르게
  const up = Object.keys(need).length ? Object.keys(need) : ids;
  for (let guard = 0; guard < 5000; guard++) {
    const pick = rng.pick(up.filter((id) => talents[id] < T.max));
    if (!pick) break;
    talents[pick]++;
    if (talentCost(data, talents) > budget) { talents[pick]--; break; }
  }
  return talents;
}

export const bots = ['random', 'career', 'social', 'stable', 'wanderer', 'passive', 'extreme'];

export function createPreset(data, bot, seed, rng, { fitJob = null } = {}) {
  const extreme = bot === 'extreme';
  const ids = data['defs/stats'].stats.map(({ id }) => id);
  const strongest = new Set([rng.pick(ids), rng.pick(ids), rng.pick(ids)]);
  const talent = data.balance.custom;
  const talents = Object.fromEntries(ids.map((id) => [
    id,
    extreme ? (seed % 2 && strongest.has(id) ? talent.free_talent.max : talent.free_talent.min)
      : rng.int(talent.talent.min + 12, talent.talent.base + 16),
  ]));
  if (fitJob) Object.assign(talents, fitTalents(data, data.jobs.jobs.find((j) => j.id === fitJob), rng));
  const profile = creationIdentity(data, { seed });
  const setup = { mode: extreme ? 'free' : 'points', sex: profile.sex, talents, env: {} };
  while (!checkSetup(data, setup).ok) {
    talents[rng.pick(ids.filter((id) => talents[id] > talent.talent.min))]--;
  }
  const regions = data['defs/regions'].cities;
  const household = data['defs/family'].household;
  for (const [key, value] of [
    ['income_decile', rng.int(1, 10)],
    ['city', rng.weighted(regions, (city) => city.pop)?.id ?? rng.pick(regions).id],
    ['type', rng.weighted(data['defs/family'].types)?.id],
    ['parenting', rng.pick(household.parenting).id],
    ['constitution', rng.pick(household.constitution).id],
  ]) {
    if (value == null || rng.chance(0.27)) continue;
    setup.env[key] = value;
    if (!checkSetup(data, setup).ok) delete setup.env[key];
  }
  return { profile, family: { setup } };
}

function chooseBest(items, rng, score) {
  if (!score) return rng.pick(items);
  let best = -Infinity;
  let ties = [];
  for (const item of items) {
    const value = score(item);
    if (value > best) ties = [];
    if (value >= best) ties.push(item);
    best = Math.max(value, best);
  }
  return rng.pick(ties);
}

// 세션 7④: 진로 활동(탐색·자격증/시험 준비·인턴/대외활동·구직)과 시간형 근무 시간 칸(교대·야간)을 봇도 쓴다(정책만, 게임 코드 그대로)
const priorities = {
  career: ['career_hunt', 'career_intern', 'career_cert', 'career_explore', 'work_more', 'academy', 'study', 'reading', 'exercise', 'rest'],
  stable: ['career_cert', 'study', 'career_hunt', 'work_more', 'career_explore', 'exercise', 'rest'],
  wanderer: ['play', 'hourly_shift', 'art', 'career_explore', 'exercise', 'rest'],
  extreme: ['hourly_night', 'hourly_shift', 'work_more', 'career_hunt', 'study', 'exercise', 'rest'],
};
// 한 활동을 여러 칸 두는 것은 진로·시간 칸만 감쇠(2칸째부터 덜 고른다)
const repeatPenalty = (id, placed) => (/^(career_|hourly_)/.test(id) ? placed * 4 : 0);

// 목표 직업 능력치 부족분 × 활동의 능력치 성장(defs/focus activities[].stats) — 요건(requires.stats)은 30% 여유까지, 핵심 능력치(core_stats)는 조금
function statGain(game, jobId, candidate) {
  if (candidate.kind !== 'activity') return 0;
  const { data } = game.ctx;
  const act = data['defs/focus'].activities.find((a) => a.id === candidate.id);
  const job = data.jobs.jobs.find((j) => j.id === jobId);
  if (!act?.stats || !job) return 0;
  const req = job.requires?.stats ?? {};
  let gain = 0;
  for (const [stat, rate] of Object.entries(act.stats)) {
    const have = game.select('stats.value', stat) ?? 0;
    const need = (req[stat] ? Math.max(0, req[stat] * 1.3 - have) / req[stat] : 0) + ((job.core_stats ?? []).includes(stat) ? 0.15 : 0);
    gain += rate * need;
  }
  return gain;
}

function focus(game, bot, rng, targetJob) {
  const plan = game.select('focus.plan');
  if (plan.parentSlots === plan.slots.length) return;
  if (!targetJob && bot !== 'random' && bot !== 'social' && game.state.turn % 4 !== 0 && game.select('focus.lastChosen')) {
    game.dispatch('focus.keepLast');
    return;
  }
  game.dispatch('focus.setPlan', { slots: [] });
  if (bot === 'passive') {
    if (!rng.chance(0.15)) return;
    const index = plan.slots.findIndex((_, i) => !game.select('focus.isLocked', i));
    const slot = { kind: 'activity', id: 'rest' };
    if (game.select('focus.canPlace', index, slot).ok) game.dispatch('focus.setSlot', { index, slot });
    return;
  }
  for (let index = 0; index < plan.slots.length; index++) {
    if (game.select('focus.isLocked', index)) continue;
    const options = game.select('focus.options', index);
    const candidates = [
      ...options.activities.filter((a) => a.place.ok).map(({ id }) => ({ kind: 'activity', id })),
      ...options.person.targets.filter((p) => p.place.ok).map(({ id }) => ({ kind: 'person', target: id })),
      null,
    ];
    const slot = chooseBest(candidates, rng, bot === 'random' ? null : (candidate) => {
      if (!candidate) return -2;
      if (targetJob) {
        const id = candidate.id;
        const job = game.select('jobs.job');
        const stress = game.select('status.value', 'stress');
        const placed = plan.slots.filter((s) => s?.id === id).length;
        if (job || stress >= 56) return { rest: 15 - placed * 3, play: 12 - placed, exercise: 10 - placed }[id] ?? -1;
        // 목표 직업의 요건·핵심 능력치가 모자라면 그 능력치를 키우는 활동(세션 7④ 리뷰: 공부·진로 칸만 두면 생산직·경찰·디자이너 요건을 못 채운다)
        // 수능 컷이 있는 목표(트랙·대학 등급 요건): 진학이 정해질 때까지 공부·학원 우선
        const need = fitPercentile(game.ctx.data, game.ctx.data.jobs.jobs.find((j) => j.id === targetJob));
        const rec = game.select('education.record');
        if (need != null && need > 50 && !rec?.decision && game.state.time.age >= 12 && (id === 'study' || id === 'academy')) return { academy: 21, study: 20 }[id] - placed * 2;
        const gain = statGain(game, targetJob, candidate);
        if (gain > 0.05) return 13 + Math.min(6, gain * 3) - placed * 4;
        return { career_cert: 17 - placed * 5, career_hunt: 17 - placed * 6, career_intern: 16 - placed * 6, career_explore: 14 - placed * 6, academy: 16 - placed * 4, study: 15 - placed * 3, play: 15 - placed * 4, rest: 12 - placed * 3 }[id] ?? -1;
      }
      if (bot === 'social' && candidate.kind === 'person') {
        const rel = game.select('relations.get', candidate.target);
        return 10 + (rel?.flags?.includes('dating') ? 200 : 0) + (rel?.attraction > 0 ? 100 : 0) + (rel?.romance ?? 0) / 20;
      }
      const position = (priorities[bot] ?? ['rest', 'play']).indexOf(candidate.id);
      const placed = game.select('focus.plan').slots.filter((s) => s?.id === candidate.id).length;
      return position < 0 ? -1 : 12 - position - repeatPenalty(candidate.id, placed);
    });
    if (slot) game.dispatch('focus.setSlot', { index, slot });
  }
}

const housing = {
  career: ['buy', 'jeonse', 'rent', 'officetel', 'oneroom', 'move', 'lower'],
  social: ['move', 'rent', 'officetel', 'oneroom', 'jeonse', 'weekend'],
  stable: ['stay', 'renew', 'keep', 'commute', 'skip'],
  wanderer: ['refuse', 'move', 'officetel', 'oneroom', 'rent'],
  passive: ['stay', 'renew', 'keep', 'commute', 'skip'],
};

function choiceScore(bot, event, choice) {
  const id = choice.id;
  if (event.startsWith('evt_home_') || event === 'evt_money_lower_bar') {
    const list = housing[bot] ?? housing.career;
    const pos = list.indexOf(id);
    return pos < 0 ? 0 : 20 - pos;
  }
  if (event === 'evt_edu_exam_result') {
    if (bot === 'career' || bot === 'extreme') return { enroll: 3, retake: 2, work: 1 }[id] ?? 0;
    if (bot === 'wanderer') return id === 'work' ? 2 : 0;
    return id === 'enroll' ? 1 : 0;
  }
  // 번아웃 선택(세션 7④ [D]): 성향대로 휴직·부서 이동·버티기·퇴사 — 일반 규칙에 두면 커리어 봇이 'endure' 낱말에 걸려 늘 버티다 퇴사한다
  if (event === 'evt_work_burnout') {
    const order = { career: ['transfer', 'leave', 'endure'], extreme: ['endure', 'transfer'], stable: ['leave', 'transfer', 'endure'], passive: ['leave', 'endure'], social: ['transfer', 'leave'], wanderer: ['quit', 'leave'] }[bot] ?? [];
    const pos = order.indexOf(id);
    return pos < 0 ? 0 : 10 - pos;
  }
  if (event === 'evt_edu_major') return id === 'fit1' && ['career', 'stable', 'extreme'].includes(bot) ? 1 : 0;
  if (bot === 'social') {
    if (/romance|meet|wedding|marriage|my_pace|colleague/.test(event)) {
      return /confess|accept|propose|vow|meet|lunch|talk|ask|chat|attend|date|invite|go|try|share/.test(id) ? 4 : /decline|wait|solo|avoid|end|pass/.test(id) ? -3 : 0;
    }
    return /talk|meet|share|help|together|listen/.test(id) ? 2 : 0;
  }
  if (bot === 'career' || bot === 'extreme') return /push|endure|allnight|learn|plan|study|offer|take|special|focus/.test(id) ? 2 : 0;
  if (bot === 'stable' || bot === 'passive') return /keep|stay|wait|rest|later|decline|skip|pass|bench|quiet|adjust/.test(id) ? 2 : 0;
  if (bot === 'wanderer') return /take|go|try|move|escape|new|reject/.test(id) ? 2 : 0;
  return 0;
}

export function resolveChoices(game, bot, rng, trace, targetJob) {
  let count = 0;
  while (game.select('events.pending').length) {
    if (++count > 100) throw new Error('100 choices on one turn');
    const entry = game.select('events.pending')[0];
    const choices = game.select('events.choices', entry.uid).filter((c) => c.available);
    // 목표 직업 트랙의 수능 컷에 못 미치면 재수(진짜 플레이어가 고를 선택 — 엔진 재수 규칙 안)
    const examMiss = targetJob && entry.id === 'evt_edu_exam_result' && (() => {
      const need = fitPercentile(game.ctx.data, game.ctx.data.jobs.jobs.find((j) => j.id === targetJob));
      const pct = game.select('education.record')?.exams?.at(-1)?.pct;
      return need != null && pct != null && pct < need;
    })();
    const choice = chooseBest(choices, rng, bot === 'random' ? null : (c) => (examMiss ? { retake: 9 }[c.id] ?? 0 : 0) + choiceScore(targetJob && entry.id.startsWith('evt_home_') ? 'stable' : bot, entry.id, c));
    if (!choice) throw new Error(`No available choice for ${entry.id} (${entry.uid})`);
    trace?.(entry.uid, choice.id);
    const result = game.dispatch('events.choose', { uid: entry.uid, choice: choice.id });
    if (!result?.ok) throw new Error(`Available choice failed: ${entry.id}/${choice.id}: ${result?.reason}`);
  }
}

export function chooseActions(game, bot, rng, targetJob) {
  const { time, jobs, turn } = game.state;
  const { age, date } = time;
  const wishInterval = bot === 'wanderer' ? 2 : 6;
  if (targetJob && age >= 16 && jobs.wish !== targetJob) game.dispatch('jobs.setWish', { job: targetJob });
  if (!targetJob && bot !== 'passive' && age >= 16 && (!jobs.wish || (age < 59 && date.month === 2 && age % wishInterval === 0))) {
    const possible = game.select('jobs.jobs').filter((job) => job.family !== 'transition');
    const recs = game.select('jobs.recommend', 12);
    const pool = ['career', 'extreme'].includes(bot)
      ? recs.slice(0, 7).map(({ job }) => possible.find((j) => j.id === job)).filter(Boolean)
      : possible;
    const wish = chooseBest(pool, rng, bot === 'career' ? (j) => game.select('jobs.guide', j.id).salary : null);
    if (wish) game.dispatch('jobs.setWish', { job: wish.id });
  }

  const offers = game.select('jobs.seek').offers;
  if (offers.length) {
    const current = jobs.job;
    const eligible = offers.filter(({ posting: p }) => !current ||
      (bot === 'career' && p.salary > current.pay * 1.05) ||
      (bot === 'wanderer' && (p.job !== current.job || p.employer !== current.employer)) ||
      bot === 'random' || bot === 'extreme');
    const take = targetJob ? rng.pick(offers.filter(({ posting: p }) => p.job === targetJob && !current))
      : bot === 'passive' ? null
      : chooseBest(bot === 'random' ? [null, ...eligible] : eligible, rng,
        bot === 'career' ? ({ posting: p }) => p.salary
          : bot === 'wanderer' ? ({ posting: p }) => p.job !== current?.job ? 1 : 0 : null);
    if (take) game.dispatch('jobs.accept', { id: take.posting.id });
    else if (bot !== 'passive') {
      for (const { posting } of offers) game.dispatch('jobs.decline', { id: posting.id });
    }
  }

  if (!jobs.seek.pending && game.select('jobs.seekStatus').ok && (turn % 2 === 0 || date.day <= 7)) {
    const employed = !!jobs.job;
    const looking = employed ? ['career', 'wanderer', 'extreme'].includes(bot) || (bot === 'random' && rng.chance(0.25))
      : rng.chance({ passive: 0.07, social: 0.55, random: 0.5 }[bot] ?? 0.95);
    if (targetJob ? !employed : looking) {
      const postings = game.select('jobs.postings').filter((p) => p.ok && jobs.seek.prep?.job !== p.job);
      const established = jobs.seek.months;
      const allowed = postings.filter((p) => {
        if (targetJob) return p.job === targetJob;
        if (bot === 'career' && employed) return p.salary > jobs.job.pay * 0.9;
        if (bot === 'career' && !employed && p.route === 'instant') return established > 12;
        if (bot === 'career' && p.route === 'startup') return established > 24;
        if (bot === 'career' && jobs.seek.prep) return established > 36;
        if (bot === 'stable' && p.route === 'startup') return false;
        if (bot === 'stable' && jobs.seek.prep) return established > 36;
        if (bot === 'passive') return p.route === 'instant';
        return true;
      });
      const selected = chooseBest(allowed, rng, {
        career: (p) => p.salary * (p.job === jobs.wish ? 1.5 : 1) * (p.route === 'instant' ? 0.4 : 1),
        // 시험 갈래(9·7·5급 등, 세션 7④)는 붙을 가능성도 본다 — 연봉만 보면 합격률 2.5%인 5급만 고른다
        stable: (p) => p.stability * 4 + p.salary / 10000 + (p.route === 'exam' ? 1 + 3 * Math.sqrt(p.chance ?? 0) : 0),
        wanderer: (p) => (p.job !== jobs.past.at(-1)?.job && p.job !== jobs.job?.job ? 3 : 0) + (p.route === 'exam' ? -2 : 0),
      }[bot]);
      if (selected) game.dispatch('jobs.apply', { id: selected.id });
    }
  }

  const partTimeRate = targetJob ? 0 : { random: 0.15, career: 0.09, social: 0.06, stable: 0.09, wanderer: 0.37, passive: 0.012, extreme: 0.15 }[bot];
  if (age >= 15 && rng.chance(partTimeRate) && game.select('partTime.eligible').ok && !game.state.jobs.job) {
    const current = game.select('partTime.list');
    if (bot === 'wanderer' && current.length && rng.chance(0.3)) {
      game.dispatch('partTime.quit', { uid: rng.pick(current).uid });
    } else {
      const posting = rng.pick(game.select('partTime.postings').filter((p) => p.ok));
      if (posting) game.dispatch('partTime.take', { id: posting.id });
    }
  }
  focus(game, bot, rng, targetJob);
}
