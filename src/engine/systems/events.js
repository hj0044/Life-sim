// events: 조건형 이벤트 풀 · 짧은 체인 · 선택지(성공 판정) · 등장 인물 지정(DESIGN 12, 18.2).
//
// 데이터: data/events/*.json — 파일마다 { "events": [이벤트...] }. 형식은 docs/EVENTS.md.
// 수치: balance.events.
//
// state.events = {
//   seq: 다음 uid,
//   pending: [{ uid, id, npc, chain, turn }]   선택을 기다리는 이벤트(UI). 있으면 다음 턴이 막힌다(turnGate), 자동 결정 턴만 성향대로
//   queue:   [{ id, npc, chain, due }]          체인 다음 단계 예약(due = 율리우스일). 예약이 있으면 촘촘 모드
//   seen:    { [eventId]: { count, last } }      등장 횟수·마지막 등장일(쿨다운·once)
//   span:    직전 기간 일수(이번 턴 발생 수 계산용)
// }
//
// 흐름(DESIGN 4): 턴 끝(turn_ended — 날짜가 넘어간 뒤)에 ① 예약된 체인 단계 ② 풀에서 0~N개를 뽑는다.
//   발생 수 ~ 포아송(per_year × 기간 년수), 최대 balance.events.max_per_turn. 후보 = 조건·쿨다운·once·인물 통과, 가중치 랜덤.
//   선택지가 없으면 바로 끝, 있으면 자동 결정 턴(ctx.turnOptions.auto)은 바로 고르고 아니면 pending.
// 등장 인물: 이벤트의 npc 규칙으로 후보를 고르고, 이벤트 조건·효과·선택지 판정을 그 사람 스코프(core/scope.js)에서 평가한다
//   → 조건식·효과식 relation / npc의 대상을 생략하면 "이 이벤트의 인물". 문구의 {npc}는 UI가 이름으로 바꾼다.
// 엔진은 문장을 만들지 않는다: 로그 { type: 'event', id, npc, choice, result, auto }.
import { compare } from '../core/conditions.js';
import { toJD, daysBetween } from '../core/dates.js';
import { withScope } from '../core/scope.js';
import { withCause } from '../core/cause.js';
import { interp, curveSchema } from '../core/curves.js';

const B = (ctx) => ctx.data.balance.events;
const YEAR = 365.2425;

// ── 이벤트 목록(데이터 객체별 캐시) ──
const indexCache = new WeakMap();
function index(ctx) {
  let ix = indexCache.get(ctx.data);
  if (!ix) {
    const all = Object.keys(ctx.data)
      .filter((k) => k.startsWith('events/'))
      .sort()
      .flatMap((k) => ctx.data[k]?.events ?? []);
    ix = { all, byId: new Map(all.map((e) => [e.id, e])), gate: new Map(all.map((e) => [e, gateOf(e)])) };
    indexCache.set(ctx.data, ix);
  }
  return ix;
}
const eventDef = (ctx, id) => index(ctx).byId.get(id);

// 후보 미리 거르기(나이 인덱스): 맨 위 when.age는 사람 스코프와 무관한 주인공 나이라, 안 맞으면 조건 평가 없이 제외해도 결과가 같다.
// 단 조건식에 난수를 쓰는 키(chance)가 있으면 평가 순서가 난수 소비를 바꾸므로 거르지 않는다.
const RNG_KEYS = /"chance"\s*:/;
function gateOf(e) {
  if (e.deprecated || e.start === false) return () => false;
  const age = e.when?.age;
  if (age === undefined || RNG_KEYS.test(JSON.stringify([e.when, e.npc?.where]))) return null;
  return (state) => compare(state.time.age, age);
}
const today = (state) => toJD(state.time.date);
const reasonOf = (entry) => `event:${entry.chain ?? entry.id}`;

