// focus: 초점 배분과 자원(DESIGN 4·5장).
//
// state.focus = {
//   parent_style: { [activityId]: weight }      부모 자동 배분 성향(지금은 시드 랜덤, 세션 4에서 부모 성격으로)
//   plan: { slots: [슬롯|null], chosen }        다음 턴 배분. 슬롯 = { kind: 'activity', id, by } | { kind: 'person', target, by }
//                                               by: 'parent'(잠김) | 'player' | 'auto'
//   current: 이번 턴에 확정된 배분(턴 처리 중에만)
//   last: [슬롯|null]                           플레이어가 직접 고른 마지막 배분(이전 배분 유지용)
//   last_chosen: 지난 턴이 직접 고른 배분이었는지
//   fill: 'empty' | 'auto'                      직접 고른 배분의 남은 빈 칸: 비워두기(자유 시간) / 성향대로 자동 채우기(설정, 턴이 지나도 유지)
//   result: 직전 턴 결과 { gains, status }
// }
//
// 자원: 시간 = 칸 수(나이별 총량 - 고정 일정), 에너지 = 나이·상태로 계산(초과는 overuse_limit까지 허용, 초과분만큼 스트레스),
//       돈 = 월 예산(용돈 고정값). 강제 슬롯은 없다.
// 선택권: balance.focus.control(조건식) → parent / partial(player_slots칸만 직접) / player.
// 결과: date_changed에서 기간(년)만큼 stats.grow·status.change 액션 호출. 자연 성장은 stats가 따로 한다.
import { rollParentStyle } from '../gen/protagonist.js';
import { interp, curveSchema } from '../core/curves.js';
import { daysBetween, addDays } from '../core/dates.js';

const cfg = (ctx) => ctx.data.balance.focus;
const defs = (ctx) => ctx.data['defs/focus'];
const activityCache = new WeakMap(); // 활동 목록 → id별 Map(find와 같게 앞의 것)
function activityById(ctx, id) {
  const list = defs(ctx).activities;
  let m = activityCache.get(list);
  if (!m) {
    m = new Map();
    for (const a of list) if (!m.has(a.id)) m.set(a.id, a);
    activityCache.set(list, m);
  }
  return m.get(id);
}

function firstRule(rules, ctx) {
  const r = rules.find((x) => ctx.check(x.when));
  if (!r) throw new Error('no focus rule matched');
  return r;
}

// ── 자원 ─────────────────────────────────────────
function timeInfo(state, ctx) {
  const total = firstRule(cfg(ctx).time, ctx).slots;
  const fixed = cfg(ctx).fixed.filter((f) => ctx.check(f.when)).map(({ id, name, slots, yields }) => ({ id, name, slots, yields: yields ?? 0 }));
  // 고정 일정이 넘치면(복무·근무 중 부상 등) yields 칸까지 뒤에서부터 내준다 — 자유 칸 min_free 보장(세션 7④)
  let over = fixed.reduce((s, f) => s + f.slots, 0) - (total - (cfg(ctx).min_free ?? 0));
  for (let i = fixed.length - 1; i >= 0 && over > 0; i--) {
    const give = Math.min(over, fixed[i].yields, fixed[i].slots);
    fixed[i].slots -= give;
    over -= give;
  }
  const used = fixed.reduce((s, f) => s + f.slots, 0);
  return { total, fixed: fixed.filter((f) => f.slots > 0).map(({ id, name, slots }) => ({ id, name, slots })), free: Math.max(0, total - used) };
}

function control(state, ctx) {
  const rule = firstRule(cfg(ctx).control, ctx);
  const free = timeInfo(state, ctx).free;
  const playerSlots = rule.mode === 'player' ? free : Math.min(free, rule.player_slots ?? 0);
  return { mode: rule.mode, playerSlots, parentSlots: free - playerSlots };
}

function energyLimit(state, ctx) {
  const e = cfg(ctx).energy;
  let v = interp(e.base, ctx.select('time.ageExact'));
  for (const [id, curve] of Object.entries(e.status_mod)) v *= interp(curve, ctx.select('status.value', id));
  return Math.round(v * 10) / 10;
}

function limits(state, ctx) {
  const energy = energyLimit(state, ctx);
  return {
    time: timeInfo(state, ctx).free,
    energy,
    energyMax: Math.round(energy * (1 + cfg(ctx).energy.overuse_limit) * 10) / 10,
    money: firstRule(cfg(ctx).allowance, ctx).monthly,
  };
}

