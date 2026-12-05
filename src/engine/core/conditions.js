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
  for (const [key, arg] of Object.entries(cond)) {
    const fn = handlers.get(key);
    if (!fn) throw new Error(`unknown condition '${key}'`);
    if (!fn(state, arg, ctx)) return false;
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
export function compare(value, spec) {
  if (Array.isArray(spec)) {
    const [min, max] = spec;
    return (min == null || value >= min) && (max == null || value <= max);
  }
  if (typeof spec === 'number' || typeof spec === 'boolean') return value === spec;
  if (typeof spec === 'string') {
    const m = spec.trim().match(/^(>=|<=|==|!=|>|<)\s*(-?\d+(?:\.\d+)?)$/);
    if (!m) return value === spec;
    const n = Number(m[2]);
    switch (m[1]) {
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

// ── 기본 핸들러(조합자) ──────────────────────────────
registerCondition('all', (state, list, ctx) => list.every((c) => evaluate(c, state, ctx)));
registerCondition('any', (state, list, ctx) => list.some((c) => evaluate(c, state, ctx)));
registerCondition('not', (state, c, ctx) => !evaluate(c, state, ctx));
registerCondition('chance', (state, p, ctx) => ctx.rng.chance(p));
registerCondition('turn', (state, spec) => compare(state.turn, spec));