// ── 등장 인물 ──
/** 이벤트 npc 규칙에 맞는 사람 id 목록(이벤트 조건 when도 그 사람 스코프에서 통과한 사람만) */
/** gender 규칙: "M"/"F" 그대로, "opposite"/"same"은 주인공 성별 기준 */
function genderOf(ctx, g) {
  if (g !== 'opposite' && g !== 'same') return g;
  const me = ctx.select('profile.sex');
  return g === 'same' ? me : me === 'M' ? 'F' : 'M';
}
// group 규칙 = 사람 탭 묶음(relations.groups): family / friend(우정 친구 이상·썸 이상) / acquaintance(그 밖)
const GROUP_KEYS = { family: 'family', friend: 'friends', acquaintance: 'acquaintances' };

// 후보 풀을 만드는 동안(조건 평가만 하고 상태를 바꾸지 않는 구간) 사람 목록 조회를 한 번씩만
const drawMemo = new WeakMap();
function memo(ctx, key, fn) {
  const m = drawMemo.get(ctx);
  if (!m) return fn();
  if (!m.has(key)) m.set(key, fn());
  return m.get(key);
}

// 스코프(후보 인물)를 읽지 않는 조건 키: 이것만 쓰는 when은 후보마다가 아니라 한 번만 평가해도 결과가 같다
const SCOPE_FREE = new Set(['age', 'school_stage', 'life_stage', 'relation_stage', 'flag', 'flags_none']);
const scopeFreeMemo = new WeakMap();
function scopeFree(cond) {
  if (!cond || typeof cond !== 'object') return true;
  let v = scopeFreeMemo.get(cond);
  if (v === undefined) {
    v = Object.entries(cond).every(([k, c]) => (k === 'all' || k === 'any' ? c.every(scopeFree) : k === 'not' ? scopeFree(c) : SCOPE_FREE.has(k)));
    scopeFreeMemo.set(cond, v);
  }
  return v;
}

function npcCandidates(state, ctx, ev) {
  const spec = ev.npc;
  // when이 주인공 기준뿐이면 먼저 한 번만 본다(거짓이면 후보 목록을 만들 필요가 없다)
  const heroOnly = scopeFree(ev.when);
  if (heroOnly && !ctx.check(ev.when ?? {})) return [];
  const known = memo(ctx, 'ids', () => (ctx.has('relations.ids') ? ctx.select('relations.ids') : []));
  let ids = known;
  if (spec.from === 'focus') ids = ids.filter((id) => ctx.select('relations.get', id)?.last_focus === state.turn);
  if (spec.group) {
    const g = memo(ctx, 'groups', () => ctx.select('relations.groups'));
    const ok = new Set([].concat(spec.group).flatMap((k) => g[GROUP_KEYS[k]] ?? []));
    ids = ids.filter((id) => ok.has(id));
  }
  const filter = {};
  for (const k of ['role', 'generation']) if (spec[k]) filter[k] = spec[k];
  if (spec.gender) filter.gender = genderOf(ctx, spec.gender);
  if (Object.keys(filter).length) {
    const ok = memo(ctx, `list:${JSON.stringify(filter)}`, () => new Set(ctx.select('npc.list', { ...filter, met: true })));
    ids = ids.filter((id) => ok.has(id));
  }
  return ids.filter((id) => withScope(ctx, id, () => ctx.check(spec.where ?? {}) && (heroOnly || ctx.check(ev.when ?? {}))));
}

/** npc.from = "new": 새로 데려올 사람의 조건(npc.recruitable 필터) */
function recruitFilter(ctx, spec) {
  const f = { role: [].concat(spec.role ?? [])[0] };
  if (spec.gender) f.gender = genderOf(ctx, spec.gender);
  if (spec.generation) f.generation = spec.generation;
  if (spec.age !== undefined) f.age = spec.age;
  return f;
}