// 사람 칸: 기본 정의(defs/focus.json person)에 대상별 비용(relations.focusTargets의 cost)을 덮어쓴다
function defOf(ctx, slot) {
  if (slot.kind === 'person') {
    const base = defs(ctx).person;
    // 묶음 계산(batch) 중엔 대상 목록 캐시에서, 아니면 그 사람 비용만 조회(목록 전체를 만들지 않는다)
    const cost = batchCache.has(ctx) ? targetById(ctx, slot.target)?.cost
      : ctx.has('relations.focusCost') ? ctx.select('relations.focusCost', slot.target) : null;
    return cost ? { ...base, cost: { ...base.cost, ...cost } } : base;
  }
  const d = activityById(ctx, slot.id);
  if (!d) throw new Error(`unknown focus activity '${slot.id}'`);
  return d;
}

function usage(slots, ctx) {
  const u = { time: 0, energy: 0, money: 0 };
  for (const s of slots) {
    if (!s) continue;
    const c = defOf(ctx, s).cost;
    u.time += c.time ?? 1;
    u.energy += c.energy ?? 0;
    u.money += c.money ?? 0;
  }
  return u;
}

// 칸 검사를 반복하는 동안(autoFill·repair·options 등, 상태값·관계가 안 바뀌는 구간) 사람 초점 대상
// (relations.focusTargets)과 자원 한도는 한 번만 계산해 재사용한다
const batchCache = new WeakMap();
function personTargets(ctx) {
  const c = batchCache.get(ctx);
  if (c) return (c.targets ??= freshTargets(ctx));
  return freshTargets(ctx);
}
const freshTargets = (ctx) => (ctx.has('relations.focusTargets') ? ctx.select('relations.focusTargets') : []);
function targetById(ctx, id) {
  const c = batchCache.get(ctx);
  if (!c) return freshTargets(ctx).find((x) => x.id === id);
  c.byId ??= new Map(personTargets(ctx).map((t) => [t.id, t]));
  return c.byId.get(id);
}
function limitsCached(state, ctx) {
  const c = batchCache.get(ctx);
  if (c) return (c.limits ??= limits(state, ctx));
  return limits(state, ctx);
}
function batch(ctx, fn) {
  if (batchCache.has(ctx)) return fn();
  batchCache.set(ctx, {});
  try {
    return fn();
  } finally {
    batchCache.delete(ctx);
  }
}

/** slots의 index 자리에 slot을 놓을 수 있나. allowOveruse: 플레이어는 에너지 초과 허용(한도까지) */
function canPlace(state, ctx, slots, index, slot, { allowOveruse = true } = {}) {
  if (index < 0 || index >= slots.length) return { ok: false, reason: '없는 칸' };
  if (!slot) return { ok: true };
  if (slot.kind !== 'activity' && slot.kind !== 'person') return { ok: false, reason: '알 수 없는 슬롯' };
  const def = defOf(ctx, slot);
  if (def.deprecated) return { ok: false, reason: '폐기된 활동' };
  if (!ctx.check(def.unlock)) return { ok: false, reason: '아직 못 함' };
  if (slot.kind === 'person' && !targetById(ctx, slot.target)) return { ok: false, reason: '대상 없음' };
  const next = slots.map((s, i) => (i === index ? slot : s));
  if (slot.kind === 'person' && next.filter((s) => s?.kind === 'person' && s.target === slot.target).length > 1) return { ok: false, reason: '이미 넣은 사람' };
  if (slot.kind === 'activity' && def.max_slots != null) {
    const n = next.filter((s) => s?.kind === 'activity' && s.id === slot.id).length;
    if (n > def.max_slots) return { ok: false, reason: `최대 ${def.max_slots}칸` };
  }
  const u = usage(next, ctx);
  const L = limitsCached(state, ctx);
  if (u.time > L.time) return { ok: false, reason: '시간 부족' };
  if (u.money > L.money) return { ok: false, reason: '돈 부족' };
  if (u.energy > (allowOveruse ? L.energyMax : L.energy)) return { ok: false, reason: '에너지 부족' };
  return { ok: true };
}

function validate(state, ctx, slots) {
  return batch(ctx, () => {
    const errors = [];
    slots.forEach((s, i) => {
      const r = canPlace(state, ctx, slots, i, s);
      if (!r.ok) errors.push(`${i}: ${r.reason}`);
    });
    return errors;
  });
}

