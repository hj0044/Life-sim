// pacing: 진행 속도(플레이테스트 보완, DESIGN 4.1). 상태 영역 없음 — 데이터 검증·조회와 빨리 넘기기 함수.
//
// 빨리 넘기기 fastForward(game, { mode, stopWhen }):
//   현재 초점을 유지한 채(직접 골랐으면 매 턴 지난번처럼, 아니면 자동) 플레이어 턴(auto 아님)을 반복하다가 멈춘다.
//   mode 'moment' = 다음 중요 순간까지(안전장치 balance.pacing.moment), 'span' = 한 학기/3개월(balance.pacing.span 규칙),
//   'birthday' = 다음 생일까지(balance.pacing.birthday — skip_stops의 멈춤(누적 변화 등)은 건너뛰어 성인기 입력 수를 줄인다).
//   멈춤: 선택 이벤트 대기(엔진이 턴을 막음) · stopWhen(UI가 넘기는 챕터 전환 등) · balance.pacing.stop(로그·위험 상태 진입·누적 변화)
//         · 초점 배치 무효(칸 수가 줄거나 선택권·해금 목록이 바뀌거나 지난 배분을 그대로 못 놓음) · 기간 끝.
//   칸 수가 늘면(부상 회복 등) 멈추지 않고 notices에 남긴다(DESIGN 14.18-2, UI_RULES 4).
//   반환 { turns, reason, detail, from, to, entries(그동안의 로그 — log_max와 무관하게 전부), notices: [{ type: 'slots_up', from, to, date }] }
import { daysBetween, addDays } from '../core/dates.js';

const P = (ctx) => ctx.data.balance.pacing;
const list = (v) => (v == null ? null : [].concat(v));
// 규칙 { type, id?, ...그 밖의 필드 } — 그 밖의 필드는 로그 값과 같아야 한다(예: { "type": "edu_term", "big": true })
const logMatches = (rule, e) => e.type === rule.type && (!rule.id || list(rule.id).includes(e.id))
  && Object.entries(rule).every(([k, v]) => k === 'type' || k === 'id' || e[k] === v);

/** 초점 배치가 그대로 유효한지 비교하는 서명: 선택권·부모 칸 몫·해금된 활동(칸 수는 따로 — 줄면 멈춤, 늘면 알림) */
function focusSignature(game) {
  const c = game.select('focus.control');
  const unlocked = game.ctx.data['defs/focus'].activities.filter((a) => !a.deprecated && game.check(a.unlock)).map((a) => a.id).join(',');
  return `${c.mode}|${c.parentSlots > 0}|${unlocked}`;
}
/** 플레이어가 놓을 수 있는 칸 수 */
const playerSlots = (game) => game.select('focus.control').playerSlots;
const slotKey = (s) => (s ? (s.kind === 'person' ? `p:${s.target}` : s.id) : '-');
const intVals = (game) => {
  const d = game.ctx.data;
  return {
    status: Object.fromEntries(d['defs/status'].status.map((s) => [s.id, Math.round(game.select('status.value', s.id))])),
    stats: Object.fromEntries(d['defs/stats'].stats.map((s) => [s.id, Math.floor(game.select('stats.value', s.id))])),
  };
};

/** 지금의 '한 학기/3개월' 규칙. 한 턴이 그 기간보다 길면 한 턴 길이·단위 이름으로 바꾼다 */
function effectiveSpan(state, ctx) {
  const r = P(ctx).span.find((x) => ctx.check(x.when)) ?? null;
  if (!r || r.until_calendar || !ctx.has('time.turnEnd')) return r;
  const turnDays = daysBetween(state.time.date, ctx.select('time.turnEnd'));
  if (turnDays <= (r.max_days ?? r.days)) return r;
  return { ...r, label: ctx.select('time.nextUnit').name, days: turnDays, max_days: turnDays, adjusted: true };
}

/** target이 든 턴의 끝(≥ target) — 그 턴을 마쳐야 멈추는 모드(일정·생일·상한)의 예상 종료 */
function turnBoundary(state, ctx, target) {
  let d = state.time.date;
  for (let i = 0; i < 2000 && daysBetween(d, target) > 0; i++) d = ctx.select('time.turnEnd', d);
  return d;
}

/** today 뒤 maxDays 안에 처음 오는 ids 일정 날짜 | null */
function calendarWithin(state, ctx, ids, maxDays) {
  if (!ctx.has('time.occurrences')) return null;
  const from = state.time.date;
  const occ = ctx.select('time.occurrences', from, addDays(from, maxDays));
  const hit = occ.find((o) => ids.includes(o.entry.id) && (!o.entry.when || ctx.check(o.entry.when)) && daysBetween(from, o.date) > 0);
  return hit ? hit.date : null;
}

