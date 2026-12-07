// 게임 엔진 진입점. 단일 state + 시스템 파이프라인 + 이벤트 버스.
// DOM/브라우저 API 의존 없음 — Node(Vitest)에서 그대로 돈다.
import { createBus } from './core/bus.js';
import { createRng, initRngState, normalizeSeed } from './core/rng.js';
import { registerCondition, evaluate } from './core/conditions.js';
import { registerEffect, apply } from './core/effects.js';
import { validateData } from './core/data.js';
import { SCHEMA_VERSION } from './version.js';
import defaultSystems from './systems/index.js';

// 엔진 코어가 직접 소유하는 데이터 스키마
const CORE_SCHEMAS = {
  'balance.core': {
    type: 'object',
    required: ['log_max'],
    properties: { log_max: { type: 'integer', min: 10 } },
  },
};

/**
 * createGame({ data, systems?, seed? })
 *  - data: buildDataBundle()로 만든 { key: json } 객체
 *  - systems: 시스템 정의 배열(기본: 레지스트리)
 */
export function createGame({ data, systems = defaultSystems, seed } = {}) {
  const sorted = [...systems].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  const byId = new Map();
  for (const sys of sorted) {
    if (!sys.id) throw new Error('system without id');
    if (byId.has(sys.id)) throw new Error(`duplicate system id '${sys.id}'`);
    byId.set(sys.id, sys);
  }

  // 시스템이 선언한 조건·효과 핸들러 등록
  for (const sys of sorted) {
    for (const [name, fn] of Object.entries(sys.conditions ?? {})) registerCondition(name, fn);
    for (const [name, fn] of Object.entries(sys.effects ?? {})) registerEffect(name, fn);
  }

  // 데이터 스키마 검증
  const schemas = { ...CORE_SCHEMAS };
  // schemas는 객체 또는 (data) => 객체 — 파일 수가 정해지지 않은 데이터(data/events/*.json)용
  for (const sys of sorted) Object.assign(schemas, (typeof sys.schemas === 'function' ? sys.schemas(data) : sys.schemas) ?? {});
  const dataErrors = validateData(data, schemas);

  const bus = createBus();
  let state = null;
  let rng = null;
  let turnOptions = {};
  const selectorCache = new Map(); // 'system.name' → 셀렉터 함수(경로 해석 반복 방지)
  const hasCache = new Map(); // 'system.name' → 있는지(시스템 구성은 게임 인스턴스 동안 고정)

  const ctx = {
    data,
    get rng() {
      return rng;
    },
    get turnOptions() {
      return turnOptions;
    },
    emit(name, payload = {}) {
      bus.emit(name, payload);
    },
    log(entry) {
      const e = { turn: state.turn, ...entry };
      state.log.push(e);
      const max = data.balance?.core?.log_max ?? 500;
      if (state.log.length > max) state.log.splice(0, state.log.length - max);
      bus.emit('log_added', e);
      return e;
    },
    /** ctx.select('time.age', ...args) — 인자 4개까지는 펼치기 없이(턴마다 수만 번 불리는 경로) */
    select(path, a, b, c, d) {
      let fn = selectorCache.get(path);
      if (!fn) {
        const [sysId, name] = splitPath(path);
        fn = byId.get(sysId)?.selectors?.[name];
        if (!fn) throw new Error(`unknown selector '${path}'`);
        selectorCache.set(path, fn);
      }
      if (arguments.length > 5) return fn(state, ctx, ...Array.prototype.slice.call(arguments, 1));
      return fn(state, ctx, a, b, c, d);
    },
    /** 셀렉터/액션 존재 여부: ctx.has('relations.focusTargets') — 아직 없는 시스템과 느슨하게 연결할 때 */
    has(path) {
      let v = hasCache.get(path);
      if (v === undefined) {
        const [sysId, name] = splitPath(path);
        const sys = byId.get(sysId);
        v = !!(sys?.selectors?.[name] || sys?.actions?.[name]);
        hasCache.set(path, v);
      }
      return v;
    },
    /** ctx.dispatch('time.enterDense', payload) */
    dispatch(path, payload) {
      const [sysId, name] = splitPath(path);
      const fn = byId.get(sysId)?.actions?.[name];
      if (!fn) throw new Error(`unknown action '${path}'`);
      return fn(state, payload, ctx);
    },
    check(cond) {
      return evaluate(cond, state, ctx);
    },
    applyEffect(effect) {
      apply(effect, state, ctx);
    },
  };

  // 시스템의 on 핸들러를 버스에 연결
  for (const sys of sorted) {
    for (const [name, fn] of Object.entries(sys.on ?? {})) {
      bus.on(name, (payload) => fn(state, payload, ctx));
    }
  }

  function attach(newState, beforeInit) {
    state = newState;
    rng = createRng(state.rng);
    beforeInit?.();
    // 각 시스템은 자기 영역이 없으면 기본값으로 채운다(로드 시에도 호출)
    for (const sys of sorted) sys.initState?.(state, ctx);
  }

  const game = {
    get state() {
      return state;
    },
    ctx,
    dataErrors,
    systems: sorted,
    on: bus.on,

    /**
     * preset: 새 state에 미리 넣을 시스템 영역 일부(커스텀 생성 — 예: { profile: { sex, name }, family: { setup } }).
     * 각 시스템 initState가 있는 값은 그대로 쓰고 나머지만 채운다.
     */
    newGame({ seed: s, preset } = {}) {
      const finalSeed = normalizeSeed(s ?? seed ?? 1);
      attach({
        ...(preset ? structuredClone(preset) : {}),
        meta: { schemaVersion: SCHEMA_VERSION, seed: finalSeed },
        rng: initRngState(finalSeed),
        turn: 0,
        log: [],
      }, () => ctx.log({ type: 'game_new', seed: finalSeed }));
      bus.emit('game_started', { seed: finalSeed });
      bus.emit('state_changed', {});
      return state;
    },

    /** 저장된 state를 붙인다. 버전 확인은 save 모듈에서 한다. */
    load(saved) {
      attach(saved);
      bus.emit('game_loaded', {});
      bus.emit('state_changed', {});
      return state;
    },

    /**
     * 턴을 막는 사유(없으면 null). 시스템의 turnGate(state, ctx) → 사유 문자열 | null.
     * 예: 선택을 기다리는 이벤트(events). 자동 결정 턴({ auto: true })은 막지 않는다.
     */
    blocked() {
      if (!state) return null;
      for (const sys of sorted) {
        const r = sys.turnGate?.(state, ctx);
        if (r) return { system: sys.id, reason: r };
      }
      return null;
    },

    /** 턴 진행: 시스템을 order 순으로 onTurn 호출. 막는 사유가 있으면(자동 결정 턴 제외) 진행하지 않고 오류 */
    nextTurn(options = {}) {
      if (!state) throw new Error('no game: call newGame() first');
      if (!options.auto) {
        const b = game.blocked();
        if (b) {
          const err = new Error(`turn blocked: ${b.reason}`);
          err.code = 'TURN_BLOCKED';
          err.blocked = b;
          throw err;
        }
      }
      turnOptions = options;
      state.turn += 1;
      bus.emit('turn_started', { turn: state.turn });
      for (const sys of sorted) sys.onTurn?.(state, ctx);
      bus.emit('turn_ended', { turn: state.turn });
      bus.emit('state_changed', {});
      turnOptions = {};
      return state;
    },

    /** predicate(state)가 참이 될 때까지 자동 결정으로 턴 진행. 반환: 진행한 턴 수 */
    runUntil(predicate, { maxTurns = 100000, auto = true } = {}) {
      let n = 0;
      while (!predicate(state, game)) {
        if (n >= maxTurns) throw new Error(`runUntil: ${maxTurns}턴 안에 끝나지 않음`);
        game.nextTurn({ auto });
        n++;
      }
      return n;
    },

    select: (path, ...args) => ctx.select(path, ...args),
    dispatch(path, payload) {
      const r = ctx.dispatch(path, payload);
      bus.emit('state_changed', {});
      return r;
    },
    check: (cond) => ctx.check(cond),
  };

  return game;
}

function splitPath(path) {
  const i = path.indexOf('.');
  if (i < 0) throw new Error(`path must be 'system.name': ${path}`);
  return [path.slice(0, i), path.slice(i + 1)];
}
