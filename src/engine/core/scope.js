// "지금 계산 중인 사람" 스코프. 인물별 규칙(단계 전환·만남·접촉·승격)을 평가할 때
// 조건식·효과식의 relation / npc 핸들러가 대상 id를 생략하면 이 스코프의 사람을 뜻한다.
// state에 넣지 않는다(게임 인스턴스별 ctx에 붙는 일시 값).
const scopes = new WeakMap();

/** fn을 id 스코프 안에서 실행(중첩 가능) */
export function withScope(ctx, id, fn) {
  const prev = scopes.get(ctx);
  scopes.set(ctx, id);
  try {
    return fn();
  } finally {
    scopes.set(ctx, prev);
  }
}

export const scopeOf = (ctx) => scopes.get(ctx) ?? null;

/** 스코프 안에서 조건식 평가 */
export const checkIn = (ctx, id, cond) => withScope(ctx, id, () => ctx.check(cond));
