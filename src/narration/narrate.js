// 템플릿 서술. 엔진의 구조화 로그 항목 → 문장.
// 템플릿 키: `${type}.${id}` → `${type}` 순서로 찾는다. 없으면 원본을 보여준다.
// 치환: {field}, {a.b}(경로), {field:fmt}(형식: date, short, num)
import { weekday } from '../engine/core/dates.js';

const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'];

const isDate = (v) => v && typeof v === 'object' && 'year' in v && 'month' in v && 'day' in v;

export const formats = {
  date: (d) => `${d.year}년 ${d.month}월 ${d.day}일`,
  dateW: (d) => `${d.year}년 ${d.month}월 ${d.day}일 (${WEEKDAYS[weekday(d)]})`,
  short: (d) => `${d.year}.${d.month}.${d.day}`,
  num: (n) => Number(n).toLocaleString('ko-KR'),
};

function getPath(obj, path) {
  return path.split('.').reduce((o, k) => (o == null ? undefined : o[k]), obj);
}

export function fill(template, vars) {
  return template.replace(/\{([\w.]+)(?::(\w+))?\}/g, (m, path, fmt) => {
    const v = getPath(vars, path);
    if (v === undefined || v === null) return '';
    if (fmt && formats[fmt]) return formats[fmt](v);
    if (isDate(v)) return formats.date(v);
    return String(v);
  });
}

export function createNarrator(templates) {
  return function narrate(entry) {
    const key = entry.id ? `${entry.type}.${entry.id}` : null;
    const tpl = (key && templates[key]) ?? templates[entry.type];
    if (!tpl) return `[${entry.type}] ${JSON.stringify(entry)}`;
    return fill(tpl, entry);
  };
}
