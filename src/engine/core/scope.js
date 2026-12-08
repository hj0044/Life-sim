// "지금 계산 중인 사람" 스코프. 인물별 규칙(단계 전환·만남·접촉·승격)을 평가할 때
// 조건식·효과식의 relation / npc 핸들러가 대상 id를 생략하면 이 스코프의 사람을 뜻한다.
// state에 넣지 않는다(게임 인스턴스별 ctx에 붙는 일시 값).
// ctx(게임 인스턴스별 일시 객체, 세이브되지 않음)의 심볼 필드에 둔다 — 턴마다 수만 번 바뀌는 경로라 WeakMap 대신
const SCOPE = Symbol('scope');

/** fn을 id 스코프 안에서 실행(중첩 가능) */
export function withScope(ctx, id, fn) {
  const prev = ctx[SCOPE];
  ctx[SCOPE] = id;
  try {
    return fn();
  } finally {
    ctx[SCOPE] = prev;
  }
}

export const scopeOf = (ctx) => ctx[SCOPE] ?? null;

/** 스코프 안에서 조건식 평가(클로저 없이) */
export function checkIn(ctx, id, cond) {
  const prev = ctx[SCOPE];
  ctx[SCOPE] = id;
  try {
    return ctx.check(cond);
  } finally {
    ctx[SCOPE] = prev;
  }
}
