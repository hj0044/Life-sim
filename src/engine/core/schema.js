// 아주 작은 스키마 검증기. 데이터 파일 로드 시 필수 필드·타입·ID 참조를 검사한다.
//
// 스키마 노드:
//   type: 'object' | 'array' | 'string' | 'number' | 'integer' | 'boolean' | 'condition' | 'effect' | 'any'
//   required: [키...]            (object) 필수 필드
//   properties: { 키: 스키마 }    (object) 알려진 필드
//   values: 스키마                (object) 맵 형태일 때 모든 값의 스키마
//   keyId: 'kind'                (object) 맵의 키를 kind 종류의 ID로 등록
//   keyRef: 'kind'               (object) 맵의 키가 kind 종류의 등록된 ID여야 함
//   items: 스키마                 (array)
//   enum: [...], min, max, nullable
//   id: 'kind'                   이 값(문자열)을 kind 종류의 ID로 등록(중복 검사)
//   ref: 'kind'                  이 값이 kind 종류의 등록된 ID여야 함
//   custom: (value) => 오류문자열 | null
import { unknownConditionKeys } from './conditions.js';
import { unknownEffectKeys } from './effects.js';

const typeOf = (v) => (Array.isArray(v) ? 'array' : v === null ? 'null' : typeof v);

/**
 * entries: [{ path: 'calendar', value, schema }]
 * 반환: 오류 문자열 배열(비어 있으면 통과)
 */
export function validateAll(entries) {
  const errors = [];
  const ids = new Map(); // kind -> Set
  const refs = []; // { kind, value, where }

  function registerId(kind, value, where) {
    if (!ids.has(kind)) ids.set(kind, new Set());
    const set = ids.get(kind);
    if (set.has(value)) errors.push(`${where}: ${kind} ID '${value}' 중복`);
    set.add(value);
  }

  function walk(value, schema, where) {
    if (!schema) return;
    if (value === undefined) return;
    if (value === null) {
      if (!schema.nullable && schema.type !== 'any') errors.push(`${where}: null 불가`);
      return;
    }
    const t = typeOf(value);
    switch (schema.type) {
      case 'any':
        break;
      case 'object':
        if (t !== 'object') return errors.push(`${where}: object여야 함 (현재 ${t})`);
        for (const k of schema.required ?? []) {
          if (value[k] === undefined) errors.push(`${where}: 필수 필드 '${k}' 없음`);
        }
        for (const [k, v] of Object.entries(value)) {
          if (schema.keyId) registerId(schema.keyId, k, `${where}.${k}`);
          if (schema.keyRef) refs.push({ kind: schema.keyRef, value: k, where: `${where}.${k}` });
          const sub = schema.properties?.[k] ?? schema.values;
          walk(v, sub, `${where}.${k}`);
        }
        break;
      case 'array':
        if (t !== 'array') return errors.push(`${where}: array여야 함 (현재 ${t})`);
        value.forEach((v, i) => walk(v, schema.items, `${where}[${i}]`));
        break;
      case 'string':
        if (t !== 'string') return errors.push(`${where}: string이어야 함 (현재 ${t})`);
        break;
      case 'number':
      case 'integer':
        if (t !== 'number' || Number.isNaN(value)) return errors.push(`${where}: number여야 함 (현재 ${t})`);
        if (schema.type === 'integer' && !Number.isInteger(value)) errors.push(`${where}: 정수여야 함`);
        if (schema.min != null && value < schema.min) errors.push(`${where}: ${schema.min} 이상이어야 함`);
        if (schema.max != null && value > schema.max) errors.push(`${where}: ${schema.max} 이하여야 함`);
        break;
      case 'boolean':
        if (t !== 'boolean') return errors.push(`${where}: boolean이어야 함 (현재 ${t})`);
        break;
      case 'condition': {
        if (t !== 'object') return errors.push(`${where}: 조건식은 object여야 함`);
        const bad = unknownConditionKeys(value);
        if (bad.length) errors.push(`${where}: 알 수 없는 조건 키 ${bad.join(', ')}`);
        break;
      }
      case 'effect': {
        if (t !== 'object') return errors.push(`${where}: 효과식은 object여야 함`);
        const bad = unknownEffectKeys(value);
        if (bad.length) errors.push(`${where}: 알 수 없는 효과 키 ${bad.join(', ')}`);
        break;
      }
      default:
        errors.push(`${where}: 스키마 type '${schema.type}' 알 수 없음`);
        return;
    }
    if (schema.enum && !schema.enum.includes(value)) {
      errors.push(`${where}: ${JSON.stringify(value)}는 허용값(${schema.enum.join(', ')})이 아님`);
    }
    if (schema.id) registerId(schema.id, value, where);
    if (schema.ref) refs.push({ kind: schema.ref, value, where });
    if (schema.custom) {
      const msg = schema.custom(value);
      if (msg) errors.push(`${where}: ${msg}`);
    }
  }

  for (const { path, value, schema } of entries) {
    if (value === undefined) {
      if (!schema.optional) errors.push(`${path}: 데이터 없음`);
      continue;
    }
    walk(value, schema, path);
  }
  for (const { kind, value, where } of refs) {
    if (!ids.get(kind)?.has(value)) errors.push(`${where}: 존재하지 않는 ${kind} ID '${value}'`);
  }
  return errors;
}
