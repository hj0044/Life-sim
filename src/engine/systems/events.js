// events: 조건형 이벤트 풀 · 짧은 체인 · 선택지(성공 판정) · 등장 인물 지정(DESIGN 12, 18.2).
//
// 데이터: data/events/*.json — 파일마다 { "events": [이벤트...] }. 형식은 docs/EVENTS.md.
// 수치: balance.events.
//
// state.events = {
//   seq: 다음 uid,
//   pending: [{ uid, id, npc, chain, turn }]   선택을 기다리는 이벤트(UI). 다음 턴 시작까지 안 고르면 성향대로 자동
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
    ix = { all, byId: new Map(all.map((e) => [e.id, e])) };
    indexCache.set(ctx.data, ix);
  }
  return ix;
}
const eventDef = (ctx, id) => index(ctx).byId.get(id);
const today = (state) => toJD(state.time.date);
const reasonOf = (entry) => `event:${entry.chain ?? entry.id}`;

// ── 등장 인물 ──
/** 이벤트 npc 규칙에 맞는 사람 id 목록(이벤트 조건 when도 그 사람 스코프에서 통과한 사람만) */
function npcCandidates(state, ctx, ev) {
  const spec = ev.npc;
  const known = ctx.has('relations.ids') ? ctx.select('relations.ids') : [];
  let ids = known;
  if (spec.from === 'focus') ids = ids.filter((id) => ctx.select('relations.get', id)?.last_focus === state.turn);
  const filter = {};
  for (const k of ['role', 'group', 'gender', 'generation']) if (spec[k]) filter[k] = spec[k];
  if (Object.keys(filter).length) {
    const ok = new Set(ctx.select('npc.list', { ...filter, met: true }));
    ids = ids.filter((id) => ok.has(id));
  }
  return ids.filter((id) => withScope(ctx, id, () => ctx.check(spec.where ?? {}) && ctx.check(ev.when ?? {})));
}

/** 지금 이 이벤트가 나올 수 있으면 { npcs: 후보 | null } 아니면 null */
function eligible(state, ctx, ev) {
  if (ev.deprecated || ev.start === false) return null;
  const seen = state.events.seen[ev.id];
  if (seen) {
    if (ev.once) return null;
    const cd = ev.cooldown_days ?? B(ctx).cooldown_days;
    if (today(state) - seen.last < cd) return null;
  }
  if (!ev.npc) return ctx.check(ev.when ?? {}) ? { npcs: null } : null;
  const npcs = npcCandidates(state, ctx, ev);
  if (npcs.length) return { npcs };
  return ev.npc.required === false && ctx.check(ev.when ?? {}) ? { npcs: [] } : null;
}

// ── 성공 판정 ──
/** 판정 점수(랜덤 전): 능력치 가중 평균 + Σ 관계 × 계수 + bonus */
function checkScore(state, ctx, check, npc) {
  let score = check.bonus ?? 0;
  const stats = Object.entries(check.stats ?? {});
  const wsum = stats.reduce((a, [, w]) => a + w, 0);
  if (wsum > 0) {
    const v = (id) => (state.stats[id] ? ctx.select('stats.value', id) : ctx.select('stats.group', id).value);
    score += stats.reduce((a, [id, w]) => a + v(id) * w, 0) / wsum;
  }
  const r = npc && ctx.has('relations.get') ? ctx.select('relations.get', npc) : null;
  for (const [k, w] of Object.entries(check.relation ?? {})) score += (r?.[k] ?? 0) * w;
  return score;
}
/** 성공 확률(0~1): 점수 + 균등(-luck, +luck) ≥ difficulty */
function chanceOf(state, ctx, check, npc) {
  const s = checkScore(state, ctx, check, npc) - check.difficulty;
  const luck = check.luck ?? B(ctx).luck;
  if (luck <= 0) return s >= 0 ? 1 : 0;
  return Math.max(0, Math.min(1, (s + luck) / (2 * luck)));
}

// ── 선택지 ──
const choiceOk = (ctx, entry, c) => withScope(ctx, entry.npc, () => ctx.check(c.if ?? {}));

function autoChoice(state, ctx, entry) {
  const ev = eventDef(ctx, entry.id);
  const opts = ev.choices.filter((c) => choiceOk(ctx, entry, c));
  return ctx.rng.weighted(opts, (c) => {
    let w = 1;
    for (const [trait, coef] of Object.entries(c.auto ?? {})) w *= Math.max(0.05, 1 + (coef * (ctx.select('personality.trait', trait) - 50)) / 50);
    if (c.check) w *= 0.5 + chanceOf(state, ctx, c.check, entry.npc);
    return w;
  });
}

