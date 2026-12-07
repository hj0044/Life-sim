// 공통 조건식 평가기. 이벤트·선택지·직업 요건·캘린더 등 데이터의 모든 조건은 여기서 평가한다.
//
// 조건식은 객체이며 모든 키가 참이어야 참(AND).
//   { "age": [15, 40], "flag": "in_school", "any": [{...}, {...}], "not": {...} }
// 키마다 핸들러가 있다: handler(state, arg, ctx) => boolean
// 새 종류는 registerCondition(name, fn)으로 확장한다. 시스템은 정의의 `conditions` 필드로 등록한다.

const handlers = new Map();

export function registerCondition(name, fn) {
  if (typeof fn !== 'function') throw new Error(`condition handler '${name}' must be a function`);
  handlers.set(name, fn);
}

export function hasCondition(name) {
  return handlers.has(name);
}

export function conditionNames() {
  return [...handlers.keys()];
}

/** cond가 비었거나 없으면 참. 알 수 없는 키는 에러(데이터 실수를 조용히 넘기지 않는다). */
export function evaluate(cond, state, ctx) {
  if (cond == null) return true;
  if (typeof cond !== 'object' || Array.isArray(cond)) {
    throw new Error(`condition must be an object: ${JSON.stringify(cond)}`);
  }
  for (const key in cond) {
    const fn = handlers.get(key);
    if (!fn) throw new Error(`unknown condition '${key}'`);
    if (!fn(state, cond[key], ctx)) return false;
  }
  return true;
}

/** 조건식에 쓰인 키가 모두 등록되어 있는지 검사. 반환: 알 수 없는 키 배열 */
export function unknownConditionKeys(cond) {
  const out = [];
  const walk = (c) => {
    if (c == null || typeof c !== 'object' || Array.isArray(c)) return;
    for (const [k, v] of Object.entries(c)) {
      if (!handlers.has(k)) out.push(k);
      else if (k === 'all' || k === 'any') (Array.isArray(v) ? v : []).forEach(walk);
      else if (k === 'not') walk(v);
    }
  };
  walk(cond);
  return out;
}

/**
 * 값 비교 공통 규칙. 다른 핸들러들이 재사용한다.
 *   5          → value === 5
 *   [min, max] → min <= value <= max (null은 무제한)
 *   ">=50" "<10" "==3" "!=0" ">5" "<=7"
 */
// 비교식 문자열 해석 캐시(데이터의 비교식 종류는 유한하다): spec → [연산자, 수] | null(그냥 문자열)
const parsed = new Map();
function parseSpec(spec) {
  let p = parsed.get(spec);
  if (p === undefined) {
    const m = spec.trim().match(/^(>=|<=|==|!=|>|<)\s*(-?\d+(?:\.\d+)?)$/);
    p = m ? [m[1], Number(m[2])] : null;
    parsed.set(spec, p);
  }
  return p;
}

export function compare(value, spec) {
  if (Array.isArray(spec)) {
    const [min, max] = spec;
    return (min == null || value >= min) && (max == null || value <= max);
  }
  if (typeof spec === 'number' || typeof spec === 'boolean') return value === spec;
  if (typeof spec === 'string') {
    const m = parseSpec(spec);
    if (!m) return value === spec;
    const n = m[1];
    switch (m[0]) {
      case '>=': return value >= n;
      case '<=': return value <= n;
      case '>': return value > n;
      case '<': return value < n;
      case '==': return value === n;
      case '!=': return value !== n;
    }
  }
  throw new Error(`invalid compare spec: ${JSON.stringify(spec)}`);
}

/** spec이 값 하나 또는 목록일 때 x가 들어 있는지([].concat(spec).includes(x)와 같다, 배열을 만들지 않고) */
export const inList = (spec, x) => (Array.isArray(spec) ? spec.includes(x) : spec === x || (spec !== spec && x !== x));

/**
 * 조건 인자에서 특별 키(target·count 등)를 떼어 낸 나머지: { ...picked, rest }. 데이터 객체마다 한 번만 만든다
 * (핸들러가 매번 `const { target, ...rest } = arg`로 새 객체를 만들던 것을 대신). 결과는 읽기 전용.
 */
const splitCache = new WeakMap();
export function splitArg(arg, keys) {
  // 같은 인자 객체는 늘 같은 핸들러(같은 keys 배열)가 부르므로 keys가 같으면 그대로 쓴다
  const hit = splitCache.get(arg);
  if (hit && hit.keys === keys) return hit.out;
  const rest = {};
  const out = { rest };
  for (const k in arg) if (keys.includes(k)) out[k] = arg[k]; else rest[k] = arg[k];
  splitCache.set(arg, { keys, out });
  return out;
}

// ── 기본 핸들러(조합자) ──────────────────────────────
registerCondition('all', (state, list, ctx) => list.every((c) => evaluate(c, state, ctx)));
registerCondition('any', (state, list, ctx) => list.some((c) => evaluate(c, state, ctx)));
registerCondition('not', (state, c, ctx) => !evaluate(c, state, ctx));
registerCondition('chance', (state, p, ctx) => ctx.rng.chance(p));
registerCondition('turn', (state, spec) => compare(state.turn, spec));
