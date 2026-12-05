// 이벤트 버스. 이벤트 이름 목록은 src/engine/events.md 참고.
export function createBus() {
  const handlers = new Map();
  return {
    on(name, fn) {
      if (!handlers.has(name)) handlers.set(name, new Set());
      handlers.get(name).add(fn);
      return () => handlers.get(name)?.delete(fn);
    },
    emit(name, payload) {
      const set = handlers.get(name);
      if (!set) return;
      for (const fn of [...set]) fn(payload);
    },
    clear() {
      handlers.clear();
    },
  };
}
