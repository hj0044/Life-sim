// romance: 연애 현실화 — 독점성(연인 기본 한 명), 질투, 권태, 바람(cheating)과 발각, 상처(heartbreak), 이별 사유(DESIGN 10.4, 세션 6.5-2).
// 정의: data/defs/romance.json, 수치: balance.romance_life. 관계 수치·단계는 relations(단일 출처)만 쓰고 여기선 actions로 바꾼다.
//
// state.romance = {
//   people: { [partnerId]: { jealousy, boredom, since(날짜) } }   지금 연인(lover·engaged·spouse)마다
//   cheating: [{ id, by: 'hero'|partnerId, partner, with, with_name, since, discovered: turn|null, ended: turn|null }]
//   heartbreak: { level, cheated_on, cheated, breakups }     상처: 다음 연애 신뢰 상한·의심(발각 확률) 보정
//   breakups: [{ npc, reason, turn, age, by }]               이별 기록(사유)
//   pending: { [partnerId]: { reason, by } }                 지금 내는 이별의 사유·누가(단절 진입 때 기록)
//   acc, seq
// }
// 이성 간만(연애 축은 relations가 이성에게만 연다). 결혼 뒤 외도·이혼과 가벼운 관계는 세션 8 — 배우자 발각은 버스 이벤트만 낸다.
import { compare, inList } from '../core/conditions.js';
import { daysBetween } from '../core/dates.js';
import { clamp } from '../core/curves.js';
import { scopeOf, checkIn } from '../core/scope.js';

const HERO = 'hero';
const defs = (ctx) => ctx.data['defs/romance'];
const bal = (ctx) => ctx.data.balance.romance_life;
const yearsChance = (perYear, years) => 1 - Math.exp(-Math.max(0, perYear) * years);
const rel = (ctx, id) => ctx.select('relations.get', id);
const nameOf = (ctx, id) => ctx.select('npc.brief', id)?.name ?? '';
// 연인 = 연애 확정 관계 플래그(dating·engaged·married — commit이 붙이고 이별·이혼이 뗀다). 단계(lover)는 연애 수치 문턱으로 흔들릴 수 있어 쓰지 않는다
const partnerFlags = (ctx) => defs(ctx).partner_flags;
const isPartner = (ctx, r) => !!r && partnerFlags(ctx).some((f) => r.flags.includes(f));
const depth = (ctx, r) => Math.max(-1, ...partnerFlags(ctx).map((f, i) => (r?.flags.includes(f) ? i : -1)));
const partners = (ctx) => ctx.select('relations.ids').filter((id) => isPartner(ctx, rel(ctx, id)));
const turnOf = (state) => state.turn ?? 0;
const today = (state) => state.time.date;
const yearsSince = (state, date) => daysBetween(date, today(state)) / 365.2425;

/** Big5 배율: Π(1 + coef × (v - 50) / 50) */
function traitMod(ctx, id, mods) {
  const b = id === HERO ? Object.fromEntries(['openness', 'conscientiousness', 'extraversion', 'agreeableness', 'neuroticism'].map((k) => [k, ctx.select('personality.trait', k)])) : ctx.select('npc.big5', id);
  let m = 1;
  for (const [k, c] of Object.entries(mods ?? {})) m *= Math.max(0.05, 1 + c * (((b?.[k] ?? 50) - 50) / 50));
  return m;
}

function meta(state, id) {
  return (state.romance.people[id] ??= { jealousy: 0, boredom: 0, since: today(state) });
}

/** 가장 깊은 연인(배우자 > 약혼 > 연인) */
function mainPartner(ctx, except) {
  return partners(ctx).filter((id) => id !== except).sort((a, b) => depth(ctx, rel(ctx, b)) - depth(ctx, rel(ctx, a)))[0] ?? null;
}

const activeCheats = (state) => state.romance.cheating.filter((c) => !c.ended);

