// 고용처 목록(DESIGN 14.4·14.17): defs/employers.json의 name = 게임 속 이름, real_name = 실명(data/real/employers.json에서 도출 — scripts/derive-pay.mjs).
// 화면·로그에 쓰는 이름은 실명이 있으면 실명(오버라이드). 실명 고용처만 겨냥한 부정 이벤트는 두지 않는다(이벤트는 고용처 id가 아니라 직업·모듈 태그로 건다).
const cache = new WeakMap();

/** 표시 이름이 정해진 고용처 목록(name = real_name ?? name, fictional_name = 게임 속 이름) */
export function employerList(data) {
  const src = data['defs/employers'].list;
  let out = cache.get(src);
  if (!out) {
    out = src.map((e) => (e.real_name ? { ...e, name: e.real_name, fictional_name: e.name } : e));
    cache.set(src, out);
  }
  return out;
}

const byId = new WeakMap();
export function employerById(data, id) {
  const list = employerList(data);
  let m = byId.get(list);
  if (!m) byId.set(list, (m = new Map(list.map((e) => [e.id, e]))));
  return m.get(id) ?? null;
}