/** 지금 이 이벤트가 나올 수 있으면 { npcs: 후보 | null } 아니면 null */
function eligible(state, ctx, ev) {
  if (ev.deprecated || ev.start === false) return null;
  const seen = state.events.seen[ev.id];
  if (seen) {
    if (ev.once || (ev.max_times != null && seen.count >= ev.max_times)) return null;
    const cd = ev.cooldown_days ?? B(ctx).cooldown_days;
    if (today(state) - seen.last < cd) return null;
  }
  if (!ev.npc) return ctx.check(ev.when ?? {}) ? { npcs: null } : null;
  // 새 인물: 데려올 사람이 있어야 한다(when은 주인공 기준 — 아직 관계가 없으므로)
  if (ev.npc.from === 'new') {
    if (!ctx.has('npc.recruitable') || !ctx.check(ev.when ?? {})) return null;
    return ctx.select('npc.recruitable', recruitFilter(ctx, ev.npc)).length ? { npcs: null, recruit: true } : null;
  }
  const npcs = npcCandidates(state, ctx, ev);
  if (npcs.length) return { npcs };
  return ev.npc.required === false && ctx.check(ev.when ?? {}) ? { npcs: [] } : null;
}

// ── 성공 판정 ──
/** 판정 점수(랜덤 전): 능력치 가중 평균 + Σ 관계 × 계수 + bonus */
function checkScore(state, ctx, check, npc, context = []) {
  let score = check.bonus ?? 0;
  // 체인 컨텍스트: 앞 단계 결과가 남긴 태그(예: 먼저 사과함)에 붙은 보너스
  for (const [tag, b] of Object.entries(check.context_bonus ?? {})) if (context.includes(tag)) score += b;
  const stats = Object.entries(check.stats ?? {});
  const wsum = stats.reduce((a, [, w]) => a + w, 0);
  if (wsum > 0) {
    const v = (id) => (state.stats[id] ? ctx.select('stats.value', id) : ctx.select('stats.group', id).value);
    score += stats.reduce((a, [id, w]) => a + v(id) * w, 0) / wsum;
  }
  const r = npc && ctx.has('relations.get') ? ctx.select('relations.get', npc) : null;
  // 관계 수치가 음수면 덜 가혹하게(balance.events.relation_negative_scale)
  const neg = B(ctx).relation_negative_scale ?? 1;
  for (const [k, w] of Object.entries(check.relation ?? {})) {
    const v = r?.[k] ?? 0;
    score += (v < 0 ? v * neg : v) * w;
  }
  return score;
}
/** 성공 확률(0~1): 점수 + 균등(-luck, +luck) ≥ difficulty */
/** 난이도: 숫자 그대로, 또는 말(easy/normal/hard/very_hard) = 이 나이 평균 능력치(balance.events.difficulty.typical) + 단계 보정 */
function difficultyOf(state, ctx, d) {
  if (typeof d === 'number') return d;
  const D = B(ctx).difficulty;
  return interp(D.typical, ctx.select('time.ageExact')) + (D.levels[d] ?? 0);
}

/** 성공 확률: 점수 + 균등(-luck, +luck) ≥ difficulty 의 확률을 [chance_min, chance_max]로 자른 값 */
function chanceOf(state, ctx, check, npc, context = []) {
  const s = checkScore(state, ctx, check, npc, context) - difficultyOf(state, ctx, check.difficulty);
  const luck = check.luck ?? B(ctx).luck;
  const raw = luck <= 0 ? (s >= 0 ? 1 : 0) : (s + luck) / (2 * luck);
  return Math.max(B(ctx).chance_min ?? 0, Math.min(B(ctx).chance_max ?? 1, raw));
}

// ── 선택지 ──
const choiceOk = (ctx, entry, c) => withScope(ctx, entry.npc, () => ctx.check(c.if ?? {}));

function autoChoice(state, ctx, entry) {
  const ev = eventDef(ctx, entry.id);
  const opts = ev.choices.filter((c) => choiceOk(ctx, entry, c));
  return ctx.rng.weighted(opts, (c) => {
    let w = 1;
    for (const [trait, coef] of Object.entries(c.auto ?? {})) w *= Math.max(0.05, 1 + (coef * (ctx.select('personality.trait', trait) - 50)) / 50);
    if (c.check) w *= 0.5 + chanceOf(state, ctx, c.check, entry.npc, entry.context);
    // auto_if: 이 조건이 참이면 자동 결정에서 크게 선호(예: 시스템이 정해 둔 기본 진로 — 교육 edu_option.plan)
    if (c.auto_if && withScope(ctx, entry.npc, () => ctx.check(c.auto_if))) w *= B(ctx).auto_if_weight ?? 1;
    return w;
  });
}

