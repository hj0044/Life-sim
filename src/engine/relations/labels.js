// 사람 탭 라벨·묶음(DESIGN 10.4 "화면 라벨은 조합 규칙(data)으로 자동 생성", UI_RULES 6, 세션 6.5).
// data/defs/relations.json labels.rules: 처음 맞는 규칙(그 사람 스코프의 조건식)의 text·group.
// 라벨과 묶음이 같은 규칙에서 나오므로 '가족 묶음에 친구 라벨' 같은 어긋남이 생기지 않는다.
import { checkIn } from '../core/scope.js';

const tieCache = new WeakMap();
function tieMap(defs) {
  let m = tieCache.get(defs.ties);
  if (!m) tieCache.set(defs.ties, (m = new Map(defs.ties.map((t) => [t.id, t]))));
  return m;
}
export const tieDef = (defs, id) => tieMap(defs).get(id) ?? null;

/** 연결 표시 이름: 역할 재사용 연결은 역할 이름(npc 역할 정의), 신규 연결은 정의 이름 */
export function tieName(ctx, defs, id) {
  const t = tieDef(defs, id);
  if (t?.name) return t.name;
  return ctx.select('npc.roles').find((r) => r.id === id)?.name ?? id;
}

/** 대표 연결 = 가장 최근에 붙은 연결 */
export const primaryTie = (r) => r?.ties?.at(-1) ?? null;

/** 맞는 라벨 규칙 { text, group, rule } | null */
export function labelOf(ctx, defs, id, r) {
  if (!r) return null;
  for (const rule of defs.labels.rules) {
    if (!checkIn(ctx, id, rule.when ?? {})) continue;
    const tie = primaryTie(r);
    const text = rule.text.replace('{tie}', tie ? tieName(ctx, defs, tie) : '');
    return { text: text.trim(), group: rule.group };
  }
  return null;
}
