// time: 날짜·나이·턴 단위·캘린더.
//
// state.time = {
//   birth: {year,month,day},  date: {year,month,day},  age: 만 나이,
//   dense: [사유...]  (비어 있지 않으면 촘촘 모드 → 하루 단위)
//   unit: 직전 턴에 쓴 턴 단위 규칙 id
// }
//
// 턴 단위는 data/balance.json의 time.turn_units 규칙(조건식) 중 처음 맞는 것으로 정한다.
// 캘린더(data/calendar.json)의 stop 조건이 참인 일정이 다음 턴 끝보다 먼저 오면 그날에서 멈춘다.
import {
  addDays, addMonths, addYears, ageOn, birthdayIn, cmpDate, daysBetween, minDate, nthWeekday,
} from '../core/dates.js';
import { lunarToSolar } from '../core/lunar.js';
import { compare, unknownConditionKeys } from '../core/conditions.js';

const list = (v) => (Array.isArray(v) ? v : [v]);

// ── 턴 길이 종류(step) ─────────────────────────────
// 새 종류가 필요하면 여기에 추가한다. (date, n, ctx) => 다음 날짜
export const stepKinds = {
  days: (d, n) => addDays(d, n),
  weeks: (d, n) => addDays(d, 7 * n),
  // 다음 달 1일로 정렬
  months: (d, n) => addMonths({ ...d, day: 1 }, n),
  years: (d, n) => addYears(d, n),
  // 다음 계절 시작일(1일)로. n개 계절
  season: (d, n, ctx) => {
    const starts = ctx.data.calendar.seasons.map((s) => s.months[0]);
    let cur = d;
    for (let i = 0; i < n; i++) {
      let next = null;
      for (let k = 1; k <= 12 && !next; k++) {
        const c = addMonths({ ...cur, day: 1 }, k);
        if (starts.includes(c.month)) next = c;
      }
      cur = next;
    }
    return cur;
  },
};

function applyStep(date, step, ctx) {
  const [[kind, n]] = Object.entries(step);
  const fn = stepKinds[kind];
  if (!fn) throw new Error(`unknown turn step '${kind}'`);
  return fn(date, n, ctx);
}

// ── 캘린더 날짜 계산기 ─────────────────────────────
// 일정의 date 필드 키 → (arg, year, state) => 날짜 | null
export const dateResolvers = {
  solar: (arg, year) => ({ year, month: arg.month, day: arg.day }),
  lunar: (arg, year) => lunarToSolar(year, arg.month, arg.day, !!arg.leap),
  nth_weekday: (arg, year) => nthWeekday(year, arg.month, arg.n, arg.weekday),
  birthday: (arg, year, state) => birthdayIn(state.time.birth, year),
};

function resolveDate(entry, year, state) {
  const [[kind, arg]] = Object.entries(entry.date);
  return dateResolvers[kind](arg, year, state);
}

// 연도별 일정 캐시: 캘린더 데이터와 생일이 같으면 y년 기준으로 계산한 일정 날짜(음력 변환 포함)는 변하지 않는다.
// 키 = 캘린더 events 배열(WeakMap) → `${y}|생일`. 상태가 아니라 데이터에서 유도한 값이라 세이브에 넣지 않는다.
const yearCache = new WeakMap();
const YEAR_CACHE_MAX = 400;
function yearOccurrences(year, state, ctx) {
  const events = ctx.data.calendar.events;
  let m = yearCache.get(events);
  if (!m) yearCache.set(events, (m = new Map()));
  const b = state.time.birth;
  const key = `${year}|${b.year}-${b.month}-${b.day}`;
  let list = m.get(key);
  if (!list) {
    list = [];
    for (const entry of events) {
      if (entry.deprecated) continue;
      const date = resolveDate(entry, year, state);
      if (date) list.push({ entry, date });
    }
    m.set(key, list);
    if (m.size > YEAR_CACHE_MAX) m.delete(m.keys().next().value);
  }
  return list;
}

/** (from, to] 구간에 있는 캘린더 일정 [{ entry, date }] (날짜순) */
export function occurrencesBetween(from, to, state, ctx) {
  const out = [];
  for (let y = from.year; y <= to.year; y++) {
    for (const o of yearOccurrences(y, state, ctx)) {
      if (cmpDate(o.date, from) > 0 && cmpDate(o.date, to) <= 0) out.push({ entry: o.entry, date: { ...o.date } }); // 로그에 들어가므로 복사
    }
  }
  return out.sort((a, b) => cmpDate(a.date, b.date));
}