export function fastForward(game, { mode = 'moment', stopWhen = null, maxTurns } = {}) {
  const ctx = game.ctx;
  const cfg = P(ctx);
  const stop = cfg.stop;
  const from = { ...game.state.time.date };
  const result = (reason, detail = null) => ({ turns, reason, detail, from, to: { ...game.state.time.date }, entries, notices });
  let turns = 0;
  const entries = [];
  const notices = [];
  if (game.blocked()) return result('pending');

  const span = mode === 'span' ? game.select('pacing.spanRule') : mode === 'birthday' ? cfg.birthday : null;
  if (mode === 'birthday' && !span) throw new Error('balance.pacing.birthday 없음');
  const skip = new Set(span?.skip_stops ?? []);
  const endReason = mode === 'birthday' ? 'birthday' : 'span';
  const maxDays = span ? span.max_days ?? span.days : cfg.moment.max_days;
  const limit = maxTurns ?? cfg.moment.max_turns;
  // 현재 초점 유지: 이번 턴 배분을 직접 골랐으면 그대로, 안 건드렸는데 지난 턴이 직접 고른 배분이면 지난번처럼.
  // 이후 매 턴 지난번처럼(onTurn이 고른 배분을 last로 남긴다). 자동으로 보내던 중이면 계속 자동.
  const plan = game.select('focus.plan');
  if (!plan.chosen && game.select('focus.lastChosen') && game.select('focus.last') && game.select('focus.control').playerSlots > 0) game.dispatch('focus.keepLast');
  const keep = game.select('focus.plan').chosen;
  const startVals = intVals(game);
  const entered = (stop.enter ?? []).map((c) => game.check(c));
  const off = game.on('log_added', (e) => entries.push(e));
  try {
    while (turns < limit) {
      // 기간 약속(UI_RULES 4): '한 학기/3개월'은 다음 턴이 정한 기간을 넘길 수 있으면 여기서 끝낸다(첫 턴은 항상 진행)
      if (mode === 'span' && turns > 0 && daysBetween(from, game.select('time.turnEnd')) > maxDays) return result(endReason);
      const sig = focusSignature(game);
      const slots0 = playerSlots(game);
      const lastLen = entries.length;
      game.nextTurn();
      turns++;
      const fresh = entries.slice(lastLen);
      // 칸이 늘었으면(부상 회복 등) 다른 이유로 멈추더라도 알림을 남긴다
      const slots1 = playerSlots(game);
      if (slots1 > slots0) notices.push({ type: 'slots_up', from: slots0, to: slots1, date: { ...game.state.time.date } });
      // ① 선택 이벤트(다음 턴이 막힘)
      if (game.blocked()) return result('pending');
      // ② UI 쪽 멈춤(챕터 전환 등)
      const custom = stopWhen?.(game, fresh);
      if (custom) return result(custom === true ? 'custom' : custom);
      // ③ 기간을 끝내는 일정(학기·방학·생일)
      if (span?.until_calendar && fresh.some((e) => e.type === 'calendar' && span.until_calendar.includes(e.id))) return result(endReason);
      // ④ 중요한 로그(이정표·생일·연애 단계 …)
      if (!skip.has('logs')) {
        // skip_logs: 이 모드에서는 멈추지 않는 로그(다음 생일까지 — 성적표)
        const hit = fresh.find((e) => stop.logs.some((r) => logMatches(r, e)) && !(span?.skip_logs ?? []).some((r) => logMatches(r, e)));
        if (hit) return result(`log:${hit.type}`, hit);
      }
      // ⑤ 위험 상태 진입·큰 누적 변화
      if (!skip.has('enter')) {
        const enterIdx = (stop.enter ?? []).findIndex((c, i) => !entered[i] && game.check(c));
        if (enterIdx >= 0) return result('enter', stop.enter[enterIdx]);
      }
      const now = intVals(game);
      const st = !skip.has('status') && Object.keys(now.status).find((k) => Math.abs(now.status[k] - startVals.status[k]) >= stop.status_change);
      if (st) return result('status', st);
      const sk = !skip.has('stat') && Object.keys(now.stats).find((k) => Math.abs(now.stats[k] - startVals.stats[k]) >= stop.stat_change);
      if (sk) return result('stat', sk);
      // ⑥ 기간 상한
      if (daysBetween(from, game.state.time.date) >= maxDays) return result(span ? endReason : 'max');
      // ⑦ 초점 배치 무효: 칸이 줄었거나 선택권·해금이 바뀌었거나, 지난 배분을 그대로 못 놓음. 칸이 늘면 알림만
      if (focusSignature(game) !== sig || playerSlots(game) < slots0) return result('focus');
      if (keep) {
        // 지난 배분 길이만큼 비교 — 늘어난 칸은 빈 칸(남은 칸 설정을 따른다)
        const last = game.select('focus.last') ?? [];
        game.dispatch('focus.keepLast');
        const want = last.map(slotKey).join(',');
        const got = game.select('focus.plan').slots.slice(0, last.length).map((s, i) => (game.select('focus.isLocked', i) ? '-' : slotKey(s))).join(',');
        if (got !== want) return result('focus');
      }
    }
    return result('max');
  } finally {
    off();
  }
}