// ── 자동 배분 ─────────────────────────────────────
// 사람 칸 가중치: 대상의 weight(relations가 관계·역할 데이터로 계산) × 사람 정의의 auto
function traitOf(ctx, trait) {
  const c = batchCache.get(ctx);
  if (!c) return ctx.select('personality.trait', trait);
  c.traits ??= new Map();
  if (!c.traits.has(trait)) c.traits.set(trait, ctx.select('personality.trait', trait));
  return c.traits.get(trait);
}
function personalityWeight(state, ctx, def, target) {
  let w = (def.auto?.base ?? 1) * (target?.weight ?? 1);
  for (const [trait, coef] of Object.entries(def.auto?.traits ?? {})) {
    w *= 1 + (coef * (traitOf(ctx, trait) - 50)) / 50;
  }
  // 상황 가중(auto.when: [{ if: 조건식, mult }]) — 구직 중이면 구직 활동, 시험 준비 중이면 준비 칸을 더 고른다(세션 7④)
  for (const c of def.auto?.when ?? []) if (ctx.check(c.if)) w *= c.mult;
  return Math.max(0.05, w);
}

const parentWeight = (state, ctx, def, target) =>
  target ? (target.weight ?? 1) * (target.parent_weight ?? 0) : state.focus.parent_style[def.id] ?? 0.5;

/** slots의 빈 자리(open 인덱스 중 null)를 가중치 랜덤으로 채운다. 에너지 초과 없이. 사람(관계 있는 대상)도 후보.
 * 칸마다 바뀌는 건 이미 놓인 칸뿐이라, 후보별 해금·비용·가중치는 한 번만 구하고 칸마다 자원·개수만 검사한다
 * (canPlace와 같은 규칙: 해금, 대상 존재, 같은 사람 1칸, 최대 칸, 시간·돈·에너지(초과 없이)). */
function autoFill(state, ctx, slots, indices, weightFn, by) {
  return batch(ctx, () => {
    if (!indices.some((i) => !slots[i])) return slots;
    const person = defs(ctx).person;
    // 해금은 정의마다 한 번만 평가(사람 칸은 모든 대상이 같은 person 정의)
    const personOk = !person.deprecated && ctx.check(person.unlock);
    const candidates = [
      ...defs(ctx).activities.filter((def) => !def.deprecated && ctx.check(def.unlock)).map((def) => ({ def, slot: { kind: 'activity', id: def.id, by } })),
      ...(personOk ? personTargets(ctx) : []).map((t) => ({ def: person, target: t, slot: { kind: 'person', target: t.id, by } })),
    ].map((c) => ({ ...c, cost: defOf(ctx, c.slot).cost, weight: weightFn(state, ctx, c.def, c.target) }));
    const L = limitsCached(state, ctx);
    for (const i of indices) {
      if (slots[i]) continue;
      const u = usage(slots, ctx);
      // 이미 놓인 칸: 사람 집합, 활동별 칸 수(후보마다 칸을 다시 훑지 않게)
      const people = new Set();
      const acts = new Map();
      for (const s of slots) {
        if (s?.kind === 'person') people.add(s.target);
        else if (s?.kind === 'activity') acts.set(s.id, (acts.get(s.id) ?? 0) + 1);
      }
      const ok = candidates.filter(({ def, slot, cost }) => {
        if (slot.kind === 'person' ? people.has(slot.target)
          : def.max_slots != null && (acts.get(slot.id) ?? 0) + 1 > def.max_slots) return false;
        return u.time + (cost.time ?? 1) <= L.time && u.money + (cost.money ?? 0) <= L.money && u.energy + (cost.energy ?? 0) <= L.energy;
      });
      const pick = ctx.rng.weighted(ok);
      if (pick) slots[i] = pick.slot;
    }
    return slots;
  });
}

const openIndices = (slots) => slots.map((s, i) => (s?.by === 'parent' ? -1 : i)).filter((i) => i >= 0);

