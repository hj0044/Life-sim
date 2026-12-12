// circles: 모임(반·동아리·팀·단톡방·동창 모임)과 모임 평판, 인물끼리 아는 사이(knows) 그래프, 소문, 친구의 소개(DESIGN 10.4, 세션 6.5-2).
// 정의: data/defs/circles.json, 수치: balance.circles. "group"은 이벤트 npc.group(사람 탭 묶음)이 쓰므로 쓰지 않는다.
//
// state.circles = {
//   list: { [circleId]: { id, kind, key, name, members: [personId], since, active, closed_at, reputation, parent } },
//   links: [[a, b]],      모임 밖에서 생긴 아는 사이(소개). 그 밖의 knows는 같은 모임(열림·닫힘 모두)에서 파생
//   rumors: [{ id, about: 'hero'|personId, kind, tone, heard: [personId|'hero'], strength, turn, circles_hit: [circleId] }],
//   acc, seq
// }
// NPC끼리는 관계 수치를 두지 않는다(아는 사이만 — 성능). 주인공과의 관계 변화는 relations.change(원인 rumor)로만.
import { compare, inList } from '../core/conditions.js';
import { daysBetween } from '../core/dates.js';
import { clamp } from '../core/curves.js';
import { scopeOf } from '../core/scope.js';

const HERO = 'hero';
const defs = (ctx) => ctx.data['defs/circles'];
const bal = (ctx) => ctx.data.balance.circles;
const kindDef = (ctx, id) => defs(ctx).kinds.find((k) => k.id === id);
const SCHOOL_TYPES = ['daycare', 'kindergarten', 'elementary', 'middle', 'high', 'university'];
const yearsChance = (perYear, years) => 1 - Math.exp(-Math.max(0, perYear) * years);

// ── 아는 사이 그래프(모임 구성원·소개 연결) — 구성 버전이 바뀔 때만 다시 만든다 ──
const graphCache = new WeakMap();
function graph(state) {
  const C = state.circles;
  const hit = graphCache.get(C);
  if (hit && hit.v === C.v) return hit.g;
  const g = new Map();
  const add = (a, b) => {
    if (a === b) return;
    if (!g.has(a)) g.set(a, new Set());
    g.get(a).add(b);
  };
  for (const c of Object.values(C.list)) for (const a of c.members) for (const b of c.members) add(a, b);
  for (const [a, b] of C.links) { add(a, b); add(b, a); }
  graphCache.set(C, { v: C.v, g });
  return g;
}
const bump = (state) => { state.circles.v = (state.circles.v ?? 0) + 1; };
const neighbors = (state, id) => graph(state).get(id) ?? new Set();
const knows = (state, a, b) => neighbors(state, a).has(b);

// ── 주인공 소속 → 모임 열쇠(key) ──
function heroKey(state, ctx, kind) {
  const aff = ctx.has('affiliation.of') ? ctx.select('affiliation.of') : { type: 'none' };
  const student = SCHOOL_TYPES.includes(aff.type);
  switch (kind.key) {
    case 'school': return student && aff.institution_id ? `${aff.type}:${aff.institution_id}` : student ? aff.type : null;
    case 'stage': return student ? aff.type : (state.time?.age ?? 0) >= bal(ctx).adult_club_age ? 'adult' : null;
    case 'work': return aff.type === 'work' ? 'work' : null;
    // 다른 시스템이 정하는 모임(세션 7①: 알바 모임 — select = 'partTime.circleKey')
    case 'select': return kind.select && ctx.has(kind.select) ? ctx.select(kind.select) ?? null : null;
    default: return null;
  }
}

function placeName(ctx, key) {
  const [type, inst] = String(key).split(':');
  const real = inst && ctx.has('affiliation.institution') ? ctx.select('affiliation.institution', inst)?.name : null;
  return real ?? defs(ctx).school_names[type] ?? '';
}

function circleName(ctx, kind, key) {
  if (kind.key === 'select') return `${(kind.name_select && ctx.has(kind.name_select) ? ctx.select(kind.name_select) : '') ?? ''} ${kind.name}`.trim();
  if (kind.key === 'school' || (kind.key === 'stage' && key !== 'adult')) return `${placeName(ctx, key)} ${kind.name}`.trim();
  return kind.name;
}

