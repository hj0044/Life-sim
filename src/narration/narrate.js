// 템플릿 서술. 엔진의 구조화 로그 항목 → 문장.
// 템플릿 키: `${type}.${id}` → `${type}` 순서로 찾는다. 없으면 원본을 보여준다.
// 치환: {field}, {a.b}(경로), {field:fmt}(형식: date, dateW, short, num, manwon, name, names, gains)
//   names: id 배열 → "공부×2·놀기"   gains: { id: 수치 } → "논리 +0.8 · 체력 +0.3"
// 표시 이름은 createNarrator(templates, { names })의 names 사전(id → 이름)에서 찾는다.
import { weekday } from '../engine/core/dates.js';
import { roughWon } from '../engine/gen/custom.js';

const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'];

const isDate = (v) => v && typeof v === 'object' && 'year' in v && 'month' in v && 'day' in v;

export const formats = {
  date: (d) => `${d.year}년 ${d.month}월 ${d.day}일`,
  dateW: (d) => `${d.year}년 ${d.month}월 ${d.day}일 (${WEEKDAYS[weekday(d)]})`,
  short: (d) => `${d.year}.${d.month}.${d.day}`,
  num: (n) => Number(n).toLocaleString('ko-KR'),
  manwon: (n) => roughWon(Number(n)), // 만 원 → '약 4억 5천만 원' 꼴(경제 로그)
  wage: (n) => `${(Math.round(Number(n) * 1000) * 10).toLocaleString('ko-KR')}원`, // 시급(만 원) → '11,300원'
};

function getPath(obj, path) {
  return path.split('.').reduce((o, k) => (o == null ? undefined : o[k]), obj);
}

/** 수치 표시: 작은 값은 소수 둘째 자리까지 */
export function signed(n) {
  const a = Math.abs(n);
  const s = a >= 10 ? a.toFixed(0) : a >= 1 ? a.toFixed(1) : a.toFixed(2);
  return `${n < 0 ? '−' : '+'}${s}`;
}

function nameFormats(names) {
  const nm = (id) => names[id] ?? id;
  return {
    name: (id) => nm(id),
    names(ids) {
      const counts = new Map();
      for (const id of ids) counts.set(id, (counts.get(id) ?? 0) + 1);
      return [...counts].map(([id, n]) => (n > 1 ? `${nm(id)}×${n}` : nm(id))).join('·');
    },
    gains(map) {
      const items = Object.entries(map ?? {}).filter(([, v]) => Math.abs(v) >= 0.005);
      return items.length ? items.map(([id, v]) => `${nm(id)} ${signed(v)}`).join(' · ') : '변화 없음';
    },
  };
}

export function fill(template, vars, extraFormats = {}) {
  return template.replace(/\{([\w.]+)(?::(\w+))?\}/g, (m, path, fmt) => {
    const v = getPath(vars, path);
    if (v === undefined || v === null) return '';
    if (fmt && extraFormats[fmt]) return extraFormats[fmt](v);
    if (fmt && formats[fmt]) return formats[fmt](v);
    if (isDate(v)) return formats.date(v);
    return String(v);
  });
}

export function createNarrator(templates, { names = {} } = {}) {
  const extra = nameFormats(names);
  return function narrate(entry) {
    const key = entry.id ? `${entry.type}.${entry.id}` : null;
    const tpl = (key && templates[key]) ?? templates[entry.type];
    if (!tpl) return `[${entry.type}] ${JSON.stringify(entry)}`;
    return fill(tpl, entry, extra);
  };
}

/** 데이터 정의에서 id → 표시 이름 사전 */
export function namesFromData(data) {
  const names = {};
  for (const d of data['defs/stats']?.stats ?? []) names[d.id] = d.name;
  for (const d of data['defs/status']?.status ?? []) names[d.id] = d.name;
  for (const d of data['defs/focus']?.activities ?? []) names[d.id] = d.name;
  for (const d of data['defs/personality']?.big5 ?? []) names[d.id] = d.name;
  // 교육(세션 6): 고교 유형·대학 등급·전공·학교 이름
  const E = data['defs/education'];
  for (const list of [E?.high_schools, E?.tiers, E?.majors]) for (const d of list ?? []) names[d.id] ??= d.name;
  for (const d of data['defs/institutions']?.institutions ?? []) if (d.type === 'high' || d.type === 'university') names[d.id] = data['real/institutions']?.names?.[d.id] ?? d.name;
  return names;
}
