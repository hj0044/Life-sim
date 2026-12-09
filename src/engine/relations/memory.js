// 공유 기억·망각 단계(DESIGN 10.4 memories·recall, 세션 6.5).
// relation.memories = [{ tag, strength, turn }] — 태그 정의 data/defs/relations.json memories(세기·연 감소).
// recall: active(접촉 중·최근) → fading(연락 끊김, 기억은 남음) → forgotten(기억이 희미해 사람 탭에서 숨김).

const memDefCache = new WeakMap();
export function memoryDef(defs, tag) {
  let m = memDefCache.get(defs.memories);
  if (!m) memDefCache.set(defs.memories, (m = new Map(defs.memories.map((x) => [x.id, x]))));
  return m.get(tag);
}

/** 기억 더하기(이미 있으면 더 센 쪽으로). strength 생략 = 정의 세기 */
export function addMemory(defs, r, tag, turn, strength = null) {
  const def = memoryDef(defs, tag);
  if (!def) throw new Error(`relation 기억: 알 수 없는 태그 '${tag}'`);
  const s = strength ?? def.strength ?? 0;
  r.memories ??= [];
  const e = r.memories.find((m) => m.tag === tag);
  if (e) {
    if (s > e.strength) e.strength = s;
    e.turn = turn;
  } else r.memories.push({ tag, strength: s, turn });
}

/** 함께 보낸 시간 쌓기(접촉 중) */
export function addTogether(defs, r, amount, turn) {
  if (amount <= 0) return;
  const def = memoryDef(defs, 'together');
  r.memories ??= [];
  let e = r.memories.find((m) => m.tag === 'together');
  if (!e) r.memories.push((e = { tag: 'together', strength: 0, turn }));
  e.strength = Math.round(Math.min(def.max ?? 100, e.strength + amount) * 1000) / 1000;
  e.turn = turn;
}

/** 시간이 지나며 기억이 옅어진다(together는 접촉 중엔 줄지 않음). 0이 된 기억은 지운다 */
export function decayMemories(defs, r, years, inContact) {
  if (!r.memories?.length) return;
  for (const m of r.memories) {
    if (m.tag === 'together' && inContact) continue;
    const rate = memoryDef(defs, m.tag)?.decay_per_year ?? 0;
    m.strength = Math.round(Math.max(0, m.strength - rate * years) * 1000) / 1000;
  }
  if (r.memories.some((m) => m.strength <= 0)) r.memories = r.memories.filter((m) => m.strength > 0);
}

/** 가장 센 기억 세기 */
export function strongest(r) {
  let s = 0;
  for (const m of r.memories ?? []) if (m.strength > s) s = m.strength;
  return s;
}

/** 망각 단계 계산 */
export function recallOf(R, r, family) {
  if (family || r.no_contact < R.active_days || r.intimacy >= R.active_intimacy || r.reunion_days > 0) return 'active';
  return strongest(r) >= R.fading_min ? 'fading' : 'forgotten';
}