// ── 이별 ──
function breakUp(state, ctx, id, reason, by = 'them') {
  const r = rel(ctx, id);
  if (!r || !isPartner(ctx, r)) return { ok: false };
  const def = defs(ctx).breakup_reasons.find((x) => x.id === reason);
  state.romance.pending[id] = { reason, by };
  const B = bal(ctx).breakup;
  ctx.dispatch('relations.change', { id, romance: -Math.max(0, r.romance) + B.romance_floor, trust: B.trust, cause: def?.cause ?? 'event', ref: `breakup_${reason}` });
  delete state.romance.pending[id];
  return { ok: true };
}

function inferReason(state, ctx, id) {
  for (const d of defs(ctx).breakup_reasons) if (checkIn(ctx, id, d.infer ?? d.when ?? { chance: 0 })) return d.id;
  return defs(ctx).default_reason;
}

function recordBreakup(state, ctx, id, reason, by) {
  const R = state.romance;
  const r = rel(ctx, id);
  const H = bal(ctx).heartbreak;
  R.breakups.push({ npc: id, reason, turn: turnOf(state), age: state.time?.age ?? 0, by });
  if (R.breakups.length > bal(ctx).history_max) R.breakups.shift();
  R.heartbreak.breakups++;
  R.heartbreak.level = clamp(R.heartbreak.level + H.breakup + (H.peak_bonus[r?.romance_peak] ?? 0), 0, 100);
  delete R.people[id];
  for (const c of activeCheats(state)) if (c.partner === id || c.with === id) c.ended = turnOf(state);
  const def = defs(ctx).breakup_reasons.find((x) => x.id === reason);
  ctx.log({ type: 'romance_breakup', id: reason, npc: id, name: nameOf(ctx, id), reason_name: def?.name ?? reason, by });
  ctx.emit('romance_breakup', { id, reason, by });
}

// ── 바람·발각 ──
function startCheat(state, ctx, { by, partner, with: withId = null, with_name = null }) {
  const R = state.romance;
  const c = { id: `cheat_${++R.seq}`, by, partner, with: withId, with_name: with_name ?? (withId ? nameOf(ctx, withId) : null), since: today(state), discovered: null, ended: null };
  R.cheating.push(c);
  if (by === HERO) R.heartbreak.cheated++;
  ctx.emit('cheating_started', { id: c.id, by, partner, with: withId });
  return c;
}

function mutualCount(ctx, a, b) {
  if (!a || !b || !ctx.has('circles.mutual')) return 0;
  return ctx.select('circles.mutual', a, b) + (ctx.select('circles.knows', a, b) ? 1 : 0);
}

function discoveryChance(state, ctx, c) {
  const D = bal(ctx).discovery;
  const victim = c.by === HERO ? c.partner : HERO;
  const mutual = c.by === HERO ? mutualCount(ctx, c.partner, c.with) : (c.with && rel(ctx, c.with) ? 1 : 0);
  const rumor = ctx.has('circles.rumors') && ctx.select('circles.rumors').some((r) => r.kind === 'cheating' && r.about === (c.by === HERO ? HERO : c.by));
  const consc = traitMod(ctx, victim, { conscientiousness: D.conscientious });
  const suspicion = c.by === HERO ? 1 : 1 + state.romance.heartbreak.level / 100 * D.suspicion;
  const p = (D.base + D.mutual * Math.min(D.mutual_cap, mutual) + (rumor ? D.rumor : 0) + D.per_year_since * yearsSince(state, c.since)) * consc * suspicion;
  return { p: Math.min(D.max, p), via: rumor || mutual ? 'rumor' : 'event' };
}