// ── 발생·결과 ──
function show(state, ctx, ev, npc, chain, context, vars = null) {
  // 새 인물 이벤트: 지금 데려와 만난다(npc 시스템) → 그 사람이 등장 인물
  if (!npc && ev.npc?.from === 'new' && ctx.has('npc.recruitable')) {
    npc = ctx.dispatch('npc.recruit', recruitFilter(ctx, ev.npc))?.id ?? null;
    if (!npc) return null; // 같은 턴에 다른 만남 이벤트가 마지막 후보를 데려갔다 → 이번엔 안 뜬다
  }
  const rec = (state.events.seen[ev.id] ??= { count: 0, last: 0 });
  rec.count++;
  rec.last = today(state);
  const entry = { uid: state.events.seq++, id: ev.id, npc: npc ?? null, chain: chain ?? ev.chain ?? null, turn: state.turn, context: [...(context ?? [])], ...(vars ? { vars } : {}) };
  if (ev.effect) withCause(ctx, { cause: 'event', ref: entry.id }, () => withScope(ctx, entry.npc, () => ctx.applyEffect(ev.effect)));
  ctx.emit('event_shown', { uid: entry.uid, id: ev.id, npc: entry.npc });
  if (!ev.choices?.length) finish(state, ctx, entry, null, { next: ev.next }, null, false);
  else if (ctx.turnOptions.auto) resolve(state, ctx, entry, autoChoice(state, ctx, entry), true);
  else state.events.pending.push(entry);
  return entry;
}

function resolve(state, ctx, entry, choice, auto) {
  let outcome = choice.result ?? {};
  let result = null;
  let chance = null;
  if (choice.check) {
    // 화면의 성공 %와 같은 확률로 판정(하한·상한 포함)
    chance = chanceOf(state, ctx, choice.check, entry.npc, entry.context);
    const ok = ctx.rng.float() < chance;
    result = ok ? 'success' : 'fail';
    outcome = (ok ? choice.success : choice.fail) ?? {};
  }
  return finish(state, ctx, entry, choice, outcome, result, auto, chance);
}

function finish(state, ctx, entry, choice, outcome, result, auto, chance = null) {
  if (outcome.effect) withCause(ctx, { cause: 'event', ref: entry.id }, () => withScope(ctx, entry.npc, () => ctx.applyEffect(outcome.effect)));
  ctx.log({ type: 'event', id: entry.id, uid: entry.uid, npc: entry.npc, choice: choice?.id ?? null, result, chance, auto, chain: entry.chain });
  ctx.emit('event_resolved', { uid: entry.uid, id: entry.id, npc: entry.npc, choice: choice?.id ?? null, result, chance, chain: entry.chain });
  // 앨범: album: true인 이벤트 결과는 로그(log_max로 잘림)와 별도로 평생 남긴다
  const def = eventDef(ctx, entry.id);
  if (def?.album) {
    const album = (state.events.album ??= []);
    album.push({ uid: entry.uid, id: entry.id, npc: entry.npc, choice: choice?.id ?? null, result, date: { ...state.time.date }, age: ctx.select('time.age'), turn: state.turn });
    const max = B(ctx).album_max ?? 200;
    if (album.length > max) album.splice(0, album.length - max);
  }
  // 체인: 다음 단계 예약(촘촘 모드 유지) 또는 끝(촘촘 모드 해제)
  if (outcome.next) {
    const days = outcome.next_delay_days ?? B(ctx).chain_delay_days;
    // 체인 컨텍스트: 지금까지의 태그 + 이번 결과의 context → 다음 단계 판정 보너스(check.context_bonus)
    const context = [...new Set([...(entry.context ?? []), ...(outcome.context ?? [])])];
    state.events.queue.push({ id: outcome.next, npc: entry.npc, chain: entry.chain ?? entry.id, due: today(state) + days, context });
    ctx.dispatch('time.enterDense', { reason: reasonOf({ ...entry, chain: entry.chain ?? entry.id }) });
  } else {
    ctx.dispatch('time.exitDense', { reason: reasonOf(entry) }); // 체인이 아니었으면 아무 일 없음
  }
  return { ok: true, uid: entry.uid, result, text: outcome.text ?? '', next: outcome.next ?? null };
}

