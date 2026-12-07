// 시드 기반 RNG (mulberry32). 내부 상태는 state.rng에 저장되어 세이브/로드 후에도 같은 수열이 이어진다.
// 엔진의 모든 랜덤은 ctx.rng로만 한다. Math.random() 금지.

export function normalizeSeed(seed) {
  if (typeof seed === 'number' && Number.isFinite(seed)) return seed >>> 0;
  // 문자열 시드 → 32비트 해시
  const s = String(seed ?? '');
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function initRngState(seed) {
  return { a: normalizeSeed(seed) };
}

/** holder: { a: uint32 } (state.rng). holder를 직접 갱신한다. */
export function createRng(holder) {
  function next() {
    let t = (holder.a = (holder.a + 0x6d2b79f5) >>> 0);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  return {
    next,
    /** [min, max] 정수 */
    int(min, max) {
      return min + Math.floor(next() * (max - min + 1));
    },
    float(min = 0, max = 1) {
      return min + next() * (max - min);
    },
    /** 정규분포(Box-Muller) */
    normal(mean = 0, sd = 1) {
      const u = 1 - next();
      const v = next();
      return mean + sd * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
    },
    chance(p) {
      return next() < p;
    },
    pick(arr) {
      return arr.length ? arr[Math.floor(next() * arr.length)] : undefined;
    },
    /** items: [{ weight, ... }] 또는 getWeight 함수 */
    weighted(items, getWeight = (x) => x.weight ?? 1) {
      const total = items.reduce((s, x) => s + Math.max(0, getWeight(x)), 0);
      if (total <= 0) return undefined;
      let r = next() * total;
      for (const x of items) {
        r -= Math.max(0, getWeight(x));
        if (r < 0) return x;
      }
      return items[items.length - 1];
    },
  };
}

/** UI 등에서 새 시드를 만들 때 사용(엔진 밖). */
export function randomSeed() {
  const buf = new Uint32Array(1);
  globalThis.crypto.getRandomValues(buf);
  return buf[0];
}
