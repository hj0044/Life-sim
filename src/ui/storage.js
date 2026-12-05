// UI 쪽 저장 관리: IndexedDB 자동 저장 슬롯 + JSON 파일 내보내기/불러오기 + 디버그 설정.
import { idbStorage } from '../engine/save/idb.js';
import { serialize, parseSave } from '../engine/save/save.js';

const SLOT = 'auto';
const PREFS_KEY = 'life-sim:prefs';

export async function loadSlot() {
  try {
    const text = await idbStorage.get(SLOT);
    if (text == null) return { ok: false, reason: 'empty' };
    return parseSave(text);
  } catch (err) {
    console.error('세이브 읽기 실패', err);
    return { ok: false, reason: 'error' };
  }
}

export async function saveSlot(state) {
  await idbStorage.set(SLOT, serialize(state, { savedAt: Date.now() }));
}

export async function clearSlot() {
  await idbStorage.remove(SLOT);
}

export function exportFile(state) {
  const text = serialize(state, { savedAt: Date.now() });
  const blob = new Blob([text], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const d = state.time?.date;
  a.href = url;
  a.download = `life-sim-${d ? `${d.year}${String(d.month).padStart(2, '0')}${String(d.day).padStart(2, '0')}` : 'save'}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** 파일 선택 → parseSave 결과 */
export function importFile() {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'application/json,.json';
    input.onchange = async () => {
      const file = input.files?.[0];
      if (!file) return resolve({ ok: false, reason: 'cancel' });
      resolve(parseSave(await file.text()));
    };
    input.click();
  });
}

export function loadPrefs() {
  try {
    return JSON.parse(localStorage.getItem(PREFS_KEY)) ?? {};
  } catch {
    return {};
  }
}

export function savePrefs(prefs) {
  localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
}
