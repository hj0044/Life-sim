// 관계 변화 원인(DESIGN 10.4 cause) 문맥. 효과식을 적용하는 쪽(이벤트·의례·소문…)이 withCause로 감싸면
// 그 안에서 일어난 관계 변화(relations.change)가 이 원인을 기록한다. state에 넣지 않는다(ctx의 일시 값).
const CAUSE = Symbol('cause');

/** fn을 원인 { cause, ref } 문맥 안에서 실행(중첩 가능) */
export function withCause(ctx, cause, fn) {
  const prev = ctx[CAUSE];
  ctx[CAUSE] = cause;
  try {
    return fn();
  } finally {
    ctx[CAUSE] = prev;
  }
}

/** 지금 원인 문맥 { cause, ref } | null */
export const causeOf = (ctx) => ctx[CAUSE] ?? null;