// ── 학제(학년 표시용 기본 경로) ─────────────────────
// 교육 시스템(세션 6)이 생기기 전까지 쓰는 "기본 학제": 출생연도 + entry_year_offset 년 3월 입학.
export function academicYear(school, d) {
  const startsBefore =
    d.month > school.year_start.month || (d.month === school.year_start.month && d.day >= school.year_start.day);
  return startsBefore ? d.year : d.year - 1;
}

function schoolYearIndex(state, ctx) {
  const { school } = ctx.data.calendar;
  return academicYear(school, state.time.date) - (state.time.birth.year + school.entry_year_offset);
}

export function schoolStanding(school, birthYear, date) {
  const idx = academicYear(school, date) - (birthYear + school.entry_year_offset);
  if (idx < 0) return { id: 'preschool', grade: null, stage: null };
  let start = 0;
  for (const st of school.stages) {
    if (idx < start + st.years) return { id: st.id, grade: idx - start + 1, stage: st };
    start += st.years;
  }
  return { id: 'adult', grade: null, stage: null };
}

function schoolStage(state, ctx) {
  return schoolStanding(ctx.data.calendar.school, state.time.birth.year, state.time.date);
}

function seasonOf(date, ctx) {
  return ctx.data.calendar.seasons.find((s) => s.months.includes(date.month));
}

function currentRule(state, ctx) {
  const rule = ctx.data.balance.time.turn_units.find((r) => ctx.check(r.when));
  if (!rule) throw new Error('no turn unit rule matched');
  return rule;
}

// ── 스키마 ────────────────────────────────────────
const dateSchema = {
  type: 'object',
  required: ['year', 'month', 'day'],
  properties: {
    year: { type: 'integer' },
    month: { type: 'integer', min: 1, max: 12 },
    day: { type: 'integer', min: 1, max: 31 },
  },
};
const monthDay = {
  type: 'object',
  required: ['month', 'day'],
  properties: { month: { type: 'integer', min: 1, max: 12 }, day: { type: 'integer', min: 1, max: 31 }, leap: { type: 'boolean' } },
};
const oneKey = (allowed) => (v) => {
  const keys = Object.keys(v);
  if (keys.length !== 1) return '키가 정확히 하나여야 함';
  return allowed.includes(keys[0]) ? null : `'${keys[0]}'는 허용값(${allowed.join(', ')})이 아님`;
};
const condOrBool = {
  type: 'any',
  custom: (v) => {
    if (typeof v === 'boolean') return null;
    if (!v || typeof v !== 'object' || Array.isArray(v)) return 'boolean 또는 조건식이어야 함';
    const bad = unknownConditionKeys(v);
    return bad.length ? `알 수 없는 조건 키 ${bad.join(', ')}` : null;
  },
};