function open(state, ctx, kind, key) {
  const id = `${kind.id}:${key}`;
  const C = state.circles;
  if (C.list[id]) {
    C.list[id].active = true;
    return C.list[id];
  }
  C.list[id] = { id, kind: kind.id, key, name: circleName(ctx, kind, key), members: [], since: state.turn ?? 0, since_age: state.time?.age ?? 0, active: true, closed_at: null, reputation: 0, parent: null };
  ctx.emit('circle_opened', { id, kind: kind.id });
  return C.list[id];
}

function close(state, ctx, c) {
  c.active = false;
  c.closed_at = state.turn ?? 0;
  const k = kindDef(ctx, c.kind);
  if (k?.closes_to) {
    const to = kindDef(ctx, k.closes_to);
    c.kind = to.id;
    c.name = `${placeName(ctx, c.key)} ${to.name}`.trim();
  }
  ctx.emit('circle_closed', { id: c.id, kind: c.kind });
}

const isFamily = (ctx, id) => ctx.select('npc.role', id)?.group === 'family';
const stageAtLeast = (ctx, id, stage) => {
  const order = ctx.data['defs/relations'].stages.friend.map((s) => s.id);
  const r = ctx.select('relations.get', id);
  return r?.friend_stage != null && order.indexOf(r.friend_stage) >= order.indexOf(stage);
};

/** 모임 갱신: 소속이 바뀐 모임은 닫고, 지금 소속 모임에 그 연결이 있는 사람을 넣고, 친구가 모이면 단톡방 */
function refresh(state, ctx) {
  const C = state.circles;
  const ids = ctx.select('relations.ids').filter((id) => !isFamily(ctx, id));
  let changed = false;
  for (const kind of defs(ctx).kinds) {
    if (!kind.key) continue;
    const key = heroKey(state, ctx, kind);
    for (const c of Object.values(C.list)) if (c.active && c.kind === kind.id && c.key !== key) { close(state, ctx, c); changed = true; }
    if (key == null) continue;
    const c = open(state, ctx, kind, key);
    // 구성원을 다른 시스템이 정하는 모임(members = 셀렉터): 그 목록 그대로(연결 역할·접촉 규칙과 무관)
    if (kind.members) {
      for (const id of ctx.has(kind.members) ? ctx.select(kind.members) : []) {
        if (c.members.includes(id) || !ctx.select('relations.get', id)) continue;
        c.members.push(id);
        changed = true;
        ctx.emit('circle_joined', { id: c.id, kind: c.kind, npc: id });
      }
      continue;
    }
    for (const id of ids) {
      if (c.members.includes(id)) continue;
      const ties = ctx.select('relations.get', id)?.ties ?? [];
      if (!ties.some((t) => kind.ties.includes(t)) || !ctx.select('npc.contact', id)) continue;
      c.members.push(id);
      changed = true;
      ctx.emit('circle_joined', { id: c.id, kind: c.kind, npc: id });
    }
  }
  // 단톡방: 모임 안 친구 이상 min_size명 이상 → 그 모임의 단톡방(모임이 닫혀도 남고, 다들 멀어지면 조용해진다)
  const chat = kindDef(ctx, 'chat');
  if (chat) {
    for (const parent of Object.values(C.list)) {
      if (parent.kind === 'chat') continue;
      const friends = parent.members.filter((id) => stageAtLeast(ctx, id, chat.from_stage) && ctx.select('relations.get', id)?.recall !== 'forgotten');
      const cid = `chat:${parent.id}`;
      let c = C.list[cid];
      if (!c && friends.length >= chat.min_size) {
        c = C.list[cid] = { id: cid, kind: 'chat', key: parent.id, name: `${parent.name.replace(new RegExp(`\\s*(${defs(ctx).kinds.map((k) => k.name).join('|')})$`), '') || parent.name} ${chat.name}`.trim(), members: [...friends], since: state.turn ?? 0, since_age: state.time?.age ?? 0, active: true, closed_at: null, reputation: 0, parent: parent.id };
        changed = true;
        ctx.log({ type: 'circle_formed', id: cid, kind: 'chat', name: c.name, count: friends.length });
        ctx.emit('circle_opened', { id: cid, kind: 'chat' });
      } else if (c) {
        if (parent.active) for (const id of friends) if (!c.members.includes(id)) { c.members.push(id); changed = true; }
        const alive = c.members.filter((id) => ctx.select('relations.get', id)?.recall === 'active').length >= 2;
        if (c.active !== alive) {
          c.active = alive;
          c.closed_at = alive ? null : state.turn ?? 0;
        }
      }
    }
  }
  if (changed) bump(state);
}