/** 이번 턴 발생 수: 포아송(λ = per_year × 년수), 최대 max_per_turn */
function drawCount(state, ctx) {
  const rule = B(ctx).rate.find((r) => ctx.check(r.when ?? {}));
  const lambda = (rule?.per_year ?? 0) * (state.events.span / YEAR);
  const L = Math.exp(-lambda);
  let k = 0;
  let p = ctx.rng.float();
  while (p > L && k < B(ctx).max_per_turn) {
    k++;
    p *= ctx.rng.float();
  }
  return k;
}

function turnEvents(state, ctx) {
  const ev = state.events;
  // ① 예약된 체인 단계(조건이 안 맞으면 체인이 끊긴다)
  const due = ev.queue.filter((q) => q.due <= today(state));
  ev.queue = ev.queue.filter((q) => q.due > today(state));
  for (const q of due) {
    const def = eventDef(ctx, q.id);
    const ok = def && !def.deprecated && withScope(ctx, q.npc, () => ctx.check(def.when ?? {}));
    if (ok) show(state, ctx, def, q.npc, q.chain, q.context);
    else {
      ctx.log({ type: 'event_chain_broken', id: q.id, chain: q.chain, npc: q.npc });
      ctx.dispatch('time.exitDense', { reason: `event:${q.chain}` });
    }
  }
  // ② 풀에서 뽑기(체인 진행 중엔 새 이벤트를 끼우지 않는다)
  if (due.length || ev.queue.length) return;
  let k = drawCount(state, ctx);
  if (!k) return;
  const pool = [];
  const { all, gate } = index(ctx);
  drawMemo.set(ctx, new Map());
  try {
    for (const e of all) {
      const g = gate.get(e);
      if (g && !g(state)) continue;
      const el = eligible(state, ctx, e);
      // 반복 감쇠: 본 횟수만큼 가중치 × repeat_decay^n (repeat_floor 아래로는 안 내려감)
      const n = state.events.seen[e.id]?.count ?? 0;
      const decay = n ? Math.max(B(ctx).repeat_floor ?? 0, (B(ctx).repeat_decay ?? 1) ** n) : 1;
      if (el) pool.push({ e, npcs: el.npcs, weight: (e.weight ?? 1) * decay });
    }
  } finally {
    drawMemo.delete(ctx);
  }
  while (k-- > 0 && pool.length) {
    const pick = ctx.rng.weighted(pool);
    if (!pick) break;
    pool.splice(pool.indexOf(pick), 1);
    const npc = pick.npcs?.length ? ctx.rng.pick(pick.npcs) : null;
    show(state, ctx, pick.e, npc, null);
  }
}

// ── 스키마(파일 수가 정해지지 않아 data에서 만든다) ──
const PLACEHOLDERS = ['npc', 'name'];
// 시스템 결정 이벤트 치환값(세션 7③ — events.trigger의 vars): 끝이 _won(금액) _type _name _min(분) _pct _n(숫자)인 소문자 키
const SYSTEM_VAR = /^[a-z]+(_[a-z]+)*_(won|type|name|min|pct|n)$/;
const textSchema = {
  type: 'string',
  custom: (v) => {
    // {npc} {name} 치환 + 앞 단어 받침에 맞춘 조사 {을/를} {이/가} {은/는} {과/와} {으로/로}
    const bad = [...v.matchAll(/\{([^}]*)\}/g)].map((m) => m[1]).filter((k) => !PLACEHOLDERS.includes(k) && !SYSTEM_VAR.test(k) && !/^[가-힣]+\/[가-힣]+$/.test(k));
    return bad.length ? `알 수 없는 치환 {${bad.join('}, {')}} (쓸 수 있는 것: {npc} {name} {을/를} 같은 조사)` : null;
  },
};
const outcomeSchema = {
  type: 'object',
  properties: {
    text: textSchema, effect: { type: 'effect' }, next: { type: 'string', ref: 'event' }, next_delay_days: { type: 'integer', min: 1 },
    context: { type: 'array', items: { type: 'string' } },
  },
  custom: (o) => (o.context && !o.next ? 'context는 next가 있을 때만(다음 단계 판정 보너스용)' : null),
};
const usesNpc = (ev) => JSON.stringify([ev.text, ev.title, ev.choices]).includes('{npc}');