const schemas = {
  'balance.time': {
    type: 'object',
    required: ['start_date', 'turn_units'],
    properties: {
      _skip_note: { type: 'string' },
      start_date: dateSchema,
      turn_units: {
        type: 'array',
        items: {
          type: 'object',
          required: ['id', 'when', 'step'],
          properties: {
            id: { type: 'string', id: 'turn_unit' },
            name: { type: 'string' },
            when: { type: 'condition' },
            skip: { type: 'integer', min: 1 },
            step: {
              type: 'object',
              values: { type: 'integer', min: 1 },
              custom: oneKey(Object.keys(stepKinds)),
            },
          },
        },
      },
    },
  },
  calendar: {
    type: 'object',
    required: ['seasons', 'school', 'events'],
    properties: {
      seasons: {
        type: 'array',
        items: {
          type: 'object',
          required: ['id', 'name', 'months'],
          properties: {
            id: { type: 'string', id: 'season' },
            name: { type: 'string' },
            months: { type: 'array', items: { type: 'integer', min: 1, max: 12 } },
          },
        },
        custom: (v) => {
          const all = v.flatMap((s) => s.months).sort((a, b) => a - b);
          return all.length === 12 && all.every((m, i) => m === i + 1) ? null : '계절의 달이 1~12월을 정확히 한 번씩 덮어야 함';
        },
      },
      school: {
        type: 'object',
        required: ['entry_year_offset', 'year_start', 'stages'],
        properties: {
          entry_year_offset: { type: 'integer', min: 0 },
          year_start: monthDay,
          stages: {
            type: 'array',
            items: {
              type: 'object',
              required: ['id', 'name', 'short', 'years'],
              properties: {
                id: { type: 'string', id: 'school_stage' },
                name: { type: 'string' },
                short: { type: 'string' },
                years: { type: 'integer', min: 1 },
              },
            },
          },
        },
      },
      events: {
        type: 'array',
        items: {
          type: 'object',
          required: ['id', 'name', 'date'],
          properties: {
            id: { type: 'string', id: 'calendar_event' },
            name: { type: 'string' },
            date: {
              type: 'object',
              custom: oneKey(Object.keys(dateResolvers)),
              properties: {
                solar: monthDay,
                lunar: monthDay,
                nth_weekday: {
                  type: 'object',
                  required: ['month', 'n', 'weekday'],
                  properties: {
                    month: { type: 'integer', min: 1, max: 12 },
                    n: { type: 'integer', min: -1, max: 5 },
                    weekday: { type: 'integer', min: 0, max: 6 },
                  },
                },
                birthday: { type: 'boolean' },
              },
            },
            span: { type: 'array', items: { type: 'integer' } },
            when: { type: 'condition' },
            stop: condOrBool,
            log: { type: 'boolean' },
            tags: { type: 'array', items: { type: 'string' } },
            note: { type: 'string' },
            deprecated: { type: 'boolean' },
          },
        },
      },
    },
  },
};