// ── 평판 ──
function repChange(state, ctx, c, amount) {
  c.reputation = Math.round(clamp(c.reputation + amount, -100, 100) * 10) / 10 || 0; // -0은 직렬화에서 0이 된다
}
function reputationOf(ctx, value) {
  return defs(ctx).reputation.find((r) => value <= r.max) ?? defs(ctx).reputation.at(-1);
}

// ── 소문 ──
function rumorKind(ctx, id) {
  return defs(ctx).rumor_kinds.find((k) => k.id === id);
}

/** 소문 내기 { about: 'hero'|personId, kind, tone?, from?: personId } — from이 없으면 그 사람(주인공이면 가장 큰 열린 모임) 주변 한 명이 처음 퍼뜨린다 */
function startRumor(state, ctx, { about, kind, tone, from }) {
  const k = rumorKind(ctx, kind);
  if (!k) throw new Error(`rumor: 알 수 없는 종류 '${kind}'`);
  let seed = from ?? null;
  if (!seed) {
    const pool = about === HERO
      ? Object.values(state.circles.list).filter((c) => c.active && c.kind !== 'chat').sort((a, b) => b.members.length - a.members.length)[0]?.members ?? []
      : [...neighbors(state, about)];
    if (!pool.length) return null;
    seed = ctx.rng.pick(pool);
  }
  const C = state.circles;
  const r = { id: `rumor_${++C.seq}`, about, kind, tone: tone ?? k.tone, heard: [seed], strength: 1, turn: state.turn ?? 0, circles_hit: [] };
  C.rumors.push(r);
  if (C.rumors.length > bal(ctx).rumor.max_active) C.rumors.shift();
  ctx.emit('rumor_started', { id: r.id, about, kind, tone: r.tone });
  hear(state, ctx, r, seed);
  return r;
}

/** 한 사람이 소문을 들었다: 주인공 소문이면 그 사람의 주인공 관계, 남의 소문을 주인공이 들으면 주인공의 그 사람 관계가 움직인다(원인 rumor) */
function hear(state, ctx, r, who) {
  const R = bal(ctx).rumor;
  if (!r.tone) return;
  if (r.about === HERO && who !== HERO && ctx.select('relations.get', who)) {
    ctx.dispatch('relations.change', { id: who, trust: r.tone * R.trust, intimacy: r.tone * R.intimacy, their_intimacy: r.tone * R.intimacy, cause: 'rumor', ref: r.kind });
  } else if (who === HERO && r.about !== HERO && ctx.select('relations.get', r.about)) {
    ctx.dispatch('relations.change', { id: r.about, trust: r.tone * R.trust, cause: 'rumor', ref: r.kind });
  }
}

function spread(state, ctx, months) {
  const R = bal(ctx).rumor;
  const C = state.circles;
  for (const r of C.rumors) {
    const heard = new Set(r.heard);
    for (let m = 0; m < months && r.strength >= R.min_strength; m++) {
      const next = [];
      for (const h of heard) {
        if (h === HERO) continue;
        for (const n of neighbors(state, h)) {
          if (heard.has(n) || next.includes(n) || n === r.about) continue;
          if (ctx.rng.chance(R.spread * r.strength)) next.push(n);
        }
        // 주인공은 가까운 사람(지금 연락하는 친구 이상)에게서 듣는다
        if (r.about !== HERO && !heard.has(HERO) && !next.includes(HERO) && ctx.select('relations.get', h)?.recall === 'active' && stageAtLeast(ctx, h, 'friend') && ctx.rng.chance(R.spread * r.strength)) next.push(HERO);
      }
      for (const n of next) {
        heard.add(n);
        r.heard.push(n);
        hear(state, ctx, r, n);
      }
      r.strength *= R.decay_per_month;
    }
    // 열린 모임 구성원 중 hit_share 이상이 들으면 그 모임 평판이 한 번 움직인다(주인공 소문)
    if (r.about === HERO && r.tone) {
      for (const c of Object.values(C.list)) {
        if (!c.active || r.circles_hit.includes(c.id) || !c.members.length) continue;
        if (c.members.filter((id) => heard.has(id)).length / c.members.length >= R.hit_share) {
          r.circles_hit.push(c.id);
          repChange(state, ctx, c, r.tone * R.reputation);
        }
      }
    }
  }
  C.rumors = C.rumors.filter((r) => r.strength >= R.min_strength);
}

