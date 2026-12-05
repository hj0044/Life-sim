// 공통 효과식 적용기. 데이터에서 결과를 표현하는 모든 곳은 여기서 적용한다.
//
// 효과식은 객체이며 키마다 핸들러가 순서대로 적용된다.
//   { "flags_add": ["x"], "stat": { "logic": 3 }, "relation": {...} }
// handler(state, arg, ctx) => void
// 새 종류는 registerEffect(name, fn)으로 확장한다. 시스템은 정의의 `effects` 필드로 등록한다.

const handlers = new Map();

export function registerEffect(name, fn) {
  if (typeof fn !== 'function') throw new Error(`effect handler '${name}' must be a function`);
  handlers.set(name, fn);
}

export function hasEffect(name) {
  return handlers.has(name);
}

export function effectNames() {
  return [...handlers.keys()];
}

export function apply(effect, state, ctx) {
  if (effect == null) return;
  if (typeof effect !== 'object' || Array.isArray(effect)) {
    throw new Error(`effect must be an object: ${JSON.stringify(effect)}`);
  }
  for (const [key, arg] of Object.entries(effect)) {
    const fn = handlers.get(key);
    if (!fn) throw new Error(`unknown effect '${key}'`);
    fn(state, arg, ctx);
  }
}

export function unknownEffectKeys(effect) {
  if (effect == null || typeof effect !== 'object') return [];
  return Object.keys(effect).filter((k) => !handlers.has(k));
}

// ── 기본 핸들러 ──────────────────────────────
// 여러 효과를 묶음. { "seq": [ {...}, {...} ] }
registerEffect('seq', (state, list, ctx) => list.forEach((e) => apply(e, state, ctx)));
// 구조화 로그 남기기. { "log": { "type": "custom", "key": "..." } }
registerEffect('log', (state, entry, ctx) => ctx.log(entry));
// 이벤트 버스로 알리기. { "emit": "name" } 또는 { "emit": { "name": "...", "payload": {} } }
registerEffect('emit', (state, arg, ctx) => {
  if (typeof arg === 'string') ctx.emit(arg, {});
  else ctx.emit(arg.name, arg.payload ?? {});
});