function eventSchema(data) {
  const statIds = new Set([
    ...(data['defs/stats']?.stats ?? []).map((s) => s.id),
    ...(data['defs/stats']?.groups ?? []).map((g) => g.id),
  ]);
  const checkSchema = {
    type: 'object',
    required: ['difficulty'],
    properties: {
      stats: {
        type: 'object',
        values: { type: 'number', min: 0 },
        custom: (v) => {
          const bad = Object.keys(v).filter((k) => !statIds.has(k));
          return bad.length ? `없는 능력치·계열 ${bad.join(', ')}` : null;
        },
      },
      relation: { type: 'object', values: { type: 'number' }, custom: (v) => (Object.keys(v).every((k) => ['intimacy', 'trust', 'romance'].includes(k)) ? null : 'relation은 intimacy/trust/romance만') },
      bonus: { type: 'number' },
      context_bonus: { type: 'object', values: { type: 'number' } },
      difficulty: {
        type: 'any',
        custom: (v) => (typeof v === 'number' || Object.keys(data.balance?.events?.difficulty?.levels ?? {}).includes(v) ? null : `difficulty는 숫자 또는 ${Object.keys(data.balance?.events?.difficulty?.levels ?? {}).join('/')}`),
      },
      luck: { type: 'number', min: 0 },
    },
  };
  const choiceSchema = {
    type: 'object',
    required: ['id', 'text'],
    properties: {
      id: { type: 'string' },
      text: textSchema,
      if: { type: 'condition' },
      auto: { type: 'object', keyRef: 'big5', values: { type: 'number', min: -1, max: 1 } },
      auto_if: { type: 'condition' },
      check: checkSchema,
      result: outcomeSchema,
      success: outcomeSchema,
      fail: outcomeSchema,
    },
    custom: (c) => {
      if (c.check) return c.success && c.fail ? (c.result ? `${c.id}: check가 있으면 result 대신 success/fail` : null) : `${c.id}: check가 있으면 success와 fail 둘 다 필요`;
      return c.success || c.fail ? `${c.id}: success/fail은 check가 있을 때만` : null;
    },
  };
  return {
    type: 'object',
    required: ['id', 'title', 'text'],
    properties: {
      id: { type: 'string', id: 'event', custom: (v) => (/^evt_[a-z0-9_]+$/.test(v) ? null : `id 형식은 evt_소문자_숫자: ${v}`) },
      title: textSchema,
      text: textSchema,
      when: { type: 'condition' },
      weight: { type: 'number', min: 0 },
      cooldown_days: { type: 'integer', min: 0 },
      once: { type: 'boolean' },
      max_times: { type: 'integer', min: 1 },
      chain: { type: 'string' },
      start: { type: 'boolean' },
      npc: {
        type: 'object',
        properties: {
          from: { type: 'string', enum: ['met', 'focus', 'new'] },
          role: { type: 'array', items: { type: 'string', ref: 'npc_role' } },
          group: { type: 'array', items: { type: 'string', enum: ['family', 'friend', 'acquaintance'] } },
          gender: { type: 'string', enum: ['M', 'F', 'opposite', 'same'] },
          age: { type: 'any' },
          generation: { type: 'array', items: { type: 'string', enum: ['peer', 'elder', 'junior', 'family'] } },
          where: { type: 'condition' },
          required: { type: 'boolean' },
        },
      },
      effect: { type: 'effect' },
      next: { type: 'string', ref: 'event' },
      choices: {
        type: 'array',
        items: choiceSchema,
        custom: (v) => {
          const ids = v.map((c) => c.id);
          return new Set(ids).size === ids.length ? null : '선택지 id 중복';
        },
      },
      tags: { type: 'array', items: { type: 'string' } },
      hide_locked_choices: { type: 'boolean' }, // true면 조건(if)이 안 맞는 선택지는 보이지 않는다(해당 없는 선택지 — 예: 미혼의 '주말 부부')
      ai: { type: 'boolean' },
      album: { type: 'boolean' },
      notice: { type: 'boolean' },
      icon: { type: 'string' },
      note: { type: 'string' },
      deprecated: { type: 'boolean' },
    },
    custom: (ev) => {
      if (usesNpc(ev) && !ev.npc) return `${ev.id}: 문구에 {npc}가 있으면 npc 규칙이 필요`;
      if (ev.next && ev.choices?.length) return `${ev.id}: 이벤트의 next는 선택지가 없을 때만(선택지는 결과의 next)`;
      if (ev.notice && ev.choices?.length) return `${ev.id}: notice(상태 알림)는 선택지가 없을 때만`;
      if (ev.npc?.from === 'new' && (ev.npc.role ?? []).length !== 1) return `${ev.id}: npc.from = "new"는 role 하나가 필요(새로 만날 사람의 역할)`;
      if (ev.npc?.from === 'new' && (ev.npc.where || ev.npc.group)) return `${ev.id}: npc.from = "new"에는 where·group을 쓸 수 없음(아직 관계가 없음)`;
      return null;
    },
  };
}