// ── 발생·결과 ──
function show(state, ctx, ev, npc, chain) {
  const rec = (state.events.seen[ev.id] ??= { count: 0, last: 0 });
  rec.count++;
  rec.last = today(state);
  const entry = { uid: state.events.seq++, id: ev.id, npc: npc ?? null, chain: chain ?? ev.chain ?? null, turn: state.turn };
  if (ev.effect) withScope(ctx, entry.npc, () => ctx.applyEffect(ev.effect));
  ctx.emit('event_shown', { uid: entry.uid, id: ev.id, npc: entry.npc });
  if (!ev.choices?.length) finish(state, ctx, entry, null, { next: ev.next }, null, false);
  else if (ctx.turnOptions.auto) resolve(state, ctx, entry, autoChoice(state, ctx, entry), true);
  else state.events.pending.push(entry);
  return entry;
}

function resolve(state, ctx, entry, choice, auto) {
  let outcome = choice.result ?? {};
  let result = null;
  if (choice.check) {
    const luck = choice.check.luck ?? B(ctx).luck;
    const ok = checkScore(state, ctx, choice.check, entry.npc) + ctx.rng.float(-luck, luck) >= choice.check.difficulty;
    result = ok ? 'success' : 'fail';
    outcome = (ok ? choice.success : choice.fail) ?? {};
  }
  return finish(state, ctx, entry, choice, outcome, result, auto);
}

function finish(state, ctx, entry, choice, outcome, result, auto) {
  if (outcome.effect) withScope(ctx, entry.npc, () => ctx.applyEffect(outcome.effect));
  ctx.log({ type: 'event', id: entry.id, uid: entry.uid, npc: entry.npc, choice: choice?.id ?? null, result, auto, chain: entry.chain });
  ctx.emit('event_resolved', { uid: entry.uid, id: entry.id, npc: entry.npc, choice: choice?.id ?? null, result, chain: entry.chain });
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
    state.events.queue.push({ id: outcome.next, npc: entry.npc, chain: entry.chain ?? entry.id, due: today(state) + days });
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
    if (ok) show(state, ctx, def, q.npc, q.chain);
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
  for (const e of index(ctx).all) {
    const el = eligible(state, ctx, e);
    if (el) pool.push({ e, npcs: el.npcs, weight: e.weight ?? 1 });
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
const textSchema = {
  type: 'string',
  custom: (v) => {
    // {npc} {name} 치환 + 앞 단어 받침에 맞춘 조사 {을/를} {이/가} {은/는} {과/와} {으로/로}
    const bad = [...v.matchAll(/\{([^}]*)\}/g)].map((m) => m[1]).filter((k) => !PLACEHOLDERS.includes(k) && !/^[가-힣]+\/[가-힣]+$/.test(k));
    return bad.length ? `알 수 없는 치환 {${bad.join('}, {')}} (쓸 수 있는 것: {npc} {name} {을/를} 같은 조사)` : null;
  },
};
const outcomeSchema = {
  type: 'object',
  properties: { text: textSchema, effect: { type: 'effect' }, next: { type: 'string', ref: 'event' }, next_delay_days: { type: 'integer', min: 1 } },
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
      difficulty: { type: 'number' },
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
      chain: { type: 'string' },
      start: { type: 'boolean' },
      npc: {
        type: 'object',
        properties: {
          from: { type: 'string', enum: ['met', 'focus'] },
          role: { type: 'array', items: { type: 'string', ref: 'npc_role' } },
          group: { type: 'array', items: { type: 'string', enum: ['family', 'friend', 'acquaintance'] } },
          gender: { type: 'string', enum: ['M', 'F'] },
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
      ai: { type: 'boolean' },
      album: { type: 'boolean' },
      icon: { type: 'string' },
      note: { type: 'string' },
      deprecated: { type: 'boolean' },
    },
    custom: (ev) => {
      if (usesNpc(ev) && !ev.npc) return `${ev.id}: 문구에 {npc}가 있으면 npc 규칙이 필요`;
      if (ev.next && ev.choices?.length) return `${ev.id}: 이벤트의 next는 선택지가 없을 때만(선택지는 결과의 next)`;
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

  // 턴 시작: 지난 턴에 안 고른 선택은 성향대로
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
      return eventDef(ctx, entry.id).choices.map((c) => ({
        id: c.id,
        text: c.text,
        available: choiceOk(ctx, entry, c),
        chance: c.check ? chanceOf(state, ctx, c.check, entry.npc) : null,
      }));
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
    /** 강제 발생(디버그·테스트) { id, npc? } — 조건·쿨다운 무시 */
    trigger(state, { id, npc }, ctx) {
      const def = eventDef(ctx, id);
      if (!def) return { ok: false, reason: '없는 이벤트' };
      const entry = show(state, ctx, def, npc ?? null, null);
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
