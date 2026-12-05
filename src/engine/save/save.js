// 세이브 직렬화(순수 함수). 저장소(IndexedDB 등)와 무관.
// 초기 개발 단계: schemaVersion이 다르면 세이브를 버린다(DESIGN.md 1.8, CLAUDE.md 2).
import { SCHEMA_VERSION } from '../version.js';

export const SAVE_APP_ID = 'life-sim';

export function serialize(state, { savedAt = null } = {}) {
  return JSON.stringify({ app: SAVE_APP_ID, schemaVersion: SCHEMA_VERSION, savedAt, state });
}

/**
 * 반환: { ok: true, state, savedAt } | { ok: false, reason: 'invalid' | 'version', found? }
 */
export function parseSave(text) {
  let obj;
  try {
    obj = typeof text === 'string' ? JSON.parse(text) : text;
  } catch {
    return { ok: false, reason: 'invalid' };
  }
  if (!obj || obj.app !== SAVE_APP_ID || typeof obj.state !== 'object' || obj.state === null) {
    return { ok: false, reason: 'invalid' };
  }
  if (obj.schemaVersion !== SCHEMA_VERSION || obj.state.meta?.schemaVersion !== SCHEMA_VERSION) {
    return { ok: false, reason: 'version', found: obj.schemaVersion };
  }
  return { ok: true, state: obj.state, savedAt: obj.savedAt };
}