/** 작은 턴인가: 화면 정수 변화 목록(present.intDiff 형식)이 모두 balance.pacing.minor_turn 기준 미만 */
export function isMinorChange(data, diffs) {
  const m = data.balance.pacing.minor_turn;
  return diffs.every((d) => Math.abs(d.delta) < (d.kind === 'stat' ? m.stat : d.kind === 'height' ? m.height : m.status));
}

const condList = { type: 'array', items: { type: 'condition' } };

export default {
  id: 'pacing',
  order: 980,
  schemas: {
    'balance.pacing': {
      type: 'object',
      required: ['minor_turn', 'stop', 'moment', 'span', 'birthday'],
      properties: {
        _note: { type: 'string' },
        minor_turn: { type: 'object', required: ['stat', 'status', 'height'], properties: { _note: { type: 'string' }, stat: { type: 'number', min: 0 }, status: { type: 'number', min: 0 }, height: { type: 'number', min: 0 } } },
        stop: {
          type: 'object',
          required: ['logs', 'status_change', 'stat_change'],
          properties: {
            _note: { type: 'string' },
            logs: { type: 'array', items: { type: 'object', required: ['type'], properties: { type: { type: 'string' }, id: { type: 'any' } } } },
            enter: condList,
            status_change: { type: 'number', min: 1 },
            stat_change: { type: 'number', min: 1 },
          },
        },
        birthday: {
          type: 'object',
          required: ['label', 'when', 'until_calendar', 'max_days'],
          properties: {
            _note: { type: 'string' },
            label: { type: 'string' },
            when: { type: 'condition' },
            until_calendar: { type: 'array', items: { type: 'string' } },
            max_days: { type: 'integer', min: 1 },
            skip_stops: { type: 'array', items: { type: 'string', enum: ['logs', 'enter', 'status', 'stat'] } },
          },
        },
        moment: { type: 'object', required: ['max_days', 'max_turns'], properties: { _note: { type: 'string' }, max_days: { type: 'integer', min: 1 }, max_turns: { type: 'integer', min: 1 } } },
        span: {
          type: 'array',
          items: {
            type: 'object',
            required: ['when', 'label'],
            properties: {
              when: { type: 'condition' },
              label: { type: 'string' },
              days: { type: 'integer', min: 1 },
              max_days: { type: 'integer', min: 1 },
              until_calendar: { type: 'array', items: { type: 'string' } },
            },
            custom: (r) => (r.days || r.max_days ? null : 'span 규칙엔 days 또는 max_days'),
          },
        },
      },
    },
  },
  selectors: {
    /** 지금의 '한 학기/3개월' 규칙 { label, days?, until_calendar?, max_days? } */
    // 그 시기 한 턴이 규칙 기간보다 길면(유아기 1년 턴에 '3개월') 실제 진행 단위로 바꿔 보여 준다: { ...규칙, label: 단위 이름, days: 한 턴, adjusted: true }
    spanRule: (state, ctx) => effectiveSpan(state, ctx),
    /**
     * 옵션의 예상 종료 { date, upTo } — upTo: 그 날짜'까지'(그 전에 멈출 수 있음). mode: 'moment' | 'span' | 'birthday'
     * span = 정한 기간(일정 기준이면 다음 그 일정), birthday = 다음 생일, moment = 안전장치 상한(늦어도)
     */
    expectedEnd(state, ctx, mode) {
      const today = state.time.date;
      if (mode === 'span') {
        const r = effectiveSpan(state, ctx);
        if (!r) return null;
        if (r.until_calendar) {
          const hit = calendarWithin(state, ctx, r.until_calendar, r.max_days);
          return { date: turnBoundary(state, ctx, hit ?? addDays(today, r.max_days)), upTo: true };
        }
        // 기간 약속: 정한 기간을 넘기는 턴은 하지 않는다(fastForward의 사전 확인). 한 턴이 더 길면 effectiveSpan이 한 턴 길이로 바꿔 둔다
        return { date: addDays(today, r.max_days ?? r.days), upTo: true };
      }
      if (mode === 'birthday') {
        const b = P(ctx).birthday;
        return { date: turnBoundary(state, ctx, calendarWithin(state, ctx, b.until_calendar, b.max_days) ?? addDays(today, b.max_days)), upTo: true };
      }
      return { date: turnBoundary(state, ctx, addDays(today, P(ctx).moment.max_days)), upTo: true };
    },
    /** '다음 생일까지'를 지금 쓸 수 있으면 그 규칙 { label, … }, 아니면 null */
    birthdayRule: (state, ctx) => (ctx.check(P(ctx).birthday.when) ? P(ctx).birthday : null),
  },
};