/** 저절로 도는 이야기: 열린 모임마다, 평판·주인공 친화성으로 좋은 이야기/뒷말 */
function spontaneous(state, ctx, years) {
  const R = bal(ctx).rumor;
  const agree = ctx.select('personality.trait', 'agreeableness') ?? 50;
  for (const c of Object.values(state.circles.list)) {
    if (!c.active || c.kind === 'chat' || c.members.length < R.min_circle) continue;
    if (!ctx.rng.chance(yearsChance(R.spontaneous_per_year, years))) continue;
    const good = clamp(0.5 + (agree - 50) / 200 + c.reputation / 200, 0.1, 0.9);
    startRumor(state, ctx, { about: HERO, kind: ctx.rng.chance(good) ? ctx.rng.pick(['kind_act', 'achievement']) : 'gossip', from: ctx.rng.pick(c.members) });
  }
}

// ── 소개(친구의 친구) ──
function introductions(state, ctx, years) {
  const I = bal(ctx).introduce;
  const age = state.time?.age ?? 0;
  if (age < I.min_age) return;
  const ext = ctx.select('personality.trait', 'extraversion') ?? 50;
  if (!ctx.rng.chance(yearsChance(I.per_year * (0.5 + ext / 100), years))) return;
  const friends = ctx.select('relations.ids').filter((id) => !isFamily(ctx, id) && stageAtLeast(ctx, id, 'friend') && ctx.select('relations.get', id)?.recall === 'active');
  if (!friends.length) return;
  const via = ctx.rng.pick(friends);
  // 먼저: 그 친구가 아는, 내가 멀어진 사람(다시 이어 줌)
  const faded = [...neighbors(state, via)].filter((id) => ctx.select('relations.get', id) && ctx.select('relations.get', id).recall !== 'active');
  if (faded.length && ctx.rng.chance(I.reunite_share)) {
    const id = ctx.rng.pick(faded);
    ctx.dispatch('relations.reunite', { id, trigger: 'introduction' });
    ctx.dispatch('relations.addTie', { id, tie: 'friend_of_friend' });
    ctx.log({ type: 'circle_introduction', npc: id, name: ctx.select('npc.brief', id)?.name ?? '', via, via_name: ctx.select('npc.brief', via)?.name ?? '', reunion: true });
    ctx.emit('introduced', { id, via, reunion: true });
    return;
  }
  const res = ctx.dispatch('npc.recruit', { role: 'introduced', generation: ['peer'] });
  if (!res?.ok || res.reunited) return;
  state.circles.links.push([via, res.id]);
  bump(state);
  ctx.dispatch('relations.addTie', { id: res.id, tie: 'friend_of_friend' });
  ctx.log({ type: 'circle_introduction', npc: res.id, name: ctx.select('npc.brief', res.id)?.name ?? '', via, via_name: ctx.select('npc.brief', via)?.name ?? '', reunion: false });
  ctx.emit('introduced', { id: res.id, via, reunion: false });
}

const heroCircles = (state, filter = () => true) => Object.values(state.circles.list).filter(filter);
const sharedCircles = (state, id) => heroCircles(state, (c) => c.members.includes(id));