// ── 시스템 정의 ───────────────────────────────────
export default {
  id: 'time',
  order: 900, // 결과 반영 단계의 마지막: 다른 시스템이 이번 기간을 처리한 뒤 날짜가 넘어간다

  schemas,

  initState(state, ctx) {
    if (state.time) {
      state.time.dense ??= [];
      return;
    }
    const start = { ...ctx.data.balance.time.start_date };
    state.time = { birth: { ...start }, date: { ...start }, age: 0, dense: [], unit: null };
    ctx.log({ type: 'born', date: { ...start } });
  },

  onTurn(state, ctx) {
    const t = state.time;
    const from = t.date;
    const rule = currentRule(state, ctx);
    let to = applyStep(from, rule.step, ctx);
    // 별일 없는 기간 건너뛰기: 기록되는 일정(log·stop)이 나오기 전까지 기본 단위를 최대 skip개 이어 붙인다
    let units = 1;
    if (rule.skip > 1 && !t.dense.length && (!ctx.has('events.quiet') || ctx.select('events.quiet'))) {
      const notable = (o) => (o.entry.log || o.entry.stop) && (!o.entry.when || ctx.check(o.entry.when));
      while (units < rule.skip && !occurrencesBetween(from, to, state, ctx).some(notable)) {
        to = applyStep(to, rule.step, ctx);
        units++;
      }
    }

    // stop 일정이 먼저 오면 그날에서 멈춤(일정은 한 번만 구한다)
    const occ = occurrencesBetween(from, to, state, ctx);
    for (const { entry, date } of occ) {
      if (entry.stop === true || (entry.stop && ctx.check(entry.stop))) {
        to = minDate(to, date);
        break;
      }
    }
    const passed = occ.filter((o) => cmpDate(o.date, to) <= 0);
    const prevAge = t.age;
    t.date = to;
    t.age = ageOn(t.birth, to);
    t.unit = rule.id;

    const stage = schoolStage(state, ctx);
    ctx.log({ type: 'period', from, to, unit: rule.id, units, age: t.age, grade: gradeLabel(stage) });

    for (const { entry, date } of passed) {
      if (entry.when && !ctx.check(entry.when)) continue;
      const payload = { id: entry.id, date, age: ageOn(t.birth, date) };
      ctx.emit('calendar_event', payload);
      if (entry.log) ctx.log({ type: 'calendar', ...payload, name: entry.name, grade: gradeLabel(stage) });
    }

    ctx.emit('date_changed', { from, to, unit: rule.id });
    if (t.age !== prevAge) ctx.emit('age_changed', { from: prevAge, to: t.age });
  },

  selectors: {
    date: (state) => state.time.date,
    birth: (state) => state.time.birth,
    age: (state) => state.time.age,
    /** 소수점 나이(년). date 생략 시 현재 날짜 */
    ageExact: (state, ctx, date = state.time.date) => ageExactOf(state.time.birth, date),
    isDense: (state) => state.time.dense.length > 0,
    schoolYear: (state, ctx) => schoolYearIndex(state, ctx),
    schoolStage: (state, ctx) => schoolStage(state, ctx),
    season: (state, ctx) => seasonOf(state.time.date, ctx),
    /** 다음 턴에 쓸 단위 규칙 */
    nextUnit: (state, ctx) => currentRule(state, ctx),
    /** 다음 턴이 끝날 수 있는 가장 늦은 날짜(기본 단위 × 건너뛰기 최대 skip개). 기간을 약속하는 버튼이 넘지 않게(UI_RULES 4) */
    turnEnd(state, ctx, date = state.time.date) {
      const rule = currentRule(state, ctx);
      let to = applyStep(date, rule.step, ctx);
      for (let i = 1; i < (rule.skip > 1 && !state.time.dense.length ? rule.skip : 1); i++) to = applyStep(to, rule.step, ctx);
      return to;
    },
    /** 화면 표시용 묶음 */
    labels(state, ctx) {
      const stage = schoolStage(state, ctx);
      return {
        age: state.time.age,
        date: state.time.date,
        season: seasonOf(state.time.date, ctx)?.name ?? '',
        stage: stage.id,
        grade: gradeLabel(stage),
        unit: currentRule(state, ctx),
        dense: state.time.dense.length > 0,
      };
    },
    /** (from, to] 일정 목록 */
    occurrences: (state, ctx, from, to) => occurrencesBetween(from, to, state, ctx),
  },

  actions: {
    // 촘촘 모드: 사유별로 켜고 끈다. 하나라도 켜져 있으면 하루 단위.
    enterDense(state, { reason }, ctx) {
      if (!state.time.dense.includes(reason)) {
        state.time.dense.push(reason);
        ctx.emit('dense_changed', { active: true, reason });
      }
    },
    exitDense(state, { reason }, ctx) {
      const i = state.time.dense.indexOf(reason);
      if (i >= 0) {
        state.time.dense.splice(i, 1);
        ctx.emit('dense_changed', { active: state.time.dense.length > 0, reason });
      }
    },
  },

  conditions: {
    // { "age": [15, 40] } / { "age": ">=20" }
    age: (state, spec) => compare(state.time.age, spec),
    // { "month": [3, 5] } / { "month": 12 }
    month: (state, spec) => compare(state.time.date.month, spec),
    // { "season": "summer" } / ["summer", "winter"]
    season: (state, arg, ctx) => list(arg).includes(seasonOf(state.time.date, ctx)?.id),
    // { "school_stage": "elementary" } / ["middle", "high"]  (preschool, …, adult)
    school_stage: (state, arg, ctx) => list(arg).includes(schoolStage(state, ctx).id),
    // { "school_year": [-1, 11] }  기본 학제 학년 인덱스(0 = 초1)
    school_year: (state, spec, ctx) => compare(schoolYearIndex(state, ctx), spec),
    // { "dense": true }
    dense: (state, want) => state.time.dense.length > 0 === want,
  },
};

// 소수점 나이: 같은 생일·날짜로 턴 안에서 수백 번 불리므로 마지막 값을 기억한다(값 비교라 날짜 객체를 바꿔도 안전)
let lastAge = { by: NaN, bm: 0, bd: 0, y: NaN, m: 0, d: 0, v: 0 };
function ageExactOf(b, d) {
  const L = lastAge;
  if (L.y === d.year && L.m === d.month && L.d === d.day && L.by === b.year && L.bm === b.month && L.bd === b.day) return L.v;
  const v = daysBetween(b, d) / 365.2425;
  lastAge = { by: b.year, bm: b.month, bd: b.day, y: d.year, m: d.month, d: d.day, v };
  return v;
}

export function gradeLabel(stage) {
  if (stage.id === 'preschool') return '미취학';
  if (stage.id === 'adult') return '성인';
  return `${stage.stage.short}${stage.grade}`;
}