function discover(state, ctx, c, via = 'event') {
  const X = bal(ctx).discovered;
  const H = bal(ctx).heartbreak;
  c.discovered = turnOf(state);
  const ref = 'cheating_discovered';
  if (c.by === HERO) {
    const p = c.partner;
    ctx.dispatch('relations.change', { id: p, trust: X.trust, romance: X.romance, their_romance: X.romance, their_intimacy: X.trust / 2, memory: 'betrayal', cause: via, ref });
    if (c.with && isPartner(ctx, rel(ctx, c.with))) ctx.dispatch('relations.change', { id: c.with, trust: X.with_trust, cause: via, ref });
    // 그 사람과 같이 있는 모임에서 평판 ↓, 소문
    if (ctx.has('circles.of')) for (const cid of ctx.select('circles.of', p)) ctx.dispatch('circles.reputation', { id: cid, amount: X.reputation });
    if (ctx.has('circles.startRumor')) ctx.dispatch('circles.startRumor', { about: HERO, kind: 'cheating', from: p });
  } else {
    ctx.dispatch('relations.change', { id: c.by, trust: X.trust, romance: X.romance, memory: 'betrayal', cause: via, ref });
    const R = state.romance.heartbreak;
    R.cheated_on++;
    R.level = clamp(R.level + H.cheated_on, 0, 100);
    if (ctx.has('circles.startRumor') && ctx.select('circles.neighbors', c.by).length) ctx.dispatch('circles.startRumor', { about: c.by, kind: 'cheating' });
  }
  ctx.log({ type: 'romance_cheating_discovered', id: c.by === HERO ? 'hero' : 'partner', npc: c.by === HERO ? c.partner : c.by, name: nameOf(ctx, c.by === HERO ? c.partner : c.by), with_name: c.with_name ?? '', via });
  ctx.emit('cheating_discovered', { id: c.id, by: c.by, partner: c.partner, with: c.with });
  const partnerId = c.by === HERO ? c.partner : c.by;
  const pr = rel(ctx, partnerId);
  // 결혼 뒤 외도(세션 8 이혼 규칙이 받는다): 자동 이별 없음
  if (pr?.flags.includes('married')) {
    ctx.emit('marriage_cheating_discovered', { id: c.id, by: c.by, partner: c.partner });
    return;
  }
  // 들킨 쪽은 연인이 떠나고(them), 당한 쪽은 주인공이 끝낸다(hero). 넘어가 주면 관계는 이어지되 신뢰가 깎인 채로
  if (isPartner(ctx, pr) && ctx.rng.chance(c.by === HERO ? X.breakup : X.breakup_victim)) breakUp(state, ctx, partnerId, 'cheating', c.by === HERO ? 'them' : 'hero');
}