const circleSchema = {
  'defs/circles': {
    type: 'object', required: ['kinds', 'reputation', 'rumor_kinds', 'school_names'],
    properties: {
      _note: { type: 'string' },
      kinds: { type: 'array', items: { type: 'object', required: ['id', 'name'], properties: {
        id: { type: 'string', id: 'circle_kind' }, name: { type: 'string' }, ties: { type: 'array', items: { type: 'string', ref: 'rel_tie' } },
        key: { type: 'string', enum: ['school', 'stage', 'work', 'select'] }, closes_to: { type: 'string', ref: 'circle_kind' },
        select: { type: 'string' }, members: { type: 'string' }, name_select: { type: 'string' }, others_select: { type: 'string' },
        from_stage: { type: 'string' }, min_size: { type: 'integer', min: 2 }, closed_only: { type: 'boolean' }, deprecated: { type: 'boolean' },
      } } },
      school_names: { type: 'object', values: { type: 'string' } },
      reputation: { type: 'array', items: { type: 'object', required: ['id', 'name', 'max'], properties: { id: { type: 'string' }, name: { type: 'string' }, max: { type: 'number' } } } },
      rumor_kinds: { type: 'array', items: { type: 'object', required: ['id', 'name', 'tone'], properties: { id: { type: 'string', id: 'rumor_kind' }, name: { type: 'string' }, tone: { type: 'number', min: -1, max: 1 } } } },
    },
  },
};