/** 다음 턴 배분 준비: 부모 몫은 부모가 채워 잠그고, 나머지는 비운다 */
function preparePlan(state, ctx) {
  batch(ctx, () => preparePlanAll(state, ctx));
}
function preparePlanAll(state, ctx) {
  const { parentSlots } = control(state, ctx);
  const free = timeInfo(state, ctx).free;
  const slots = Array(free).fill(null);
  autoFill(state, ctx, slots, [...Array(parentSlots).keys()], parentWeight, 'parent');
  // 부모가 다 못 채운 칸도 잠금(빈 칸으로)
  for (let i = 0; i < parentSlots; i++) if (!slots[i]) slots[i] = null;
  state.focus.plan = { slots, chosen: false, parentSlots };
}

/** 플레이어 배분이 무효가 되면(상태 변화로 에너지 감소 등) 뒤에서부터 플레이어 칸을 비운다 */
function repair(state, ctx, slots) {
  batch(ctx, () => {
    for (let i = slots.length - 1; i >= 0 && validate(state, ctx, slots).length; i--) {
      if (slots[i] && slots[i].by !== 'parent') slots[i] = null;
    }
    for (let i = slots.length - 1; i >= 0 && validate(state, ctx, slots).length; i--) slots[i] = null;
  });
}

function isLocked(plan, i) {
  return i < (plan.parentSlots ?? 0);
}

// ── 스키마 ─────────────────────────────────────────
const costSchema = {
  type: 'object',
  required: ['time', 'energy', 'money'],
  properties: { time: { type: 'integer', min: 0 }, energy: { type: 'integer' }, money: { type: 'number', min: 0 } }, // 화면 정수 규칙: 시간·에너지는 정수
};
const ruleList = (extra, required = []) => ({
  type: 'array',
  items: { type: 'object', required: ['when', ...required], properties: { when: { type: 'condition' }, note: { type: 'string' }, ...extra } },
  custom: (v) => (v.length && Object.keys(v.at(-1).when).length === 0 ? null : '마지막 규칙은 when: {} (기본값)이어야 함'),
});

const schemas = {
  'defs/focus': {
    type: 'object',
    required: ['activities', 'person'],
    properties: {
      groups: { type: 'array', items: { type: 'object', required: ['id', 'name'], properties: { id: { type: 'string', id: 'focus_group' }, name: { type: 'string' } } } },
      activities: {
        type: 'array',
        items: {
          type: 'object',
          required: ['id', 'name', 'stats', 'cost', 'status', 'unlock'],
          properties: {
            id: { type: 'string', id: 'focus_activity' },
            name: { type: 'string' },
            icon: { type: 'string' },
            desc: { type: 'string' },
            stats: { type: 'object', keyRef: 'stat', values: { type: 'number', min: 0 } },
            cost: costSchema,
            status: { type: 'object', keyRef: 'status', values: { type: 'number' } },
            unlock: { type: 'condition' },
            max_slots: { type: 'integer', min: 1 },
            auto: {
              type: 'object',
              properties: {
                base: { type: 'number', min: 0 }, traits: { type: 'object', keyRef: 'big5', values: { type: 'number' } },
                when: { type: 'array', items: { type: 'object', required: ['if', 'mult'], properties: { if: { type: 'condition' }, mult: { type: 'number', min: 0 } } } },
              },
            },
            group: { type: 'string', ref: 'focus_group' },
            show: { type: 'condition' },
            lock_hint: { type: 'string' },
            career: { type: 'string', enum: ['explore', 'cert', 'intern', 'hunt'] },
            hours: { type: 'string', enum: ['shift', 'night'] },
            deprecated: { type: 'boolean' },
          },
        },
      },
      person: {
        type: 'object',
        required: ['name', 'cost', 'status', 'unlock'],
        properties: {
          name: { type: 'string' },
          icon: { type: 'string' },
          cost: costSchema,
          status: { type: 'object', keyRef: 'status', values: { type: 'number' } },
          unlock: { type: 'condition' },
          auto: {
            type: 'object',
            properties: { base: { type: 'number', min: 0 }, traits: { type: 'object', keyRef: 'big5', values: { type: 'number' } } },
          },
        },
      },
    },
  },
  'balance.focus': {
    type: 'object',
    required: ['time', 'fixed', 'control', 'energy', 'allowance', 'parent_style'],
    properties: {
      time: ruleList({ slots: { type: 'integer', min: 0 } }, ['slots']),
      min_free: { type: 'integer', min: 0, max: 3 },
      fixed: {
        type: 'array',
        items: {
          type: 'object',
          required: ['id', 'name', 'when', 'slots'],
          properties: { id: { type: 'string', id: 'fixed_schedule' }, name: { type: 'string' }, when: { type: 'condition' }, slots: { type: 'integer', min: 0 }, yields: { type: 'integer', min: 0 }, note: { type: 'string' } },
        },
      },
      control: ruleList({ mode: { type: 'string', enum: ['parent', 'partial', 'player'] }, player_slots: { type: 'integer', min: 0 } }, ['mode']),
      burden: {
        type: 'object',
        required: ['threshold', 'full_days', 'max_mult', 'recover'],
        properties: {
          _note: { type: 'string' }, threshold: { type: 'number', min: 0 }, full_days: { type: 'number', min: 1 },
          max_mult: { type: 'number', min: 1 }, recover: { type: 'number', min: 0 },
        },
      },
      energy: {
        type: 'object',
        required: ['base', 'status_mod', 'overuse_limit', 'overuse_stress'],
        properties: {
          base: curveSchema,
          status_mod: { type: 'object', keyRef: 'status', values: curveSchema },
          overuse_limit: { type: 'number', min: 0 },
          overuse_stress: { type: 'number', min: 0 },
        },
      },
      allowance: ruleList({ monthly: { type: 'number', min: 0 } }, ['monthly']),
      parent_style: {
        type: 'object',
        required: ['spread', 'weights'],
        properties: { spread: { type: 'number', min: 0, max: 1 }, weights: { type: 'object', keyRef: 'focus_activity', values: { type: 'number', min: 0 } } },
      },
    },
  },
};