function schemas(data) {
  const ev = eventSchema(data);
  const out = {
    'balance.events': {
      type: 'object',
      required: ['rate', 'max_per_turn', 'cooldown_days', 'chain_delay_days', 'luck'],
      properties: {
        rate: { type: 'array', items: { type: 'object', required: ['when', 'per_year'], properties: { when: { type: 'condition' }, per_year: { type: 'number', min: 0 } } } },
        max_per_turn: { type: 'integer', min: 0 },
        cooldown_days: { type: 'integer', min: 0 },
        chain_delay_days: { type: 'integer', min: 1 },
        luck: { type: 'number', min: 0 },
        album_max: { type: 'integer', min: 1 },
        chance_min: { type: 'number', min: 0, max: 1 },
        chance_max: { type: 'number', min: 0, max: 1 },
        relation_negative_scale: { type: 'number', min: 0 },
        repeat_decay: { type: 'number', min: 0, max: 1 },
        repeat_floor: { type: 'number', min: 0, max: 1 },
        auto_if_weight: { type: 'number', min: 1 },
        difficulty: {
          type: 'object',
          required: ['typical', 'levels'],
          properties: { _note: { type: 'string' }, typical: curveSchema, levels: { type: 'object', values: { type: 'number' } } },
        },
        _note: { type: 'string' },
      },
    },
  };
  for (const k of Object.keys(data).filter((x) => x.startsWith('events/'))) {
    out[k] = { type: 'object', required: ['events'], properties: { _note: { type: 'string' }, events: { type: 'array', items: ev } } };
  }
  return out;
}