export default {
  id: 'circles',
  order: 420,
  schemas: circleSchema,

  initState(state) {
    state.circles ??= {};
    const C = state.circles;
    C.list ??= {};
    C.links ??= [];
    C.rumors ??= [];
    C.acc ??= 0;
    C.seq ??= 0;
    C.v ??= 0;
  },

  on: {
    date_changed(state, { from, to }, ctx) {
      const C = state.circles;
      C.acc += daysBetween(from, to);
      const step = bal(ctx).check_days;
      if (C.acc < step) return;
      const days = C.acc;
      C.acc = 0;
      const years = days / 365.2425;
      refresh(state, ctx);
      spread(state, ctx, Math.max(1, Math.round(days / 30)));
      spontaneous(state, ctx, years);
      introductions(state, ctx, years);
      // 평판은 천천히 보통으로 돌아온다
      const back = bal(ctx).reputation_decay_per_year * years;
      for (const c of Object.values(C.list)) if (c.reputation) c.reputation = Math.round((c.reputation > 0 ? Math.max(0, c.reputation - back) : Math.min(0, c.reputation + back)) * 10) / 10 || 0;
    },
  },

  selectors: {
    /** 모임 목록(열린 것 먼저, 큰 순) [{ id, kind, kind_name, name, members, active, reputation, reputation_name, others(이름 없는 구성원 수) }] */
    // label: 화면용 식별 이름 — 같은 이름의 모임이 여럿이면 언제 생긴 모임인지 붙인다(review-6.5 B-05: '단톡방'이 여럿일 때)
    list(state, ctx) {
      const all = Object.values(state.circles.list);
      const same = {};
      for (const c of all) same[c.name] = (same[c.name] ?? 0) + 1;
      const label = (c) => (same[c.name] > 1 && c.since_age != null ? `${c.name} · ${c.since_age}살부터` : c.name);
      return all
        .map((c) => {
          // 이름 없이 인원으로만 있는 구성원(직장 모임의 나머지 동료 — 14.17-8): 열린 모임만, 그 종류의 others_select
          const k = kindDef(ctx, c.kind);
          const others = c.active && k?.others_select && ctx.has(k.others_select) ? ctx.select(k.others_select) ?? 0 : 0;
          return { ...c, label: label(c), kind_name: k?.name ?? c.kind, reputation_name: reputationOf(ctx, c.reputation).name, others };
        })
        .sort((a, b) => Number(b.active) - Number(a.active) || b.members.length - a.members.length);
    },
    get: (state, ctx, id) => state.circles.list[id] ?? null,
    /** 그 사람이 들어 있는 모임 id 목록 */
    of: (state, ctx, id) => sharedCircles(state, id).map((c) => c.id),
    knows: (state, ctx, a, b) => knows(state, a, b),
    /** 아는 사람 id 목록 */
    neighbors: (state, ctx, id) => [...neighbors(state, id)],
    /** 공통 지인 수(주인공 쪽 사람 a와 b 둘 다 아는 사람) */
    mutual(state, ctx, a, b) {
      const na = neighbors(state, a);
      let n = 0;
      for (const x of neighbors(state, b)) if (na.has(x)) n++;
      return n;
    },
    rumors: (state) => state.circles.rumors,
    reputationName: (state, ctx, value) => reputationOf(ctx, value).name,
  },

  actions: {
    /** { about, kind, tone?, from? } */
    startRumor: (state, payload, ctx) => ({ ok: !!startRumor(state, ctx, payload) }),
    /** { id?: circleId, kind?, amount } */
    reputation(state, { id, kind, amount }, ctx) {
      const list = id ? [state.circles.list[id]].filter(Boolean) : heroCircles(state, (c) => c.active && (!kind || inList(kind, c.kind)));
      for (const c of list) repChange(state, ctx, c, amount);
      return { ok: list.length > 0 };
    },
    /** 아는 사이 잇기 { a, b } */
    link(state, { a, b }) {
      if (a && b && a !== b && !knows(state, a, b)) {
        state.circles.links.push([a, b]);
        bump(state);
      }
      return { ok: true };
    },
    refresh: (state, payload, ctx) => refresh(state, ctx),
  },

  conditions: {
    // { "circle": "club" } 주인공이 그 종류 열린 모임에 있다 / { "circle": { "kind": "class", "size": ">=10" } }
    // { "circle": { "kind": "club", "member": true } } 스코프 인물이 주인공과 그 종류 모임(열림)에 같이 있다 / { "circle": { "member": true, "closed": true } } 닫힌 모임 포함
    circle(state, arg, ctx) {
      const spec = typeof arg === 'object' && !Array.isArray(arg) ? arg : { kind: arg };
      const id = spec.member ? scopeOf(ctx) : null;
      if (spec.member && !id) return false;
      return heroCircles(state, (c) => (spec.closed || c.active) && (spec.kind === undefined || spec.kind === true || inList(spec.kind, c.kind))
        && (!id || c.members.includes(id)) && (spec.size === undefined || compare(c.members.length, spec.size))).length > 0;
    },
    // { "circle_reputation": ">=20" } 열린 모임 중 하나라도 / { "circle_reputation": { "class": "<=-20" } } 그 종류 열린 모임
    circle_reputation(state, arg, ctx) {
      const open_ = heroCircles(state, (c) => c.active && c.kind !== 'chat');
      if (typeof arg !== 'object') return open_.some((c) => compare(c.reputation, arg));
      return Object.entries(arg).every(([kind, spec]) => open_.some((c) => c.kind === kind && compare(c.reputation, spec)));
    },
    // { "rumor": true } 주인공에 대한 소문이 돈다 / { "rumor": { "about": "scope", "tone": "<0", "kind": "cheating" } } / { "rumor": { "heard": true } } 스코프 인물이 주인공 소문을 들었다
    rumor(state, arg, ctx) {
      const spec = arg === true ? {} : arg === false ? null : arg;
      const id = scopeOf(ctx);
      const hit = state.circles.rumors.some((r) => {
        if (!spec) return true;
        const about = spec.about === 'scope' ? id : spec.about ?? HERO;
        if (r.about !== about) return false;
        if (spec.kind !== undefined && !inList(spec.kind, r.kind)) return false;
        if (spec.tone !== undefined && !compare(r.tone, spec.tone)) return false;
        if (spec.heard && !(id && r.heard.includes(id))) return false;
        return true;
      });
      return arg === false ? !state.circles.rumors.some((r) => r.about === HERO) : hit;
    },
  },

  effects: {
    // { "circle_reputation": { "kind": "club", "amount": 10 } } / { "circle_reputation": { "shared": true, "amount": -15 } } 스코프 인물과 같이 있는 열린 모임
    circle_reputation(state, arg, ctx) {
      const id = arg.shared ? scopeOf(ctx) : null;
      for (const c of heroCircles(state, (x) => x.active && (!arg.kind || inList(arg.kind, x.kind)) && (!id || x.members.includes(id)))) repChange(state, ctx, c, arg.amount);
    },
    // { "rumor": { "about": "hero", "kind": "kind_act" } } / { "rumor": { "about": "scope", "kind": "betrayal", "from": "scope" } }
    rumor(state, arg, ctx) {
      const id = scopeOf(ctx);
      const about = arg.about === 'scope' ? id : arg.about ?? HERO;
      if (!about) throw new Error('rumor 효과: 대상 없음');
      startRumor(state, ctx, { about, kind: arg.kind, tone: arg.tone, from: arg.from === 'scope' ? id : arg.from });
    },
  },
};
