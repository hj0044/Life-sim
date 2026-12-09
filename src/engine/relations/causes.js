// 관계 변화 원인 기록과 계기(turning_point) 고르기(DESIGN 10.4, 세션 6.5).
// relation.causes = [{ cause, ref, turn, d: { intimacy, trust, romance }, commit? }] — 최근 max개.
// 같은 (원인, 참조)는 한 항목으로 합치고 턴을 갱신한다(접촉처럼 매 턴 생기는 원인이 목록을 덮지 않게).
// 단계·상태 전환은 window_turns 안에서 그 방향으로 가장 크게 움직인 원인을 계기로 고른다(축별 같은 방향 몫의 합). 없으면 null(전환을 미룸).

export const CAUSE_KINDS = ['contact', 'event', 'personality', 'rumor', 'favor', 'time', 'ritual'];
const AXES = ['intimacy', 'trust', 'romance'];

/** 원인 하나 적기. d의 0은 무시, 전부 0이고 commit도 없으면 적지 않는다 */
export function noteCause(r, B, turn, cause, ref, d, commit = false) {
  if (!commit && !AXES.some((a) => d[a])) return;
  r.causes ??= [];
  // 같은 (원인, 참조)라도 방향이 반대면 따로 적는다(올랐다 내린 변화가 합쳐져 내림의 계기가 사라지지 않게)
  const dir = Math.sign(AXES.reduce((s, a) => s + (d[a] ?? 0), 0));
  let e = null;
  for (const c of r.causes) {
    if (c.cause !== cause || c.ref !== ref) continue;
    const cd = Math.sign(AXES.reduce((s, a) => s + (c.d[a] ?? 0), 0));
    if (turn - c.turn > B.window_turns || cd === 0 || cd === dir) { e = c; break; }
  }
  if (!e) {
    e = { cause, ref, turn, d: {} };
    r.causes.push(e);
  }
  // 오래된 몫은 버리고 새로 쌓는다(계기 창 밖의 변화가 지금 전환의 크기로 잡히지 않게)
  if (turn - e.turn > B.window_turns) {
    e.d = {};
    delete e.commit;
  }
  e.turn = turn;
  // `|| 0`: 반올림한 아주 작은 음수가 -0으로 남지 않게(세이브 JSON 왕복에서 0이 된다)
  for (const a of AXES) if (d[a]) e.d[a] = Math.round(((e.d[a] ?? 0) + d[a]) * 1000) / 1000 || 0;
  if (commit) e.commit = true;
  if (r.causes.length > B.max) {
    r.causes.sort((a, b) => b.turn - a.turn);
    r.causes.length = B.max;
  }
}

/**
 * 계기 고르기. axes: 볼 축, sign: +1 오름 / -1 내림 / 0 방향 무관, prefer: 우선 원인 종류.
 * 반환 { cause, ref } | null
 */
export function pickTurning(r, B, turn, { axes, sign, prefer = null }) {
  let best = null;
  let bestScore = 0;
  for (const c of r.causes ?? []) {
    if (turn - c.turn > B.window_turns) continue;
    // 축마다 그 방향으로 움직인 몫만 센다(친밀 -3·신뢰 +3인 다툼도 친밀이 떨어진 전환의 계기가 된다)
    let score = 0;
    for (const a of axes) {
      const v = c.d[a] ?? 0;
      score += sign === 0 ? Math.abs(v) : Math.max(0, v * sign);
    }
    if (c.commit && axes.includes('romance') && sign >= 0) score += 100; // 연애 단계 전환 효과(고백 수락·프러포즈)는 오름 방향의 확실한 계기
    if (score <= 0) continue;
    if (prefer && c.cause === prefer) score += 1e6;
    if (score > bestScore) {
      bestScore = score;
      best = c;
    }
  }
  return best ? { cause: best.cause, ref: best.ref ?? null } : null;
}