// ── 한 달 ──
function tick(state, ctx, years) {
  const L = bal(ctx);
  const R = state.romance;
  const ps = partners(ctx);
  for (const id of Object.keys(R.people)) if (!ps.includes(id)) delete R.people[id];
  for (const id of ps) meta(state, id); // 불러온 세이브 등 기록이 없는 연인
  const sex = ctx.select('profile.sex');
  for (const id of ps) {
    const r = rel(ctx, id);
    const m = meta(state, id);
    const together = yearsSince(state, m.since);
    // 권태: 처음 honeymoon_years는 거의 없고, 이후 쌓인다. 함께 시간을 쓰면(사람 초점) 풀린다
    const focused = r.last_focus != null && turnOf(state) - r.last_focus <= L.focus_turns;
    const grow = together > L.boredom.honeymoon_years ? L.boredom.per_year * traitMod(ctx, id, L.boredom.trait_mod) : 0;
    m.boredom = Math.round(clamp(m.boredom + (grow - (focused ? L.boredom.focus_relief_per_year : 0)) * years, 0, 100) * 10) / 10;
    // 질투: 상대 신경성 × (가까운 이성 + 다른 연인), 바람 중이면 의심이 더 붙는다
    const J = L.jealousy;
    let rivals = 0;
    for (const x of ctx.select('relations.ids')) {
      if (x === id) continue;
      const o = rel(ctx, x);
      if (!o || o.recall !== 'active' || ctx.select('npc.brief', x)?.gender === sex || ctx.select('npc.role', x)?.group === 'family') continue;
      if (isPartner(ctx, o)) rivals += J.partner_weight;
      else if (o.intimacy >= J.rival_intimacy || o.romance_stage === 'some') rivals += J.rival_weight;
    }
    if (activeCheats(state).some((c) => c.by === HERO && c.partner === id && !c.discovered)) rivals += J.secret_weight;
    const target = clamp(rivals * traitMod(ctx, id, J.trait_mod), 0, 100);
    m.jealousy = Math.round((m.jealousy + (target - m.jealousy) * Math.min(1, J.rate_per_year * years)) * 10) / 10;
    // 질투가 처음 넘치면 사람 기록 한 줄(장면), 충분히 가라앉으면 다시 셀 수 있게
    if (m.jealousy > J.threshold && !m.jealous) {
      m.jealous = true;
      ctx.log({ type: 'romance_jealousy', npc: id, name: nameOf(ctx, id) });
    } else if (m.jealous && m.jealousy < J.threshold - J.calm_margin) m.jealous = false;
    if (m.jealousy > J.threshold) {
      const over = (m.jealousy - J.threshold) / (100 - J.threshold);
      ctx.dispatch('relations.change', { id, romance: J.romance_per_year * over * years, their_romance: J.romance_per_year * over * years, trust: J.trust_per_year * over * years, cause: 'personality', ref: 'jealousy' });
    }
    // 상처: 다음 연애의 신뢰 상한
    const cap = L.heartbreak.trust_cap - R.heartbreak.level * L.heartbreak.trust_cap_per_level;
    if (r.trust > cap) ctx.dispatch('relations.change', { id, trust: cap - r.trust, cause: 'personality', ref: 'heartbreak' });
    // 상대의 바람(성향 × 권태 × 식은 마음)
    const C = L.npc_cheat;
    if (!activeCheats(state).some((c) => c.by === id) && ctx.rng.chance(yearsChance(C.per_year * (r.flags.includes('married') ? C.married ?? 1 : 1) * traitMod(ctx, id, C.trait_mod) * (1 + m.boredom / 100 * C.boredom) * (1 + Math.max(0, 50 - (r.their?.romance ?? 50)) / 50 * C.cold), years))) {
      const candidates = ctx.has('circles.neighbors') ? ctx.select('circles.neighbors', id).filter((x) => x !== HERO && ctx.select('npc.brief', x) && ctx.select('npc.brief', x).gender === sex && !isPartner(ctx, rel(ctx, x))) : [];
      const withId = candidates.length ? ctx.rng.pick(candidates) : null;
      startCheat(state, ctx, { by: id, partner: id, with: withId, with_name: withId ? null : L.unknown_name });
    }
    // 연인 쪽에서 헤어지자는 위험(사유별 조건·연 확률) — 약혼·배우자는 세션 8
    if (depth(ctx, r) === 0) {
      const hits = defs(ctx).breakup_reasons.filter((d) => d.per_year > 0 && checkIn(ctx, id, d.when ?? {}));
      const total = hits.reduce((s, d) => s + d.per_year, 0);
      if (total > 0 && ctx.rng.chance(yearsChance(total, years))) {
        const d = ctx.rng.weighted(hits, (x) => x.per_year);
        breakUp(state, ctx, id, d.id, 'them');
      }
    }
  }
  // 발각
  for (const c of activeCheats(state)) {
    if (c.discovered) continue;
    const { p, via } = discoveryChance(state, ctx, c);
    if (ctx.rng.chance(yearsChance(p, years))) discover(state, ctx, c, via);
  }
  R.heartbreak.level = Math.round(Math.max(0, R.heartbreak.level - L.heartbreak.decay_per_year * years) * 10) / 10;
}

const reasonIds = (ctx) => defs(ctx).breakup_reasons.map((r) => r.id);

const schemas = {
  'defs/romance': {
    type: 'object', required: ['partner_flags', 'breakup_reasons', 'default_reason', 'npc_breakup_reasons'],
    properties: {
      _note: { type: 'string' },
      partner_flags: { type: 'array', items: { type: 'string' } },
      breakup_reasons: { type: 'array', items: { type: 'object', required: ['id', 'name', 'cause', 'per_year'], properties: {
        id: { type: 'string', id: 'breakup_reason' }, name: { type: 'string' }, cause: { type: 'string', enum: ['contact', 'event', 'personality', 'rumor', 'favor', 'time', 'ritual'] },
        per_year: { type: 'number', min: 0 }, when: { type: 'condition' }, infer: { type: 'condition' },
      } } },
      default_reason: { type: 'string', ref: 'breakup_reason' },
      npc_breakup_reasons: { type: 'array', items: { type: 'object', required: ['id', 'weight'], properties: { id: { type: 'string', ref: 'breakup_reason' }, weight: { type: 'number', min: 0 }, boost: { type: 'number', min: 0 }, when: { type: 'condition' } } } },
      session8_hooks: { type: 'object' },
    },
  },
  'balance.romance_life': {
    type: 'object', required: ['check_days', 'focus_turns', 'history_max', 'boredom', 'jealousy', 'heartbreak', 'npc_cheat', 'discovery', 'discovered', 'breakup', 'unknown_name'],
  },
};

