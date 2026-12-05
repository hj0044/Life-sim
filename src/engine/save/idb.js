// IndexedDB 저장소 어댑터 (엔진에서 유일하게 브라우저 API를 쓰는 곳).
// 값은 save.js의 serialize() 결과 문자열.
const DB_NAME = 'life-sim';
const STORE = 'saves';

function openDB(indexedDB = globalThis.indexedDB) {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function tx(mode, fn) {
  return openDB().then(
    (db) =>
      new Promise((resolve, reject) => {
        const t = db.transaction(STORE, mode);
        const store = t.objectStore(STORE);
        const req = fn(store);
        t.oncomplete = () => {
          db.close();
          resolve(req?.result);
        };
        t.onerror = () => {
          db.close();
          reject(t.error);
        };
      }),
  );
}

export const idbStorage = {
  get: (key) => tx('readonly', (s) => s.get(key)),
  set: (key, value) => tx('readwrite', (s) => s.put(value, key)),
  remove: (key) => tx('readwrite', (s) => s.delete(key)),
};