// ── 시스템 ─────────────────────────────────────────
export default {
  id: 'focus',
  order: 100,
  schemas,

  initState(state, ctx) {
    state.focus ??= {};
    state.focus.burden_days ??= 0; // 부담 큰 배분이 이어진 일수(balance.focus.burden)
    state.focus.parent_style ??= rollParentStyle(ctx);
    state.focus.last ??= null;
    state.focus.fill ??= 'empty';
    state.focus.result ??= null;
    state.focus.current ??= null;
    // time·status가 아직 없으면(새 게임 초기화 중) 첫 배분은 game_started에서 만든다
    if (!state.focus.plan && state.time && state.status) preparePlan(state, ctx);
  },

  // 초점 배분 확정: 플레이어가 안 골랐으면 성향 기반 자동 배분
  onTurn(state, ctx) {
    batch(ctx, () => {
      const f = state.focus;
      if (!f.plan || f.plan.slots.length !== timeInfo(state, ctx).free || f.plan.parentSlots !== control(state, ctx).parentSlots) {
        preparePlan(state, ctx);
      }
      const slots = f.plan.slots.map((s) => (s ? { ...s } : null));
      // 안 골랐거나, 골랐어도 '남은 칸 자동 채우기'면 빈 칸을 성향대로
      if (!f.plan.chosen || f.fill === 'auto') autoFill(state, ctx, slots, openIndices(slots).filter((i) => !isLocked(f.plan, i)), personalityWeight, 'auto');
      repair(state, ctx, slots);
      // 부모·자동 배분만으로는 에너지를 넘기지 않는다(넘기면 뒤에서부터 비움). 직접 고른 칸은 그대로
      const trimmable = (s) => !f.plan.chosen || s.by === 'auto';
      for (let i = slots.length - 1; i >= 0 && usage(slots, ctx).energy > limitsCached(state, ctx).energy; i--) {
        if (slots[i] && trimmable(slots[i]) && defOf(ctx, slots[i]).cost.energy > 0) slots[i] = null;
      }
      if (f.plan.chosen) f.last = slots.map((s, i) => (isLocked(f.plan, i) || !s || s.by === 'auto' ? null : { ...s }));
      f.last_chosen = !!f.plan.chosen; // 지난 턴을 직접 고른 배분으로 보냈는지(빨리 넘기기 '현재 초점 유지')
      f.current = { slots, mode: control(state, ctx).mode, limits: { ...limitsCached(state, ctx) }, usage: usage(slots, ctx) };
      ctx.emit('focus_committed', { slots });
    });
  },

  on: {
    // 새 게임: 모든 시스템 초기화가 끝난 뒤 첫 배분 준비
    game_started(state, payload, ctx) {
      if (!state.focus.plan) preparePlan(state, ctx);
    },
    // 기간이 지나면 초점 결과 반영
    date_changed(state, { from, to }, ctx) {
      const f = state.focus;
      const cur = f.current;
      if (cur) {
        const days = daysBetween(from, to);
        const years = days / 365.2425;
        const mid = ctx.select('time.ageExact', addDays(from, Math.floor(days / 2)));
        const gains = {};
        const statusDelta = {};
        // 정의는 먼저 한꺼번에(사람 초점이 관계를 바꾸기 전 비용·효과로)
        const slotDefs = cur.slots.map((s) => (s ? defOf(ctx, s) : null));
        for (const [n, slot] of cur.slots.entries()) {
          if (!slot) continue;
          const def = slotDefs[n];
          for (const [stat, base] of Object.entries(def.stats ?? {})) {
            const g = ctx.dispatch('stats.grow', { stat, base, years, age: mid });
            gains[stat] = (gains[stat] ?? 0) + g;
          }
          for (const [k, rate] of Object.entries(def.status ?? {})) statusDelta[k] = (statusDelta[k] ?? 0) + rate * years;
          if (slot.kind === 'person') ctx.emit('person_focused', { target: slot.target, years });
        }
        const excess = Math.max(0, cur.usage.energy - cur.limits.energy);
        if (excess > 0) statusDelta.stress = (statusDelta.stress ?? 0) + cfg(ctx).energy.overuse_stress * excess * years;
        // 부담 누적: 스트레스를 올리는 배분(활동 status.stress 합 ≥ threshold)이 이어지면 스트레스 증가 배율이 커진다
        const bur = cfg(ctx).burden;
        if (bur) {
          const load = slotDefs.reduce((acc, d) => acc + Math.max(0, d?.status?.stress ?? 0), 0);
          f.burden_days = load >= bur.threshold ? (f.burden_days ?? 0) + days : Math.max(0, (f.burden_days ?? 0) - days * bur.recover);
          if (statusDelta.stress > 0) statusDelta.stress *= 1 + (bur.max_mult - 1) * Math.min(1, f.burden_days / bur.full_days);
        }

        const before = { ...state.status };
        if (Object.keys(statusDelta).length) ctx.dispatch('status.change', statusDelta);
        const status = {};
        for (const k of Object.keys(statusDelta)) status[k] = round3(state.status[k] - before[k]);

        const result = { gains: roundMap(gains), status, overuse: round3(excess) };
        f.result = result;
        ctx.log({
          type: 'focus_result',
          id: cur.mode,
          slots: cur.slots.map((s) => (s ? (s.kind === 'person' ? `person:${s.target}` : s.id) : null)).filter(Boolean),
          ...result,
        });
        ctx.emit('focus_applied', result);
        f.current = null;
      }
    },
    // 모든 결과(상태값 회귀 포함)가 끝난 뒤 다음 배분 준비 — 에너지 한도가 다음 턴과 같아진다
    turn_ended(state, payload, ctx) {
      preparePlan(state, ctx);
    },
  },

  selectors: {
    plan: (state) => state.focus.plan,
    /** 초점 시트 묶음 [{ id, name }] */
    groups: (state, ctx) => defs(ctx).groups ?? [{ id: 'daily', name: '' }],
    /** 이번 턴 확정 배분에서 활동 표시(career·hours)별 칸 수 — field: 'career' | 'hours' → { 키: 칸 수 } */
    countBy(state, ctx, field) {
      const out = {};
      for (const s of state.focus.current?.slots ?? []) {
        if (s?.kind !== 'activity') continue;
        const k = defOf(ctx, s)?.[field];
        if (k) out[k] = (out[k] ?? 0) + 1;
      }
      return out;
    },
    control: (state, ctx) => control(state, ctx),
    time: (state, ctx) => timeInfo(state, ctx),
    limits: (state, ctx) => limits(state, ctx),
    usage: (state, ctx, slots = state.focus.plan.slots) => usage(slots, ctx),
    isLocked: (state, ctx, i) => isLocked(state.focus.plan, i),
    canPlace: (state, ctx, index, slot) => canPlace(state, ctx, state.focus.plan.slots, index, slot),
    /** UI 카드 목록: 첫 빈 칸(또는 index)에 놓을 수 있는지 */
    options(state, ctx, index = state.focus.plan.slots.findIndex((s, i) => !s && !isLocked(state.focus.plan, i))) {
      return batch(ctx, () => {
        const slots = state.focus.plan.slots;
        const place = (slot) => (index >= 0 ? canPlace(state, ctx, slots, index, slot) : { ok: false, reason: '칸 가득' });
        const acts = defs(ctx).activities.filter((d) => !d.deprecated).map((def) => {
          const unlocked = ctx.check(def.unlock);
          // shown: 잠겨 있어도 이유(lock_hint)와 함께 보일 때(진로 활동 — 세션 7④)
          const shown = unlocked || (!!def.show && ctx.check(def.show));
          return { ...def, group: def.group ?? 'daily', unlocked, shown, count: slots.filter((s) => s?.id === def.id).length, place: place({ kind: 'activity', id: def.id }) };
        });
        // 사람: 대상별 비용·놓을 수 있는지·이미 넣었는지
        const person = defs(ctx).person;
        const targets = personTargets(ctx).map((t) => ({
          ...t,
          cost: { ...person.cost, ...t.cost },
          placed: slots.some((s) => s?.kind === 'person' && s.target === t.id),
          place: place({ kind: 'person', target: t.id }),
        }));
        return { index, activities: acts, person: { ...person, targets } };
      });
    },
    result: (state) => state.focus.result,
    last: (state) => state.focus.last,
    /** 지난 턴이 직접 고른 배분이었는지 */
    lastChosen: (state) => !!state.focus.last_chosen,
    /** 직접 고른 배분의 남은 빈 칸 처리: 'empty'(비워두기) | 'auto'(자동 채우기) */
    fill: (state) => state.focus.fill ?? 'empty',
    parentStyle: (state) => state.focus.parent_style,
  },

  actions: {
    /** { index, slot } slot = { kind:'activity', id } | { kind:'person', target } | null. 반환 { ok, reason } */
    setSlot(state, { index, slot }, ctx) {
      const plan = state.focus.plan;
      if (isLocked(plan, index)) return { ok: false, reason: '부모님이 정한 칸' };
      const s = slot ? { ...slot, by: 'player' } : null;
      const r = canPlace(state, ctx, plan.slots, index, s);
      if (!r.ok) return r;
      plan.slots[index] = s;
      plan.chosen = true;
      return { ok: true };
    },
    /** 플레이어 칸 전체 지정. slots 길이 = 칸 수(잠긴 칸 값은 무시). 무효면 바꾸지 않음 */
    setPlan(state, { slots }, ctx) {
      const plan = state.focus.plan;
      const next = plan.slots.map((s, i) => (isLocked(plan, i) ? s : slots[i] ? { ...slots[i], by: 'player' } : null));
      const errors = validate(state, ctx, next);
      if (errors.length) return { ok: false, reason: errors.join(', ') };
      plan.slots = next;
      plan.chosen = true;
      return { ok: true };
    },
    /** 이전 배분 유지: 지금도 가능한 것만 */
    keepLast(state, payload, ctx) {
      const plan = state.focus.plan;
      const last = state.focus.last ?? [];
      plan.slots.forEach((s, i) => {
        if (isLocked(plan, i)) return;
        plan.slots[i] = null;
        const want = last[i] ? { ...last[i], by: 'player' } : null;
        if (want && canPlace(state, ctx, plan.slots, i, want).ok) plan.slots[i] = want;
      });
      plan.chosen = true;
      return { ok: true };
    },
    /** 빈 플레이어 칸을 성향대로 채움 */
    autoFill(state, payload, ctx) {
      const plan = state.focus.plan;
      autoFill(state, ctx, plan.slots, openIndices(plan.slots).filter((i) => !isLocked(plan, i)), personalityWeight, 'player');
      plan.chosen = true;
      return { ok: true };
    },
    /** 남은 빈 칸 처리 { fill: 'empty' | 'auto' } — 설정이라 턴이 지나도 유지 */
    setFill(state, { fill }) {
      if (fill !== 'empty' && fill !== 'auto') return { ok: false, reason: '없는 설정' };
      state.focus.fill = fill;
      return { ok: true };
    },
    /** 플레이어 칸 비우기(→ 다시 자동 배분 대상) */
    clear(state) {
      const plan = state.focus.plan;
      plan.slots = plan.slots.map((s, i) => (isLocked(plan, i) ? s : null));
      plan.chosen = false;
      return { ok: true };
    },
  },
};

const round3 = (n) => Math.round(n * 1000) / 1000;
function roundMap(m) {
  const out = {};
  for (const [k, v] of Object.entries(m)) if (Math.abs(v) >= 0.0005) out[k] = round3(v);
  return out;
}