export default {
  id: 'romance',
  order: 415,
  schemas,

  initState(state) {
    state.romance ??= {};
    const R = state.romance;
    R.people ??= {};
    R.cheating ??= [];
    R.heartbreak ??= { level: 0, cheated_on: 0, cheated: 0, breakups: 0 };
    R.breakups ??= [];
    R.pending ??= {};
    R.acc ??= 0;
    R.seq ??= 0;
  },

  on: {
    // 연인이 되는 순간: 이미 다른 연인이 있으면(주인공이 고른 고백·수락) 바람
    // 새로 연인이 된 사람(확정 플래그가 막 붙음): 이미 다른 연인이 있으면 바람. 수치로 단계만 다시 오른 경우는 이미 기록이 있다
    relation_stage_changed(state, { id, axis }, ctx) {
      if (axis !== 'romance' || state.romance.people[id] || !isPartner(ctx, rel(ctx, id))) return;
      meta(state, id);
      const other = mainPartner(ctx, id);
      if (other) startCheat(state, ctx, { by: HERO, partner: other, with: id });
    },
    relation_conflict_changed(state, { id, to }, ctx) {
      if (to !== 'breakup' && to !== 'divorced') return;
      const p = state.romance.pending[id];
      recordBreakup(state, ctx, id, p?.reason ?? inferReason(state, ctx, id), p?.by ?? 'unknown');
    },
    date_changed(state, { from, to }, ctx) {
      const R = state.romance;
      R.acc += daysBetween(from, to);
      if (R.acc < bal(ctx).check_days) return;
      const years = R.acc / 365.2425;
      R.acc = 0;
      tick(state, ctx, years);
    },
  },

  selectors: {
    /** 연인 상태 { jealousy, boredom, since } | null */
    mood: (state, ctx, id) => state.romance.people[id] ?? null,
    cheating: (state) => state.romance.cheating,
    heartbreak: (state) => state.romance.heartbreak,
    breakups: (state) => state.romance.breakups,
    reasonName: (state, ctx, id) => defs(ctx).breakup_reasons.find((r) => r.id === id)?.name ?? id,
    /** 상처가 지금(다음) 연인의 신뢰를 어디까지 막는지: 신뢰 상한(정수) — 상처 0이면 trust_cap */
    trustCap: (state, ctx) => Math.round(bal(ctx).heartbreak.trust_cap - state.romance.heartbreak.level * bal(ctx).heartbreak.trust_cap_per_level),
    /** 그 사람과 얽힌 바람 [{ ...cheat, role: 'partner'|'with'|'by' }] — 연인의 바람은 들킨 것만(주인공이 아는 것) */
    about: (state, ctx, id) => state.romance.cheating
      .map((c) => ({ ...c, role: c.by === id ? 'by' : c.partner === id ? 'partner' : c.with === id ? 'with' : null }))
      .filter((c) => c.role && (c.by === HERO || c.discovered != null)),
    reasons: (state, ctx) => reasonIds(ctx),
  },

  actions: {
    /** 헤어지기 { id, reason } — 사유는 defs breakup_reasons */
    breakUp: (state, { id, reason, by = 'hero' }, ctx) => breakUp(state, ctx, id, reason, by),
    /** 주인공의 바람 시작(세션 8-1 가벼운 관계 — 연인·배우자가 있을 때) { with, partner? } */
    cheat(state, { with: withId, partner }, ctx) {
      const p = partner ?? mainPartner(ctx, withId);
      if (!p || p === withId) return { ok: false };
      startCheat(state, ctx, { by: HERO, partner: p, with: withId });
      return { ok: true };
    },
    /** 바람 발각(이벤트·테스트) { id: cheatId } */
    discover(state, { id }, ctx) {
      const c = state.romance.cheating.find((x) => x.id === id);
      if (!c || c.discovered) return { ok: false };
      discover(state, ctx, c);
      return { ok: true };
    },
  },

  conditions: {
    // { "romance_mood": { "boredom": ">=60", "jealousy": ">=50", "years": ">=1" } } 스코프 연인
    romance_mood(state, arg, ctx) {
      const id = scopeOf(ctx);
      const m = id ? state.romance.people[id] : null;
      if (!m) return false;
      return Object.entries(arg).every(([k, spec]) => compare(k === 'years' ? yearsSince(state, m.since) : m[k] ?? 0, spec));
    },
    // { "cheating": true } 주인공이 지금 몰래 바람 중 / { "cheating": { "by": "partner" } } 연인이 바람 중(주인공은 모름)
    // { "cheating": { "partner": "scope", "discovered": true } } 스코프 연인과 얽힌 바람이 들킨 적 / { "cheating": { "with": "scope" } }
    cheating(state, arg, ctx) {
      const spec = arg === true ? { by: 'hero', discovered: false } : arg === false ? null : arg;
      const id = scopeOf(ctx);
      const hit = state.romance.cheating.some((c) => {
        if (!spec) return !c.ended && c.by === HERO && !c.discovered;
        if (spec.by === 'hero' && c.by !== HERO) return false;
        if (spec.by === 'partner' && c.by === HERO) return false;
        if (spec.partner !== undefined && c.partner !== (spec.partner === 'scope' ? id : spec.partner)) return false;
        if (spec.with !== undefined && c.with !== (spec.with === 'scope' ? id : spec.with)) return false;
        if (spec.discovered !== undefined && !!c.discovered !== spec.discovered) return false;
        // 끝난 바람은 "지금 바람 중"(discovered: false·기본)에 들지 않는다 — 들킨 적(discovered: true)만 지난 기록까지 본다
        if (spec.discovered !== true && c.ended) return false;
        return true;
      });
      return arg === false ? !hit : hit;
    },
    // { "heartbreak": ">=30" } 상처 정도 / { "heartbreak": { "cheated_on": ">=1" } }
    heartbreak(state, arg) {
      const H = state.romance.heartbreak;
      if (typeof arg !== 'object') return compare(H.level, arg);
      return Object.entries(arg).every(([k, spec]) => compare(H[k] ?? 0, spec));
    },
    // { "breakup_reason": "boredom" } 마지막 이별 사유 / { "breakup_reason": { "scope": "distance" } } 스코프 인물과의 이별 사유
    breakup_reason(state, arg, ctx) {
      const list = state.romance.breakups;
      if (typeof arg === 'object' && !Array.isArray(arg) && arg.scope !== undefined) {
        const id = scopeOf(ctx);
        return list.some((b) => b.npc === id && inList(arg.scope, b.reason));
      }
      return !!list.length && inList(arg, list.at(-1).reason);
    },
  },

  effects: {
    // { "romance_mood": { "boredom": -30, "jealousy": -20 } } 스코프 연인
    romance_mood(state, arg, ctx) {
      const id = scopeOf(ctx);
      const m = id ? state.romance.people[id] : null;
      if (!m) return;
      for (const k of ['boredom', 'jealousy']) if (arg[k]) m[k] = clamp(m[k] + arg[k], 0, 100);
    },
    // { "break_up": "boredom" } 스코프 연인과 그 사유로 헤어진다(주인공 쪽 결정)
    break_up(state, reason, ctx) {
      const id = scopeOf(ctx);
      if (!id) throw new Error('break_up 효과: 대상 없음');
      breakUp(state, ctx, id, reason, 'hero');
    },
    // { "cheating_discover": true } 스코프 연인과 얽힌 숨긴 바람이 드러난다(장면 이벤트용)
    cheating_discover(state, arg, ctx) {
      const id = scopeOf(ctx);
      for (const c of activeCheats(state)) if (!c.discovered && (c.partner === id || c.with === id || c.by === id)) discover(state, ctx, c, 'event');
    },
  },
};
