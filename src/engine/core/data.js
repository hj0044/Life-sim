// 데이터 로더. 파일 번들(경로 → JSON)을 키 객체로 만들고 스키마 검증한다.
// 파일을 실제로 모으는 일(import.meta.glob 등)은 엔진 밖(src/data/bundle.js)에서 한다.
import { validateAll } from './schema.js';

/** './calendar.json' → 'calendar', '../../data/defs/stats.json' → 'defs/stats' */
export function dataKeyFromPath(p) {
  const norm = p.replace(/\\/g, '/');
  const idx = norm.lastIndexOf('/data/');
  const rel = idx >= 0 ? norm.slice(idx + '/data/'.length) : norm.replace(/^\.\//, '');
  return rel.replace(/\.json$/, '');
}

/** 연구 자료(출처·근거 포함 원본) — 런타임 번들에 넣지 않는다. 엔진이 쓰는 값은 scripts/derive-pay.mjs가 defs/*로 도출한다(세션 7④). */
export const RESEARCH_ONLY = ['real/income', 'real/employers'];

/** modules: { [path]: json | { default: json } } → { [key]: json } (RESEARCH_ONLY 제외) */
export function buildDataBundle(modules) {
  const out = {};
  for (const [p, mod] of Object.entries(modules)) {
    const key = dataKeyFromPath(p);
    if (RESEARCH_ONLY.includes(key)) continue;
    out[key] = mod && typeof mod === 'object' && 'default' in mod ? mod.default : mod;
  }
  return out;
}

/** 'balance.time' → data.balance.time */
export function getByPath(data, path) {
  return path.split('.').reduce((o, k) => (o == null ? undefined : o[k]), data);
}

/**
 * schemas: { 'calendar': schema, 'balance.time': schema, ... }
 * 반환: 오류 문자열 배열
 */
export function validateData(data, schemas) {
  const entries = Object.entries(schemas).map(([path, schema]) => ({
    path,
    schema,
    value: getByPath(data, path),
  }));
  return validateAll(entries);
}