export default {
  id: 'events',
  order: 200,
  schemas,

  initState(state) {
    state.events ??= {};
    const e = state.events;
    e.seq ??= 1;
    e.pending ??= [];
    e.queue ??= [];
    e.seen ??= {};
    e.span ??= 0;
    e.album ??= [];
  },

  // 선택을 기다리는 이벤트가 있으면 다음 턴을 막는다(자동 결정 턴은 game이 통과시킨다 → onTurn에서 성향대로)
  turnGate: (state) => (state.events.pending.length ? 'events_pending' : null),

  // 턴 시작: 자동 결정 턴이면 안 고른 선택을 성향대로
  onTurn(state, ctx) {
    for (const entry of [...state.events.pending]) {
      state.events.pending = state.events.pending.filter((p) => p.uid !== entry.uid);
      resolve(state, ctx, entry, autoChoice(state, ctx, entry), true);
    }
  },

  on: {
    date_changed(state, { from, to }) {
      state.events.span = daysBetween(from, to);
    },
    turn_ended(state, payload, ctx) {
      turnEvents(state, ctx);
    },
  },

  selectors: {
    /** 이벤트 정의 */
    def: (state, ctx, id) => eventDef(ctx, id) ?? null,
    /** 전체 이벤트 정의 목록 */
    all: (state, ctx) => index(ctx).all,
    /** 선택을 기다리는 이벤트 */
    pending: (state) => state.events.pending,
    /** 선택지 상태: [{ id, text, available, chance(0~1|null) }] */
    choices(state, ctx, uid) {
      const entry = state.events.pending.find((p) => p.uid === uid);
      if (!entry) return [];
      const def = eventDef(ctx, entry.id);
      return def.choices.map((c) => ({
        id: c.id,
        text: c.text,
        available: choiceOk(ctx, entry, c),
        chance: c.check ? chanceOf(state, ctx, c.check, entry.npc, entry.context) : null,
      })).filter((c) => !def.hide_locked_choices || c.available);
    },
    /** 지금 이 이벤트가 나올 수 있는지(디버그·테스트) */
    eligible: (state, ctx, id) => eligible(state, ctx, eventDef(ctx, id)),
    /** 별일 없음(체인 예약·대기 선택 없음) — time의 기간 건너뛰기 판단 */
    quiet: (state) => !state.events.queue.length && !state.events.pending.length,
    seen: (state, ctx, id) => state.events.seen[id] ?? null,
    /** 앨범에 남은 중요 이벤트 결과(오래된 순): [{ uid, id, npc, choice, result, date, age, turn }] */
    album: (state) => state.events.album ?? [],
  },

  actions: {
    /** 선택 { uid, choice } → { ok, result, text, next } */
    choose(state, { uid, choice }, ctx) {
      const entry = state.events.pending.find((p) => p.uid === uid);
      if (!entry) return { ok: false, reason: '없는 이벤트' };
      const c = eventDef(ctx, entry.id).choices.find((x) => x.id === choice);
      if (!c) return { ok: false, reason: '없는 선택지' };
      if (!choiceOk(ctx, entry, c)) return { ok: false, reason: '고를 수 없는 선택지' };
      state.events.pending = state.events.pending.filter((p) => p.uid !== uid);
      return resolve(state, ctx, entry, c, false);
    },
    /** 성향대로 자동 선택 { uid } */
    auto(state, { uid }, ctx) {
      const entry = state.events.pending.find((p) => p.uid === uid);
      if (!entry) return { ok: false, reason: '없는 이벤트' };
      state.events.pending = state.events.pending.filter((p) => p.uid !== uid);
      return resolve(state, ctx, entry, autoChoice(state, ctx, entry), true);
    },
    /** 강제 발생(시스템 결정 이벤트·디버그·테스트) { id, npc?, vars? } — 조건·쿨다운 무시. vars = 화면 문구 치환값(문자열, 세션 7③: 보증금·월세 등) */
    trigger(state, { id, npc, vars }, ctx) {
      const def = eventDef(ctx, id);
      if (!def) return { ok: false, reason: '없는 이벤트' };
      const entry = show(state, ctx, def, npc ?? null, null, null, vars ?? null);
      if (!entry) return { ok: false, reason: '등장 인물 없음' };
      return { ok: true, uid: entry.uid, pending: state.events.pending.some((p) => p.uid === entry.uid) };
    },
  },

  conditions: {
    // { "event_seen": "evt_x" } / { "event_seen": { "evt_x": ">=2" } }  등장한 적 있는지·횟수
    event_seen(state, arg) {
      if (typeof arg === 'string' || Array.isArray(arg)) return [].concat(arg).every((id) => state.events.seen[id]);
      return Object.entries(arg).every(([id, spec]) => compare(state.events.seen[id]?.count ?? 0, spec));
    },
  },
};

export { checkScore, chanceOf };
