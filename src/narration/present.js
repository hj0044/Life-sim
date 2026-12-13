// 화면 연출용 표현 계층(DOM 없음, 순수 함수). 엔진의 구조화 로그·셀렉터 결과를
// "게임 화면에 보일 것"으로 바꾼다. 엔진 상태는 읽기만 한다.
//
// - 정수 표시: 능력치·키는 내림(floor), 상태값은 반올림. ▲▼는 표시 정수가 바뀔 때만.
// - 결과 카드: 눈에 띄는 변화 최대 N개(data/scenes.json result.max).
// - 장(chapter)·테마·기분·아바타·문구는 data/scenes.json의 조건식 규칙으로 고른다(위에서부터 처음 맞는 것).
// - 문구 선택은 턴 번호 해시로 한다(엔진 RNG를 쓰지 않아 게임 결과에 영향 없음).
import { generateName } from '../engine/gen/names.js';
import { createRng, initRngState } from '../engine/core/rng.js';
import { roughWon, decileLabel } from '../engine/gen/custom.js';
import { daysBetween, birthdayIn, ageOn } from '../engine/core/dates.js';
import { validateData } from '../engine/core/data.js';
import { isMinorChange } from '../engine/systems/pacing.js';

// ── 데이터 스키마(UI 데이터도 로드 시 검증) ──
const cond = { type: 'condition' };
const rules = (extra = {}, required = []) => ({
  type: 'array',
  items: { type: 'object', required: ['when', ...required], properties: { when: cond, ...extra } },
});
export const UI_SCHEMAS = {
  scenes: {
    type: 'object',
    required: ['lifespan', 'themes', 'avatars', 'chapters', 'moods', 'countdowns', 'period_lines', 'moments', 'result', 'lines', 'names'],
    properties: {
      lifespan: { type: 'integer', min: 1 },
      themes: rules({ id: { type: 'string' }, name: { type: 'string' } }, ['id', 'name']),
      avatars: rules({ stage: { type: 'string' } }, ['stage']),
      chapters: rules({ id: { type: 'string', id: 'chapter' }, no: { type: 'integer' }, title: { type: 'string' }, text: { type: 'string' } }, ['id', 'no', 'title']),
      moods: rules({ id: { type: 'string' }, emoji: { type: 'string' }, label: { type: 'string' } }, ['id', 'emoji', 'label']),
      countdowns: {
        type: 'array',
        items: {
          type: 'object',
          required: ['label', 'at'],
          properties: {
            label: { type: 'string' },
            at: { type: 'object', custom: (v) => (('school_year' in v) !== ('age' in v) ? null : 'at은 school_year 또는 age 하나') },
          },
        },
      },
      period_lines: rules({ lines: { type: 'array', items: { type: 'string' } } }, ['lines']),
      moments: { type: 'object', values: { type: 'object', required: ['title'], properties: { title: { type: 'string' }, text: { type: 'string' } } } },
      education: {
        type: 'object', required: ['trend', 'scenes', 'no_offer', 'offer'],
        properties: {
          trend: { type: 'object', required: ['first', 'up', 'down', 'same'], values: { type: 'string' } },
          scenes: { type: 'object', values: { type: 'object', required: ['kind', 'title'], properties: { kind: { type: 'string', enum: ['moment', 'chapter'] }, emoji: { type: 'string' }, kicker: { type: 'string' }, title: { type: 'string' }, text: { type: 'string' } } } },
        },
      },
      result: {
        type: 'object',
        required: ['max', 'stat_weight', 'toast_stat', 'toast_status'],
        properties: { max: { type: 'integer', min: 1 }, stat_weight: { type: 'number' }, toast_stat: { type: 'number' }, toast_status: { type: 'number' }, quiet_line: { type: 'string' } },
      },
      lines: { type: 'object', values: { type: 'string' } },
      focus_card: { type: 'object', required: ['stats', 'status', 'status_if_no_stats'], properties: { _note: { type: 'string' }, stats: { type: 'integer', min: 0 }, status: { type: 'integer', min: 0 }, status_if_no_stats: { type: 'integer', min: 0 } } },
      names: { type: 'object', values: { type: 'array', items: { type: 'string' } } },
      born: { type: 'object', values: { type: 'string' } },
      people: {
        type: 'object',
        required: ['avatars', 'groups', 'family', 'max_scenes', 'events'],
        properties: {
          avatars: { type: 'array', items: { type: 'object', required: ['stage', 'below'], properties: { stage: { type: 'string' }, below: { type: 'number' } } } },
          groups: {
            type: 'array',
            items: { type: 'object', required: ['id', 'name'], properties: { id: { type: 'string', enum: ['family', 'friends', 'acquaintances'] }, name: { type: 'string' }, empty: { type: 'string' } } },
          },
          family: { type: 'object', values: { type: 'object', required: ['hook', 'speech'], properties: { hook: { type: 'string' }, speech: { type: 'string' } } } },
          max_scenes: { type: 'integer', min: 0 },
          _appearance_note: { type: 'string' },
          appearance_min_age: { type: 'integer', min: 0 },
          events: {
            type: 'object',
            values: {
              type: 'object',
              required: ['icon', 'title', 'full'],
              properties: {
                icon: { type: 'string' }, title: { type: 'string' }, text: { type: 'string' },
                full: { type: 'any', custom: (v) => (v === true || v === false || v === 'close' ? null : 'full은 true/false/"close"') },
              },
            },
          },
        },
      },
    },
  },
  assets: {
    type: 'object',
    required: ['assets'],
    properties: {
      assets: {
        type: 'array',
        items: {
          type: 'object',
          required: ['id', 'kind', 'size', 'fallback', 'desc'],
          properties: {
            id: { type: 'string', id: 'asset', custom: (v) => (/^[a-z0-9_]+(\.[a-z0-9_]+)*$/.test(v) ? null : `asset id 형식 오류: ${v}`) },
            kind: { type: 'string' },
            size: { type: 'string', custom: (v) => (/^\d+x\d+$/.test(v) ? null : `size 형식(가로x세로) 오류: ${v}`) },
            fallback: { type: 'string' },
            desc: { type: 'string' },
          },
        },
      },
    },
  },
};

/** UI 데이터 검증(엔진 생성 후 호출 — 조건식 키 등록이 끝나 있어야 함). 반환: 오류 배열 */
export function validateUiData(data) {
  return validateData(data, UI_SCHEMAS);
}

// ── 작은 도우미 ──
export const ROUND = { stat: Math.floor, height: Math.floor, status: Math.round };

/** 턴 번호 등 정수 → 0..n-1 (엔진 RNG와 무관한 결정적 해시) */
export function hashPick(n, ...keys) {
  let h = 2166136261;
  for (const ch of keys.join('|')) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return Math.abs(h) % n;
}

/** 받침에 따라 조사 선택: josa('공부', '을/를') → '를' */
export function josa(word, pair) {
  const [a, b] = pair.split('/');
  const c = String(word).trim().slice(-1).charCodeAt(0);
  if (c < 0xac00 || c > 0xd7a3) return b;
  const jong = (c - 0xac00) % 28;
  if (a === '으로' && jong === 8) return b; // ㄹ받침 + 로(서울로)
  return jong ? a : b;
}

/** "{acts}{을/를} 했다" → 앞 단어에 맞춘 조사로 채운다 */
export function fillLine(tpl, vars) {
  let out = '';
  let last = '';
  for (const part of tpl.split(/(\{[^}]+\})/)) {
    const m = part.match(/^\{([^}]+)\}$/);
    if (!m) { out += part; if (part) last = part; continue; }
    if (m[1].includes('/')) { out += josa(last, m[1]); continue; }
    const v = vars[m[1]] ?? '';
    out += v;
    if (v !== '') last = String(v);
  }
  return out;
}

export function pickRule(list, check) {
  return list.find((r) => !r.deprecated && check(r.when ?? {})) ?? null;
}

// ── 정수 스냅샷과 변화 ──
/** 화면에 보이는 정수 값만 모은 스냅샷 */
export function intSnapshot(game) {
  const d = game.ctx.data;
  const stats = {};
  for (const s of d['defs/stats'].stats) stats[s.id] = ROUND.stat(game.select('stats.value', s.id));
  const status = {};
  for (const s of d['defs/status'].status) status[s.id] = ROUND.status(game.select('status.value', s.id));
  return { stats, status, height: ROUND.height(game.select('body.height')), age: game.select('time.age') };
}

/** 두 스냅샷의 정수 변화 목록(0 제외) */
export function intDiff(data, a, b) {
  const out = [];
  for (const s of data['defs/stats'].stats) {
    const delta = b.stats[s.id] - a.stats[s.id];
    if (delta) out.push({ kind: 'stat', id: s.id, name: s.name, from: a.stats[s.id], to: b.stats[s.id], delta, good: true });
  }
  for (const s of data['defs/status'].status) {
    const delta = b.status[s.id] - a.status[s.id];
    if (delta) out.push({ kind: 'status', id: s.id, name: s.name, icon: s.icon, from: a.status[s.id], to: b.status[s.id], delta, good: s.good });
  }
  if (b.height !== a.height) out.push({ kind: 'height', id: 'height', name: '키', from: a.height, to: b.height, delta: b.height - a.height, good: true, unit: 'cm' });
  return out;
}

/** 눈에 띄는 변화 최대 max개: 능력치 가중, 큰 변화 우선 */
export function highlights(diffs, cfg) {
  const w = (d) => Math.abs(d.delta) * (d.kind === 'stat' ? cfg.stat_weight : 1);
  return [...diffs].sort((x, y) => w(y) - w(x)).slice(0, cfg.max);
}

/** 큰 상승 → 토스트 대상 */
export function bigChanges(diffs, cfg) {
  return diffs.filter((d) => (d.kind === 'stat' ? d.delta >= cfg.toast_stat : d.kind === 'status' && Math.abs(d.delta) >= cfg.toast_status));
}

// ── 장면 고르기 ──
const scenes = (game) => game.ctx.data.scenes;
const check = (game) => (c) => game.check(c);

export const chapterOf = (game) => pickRule(scenes(game).chapters, check(game));
export const themeOf = (game) => pickRule(scenes(game).themes, check(game));
export const moodOf = (game) => pickRule(scenes(game).moods, check(game));
export function avatarId(game) {
  const st = pickRule(scenes(game).avatars, check(game))?.stage ?? 'adult';
  return `avatar.${st}_${String(game.select('profile.sex')).toLowerCase()}`;
}

/** 인생 진행도 0..1 */
export function lifeProgress(game) {
  return Math.max(0, Math.min(1, game.select('time.ageExact') / scenes(game).lifespan));
}

/** 남은 일수 → "2계절" 같은 말 */
export function humanSpan(days) {
  if (days <= 0) return '오늘';
  if (days >= 365 * 2) return `${Math.round(days / 365.2425)}년`;
  if (days >= 80) return `${Math.round(days / 91.3)}계절`;
  if (days >= 14) return `${Math.round(days / 7)}주`;
  return `${days}일`;
}

/** 다음 이정표 카운트다운 { label, days, text } | null */
export function countdown(game) {
  const cal = game.ctx.data.calendar.school;
  const birth = game.select('time.birth');
  const now = game.select('time.date');
  for (const c of scenes(game).countdowns) {
    const at = 'school_year' in c.at
      ? { year: birth.year + cal.entry_year_offset + c.at.school_year, month: cal.year_start.month, day: cal.year_start.day }
      : birthdayIn(birth, birth.year + c.at.age);
    const days = daysBetween(now, at);
    if (days > 0) return { label: c.label, days, text: `${c.label}까지 ${humanSpan(days)}` };
  }
  return null;
}

// ── 턴 요약(로그 → 장면) ──
// 사람 관련 로그 type → 함께한 일(relations.history) kind
const PEOPLE_LOGS = { npc_met: 'met', relation_stage: 'stage', relation_conflict: 'conflict', relation_sentiment: 'sentiment', relation_reunion: 'reunion', npc_event: 'npc_event', romance_cheating_discovered: 'cheating', romance_jealousy: 'jealousy', circle_introduction: 'introduction' };

// 생활 시스템 로그(세션 7③: 군 복무·주거·돈) → 장면 scenes.life
const isLifeLog = (type) => type.startsWith('mil_') || type.startsWith('home_') || type.startsWith('money_') || type.startsWith('health_') || type.startsWith('family_') || type === 'job_lower_bar';

/** 로그 항목들을 턴 단위로 묶는다: [{ turn, period, calendars, focus, milestones, people, events }] */
export function groupTurns(entries) {
  const turns = new Map();
  for (const e of entries) {
    if (!turns.has(e.turn)) turns.set(e.turn, { turn: e.turn, period: null, calendars: [], focus: null, milestones: [], people: [], events: [], edu: [], econ: [], work: [], life: [], born: null });
    const t = turns.get(e.turn);
    if (PEOPLE_LOGS[e.type]) t.people.push(e);
    else if (e.type === 'period') t.period = e;
    else if (e.type === 'calendar') t.calendars.push(e);
    else if (e.type === 'focus_result') t.focus = e;
    else if (e.type === 'milestone') t.milestones.push(e);
    else if (e.type === 'born') t.born = e;
    else if (e.type === 'event') t.events.push(e);
    else if (isLifeLog(e.type)) t.life.push(e);
    else if (e.type.startsWith('edu_')) t.edu.push(e);
    else if (e.type === 'economy_settlement') t.econ.push(e);
    else if (e.type.startsWith('job_')) t.work.push(e);
  }
  return [...turns.values()];
}

/** 기간 이름: "7살의 한 해" / "2학년 여름" / "2034년 5월" / "5월 둘째 주" */
export function periodTitle(period, data) {
  if (!period) return '';
  const { to, unit, age, grade } = period;
  const end = to;
  if (unit === 'preschool') return `${age}살의 한 해`;
  if (unit === 'elementary') {
    const season = data.calendar.seasons?.find((s) => s.months.includes(lastMonth(period)))?.name ?? '';
    return `${grade} ${season}`.trim();
  }
  if (unit === 'secondary') return `${grade} · ${lastMonth(period)}월`;
  if (unit === 'dense') return `${end.month}월 ${end.day}일`;
  const wk = ['첫째', '둘째', '셋째', '넷째', '다섯째'][Math.floor((startDay(period) - 1) / 7)] ?? '';
  // 별일 없어 여러 주를 한 번에 보낸 턴(period.units > 1)
  return period.units > 1 ? `${startMonth(period)}월 ${wk} 주부터 ${period.units}주` : `${startMonth(period)}월 ${wk} 주`;
}
// 기간 (from, to]: 실제로 보낸 날은 from 다음 날 ~ to. 표시는 from 기준
const lastMonth = (p) => (p.to.day === 1 ? p.from.month : p.to.month);
const startMonth = (p) => p.from.month;
const startDay = (p) => p.from.day;

/** 초점 결과 한 줄: "부모님이 공부·놀기를 시켰어요" */
export function focusLine(game, focus) {
  const L = scenes(game).lines;
  if (!focus || !focus.slots.length) return L.free;
  const actName = (id) => game.ctx.data['defs/focus'].activities.find((a) => a.id === id)?.name ?? id;
  const uniq = (ids) => [...new Set(ids)];
  const acts = uniq(focus.slots.filter((id) => !id.startsWith('person:'))).map(actName).join('·');
  const people = uniq(focus.slots.filter((id) => id.startsWith('person:'))).map((id) => personName(game, id.slice(7))).join('·');
  const parts = [];
  if (acts) parts.push(fillLine(L[focus.id] ?? L.player, { acts }));
  if (people) parts.push(fillLine(L.people, { people }));
  return parts.join(' · ');
}

// ── 사람(세션 4-2) ──
const P = (game) => scenes(game).people;

/** 화면용 이름: 가족은 호칭(형·할머니) 또는 역할 이름(어머니), 그 밖은 이름 */
export function personName(game, id) {
  const b = game.select('npc.brief', id);
  if (!b) return id;
  if (!game.select('family.isMember', id)) return b.name;
  return game.select('family.member', id)?.title ?? game.select('npc.role', id)?.name ?? b.name; // 형·누나·할머니처럼 관계 호칭이 있으면 그것
}

/** 인물 아바타 에셋 id(나이 → 단계, 성별) */
export function personAvatarId(game, id) {
  const b = game.select('npc.brief', id);
  const st = P(game).avatars.find((r) => (b?.age ?? 30) < r.below)?.stage ?? 'adult';
  return `avatar.${st}_${String(b?.gender ?? 'M').toLowerCase()}`;
}

/** 한 줄 소개·말투 예시: 풀 인물은 npcs.json(hook, speech.sample), 가족은 scenes.people.family */
export function personBlurb(game, id) {
  const p = game.select('npc.person', id);
  if (!p) return { hook: '', speech: '' };
  if (p.src === 'family') {
    const f = P(game).family[p.role] ?? {};
    return { hook: f.hook ?? '', speech: f.speech ?? '' };
  }
  return { hook: p.hook ?? '', speech: p.speech?.sample ?? '' };
}

/** 사람 탭 카드에 필요한 것 한 묶음 */
export function personCard(game, id) {
  const r = game.select('relations.get', id);
  const b = game.select('npc.brief', id);
  return {
    id,
    name: personName(game, id),
    fullName: b?.name ?? id,
    age: b?.age ?? 0,
    gender: b?.gender ?? null,
    genderLabel: game.ctx.data['defs/body'].sex?.[b?.gender] ?? '',
    avatar: personAvatarId(game, id),
    label: game.select('relations.label', id) ?? '',
    role: game.select('npc.role', id)?.name ?? '',
    moved: !!b?.life?.moved,
    axes: ['intimacy', 'trust', 'romance'].map((k) => ({ id: k, value: Math.round(r?.[k] ?? 0) })),
    showRomance: (game.select('npc.role', id)?.axes ?? []).includes('romance') && (r?.romance ?? 0) !== 0,
    ...personBlurb(game, id),
    ...personMarks(game, id, r),
  };
}

/** 감정 아이콘(라이벌·앙숙)·짝사랑 아이콘·연결 이름 — 목록 카드와 상세가 같이 쓴다(세션 6.5) */
// 한쪽 마음은 방향을 같은 형식으로(내가/상대가 마음을 두는 중), 재회해 다시 가까워지는 중, 몰래 양다리 중 — 아이콘 의미는 label로 접근성 이름에도(UI_RULES 9)
function personMarks(game, id, r) {
  if (!r) return { marks: [], ties: [], heart: null };
  const marks = [];
  const M = P(game).marks ?? {};
  const s = game.select('relations.sentiment', id);
  if (s?.icon) marks.push({ icon: s.icon, label: s.name });
  const side = game.select('relations.oneSided', id);
  if (side && M[side]) marks.push({ ...M[side], kind: 'heart' });
  if (r.reunion_days > 0 && M.reunion) marks.push({ ...M.reunion, kind: 'reunion' });
  if (game.ctx.has?.('romance.about') && game.select('romance.about', id).some((c) => c.by === 'hero' && !c.ended && c.discovered == null) && M.cheating) marks.push({ ...M.cheating, kind: 'cheating' });
  return { marks, ties: game.select('relations.ties', id).map((t) => t.name), heart: side ? M[side]?.label ?? null : null };
}

/** 인물 상세 '연애'(review-6.5 A-02): 바람 상태(발각 전후)·이별 사유·상처가 지금/다음 연애에 주는 영향. [{ k, v }] */
export function personRomance(game, id) {
  if (!game.ctx.has?.('romance.about')) return [];
  const R = P(game).romance_card ?? {};
  const name = personName(game, id);
  const ageAt = (turn) => game.state.log.find((e) => e.turn === turn)?.age ?? ageOfTurn(game, turn);
  const rows = [];
  for (const c of game.select('romance.about', id)) {
    const other = c.role === 'with' ? personName(game, c.partner) : c.with ? personName(game, c.with) : c.with_name ?? '';
    const found = c.discovered != null;
    const key = c.role === 'by' ? 'cheat_by_found' : `cheat_${c.role}_${found ? 'found' : 'hidden'}`;
    if (!R[key]) continue;
    const v = fillLine(R[key], { name, other, age: found ? ageAt(c.discovered) : '' });
    rows.push({ k: R.k_cheat, v: c.ended != null && !found ? `${v} ${R.cheat_ended}` : v });
  }
  for (const b of game.select('romance.breakups').filter((x) => x.npc === id)) rows.push({ k: R.k_breakup, v: fillLine(R.breakup, { age: b.age, reason: game.select('romance.reasonName', b.reason) }) });
  const H = game.select('romance.heartbreak');
  const r = game.select('relations.get', id);
  const partner = r && (game.ctx.data['defs/romance']?.partner_flags ?? []).some((f) => r.flags.includes(f));
  if (H.level > 0 && partner) rows.push({ k: R.k_heart, v: fillLine(R.heartbreak, { cap: game.select('romance.trustCap') }) });
  return rows;
}
// 기록이 잘린 옛 턴: 지금 나이에서 거꾸로 셈(대략) — 표시용
function ageOfTurn(game, turn) {
  const h = Object.values(game.state.relations.people).flatMap((r) => r.history ?? []).find((x) => x.turn === turn);
  return h?.age ?? '';
}

/** 인물 상세 '도움·경조사'(review-6.5 A-04): 받은 도움·준 도움·경조사 참석 여부를 날짜순(오래된 것부터) + 은혜 잔고 방향.
 * 반환 { rows: [{ age, date, icon, text, event }], balance } — event는 그 일이 생긴 사건(함께한 일의 event 기록, 공통 사건 상세로) */
export function personHelps(game, id) {
  const S = P(game).helps ?? {};
  const D = game.select('relations.defs');
  const hist = game.select('relations.history', id);
  // 부탁 종류 이름, 이벤트에서 생긴 도움이면 그 사건 제목
  const favorName = (k) => D.favors?.find((f) => f.id === k)?.name ?? (k && game.select('events.def', k) ? fillLine(game.select('events.def', k).title ?? '', { npc: personName(game, id) }) : '');
  const ritualName = (k) => D.rituals?.find((f) => f.id === k)?.name ?? '';
  const rows = [];
  for (const e of hist) {
    let key = null;
    if (e.kind === 'favor') key = e.dir === 'given' ? 'given' : e.granted === false ? 'received_refused' : e.id && D.favors?.some((f) => f.id === e.id) ? 'received_granted' : 'received';
    else if (e.kind === 'ritual') key = e.attend ? 'attend' : 'skip';
    if (!key || !S[key]) continue;
    const ev = e.event ? hist.find((x) => x.kind === 'event' && x.id === e.event && x.turn === e.turn) ?? null : null;
    rows.push({
      age: e.age, date: e.date ?? null, turn: e.turn,
      icon: e.kind === 'ritual' ? (e.attend ? '🎎' : '📭') : e.dir === 'given' ? '🤲' : e.granted === false ? '🙅' : '🙏',
      text: fillLine(S[key], { favor_name: favorName(e.id), ritual_name: ritualName(e.id), name: personName(game, id) }).replace(/^: /, '').trim(),
      event: ev,
    });
  }
  const bal = game.select('relations.get', id)?.favor ?? 0;
  const balance = rows.some((x) => x.icon !== '🎎' && x.icon !== '📭') || bal
    ? fillLine(bal > 0.5 ? S.balance_pos : bal < -0.5 ? S.balance_neg : S.balance_zero, { name: personName(game, id) }) : null;
  return { rows, balance };
}

/** 같은 나이 여러 기록을 구분하는 날짜 꼬리: '3월 2일' (review-6.5 A-06) */
export function shortDate(d) {
  return d ? `${d.month}월 ${d.day}일` : '';
}

/**
 * 여러 턴 요약의 사람 소식(review-6.5 A-01): 기간 로그 전체에서 첫 만남·재회·소개·발각을 모은다(한 사람·한 종류는 한 번).
 * 반환 { rows: [{ npc, icon, text, kind }], more } — 화면은 rows를 인물 상세로 잇는다
 */
export function peopleDigest(game, entries) {
  const S = P(game).digest ?? {};
  const T = P(game).reunion_triggers ?? {};
  const seen = new Set();
  const all = [];
  const introduced = new Set(entries.filter((e) => e.type === 'circle_introduction' && !e.reunion).map((e) => e.npc));
  for (const e of entries) {
    let kind = null;
    if (e.type === 'romance_cheating_discovered') kind = `cheating.${e.id}`;
    else if (e.type === 'relation_reunion') kind = 'reunion';
    else if (e.type === 'circle_introduction' && !e.reunion) kind = 'introduction';
    else if (e.type === 'npc_met' && !introduced.has(e.npc)) kind = 'met';
    if (!kind || !e.npc || !S[kind] || !game.select('npc.brief', e.npc)) continue;
    const key = `${kind}:${e.npc}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const icon = { met: '👋', reunion: '🔁', introduction: '🤝', 'cheating.hero': '🫣', 'cheating.partner': '💔' }[kind];
    all.push({ npc: e.npc, kind, icon, text: fillLine(S[kind], { name: personName(game, e.npc), trigger: (T[e.trigger] ?? '').replace(/[.。]$/, ''), via_name: e.via_name ?? '' }) });
  }
  // 발각·재회·소개가 첫 만남보다 먼저(중요한 것부터), 같은 종류 안에서는 시간 순
  const rank = { 'cheating.hero': 0, 'cheating.partner': 0, reunion: 1, introduction: 2, met: 3 };
  all.sort((a, b) => rank[a.kind] - rank[b.kind]);
  const max = S.max ?? 5;
  return { rows: all.slice(0, max), more: Math.max(0, all.length - max) };
}

/**
 * 선택 결과에 붙는 관계 한 줄(review-6.5 A-01·A-02·A-04): 그 선택 동안 생긴 로그·바람 기록과 전후 연애 단계에서.
 * before = { stage: 그 사람의 연애 단계, cheats: 바람 기록 수 } — choiceBefore()로 잡는다. 반환 [문장]
 */
export function choiceBefore(game, npc) {
  return { stage: npc ? game.select('relations.get', npc)?.romance_stage ?? null : null, cheats: game.ctx.has?.('romance.cheating') ? game.select('romance.cheating').length : 0 };
}
export function choiceNotes(game, npc, before, logs) {
  const S = P(game).choice_notes ?? {};
  const out = [];
  const r = npc ? game.select('relations.get', npc) : null;
  if (r && r.romance_stage !== before.stage && r.romance_stage && r.romance_stage !== 'none' && S.stage) {
    const st = game.select('relations.defs').stages.romance.find((x) => x.id === r.romance_stage);
    out.push(fillLine(S.stage, { name: personName(game, npc), to: st?.name ?? r.romance_stage }));
  }
  if (game.ctx.has?.('romance.cheating')) {
    for (const c of game.select('romance.cheating').slice(before.cheats)) if (c.by === 'hero' && S.cheat) out.push(fillLine(S.cheat, { other: personName(game, c.partner) }));
  }
  for (const e of logs) {
    if (e.type === 'relation_reunion' && e.npc !== npc && S.reunion) out.push(fillLine(S.reunion, { name: personName(game, e.npc) }));
    if (e.type === 'relation_favor') out.push(fillLine(e.granted ? S.favor_granted : S.favor_refused, { name: personName(game, e.npc) }));
    if (e.type === 'relation_ritual' && e.npc !== npc) out.push(fillLine(e.attend ? S.ritual_attend : S.ritual_skip, { name: personName(game, e.npc), ritual_name: e.ritual_name }));
  }
  return out.filter(Boolean);
}

/** 인물 상세의 관계 깊이: 상대 마음(말로) · 궁합 이유 · 공유 기억 · 망각 단계 */
export function personDepth(game, id) {
  const r = game.select('relations.get', id);
  if (!r) return null;
  const S = P(game);
  const their = (S.their_lines ?? []).find((l) => game.check({ relation: { target: id, ...(l.when.relation ?? {}) } }))?.text ?? '';
  const strength = (v) => (S.memory_strength ?? []).find((m) => v >= m.min)?.name ?? '';
  const recall = game.select('relations.defs').recall?.find((x) => x.id === r.recall)?.name ?? '';
  return {
    their,
    compat: game.select('relations.compat', id).map((c) => ({ name: c.name, good: c.affinity >= 0 })),
    memories: game.select('relations.memories', id).filter((m) => m.tag !== 'met' || m.strength >= 5).map((m) => ({ name: m.name, strength: strength(m.strength) })),
    recall,
    sentiment: game.select('relations.sentiment', id)?.name ?? '',
    heart: personMarks(game, id, r).heart,
  };
}

/** 사람 로그 항목 또는 함께한 일 항목 → { key, icon, title, text, full, id } | null */
export function personEvent(game, e, personId = e.npc) {
  const kind = e.type ? PEOPLE_LOGS[e.type] : e.kind;
  if (!kind || !personId) return null;
  const dir = e.up ? 'up' : 'down';
  const keys = {
    met: ['met'],
    stage: [`stage.${e.id}.${dir}.${e.to}`, `stage.${e.id}.${dir}`],
    conflict: [`conflict.${e.id}`, e.id === 'cleared' ? null : 'conflict'],
    sentiment: [`sentiment.${e.id}`],
    reunion: [`reunion.${e.trigger}`, 'reunion'],
    npc_event: [`npc_event.${e.variant ?? e.id}`],
    // 로그(romance_cheating_discovered: id hero/partner) · 함께한 일(id started/discovered, by, role)
    cheating: e.type ? [`cheating.${e.id}`] : e.id === 'started' ? [`cheating.started.${e.role}`] : [e.role === 'with' ? 'cheating.with' : `cheating.${e.by}`],
    jealousy: ['jealousy'],
    // 다시 이어 준 소개는 재회 장면(relation_reunion)이 따로 뜬다
    introduction: [e.reunion ? null : 'introduction'],
    // 도움·경조사는 인물 상세의 따로 된 카드(personHelps)에서
    favor: [],
    ritual: [],
    event: [e.result ? `event.${e.result}` : null, 'event'],
  }[kind].filter(Boolean);
  const events = P(game).events;
  const key = keys.find((k) => events[k]);
  if (!key) return null;
  const tpl = events[key];
  const p = game.select('npc.person', personId);
  const vars = {
    ...e,
    name: personName(game, personId),
    role_name: p?.role_name ?? '',
    hook: personBlurb(game, personId).hook,
    trigger_text: P(game).reunion_triggers?.[e.trigger] ?? '',
    other_name: e.other ? personName(game, e.other) : '',
    via_name: e.via_name ?? (e.via ? personName(game, e.via) : ''),
  };
  // 이별 사유(세션 6.5-2): 같은 턴 romance 기록에서
  const breakup = kind === 'conflict' && e.id === 'breakup' && game.ctx.has?.('romance.breakups')
    ? game.select('romance.breakups').findLast((b) => b.npc === personId && (e.turn == null || b.turn === e.turn)) : null;
  vars.reason_text = breakup ? fillLine(P(game).breakup_reason_line ?? '', { reason_name: game.select('romance.reasonName', breakup.reason) }) : '';
  // 계기(세션 6.5): 단계·단절·감정 전환을 확정한 원인 → 원인 문장. 있으면 장면 설명은 이 문장
  const tp = e.turning_point?.cause ? causeLine(game, e.turning_point, personId, kind === 'stage' ? (e.up ? 'up' : 'down') : kind === 'conflict' ? (e.id === 'cleared' ? 'up' : 'down') : null) : '';
  vars.tp = tp;
  // 이벤트(함께한 일 kind 'event'): 이벤트 제목·고른 선택지·이벤트 아이콘
  let ic = tpl.icon;
  if (kind === 'event') {
    const o = eventOutcome(game, { ...e, npc: personId });
    if (!o) return null;
    Object.assign(vars, { title: o.title, choice: o.choice ?? '', choice_sfx: o.choice ? ` · ${o.choice}` : '', text: o.text });
    ic = o.icon ?? ic;
  }
  let full = tpl.full;
  if (full === 'close') full = ['family', 'friends'].some((g) => game.select('relations.groups')[g].includes(personId));
  const text = vars.reason_text ? [vars.reason_text, tp].filter(Boolean).join(' ') : tp && kind !== 'event' ? tp : fillLine(tpl.text ?? '', vars);
  return { key, id: personId, icon: ic, title: fillLine(tpl.title, vars), text, cause: e.turning_point?.cause ?? null, full: !!full, age: e.age };
}

/** 관계 변화 원인 → 문장(scenes.people.causes: "원인.참조.방향" → "원인.참조" → "원인.방향" → "원인") */
export function causeLine(game, tp, personId, dir = null) {
  const C = P(game).causes ?? {};
  const { cause, ref } = tp;
  const keys = [ref && dir ? `${cause}.${ref}.${dir}` : null, ref ? `${cause}.${ref}` : null, dir ? `${cause}.${dir}` : null, cause].filter(Boolean);
  const key = keys.find((k) => C[k]);
  if (!key) return '';
  const vars = {
    name: personName(game, personId),
    tie: ref && game.ctx.has?.('relations.tieName') ? game.select('relations.tieName', ref) : '',
    compat: cause === 'personality' ? game.select('relations.defs').compat.rules.find((r) => r.id === ref)?.name ?? '' : '',
    event: cause === 'event' && ref ? fillLine(game.select('events.def', ref)?.title ?? '', eventVars(game, personId)) : '',
  };
  // 제목을 못 찾은 이벤트(삭제·숨김)는 빈 따옴표 대신 문장을 생략한다
  if (cause === 'event' && !vars.event) return '';
  return fillLine(C[key], vars);
}

/** 이 기간의 한 줄 서술(계절·단계별 문구에서 턴 해시로) */
export function periodLine(game, turn) {
  const r = pickRule(scenes(game).period_lines, check(game));
  if (!r || !r.lines.length) return '';
  return r.lines[hashPick(r.lines.length, 'period', turn, game.state.meta.seed)];
}

/** 캘린더 일정의 짧은 연출(scenes.moments) */
export function momentOf(game, entry) {
  const m = scenes(game).moments[`${entry.type}.${entry.id}`];
  if (!m) return null;
  return { title: fillLine(m.title, entry), text: fillLine(m.text ?? '', entry) };
}

/** 교육 로그의 치환 값(성적·등급·학교·전공 이름) */
export function educationVars(game, e) {
  const data = game.ctx.data;
  const E = data.scenes.education;
  const defs = data['defs/education'];
  const tier = defs.tiers.find((t) => t.id === e.tier);
  const inst = e.institution && game.select('affiliation.institution', e.institution);
  const stage = data.calendar.school.stages.find((s) => s.id === e.stage);
  let trend = '';
  if (e.type === 'edu_term') {
    const d = e.prev == null ? null : e.prev - e.grade;
    trend = d == null ? E.trend.first : d > 0 ? fillLine(E.trend.up, { n: d }) : d < 0 ? fillLine(E.trend.down, { n: -d }) : E.trend.same;
  }
  const typeDef = defs.high_schools.find((t) => t.id === e.id);
  const school = e.type === 'edu_high_school' ? (e.institution && game.select('affiliation.institution', e.institution)?.name) ?? typeDef?.name : null;
  return {
    ...e,
    stage: stage?.name ?? '', top: e.pct == null ? '' : Math.max(1, Math.round(100 - e.pct)), trend,
    tier: tier?.name ?? '', tier_long: tier ? fillLine(E.offer, { tier: tier.name }) : E.no_offer,
    institution: inst?.name ?? '', major: defs.majors.find((m) => m.id === e.major)?.name ?? '',
    school: school ?? '', school_type: typeDef ? `${typeDef.name}(${typeDef.short})` : '',
  };
}

/** 교육 로그 → 장면(moment | chapter) | null */
export function educationScene(game, e) {
  const S = scenes(game).education?.scenes;
  const def = S?.[`${e.type}.${e.id}`] ?? S?.[e.type];
  if (!def) return null;
  const v = educationVars(game, e);
  const title = fillLine(def.title, v);
  // 작은 성적표(엔진이 big: false로 남김, DESIGN 13.2)는 요약 한 줄 알림
  if (e.big === false && def.summary) return { kind: 'notice', outcome: { icon: def.emoji ?? '🎓', title, text: fillLine(def.summary, v) } };
  const text = fillLine(def.text ?? '', v);
  if (def.kind === 'chapter') return { kind: 'chapter', ch: { id: `edu.${e.type}`, kicker: def.kicker, title, text } };
  return { kind: 'moment', iconId: `education.${e.type}`, emoji: def.emoji ?? '🎓', title, text };
}

/** 가족 직업 표시: 일하면 직업명, 일을 쉬면 '어부 · 실직 중'(원래 무직·전업이면 그 이름) */
export function familyJobLabel(data, m) {
  const none = Object.values(data['defs/family'].household.none_job);
  if (m.employment !== 'none' || none.includes(m.job) || m.job === '은퇴') return m.job;
  return `${m.job} · ${data.scenes.people?.job_status?.unemployed ?? '실직 중'}`;
}

/** 소속 표시는 기관 이름으로, 성인 직장·무직은 일반 구분명으로 표시한다. */
export function affiliationLabel(game, id, { classroom = false } = {}) {
  // 가족(부모·조부모)은 생성 때 정한 직업명을 그대로 쓰고 상태만 덧붙인다(확인 화면과 같은 이름). 일반 라벨은 직업 정보가 없을 때만
  const fam = id && game.ctx.has?.('family.member') ? game.select('family.member', id) : null;
  if (fam?.job) {
    // 부모 직업은 경제 시스템의 사다리 경력(세션 7②)에서 직급을 붙인다: '은행원 · 차장'
    const earner = game.ctx.has?.('economy.household') ? game.select('economy.household')?.earners?.find((x) => x.role === fam.role) : null;
    const rank = earner?.status === 'working' && earner.career && game.ctx.has('jobs.earnerRank') ? game.select('jobs.earnerRank', earner.career) : null;
    const base = familyJobLabel(game.ctx.data, fam);
    return rank && base === fam.job ? `${base} · ${rank}` : base;
  }
  // 일하는 NPC: 직업명 · 직급(14.8, 직장 이름은 상세에서)
  const nj = id ? (game.ctx.has?.('jobs.npcJob') ? game.select('jobs.npcJob', id) : null)
    : (game.ctx.has?.('jobs.card') ? game.select('jobs.card') : null);
  if (nj) return [nj.name, nj.rank || null, nj.leave ? scenes(game).work?.on_leave : null].filter(Boolean).join(' · ');
  const place = game.select('affiliation.of', id);
  const institution = place.institution_id && game.select('affiliation.institution', place.institution_id);
  const name = institution?.name ?? game.ctx.data['defs/institutions'].rules.labels[place.type];
  return [name, place.grade == null ? null : `${place.grade}학년`, classroom && place.class ? `${place.class}반` : null]
    .filter(Boolean).join(' ');
}

/** 이름 추천(성별) — 턴 해시 대신 시드로 고른다 */
export function suggestName(game, salt = 0) {
  const rng = createRng(initRngState(`name:${game.state.meta.seed}:${salt}`));
  return generateName({ data: game.ctx.data, rng }, game.select('profile.sex'), game.select('time.birth').year, { surname: '' });
}

// ── 이벤트(세션 5-1) ──
/** 이벤트 문구 치환값: {npc} = 대상 인물 화면 이름, {name} = 주인공 이름 */
function eventVars(game, npc, extra = null) {
  // 시스템 결정 이벤트 치환값(세션 7③): '_won'은 만 원 금액 → '1억 4,000만 원', 나머지는 그대로
  const ex = Object.fromEntries(Object.entries(extra ?? {}).map(([k, v]) => [k, k.endsWith('_won') && typeof v === 'number' ? roughWon(v) : v]));
  return { ...ex, npc: npc ? personName(game, npc) : '', name: game.select('profile.name') ?? '' };
}

/** 대기 중인 이벤트 카드: { uid, id, title, text, npc, choices:[{ id, text, available, pct }] } */
export function eventCard(game, uid) {
  const p = game.select('events.pending').find((x) => x.uid === uid);
  const def = p && game.select('events.def', p.id);
  if (!def) return null;
  const vars = eventVars(game, p.npc, p.vars);
  const choices = (game.select('events.choices', uid) ?? []).map((c) => ({
    id: c.id,
    text: fillLine(c.text, vars),
    available: c.available,
    pct: c.chance == null ? null : Math.round(c.chance * 100),
  }));
  // 체인 다음 단계면 "이어서" + 앞 단계 제목(같은 체인·같은 사람의 마지막 결과)
  const cont = def.start === false;
  const prev = cont ? game.state.log.findLast((e) => e.type === 'event' && e.chain === p.chain && e.npc === p.npc && e.id !== p.id) : null;
  const prevDef = prev && game.select('events.def', prev.id);
  return {
    uid, id: p.id, npc: p.npc, icon: def.icon ?? null, cont,
    prevTitle: prevDef ? fillLine(prevDef.title ?? '', vars) : null,
    title: fillLine(def.title ?? '', vars), text: fillLine(def.text ?? '', vars), choices,
  };
}

/** 이벤트 결과(로그 항목 type 'event') → { title, text, result } */
export function eventOutcome(game, e) {
  const def = game.select('events.def', e.id);
  if (!def) return null;
  const vars = eventVars(game, e.npc);
  const c = e.choice ? def.choices?.find((x) => x.id === e.choice) : null;
  const out = c ? c[e.result === 'success' ? 'success' : e.result === 'fail' ? 'fail' : 'result'] : null;
  const text = c ? out?.text ?? '' : def.text ?? '';
  return {
    title: fillLine(def.title ?? '', vars), text: fillLine(text, vars), result: e.result ?? null, choice: c ? fillLine(c.text, vars) : null,
    icon: def.icon ?? null, cont: def.start === false, next: !!(c ? out?.next : def.next), album: !!def.album, notice: !!def.notice,
  };
}

/**
 * 사건 상세(P1-07): 진행·기록의 사건 카드가 여는 같은 화면. e = 로그 { id, npc, choice, result, chance } 또는 앨범 기록 { …, date, age }.
 * 반환 { title, icon, text, choice, judgment, changes: [{ name, delta }], npc, when } | null.
 * 주요 변화는 고른 결과의 효과식(data)에서 능력치·상태·관계 수치를 읽는다(실제 반영은 재능·상한에 따라 조금 다를 수 있다).
 */
export function eventDetail(game, e) {
  const o = eventOutcome(game, e);
  if (!o) return null;
  const data = game.ctx.data;
  const L = scenes(game).lines;
  const def = game.select('events.def', e.id);
  const c = e.choice ? def.choices?.find((x) => x.id === e.choice) : null;
  const out = c ? c[e.result === 'success' ? 'success' : e.result === 'fail' ? 'fail' : 'result'] : null;
  const eff = out?.effect ?? (c ? null : def.effect) ?? {};
  const names = {
    stat: Object.fromEntries(data['defs/stats'].stats.map((x) => [x.id, x.name])),
    status: Object.fromEntries(data['defs/status'].status.map((x) => [x.id, x.name])),
    good: Object.fromEntries(data['defs/status'].status.map((x) => [x.id, x.good !== false])),
    relation: Object.fromEntries(game.select('relations.defs').axes.map((a) => [a.id, a.name])),
  };
  const who = e.npc ? personName(game, e.npc) : '';
  const changes = [];
  // 효과식 키: stat(능력치) · state/status(상태값) · relation(관계 축). 1 미만은 '조금'(small)
  for (const [key, kind] of [['state', 'status'], ['status', 'status'], ['stat', 'stat'], ['relation', 'relation']]) {
    for (const [k, v] of Object.entries(eff[key] ?? {})) {
      if (typeof v !== 'number' || !v || !names[kind][k]) continue;
      changes.push({ name: kind === 'relation' ? `${who} ${names[kind][k]}`.trim() : names[kind][k], delta: Math.abs(v) < 1 ? Math.sign(v) : Math.round(v), small: Math.abs(v) < 1, good: kind === 'status' ? names.good[k] : true });
    }
  }
  const tag = o.result === 'success' ? L.event_success : o.result === 'fail' ? L.event_fail : null;
  const judgment = tag ? `${tag}${e.chance != null ? ` (성공 확률 ${Math.round(e.chance * 100)}%)` : ''}` : e.auto ? '자동 결정' : null;
  const date = e.date;
  return { title: o.title, icon: o.icon, text: o.text, choice: o.choice, judgment, changes, npc: e.npc ?? null, when: date ? `${e.age}살 · ${date.year}.${date.month}.${date.day}` : null, result: o.result };
}

/** 관계 3축 정수 스냅샷(이벤트 결과 하이라이트용) */
export function relSnapshot(game, id) {
  const r = id ? game.select('relations.get', id) : null;
  return r ? { intimacy: Math.round(r.intimacy), trust: Math.round(r.trust), romance: Math.round(r.romance) } : null;
}

/** 이벤트 결과로 달라진 것: 능력치·상태(intDiff) + 그 사람과의 관계 3축 → 결과 카드 항목 형식 */
export function eventChanges(game, before, after, relBefore, relAfter, personId) {
  const data = game.ctx.data;
  const out = intDiff(data, before, after);
  if (relBefore && relAfter) {
    const names = Object.fromEntries(game.select('relations.defs').axes.map((a) => [a.id, a.name]));
    const who = personName(game, personId);
    for (const k of Object.keys(relAfter)) {
      const delta = relAfter[k] - relBefore[k];
      if (delta) out.push({ kind: 'relation', id: `rel_${k}`, name: `${who} ${names[k] ?? k}`, from: relBefore[k], to: relAfter[k], delta, good: true, signed: true });
    }
  }
  const cfg = scenes(game).result;
  return highlights(out, { ...cfg, max: cfg.max + 1 });
}

/** 여러 단위를 한 번에 넘긴 턴(period.units > 1)의 요약 한 줄: "3주가 조용히 지나갔다" | null */
export function quietLine(game, period) {
  if (!period || !(period.units > 1)) return null;
  const L = scenes(game).lines;
  return fillLine(L.quiet_skip ?? '{span}{이/가} 조용히 지나갔다', { span: `${period.units}주` });
}

// ── 캐릭터 생성·가정환경(가정환경 세션) ──
/** 성향 한 줄 미리보기: 50에서 많이 벗어난 성격을 강한 순으로(defs/personality big5 low/high 이름) */
export function personalityLine(data, big5) {
  const C = data.scenes.creation;
  const strong = data['defs/personality'].big5
    .map((d) => ({ d, v: big5?.[d.id] }))
    .filter((x) => x.v != null && Math.abs(x.v - 50) >= C.trait_threshold)
    .sort((a, b) => Math.abs(b.v - 50) - Math.abs(a.v - 50))
    .slice(0, 3)
    .map((x) => (x.v > 50 ? x.d.high : x.d.low));
  return strong.length ? strong.join(' · ') : C.neutral;
}

/** 시·도 + 시·군·구 표시: 시·군·구 이름이 이미 시·도로 시작하면(세종시·제주시) 겹치지 않게 */
export function placeLabel(prov, cityName) {
  if (!cityName) return prov ?? '';
  return prov && !cityName.startsWith(prov) ? `${prov} ${cityName}` : cityName;
}

/** 가정환경 요약 줄 [{ k, v }] — 확인 화면·나 탭 공통 */
export function familyLines(game, { money = true } = {}) {
  const data = game.ctx.data;
  const f = game.select('family.info');
  const H = data['defs/family'].household;
  const name = (list, id) => list.find((x) => x.id === id)?.name ?? id;
  const city = game.select('family.city');
  const prov = data['defs/regions'].provinces.find((p) => p.id === city?.province)?.name ?? '';
  const won = (v) => roughWon(v / 10000);
  const income = f.income_tier !== 'normal' ? name(H.income.tiers, f.income_tier) : `소득 ${decileLabel(f.income_decile)}`;
  const members = game.select('family.members').map((m) => personName(game, m.id));
  const S = f.siblings ?? { older: 0, younger: 0 };
  const hh = game.ctx.has?.('economy.household') ? game.select('economy.household') : null;
  const lines = [
    { k: '출생지', v: placeLabel(prov, city?.name) },
    // 금액은 가구 기준(세션 6.1): 부모 가구의 소득·순자산·빚 + 구성 요약
    ...(money ? [
      { k: '가구 소득', v: `${income} · 월 ${won(f.monthly_income)}` },
      { k: '가구 자산', v: `순자산 ${won(f.net_assets)}${f.debt ? ` · 빚 ${won(f.debt)}` : ''}` },
      ...(hh ? [{ k: '재산 구성', v: compositionLabel(data, hh) }] : []),
    ] : []),
    // 재산 구성에 집이 이미 나오면(자가 아파트 + …) '집' 줄은 생략
    ...(money && hh && compositionHasHome(hh) ? [] : [{ k: '집', v: `${name(H.housing.types, f.housing)}(${name(H.housing.tenures, f.tenure)})` }]),
    { k: '가족', v: `${members.join(' · ') || '없음'}${S.younger && S.younger > members.filter((m) => /동생/.test(m)).length ? ' · 동생 예정' : ''}` },
    { k: '부모', v: game.select('family.parents').map((p) => `${personName(game, p.id)} ${familyJobLabel(data, p)}`).join(' · ') || '조부모 손에서 자람' },
    { k: '양육·분위기', v: `${name(H.parenting, f.parenting)} · ${name(H.mood, f.mood)} · 돌봄 ${name(H.care, f.care)}${f.dual_income ? ' · 맞벌이' : ''}` },
    { k: '기타', v: [name(H.constitution, f.constitution), f.pet ? name(H.pets.list, f.pet) : null, f.class !== 'normal' ? name(H.classes, f.class) : null].filter(Boolean).join(' · ') },
  ];
  if (game.select('family.setup')?.mode === 'free') lines.push({ k: '모드', v: data.scenes.creation.free_badge });
  return lines;
}

// ── 가계(세션 6.1) ──
const pickLabel = (table, v) => [...table].reverse().find(([min]) => v >= min)?.[1] ?? table[0][1];

const compositionHasHome = (h) => !!(h.comp.home || h.comp.home_deposit);

/** 재산 구성 요약: "자가 아파트 + 상가 건물 + 예적금·주식" (balance_sheet.labels) */
export function compositionLabel(data, h) {
  const B = data['defs/family'].household.balance_sheet;
  const L = B.labels;
  const parts = [];
  const tpl = L.home[h.tenure];
  if (tpl && (h.comp.home || h.comp.home_deposit)) parts.push(tpl.replace('{type}', L.home.type_names[h.housing] ?? '').trim());
  for (const id of ['realty', 'business', 'financial']) if ((h.comp[id] ?? 0) >= B.small) parts.push(pickLabel(L[id], h.comp[id]));
  return parts.join(' + ') || '모아 둔 재산 없음';
}

/** 나 탭 '우리 집' 카드: 가구 소득(내역)·순자산·자산/빚 내역·구성·최근 결산 — 가구가 없으면 [] */
export function householdLines(game) {
  if (!game.ctx.has?.('economy.household')) return [];
  // 부모님 가구(독립한 뒤에도 '우리 집'은 부모님 가구 — 내 가구는 '내 돈'·'내 집' 카드)
  const h = game.select('economy.household', 'hero');
  if (!h) return [];
  const data = game.ctx.data;
  const f = game.select('family.info');
  const B = data['defs/family'].household.balance_sheet;
  const nm = Object.fromEntries(B.components.map((c) => [c.id, c.name]));
  const list = (side) => B.components.filter((c) => c.side === side && (h.comp[c.id] ?? 0) >= B.small).sort((a, b) => h.comp[b.id] - h.comp[a.id])
    .map((c) => `${nm[c.id]} ${roughWon(h.comp[c.id])}`).join(' · ');
  const inc = h.income;
  const incParts = [['근로·사업', inc.labor], ['임대', inc.rent], ['연금', inc.pension], ['이전소득', inc.transfer ?? 0]].filter(([, v]) => v > 0);
  const lines = [
    { k: '가구 소득', v: `${decileLabel(f.income_decile)} · 연 ${roughWon(inc.total)}` },
    ...(incParts.length > 1 ? [{ k: '소득 내역', v: incParts.map(([k, v]) => `${k} ${roughWon(v)}`).join(' · ') }] : []),
    { k: '순자산', v: roughWon(h.totals.net) },
    { k: '재산 구성', v: compositionLabel(data, h) },
    { k: '자산', v: list('asset') || '없음' },
    { k: '빚', v: list('debt') || '없음' },
  ];
  const last = game.select('economy.last');
  if (last) {
    const d = last.net - last.net_before;
    lines.push({ k: `${last.year}년 결산`, v: `순자산 ${d >= 0 ? '+' : ''}${roughWon(d)}${last.decile_from !== last.decile_to ? ` · 소득 ${decileLabel(last.decile_from)} → ${decileLabel(last.decile_to)}` : ''}` });
  }
  const cyc = data.balance.economy.market.cycles.find((c) => c.id === game.select('economy.market').cycle);
  if (cyc) lines.push({ k: '경기', v: cyc.name });
  return lines;
}

/** 나 탭 '내 돈' 카드: 내 명의 돈·최근 받은 돈·사는 곳 */
export function moneyLines(game) {
  if (!game.ctx.has?.('economy.person')) return [];
  const p = game.select('economy.person');
  if (!p) return [];
  const S = scenes(game).economy ?? {};
  const names = S.transfer_names ?? {};
  const tr = game.select('economy.transfers').filter((t) => t.to === 'hero');
  const year = tr.at(-1)?.year;
  const recent = tr.filter((t) => t.year === year);
  const lines = [{ k: '내 돈', v: roughWon(p.cash) }];
  if (recent.length) lines.push({ k: `${year}년 받은 돈`, v: recent.map((t) => `${names[t.kind] ?? t.kind} ${roughWon(t.amount)}`).join(' · ') });
  lines.push({ k: '사는 곳', v: p.household === 'hero' ? (p.partial ? '기숙사(가족 가구 소속)' : '부모님 집') : '독립' });
  return lines;
}

// ── 생활 시스템 카드(세션 7③ [B]): 군 복무 · 집 · 돈 · 건강 — 나 탭 섹션이 읽는다(UI_RULES 8.1: 지금 → 최근 변화 → 지난 기록) ──
const LS = (game) => scenes(game).life_cards ?? {};
const ymText = (d) => (d ? `${d.year}년 ${d.month}월` : '');

/** 군 복무 줄: [{ k, v, now }] (대상이 아니거나 판정 전이면 []) */
export function militaryLines(game) {
  if (!game.ctx.has?.('military.summary')) return [];
  const m = game.select('military.summary');
  const L = LS(game).military ?? {};
  if (!m.kind || m.kind === 'none') return [];
  const lines = [{ k: L.grade ?? '병역 판정', v: m.grade_name ?? '', now: false }];
  if (m.kind === 'exempt') return lines;
  if (m.serving) lines.unshift({ k: L.now ?? '지금', v: fillLine(L.serving ?? '{kind} 복무 중 · {end} 전역', { kind: m.kind_name, end: ymText(m.window?.end) }), now: true });
  else if (m.done) lines.push({ k: L.done ?? '복무', v: fillLine(L.done_text ?? '{kind} {start} ~ {end}', { kind: m.kind_name, start: ymText(m.window?.start), end: ymText(m.window?.end) }), now: false });
  else if (m.window) lines.unshift({ k: L.scheduled ?? '입대 예정', v: `${ymText(m.window.start)} · ${m.plan_name ?? ''}`, now: true });
  else lines.unshift({ k: L.scheduled ?? '입대 예정', v: L.undecided ?? '시기를 아직 정하지 않았어요', now: true });
  return lines;
}

/** 집 카드: { now: [{k,v}], recent: [{k,v}], past: [{k,v}] } | null(미성년·부모님 집이고 기록 없음) */
export function homeView(game) {
  if (!game.ctx.has?.('housing.summary')) return null;
  const s = game.select('housing.summary');
  const L = LS(game).home ?? {};
  const data = game.ctx.data;
  const cityName = (id) => data['defs/regions'].cities.find((c) => c.id === id)?.name ?? '';
  const typeName = (id) => data['defs/housing'].types.find((t) => t.id === id)?.name ?? '';
  const tenureName = (id) => data['defs/housing'].tenures.find((t) => t.id === id)?.name ?? id;
  const r = s.residence;
  const now = [];
  if (r.away) now.push({ k: L.where ?? '사는 곳', v: L.away ?? '부대(복무 중)' });
  else if (r.tenure === 'parents') now.push({ k: L.where ?? '사는 곳', v: `${L.parents ?? '부모님 집'} · ${cityName(r.city)}` });
  else {
    const h = s.home;
    now.push({ k: L.where ?? '사는 곳', v: `${cityName(h.city)} ${typeName(h.type)} · ${tenureName(h.tenure)}` });
    if (h.tenure === 'monthly') now.push({ k: L.contract ?? '계약', v: fillLine(L.monthly ?? '보증금 {deposit} · 월 {rent} · {end} 만기', { deposit: roughWon(h.deposit), rent: roughWon(h.rent), end: ymText(h.end) }) });
    else if (h.tenure === 'jeonse') now.push({ k: L.contract ?? '계약', v: fillLine(L.jeonse ?? '보증금 {deposit} · {end} 만기', { deposit: roughWon(h.deposit), end: ymText(h.end) }) });
    else now.push({ k: L.value ?? '시세', v: fillLine(L.own ?? '{value} (산 값 {price})', { value: roughWon(s.value), price: roughWon(h.price) }) });
  }
  if (s.rented_out) now.push({ k: L.rented ?? '세놓은 집', v: `${cityName(s.rented_out.city)} ${typeName(s.rented_out.type)} · ${roughWon(s.rented_value)}` });
  if (s.commute) now.push({ k: L.commute ?? '통근', v: fillLine(L.commute_text ?? '편도 {min}분 · {city}', { min: s.commute, city: cityName(s.work_city) }) });
  if (s.weekend) now.push({ k: L.weekend_k ?? '생활', v: L.weekend ?? '주말 부부' });
  const age = game.select('time.labels')?.age ?? 0;
  if (r.tenure === 'parents' && !s.history.length && !s.commute && age < 19) return null;
  const choiceName = (h) => (LS(game).choices ?? {})[h.choice] ?? h.choice;
  const recent = s.history.slice(-3).reverse().map((h) => ({ k: `${h.age}살`, v: `${(LS(game).kinds ?? {})[h.kind] ?? h.kind} · ${choiceName(h)}` }));
  const past = [];
  if (s.independent_age != null) past.push({ k: L.independent ?? '독립', v: `${s.independent_age}살` });
  if (s.first_own_age != null) past.push({ k: L.first_own ?? '첫 내 집', v: `${s.first_own_age}살` });
  return { now, recent, past };
}

/** 내 돈 카드: { now, recent, past, ratio } */
export function moneyView(game) {
  if (!game.ctx.has?.('money.summary')) return null;
  const m = game.select('money.summary');
  const L = LS(game).money ?? {};
  const age = game.select('time.labels')?.age ?? 0;
  const now = [{ k: L.cash ?? '현금', v: roughWon(m.cash) }];
  if (m.savings || m.stocks) now.push({ k: L.invest ?? '예적금 · 주식', v: `${roughWon(m.savings)} · ${roughWon(m.stocks)}` });
  const debt = m.loans.credit + m.loans.jeonse + m.loans.mortgage + (m.loans.business ?? 0);
  if (debt) now.push({ k: L.loans ?? '대출', v: [['credit', '신용'], ['jeonse', '전세'], ['mortgage', '주담대'], ['business', '사업']].filter(([k]) => m.loans[k]).map(([k, n]) => `${(L.loan_names ?? {})[k] ?? n} ${roughWon(m.loans[k])}`).join(' · ') });
  if (age >= 18) now.push({ k: L.net_worth ?? '순자산', v: roughWon(m.net_worth) });
  if (m.gross) now.push({ k: L.salary ?? '연봉', v: fillLine(L.salary_text ?? '세전 {gross} · 실수령 {net} (공제 {rate}%)', { gross: roughWon(m.gross), net: roughWon(m.net), rate: Math.round(m.tax_rate * 100) }) });
  if (m.benefit) now.push({ k: L.benefit ?? '실업급여', v: fillLine(L.benefit_text ?? '월 {monthly} · {until}까지', { monthly: roughWon(m.benefit.monthly), until: ymText(m.benefit.until) }) });
  if (m.subscription) now.push({ k: L.subscription ?? '청약', v: fillLine(L.subscription_text ?? '가점 {score}점 · 납입 {months}개월', { score: m.subscription.score, months: m.subscription.months }) });
  const recent = [];
  const y = m.last_year;
  if (y && (y.net || y.living || y.benefit)) {
    const parts = [[L.y_net ?? '실수령', y.net], [L.y_tax ?? '세금', y.tax], [L.y_living ?? '생활비', y.living], [L.y_rent ?? '월세', y.rent], [L.y_interest ?? '이자', y.interest], [L.y_benefit ?? '실업급여', y.benefit], [L.y_support ?? '부모님 지원', y.support], [L.y_contrib ?? '집에 낸 생활비', y.contrib]].filter(([, v]) => v >= 1);
    recent.push({ k: fillLine(L.last_year ?? '{year}년', { year: y.year }), v: parts.map(([k, v]) => `${k} ${roughWon(Math.round(v))}`).join(' · ') });
  }
  return { now, recent, ratio: age >= 18 && (m.gross || m.liquid > 0) ? m.ratio : null, ratioSet: m.ratio_set };
}

/** 건강 카드: { now: [{k,v}], conditions: [{ name, kind, until }], burnout, depression, parts } */
export function healthView(game) {
  if (!game.ctx.has?.('health.summary')) return null;
  const s = game.select('health.summary');
  const L = LS(game).health ?? {};
  const now = [];
  if (s.burnout.stage) now.push({ k: L.burnout ?? '번아웃', v: s.burnout.name });
  if (s.depression.stage) now.push({ k: L.depression ?? '마음', v: s.depression.name });
  const kindName = (k) => (L.kinds ?? {})[k] ?? k;
  const conds = s.conditions.map((c) => ({ k: c.name, v: c.until ? `${kindName(c.kind)} · ${ymText(c.until)}쯤 나음` : `${kindName(c.kind)} · ${ymText(c.since)}부터` }));
  const p = s.parts;
  const parts = [[L.p_base ?? '나이', p.base], [L.p_constitution ?? '체질', p.constitution], [L.p_habits ?? '생활 습관', p.habits], [L.p_disease ?? '질병', p.disease], [L.p_mental ?? '마음', p.mental]]
    .filter(([, v], i) => i === 0 || Math.abs(v) >= 0.5).map(([k, v], i) => `${k} ${i === 0 ? Math.round(v) : `${v > 0 ? '+' : '−'}${Math.abs(Math.round(v))}`}`).join(' · ');
  return { now, conds, target: Math.round(p.target), parts };
}

/** 연간 가계 결산 카드(큰 변화만): 부모 일자리·소득분위·형편·계층·순자산·경기 — 작은 해는 null(기록 한 줄) */
export function economyScene(game, e) {
  if (e.type !== 'economy_settlement' || !e.big) return null;
  const S = scenes(game).economy;
  if (!S) return null;
  const L = S.lines;
  const data = game.ctx.data;
  const lines = [];
  for (const id of new Set((e.events ?? []).map((x) => x.id))) if (L[id]) lines.push(L[id]);
  if (e.decile_from !== e.decile_to) lines.push(fillLine(L.income, { from: decileLabel(e.decile_from), to: decileLabel(e.decile_to) }));
  if (e.wealth_from !== e.wealth_to) lines.push(fillLine(L.wealth, { from: S.wealth_names[e.wealth_from - 1], to: S.wealth_names[e.wealth_to - 1] }));
  if (e.class_from !== e.class_to) lines.push(fillLine(L.class, { to: data['defs/family'].household.classes.find((c) => c.id === e.class_to)?.name ?? e.class_to }));
  lines.push(fillLine(L.net, { from: roughWon(e.net_before), to: roughWon(e.net) }));
  if (e.cycle !== e.cycle_from && L[`cycle.${e.cycle}`]) lines.push(L[`cycle.${e.cycle}`]);
  return { kind: 'moment', iconId: 'economy.settlement', emoji: S.emoji, title: fillLine(S.title, { year: e.year }), text: lines.join(' · ') };
}

/** 나 탭 학업 카드: 최근 성적·추이, 고교 유형, 수능, 대학·전공, 군 복무 — 아직 없으면 [] */
export function educationLines(game) {
  // 각 줄 { k, v, now } — now: 지금 소속·진행 중(학업 카드 '지금'), 아니면 지난 기록(시점을 k에 밝힌다: '고등학교 마지막 성적')
  const data = game.ctx.data;
  const D = data['defs/education'];
  const r = game.select('education.record');
  if (!r) return [];
  const name = (list, id) => list.find((x) => x.id === id)?.name ?? id;
  const lines = [];
  const last = r.terms.at(-1);
  if (last) {
    const stage = data.calendar.school.stages.find((s) => s.id === last.stage)?.name ?? '';
    const cur = game.check({ school_stage: last.stage });
    const recent = r.terms.slice(-6).map((t) => t.grade).join('→');
    lines.push({ k: cur ? '최근 성적' : `${stage} 마지막 성적`, v: `${cur ? `${stage} ` : ''}${last.year}학년 ${last.term}학기 ${last.grade}등급 (상위 ${Math.max(1, Math.round(100 - last.pct))}%)`, now: cur });
    if (r.terms.length > 1) lines.push({ k: cur ? '등급 추이' : `${stage} 등급 추이`, v: recent, now: cur });
  }
  if (r.high_type) {
    const inst = r.high_inst && game.select('affiliation.institution', r.high_inst);
    const cur = game.check({ school_stage: 'high' });
    lines.push({ k: cur ? '고등학교' : '출신 고등학교', v: [name(D.high_schools, r.high_type), inst?.name].filter(Boolean).join(' · '), now: cur });
  }
  if (r.exams.length) lines.push({ k: '수능', v: r.exams.map((e, i) => `${i ? '재수 ' : ''}백분위 ${Math.round(e.pct)}(${e.grade}등급)`).join(' → '), now: false });
  if (r.decision === 'enroll') {
    const inst = game.select('affiliation.institution', r.institution_id);
    lines.push({ k: r.graduated ? '출신 대학' : '대학', v: `${inst?.name ?? ''} · ${name(D.tiers, r.tier)} · ${name(D.majors, r.major)}${r.graduated ? ' · 졸업' : ''}`, now: !r.graduated });
  } else if (r.decision === 'work') lines.push({ k: '진로', v: '대학 대신 취업', now: false });
  // 군 복무는 학업/일 섹션의 '군 복무' 카드(militaryLines)가 맡는다(세션 7③ [B])
  return lines;
}


// ── 턴 연출 계획(플레이테스트 보완): 화면(scenes.js)과 밸런스 리포트(버튼 입력 수)가 같은 계획을 쓴다 ──
// 장면 kind: chapter · period · quiet · forward(빨리 넘기기 요약) · moment · event_result · notice(알림 한 줄, 전체 화면 아님)
//            · events(대기 선택 — 재생할 때 하나씩) · result
export const FULL_SCENES = ['chapter', 'period', 'quiet', 'forward', 'moment', 'event_result', 'result'];

/**
 * planTurn(game, { before, beforeState, entries, forward? })
 *  - before: 시작 시 intSnapshot, beforeState: { chapter }, entries: 이번(마지막) 턴 로그
 *  - forward: fastForward 결과 → 기간 카드 대신 요약 카드 한 장(그동안의 변화·한 일·멈춘 이유)
 * 반환 { scenes, diffs, items, big, minor }. minor = 순간·이벤트·챕터 없이 변화가 작은 턴(balance.pacing.minor_turn)
 *   → 전체 화면 카드 없이 기록 한 줄(진행 탭 피드)로 끝낸다.
 */
export function planTurn(game, { before, beforeState = {}, entries, forward = null, collapseMinor = true }) {
  const data = game.ctx.data;
  const out = [];
  const after = intSnapshot(game);
  const diffs = intDiff(data, before, after);
  const turns = groupTurns(entries);
  const t = turns.find((x) => x.period) ?? turns[0];
  const items = highlights(diffs, data.scenes.result);
  const quiet = !forward && !!quietLine(game, t?.period);

  const ch = chapterOf(game);
  const chapter = ch && ch.id !== beforeState.chapter;
  if (chapter) out.push({ kind: 'chapter', ch });
  // '다음 생일까지'가 생일에 닿아 끝나면 그 생일 순간은 요약 카드 안에 합친다(목적지 = 생일, 카드 한 장 — DESIGN 13.2)
  const arrived = forward?.reason === 'birthday' ? (t?.calendars ?? []).find((c) => c.id === 'birthday' && momentOf(game, c)) : null;
  if (forward) out.push({ kind: 'forward', forward, items, moment: arrived ? momentOf(game, arrived) : null });
  else if (t?.period) out.push(quiet ? { kind: 'quiet', t, items } : { kind: 'period', t });
  // 같은 계기의 장면은 한 화면에(UI_RULES 5): 나이만 조건인 이정표(첫 생일·스무 살 …)는 같은 턴의 생일 장면에 합친다
  const ageOnly = (id) => {
    const w = data.milestones.milestones.find((x) => x.id === id)?.when;
    return !!w && Object.keys(w).length === 1 && 'age' in w;
  };
  const birthdayMoment = (t?.calendars ?? []).some((c) => c.id === 'birthday' && momentOf(game, c)) || !!arrived;
  const merged = new Set();
  const msMoment = (m) => {
    const def = data.milestones.milestones.find((x) => x.id === m.id);
    return { emoji: def?.icon ?? '⭐', title: def?.name ?? m.name, text: def?.desc ?? '' };
  };
  const withAge = () => {
    if (!birthdayMoment) return [];
    const list = turns.flatMap((x) => x.milestones).filter((m) => ageOnly(m.id));
    for (const m of list) merged.add(m);
    return list.map(msMoment);
  };
  for (const c of t?.calendars ?? []) {
    if (c === arrived) continue;
    const m = momentOf(game, c);
    if (m) out.push({ kind: 'moment', iconId: `calendar.${c.id}`, emoji: '📅', ...m, also: c.id === 'birthday' ? withAge() : [] });
  }
  if (arrived) out.find((x) => x.kind === 'forward').moment.also = withAge();
  // 교육(세션 6): 성적표·고교 진학·수능·결과 발표·합격(장 카드)·입대·졸업
  for (const e of turns.flatMap((x) => x.edu)) {
    const s = educationScene(game, e);
    if (s) out.push(s);
  }
  // 연간 가계 결산(세션 6.1): 큰 변화가 있던 해만 카드. 빨리 넘기기 중에는 요약 카드에 겹쳐 한 줄 알림으로
  for (const e of turns.flatMap((x) => x.econ ?? [])) {
    const s = economyScene(game, e);
    if (s) out.push(forward ? { kind: 'notice', outcome: { icon: s.emoji, title: s.title, text: `${s.title} · ${s.text}` } } : s);
  }
  // 직업(세션 7②): 합격·입사·승진·인사평가·이직 제안·발령·퇴사 — 결과 카드(UI_RULES 7), 빨리 넘기기 중엔 한 줄 알림
  for (const e of [...turns.flatMap((x) => x.work ?? []), ...turns.flatMap((x) => x.edu).filter((x) => x.type === 'edu_license' || x.type === 'edu_track')]) {
    const s = jobScene(game, e);
    if (!s) continue;
    out.push(forward || s.kind === 'notice' ? { kind: 'notice', outcome: { icon: s.emoji, title: s.title, text: s.text ? `${s.title} · ${s.text}` : s.title } } : s);
  }
  // 생활(세션 7③): 병역 판정·입대 날짜·전역·이사·청약·실업급여 — 결과 카드 또는 한 줄
  for (const e of turns.flatMap((x) => x.life ?? [])) {
    const s = lifeScene(game, e);
    if (!s) continue;
    out.push(forward || s.kind === 'notice' ? { kind: 'notice', outcome: { icon: s.emoji, title: s.title, text: s.text ? `${s.title} · ${s.text}` : s.title } } : s);
  }
  for (const turn of turns) {
    for (const m of turn.milestones) if (!merged.has(m)) out.push({ kind: 'moment', ...msMoment(m) });
  }
  // 사람: 첫 만남·관계 단계 변화·갈등·NPC 자율 사건(full인 것만 전체 화면, 한 턴 최대 max_scenes)
  const people = turns.flatMap((x) => x.people).map((e) => personEvent(game, e)).filter((ev) => ev?.full);
  for (const ev of people.slice(0, data.scenes.people.max_scenes)) {
    out.push({ kind: 'moment', person: ev.id, iconId: personAvatarId(game, ev.id), emoji: ev.icon, title: ev.title, text: ev.text });
  }
  // 이벤트: 선택 없이 지나간 것은 결과 장면, 알림 이벤트(notice)는 한 줄
  for (const e of turns.flatMap((x) => x.events)) {
    const o = eventOutcome(game, e);
    if (o) out.push(o.notice ? { kind: 'notice', npc: e.npc, outcome: o } : { kind: 'event_result', npc: e.npc, outcome: o });
  }
  const pending = game.select('events.pending').length;
  out.push({ kind: 'events' });
  if (!quiet && !forward && items.length) out.push({ kind: 'result', items });

  const eventful = out.some((x) => x.kind === 'chapter' || x.kind === 'moment' || x.kind === 'event_result');
  const minor = collapseMinor && !forward && !eventful && !pending && isMinorChange(data, diffs);
  const scenes = minor ? out.filter((x) => x.kind === 'notice' || x.kind === 'events') : out;
  return { scenes, diffs, items, big: bigChanges(diffs, data.scenes.result), minor };
}

/** 피드의 작은 턴(기록 한 줄): 순간·사람·이벤트가 없고 초점 결과의 변화가 작다(로그만으로 판단) */
export function minorTurnCard(game, t) {
  if (!t.period || t.calendars.some((c) => momentOf(game, c)) || t.milestones.length || t.events.length || t.edu?.some((e) => educationScene(game, e) && educationScene(game, e).kind !== 'notice') || t.econ?.some((e) => economyScene(game, e)) || t.work?.some((e) => jobScene(game, e)?.kind === 'moment') || t.life?.some((e) => lifeScene(game, e)?.kind === 'moment')) return false;
  if (t.people.some((e) => personEvent(game, e)?.full)) return false;
  const m = game.ctx.data.balance.pacing.minor_turn;
  const g = Object.values(t.focus?.gains ?? {});
  const st = Object.values(t.focus?.status ?? {});
  return g.every((v) => Math.abs(v) < m.stat) && st.every((v) => Math.abs(v) < m.status);
}

/** 빨리 넘기기 기간 말: "5일" "3주" "3개월" "1년" "1년 6개월" "4년"(날짜 범위 대신) */
export function forwardSpan(days) {
  if (days <= 0) return '오늘';
  if (days < 14) return `${days}일`;
  if (days < 56) return `${Math.round(days / 7)}주`;
  const months = Math.round(days / 30.44);
  if (months < 12) return `${months}개월`;
  const y = Math.floor(months / 12);
  const m = months % 12;
  if (y >= 2) return `${Math.round(days / 365.2425)}년`;
  return m ? `${y}년 ${m}개월` : `${y}년`;
}

/** 빨리 넘기기 요약 { title, when, line, span, reason } — 자연어만(날짜 범위 없이).
 * title "3개월이 지나갔다", when "30살 가을", line "3개월이 지나갔다 · 30살 가을". 문구는 scenes.json lines.ff_* */
export function forwardSummary(game, r) {
  const L = scenes(game).lines;
  const days = daysBetween(r.from, r.to);
  const span = forwardSpan(days);
  const reasonKey = r.reason.startsWith('log:') ? `ff_stop_${r.reason.slice(4)}` : `ff_stop_${r.reason}`;
  const title = fillLine(L.ff_title ?? '{span}{이/가} 지나갔다', { span });
  const when = fillLine(L.ff_when ?? '{age}살 {season}', { age: game.select('time.age'), season: game.select('time.season')?.name ?? '' }).trim();
  // 실제로 멈춘 날과 (옵션에 보였던) 예정 종료(UI_RULES 4)
  const stopped = fillLine(L.ff_stopped ?? '멈춘 날: {date}', { date: dateLabel(game, r.to) });
  const planned = r.planned ? fillLine(L.ff_planned ?? '예정: {date}까지', { date: dateLabel(game, r.planned.date) }) : null;
  // 멈추지 않고 지나간 알림(초점 칸이 늘어남 — DESIGN 14.18-2)
  const notes = (r.notices ?? []).map((n) => fillLine(L[`ff_note_${n.type}`] ?? '', { ...n, date: dateLabel(game, n.date) })).filter(Boolean);
  return {
    notes,
    title,
    when,
    line: `${title} · ${when}`,
    span,
    turns: r.turns,
    reason: L[reasonKey] ?? L.ff_stop_default ?? '',
    stopped,
    planned,
  };
}

/** 날짜 → '2031년 3월 1일(8살)' (그날의 주인공 나이) */
export function dateLabel(game, d) {
  const L = scenes(game).lines;
  const age = ageOn(game.select('time.birth'), d);
  return fillLine(L.ff_date ?? '{year}년 {month}월 {day}일({age}살)', { year: d.year, month: d.month, day: d.day, age });
}

/** 여러 턴 진행 옵션의 예상 종료 한 줄: mode 'moment' | 'span' | 'birthday' */
export function forwardEndLine(game, mode) {
  const L = scenes(game).lines;
  const e = game.select('pacing.expectedEnd', mode);
  if (!e) return '';
  return fillLine(mode === 'moment' ? L.ff_end_moment ?? '예상 종료: 중요 순간까지(늦어도 {date})' : L.ff_end_upto ?? '예상 종료: 늦어도 {date}', { date: dateLabel(game, e.date) });
}

/** 초점 활동 카드의 대표 효과 한 줄: "논리·이해력 ↑ / 스트레스 ↑" (능력치 상위 focus_card.stats개 + 상태값 상위 focus_card.status개) */
export function activityEffect(data, def) {
  const cfg = data.scenes.focus_card ?? { stats: 2, status: 1, status_if_no_stats: 2 };
  const statName = Object.fromEntries(data['defs/stats'].stats.map((x) => [x.id, x.name]));
  const statusName = Object.fromEntries(data['defs/status'].status.map((x) => [x.id, x.name]));
  const stats = Object.entries(def.stats ?? {}).sort((a, b) => b[1] - a[1]).slice(0, cfg.stats).map(([id]) => statName[id] ?? id);
  const n = stats.length ? cfg.status : cfg.status_if_no_stats;
  const status = Object.entries(def.status ?? {}).filter(([, v]) => v).sort((a, b) => Math.abs(b[1]) - Math.abs(a[1])).slice(0, n)
    .map(([id, v]) => `${statusName[id] ?? id} ${v > 0 ? '↑' : '↓'}`);
  return [stats.length ? `${stats.join('·')} ↑` : null, status.join(' · ') || null].filter(Boolean).join(' / ');
}

// ── 직장·아르바이트(세션 7①) ──
const WK = (game) => scenes(game).work;
const wageText = (w) => `${(Math.round(w * 1000) * 10).toLocaleString('ko-KR')}원`;
const dateText = (d) => (d ? `${d.year}년 ${d.month}월 ${d.day}일` : '');

/** 나 탭 직장 카드 → { status, interim } | { status, title, icon, rows:[{k,v}], line, intro } | null(학령 전) */
export function workView(game) {
  if (!game.ctx.has?.('jobs.status')) return null;
  const S = WK(game);
  const st = game.select('jobs.statusDef');
  if (!st) return null;
  const status = fillLine(S.status_line, { status: st.name });
  const c = game.select('jobs.card');
  if (!c) return { status };
  if (c.interim) return { status, interim: S.interim };
  const R = S.rows;
  const month = (v) => fillLine(S.hourly_month, { n: Math.round(v).toLocaleString('ko-KR') });
  const H = c.hourly;
  const rows = [
    { k: R.employer, v: [c.employer, c.employer_type].filter(Boolean).join(' · ') },
    // 고용 지표 구분(14.17-8): 시간형 본업은 '단기'
    c.employment_name && R.employment ? { k: R.employment, v: c.employment_name } : null,
    c.dept ? { k: R.dept, v: c.dept } : null,
    c.rank ? { k: R.rank, v: c.rank } : null,
    { k: R.years, v: fillLine(S.years, { n: c.years + 1 }) },
    // 시간형 본업: 총수입과 실질 소득(비용 뺀)을 나눠 보여 준다(세션 7④)
    ...(H ? [
      { k: R.hours, v: fillLine(S.hourly_hours, { n: H.hours, wage: wageText(H.rate) }) },
      { k: R.gross, v: month(H.gross) },
      H.costs ? { k: R.costs, v: month(H.costs) } : null,
      { k: R.net, v: month(H.net) },
      H.off_until ? { k: R.off, v: fillLine(S.hourly_off, { date: dateText(H.off_until) }) } : null,
    ] : [{ k: R.salary, v: fillLine(S.salary, { n: c.salary.toLocaleString('ko-KR') }) }]),
    { k: R.style, v: c.work_style },
    c.eval && R.eval ? { k: R.eval, v: c.eval } : null,
    c.leave && S.on_leave ? { k: R.status ?? '', v: S.on_leave } : null,
  ].filter(Boolean);
  return { status, title: c.name, icon: c.icon, rows, line: c.line, intro: c.intro, canQuit: !c.leave, note: H ? S.hourly_note : null };
}

/** 직접 퇴사 확인 시트 문구(S7-15): 퇴직금 예상 · 실업급여 여부 */
export function quitView(game) {
  const q = game.ctx.has?.('jobs.quitPreview') ? game.select('jobs.quitPreview') : null;
  if (!q) return null;
  const S = WK(game).quit ?? {};
  const benefit = (game.ctx.data.balance.money?.unemployment?.eligible ?? []).includes('quit');
  return {
    title: S.title ?? '직장 그만두기',
    lines: [
      q.severance > 0 ? fillLine(S.severance ?? '퇴직금 약 {won}', { won: roughWon(q.severance) }) : (S.no_severance ?? '퇴직금은 없어요'),
      benefit ? (S.benefit ?? '') : (S.no_benefit ?? '스스로 그만두면 실업급여를 받을 수 없어요'),
    ].filter(Boolean),
    stay: S.stay ?? '계속 다니기', go: S.go ?? '그만두기', done: S.done ?? '직장을 그만뒀어요', button: S.button ?? '그만두기',
  };
}

/** 청약 통장 만들기 버튼(S7-15): 아직 없고 min_age 이상일 때만 */
export function subscriptionOffer(game) {
  if (!game.ctx.has?.('money.summary')) return null;
  const sub = game.select('money.summary')?.subscription;
  const min = game.ctx.data.balance.money?.subscription?.min_age ?? 0;
  if (sub || game.select('time.age') < min) return null;
  const M = LS(game).money ?? {};
  return { title: M.subscription ?? '청약', label: M.sub_open ?? '청약 통장 만들기', help: M.sub_open_help ?? '', done: M.sub_open_done ?? '청약 통장을 만들었어요' };
}

/** 알바 못 하는 이유·공고 요건 → 문장 */
export function partTimeReason(game, r) {
  const S = WK(game).reasons;
  const data = game.ctx.data;
  const statName = (id) => data['defs/stats'].stats.find((s) => s.id === id)?.name ?? id;
  const tierName = (id) => (id === 'high' ? '고졸' : data['defs/education'].tiers.find((t) => t.id === id)?.name ?? id);
  const vars = {
    ...r,
    status: data['defs/work']?.statuses.find((s) => s.id === r.status)?.name ?? '',
    lo: Array.isArray(r.need) ? r.need[0] : '', hi: Array.isArray(r.need) ? r.need[1] : '',
    stat: r.stat ? statName(r.stat) : '',
    need: r.key === 'education_min' ? tierName(r.need) : Array.isArray(r.need) ? r.need.join('~') : r.need,
  };
  return fillLine(S[r.key] ?? r.key, vars);
}

/** 아르바이트 카드 → { jobs:[…], can: { ok, why }, exp: 'service 6개월 · …', earned } */
export function partTimeView(game) {
  if (!game.ctx.has?.('partTime.list')) return null;
  const S = WK(game);
  const expNames = Object.fromEntries((game.ctx.data['defs/work']?.tags?.exp ?? []).map((t) => [t.id, t.name]));
  const jobs = game.select('partTime.list').map((j) => ({
    uid: j.uid, icon: j.icon, name: j.name, shop: j.shop,
    title: `${j.shop} · ${j.name}`,
    line: fillLine(S.pt_row, { period: j.period_name, hours: j.hours, wage: wageText(j.wage) }),
    line2: fillLine(j.months < 1 && S.pt_row2_new ? S.pt_row2_new : S.pt_row2, { monthly: roughWon(j.monthly), slots: j.slots, months: Math.max(0, Math.floor(j.months)), earned: roughWon(j.earned) }),
    until: j.until ? fillLine(S.pt_until, { date: dateText(j.until) }) : '',
    quitLabel: fillLine(S.pt_quit_label, { shop: j.shop, name: j.name }),
  }));
  const el = game.select('partTime.eligible');
  const exp = Object.entries(game.select('partTime.exp')).filter(([, m]) => m >= 1).map(([t, m]) => fillLine(S.pt_exp_item, { name: expNames[t] ?? t, months: Math.floor(m) }));
  return {
    jobs,
    can: el.ok ? { ok: true } : { ok: false, why: partTimeReason(game, { key: el.reason, status: el.status }) },
    exp: exp.join(' · '),
    earned: game.select('partTime.earned'),
    earnedText: roughWon(game.select('partTime.earned')),
  };
}

/** 알바 찾기 공고 카드 */
export function partTimePostings(game) {
  const S = WK(game);
  const expNames = Object.fromEntries((game.ctx.data['defs/work']?.tags?.exp ?? []).map((t) => [t.id, t.name]));
  const periodName = (id) => game.ctx.data['defs/part_time'].periods.find((p) => p.id === id)?.name ?? id;
  const L = game.select('partTime.limit');
  const free = game.select('focus.time').free;
  const posts = game.select('partTime.postings').map((p) => {
    const oneDay = p.period === 'one_day';
    const burden = Object.entries(p.burden ?? {}).filter(([k, v]) => (k === 'stress' ? v >= 2 : v <= -0.5)).map(([k]) => S.post_burden[k]).filter(Boolean);
    return {
      id: p.id, ok: p.ok, icon: p.icon, name: p.name, shop: p.shop, period: periodName(p.period), oneDay,
      wage: fillLine(S.post_wage, { wage: wageText(p.wage) }),
      money: oneDay ? fillLine(S.post_pay, { pay: roughWon(p.pay) }) : fillLine(S.post_monthly, { monthly: roughWon(p.monthly) }),
      hours: fillLine(oneDay ? S.post_one_day : S.post_hours, { hours: p.hours }),
      slots: oneDay ? S.post_no_slot : fillLine(S.post_slots, { slots: p.slots }),
      until: p.until ? fillLine(S.pt_until, { date: dateText(p.until) }) : '',
      burden: burden.join(' · '),
      exp: fillLine(S.post_exp, { name: expNames[p.exp] ?? p.exp }),
      reasons: p.reasons.map((r) => partTimeReason(game, r)),
      takeLabel: fillLine(S.post_take_label, { shop: p.shop, name: p.name, period: periodName(p.period), wage: wageText(p.wage) }),
      monthlyValue: oneDay ? 0 : p.monthly,
    };
  });
  // 할 수 있는 공고 먼저, 그 안에서 월 수입 순
  posts.sort((a, b) => Number(b.ok) - Number(a.ok) || b.monthlyValue - a.monthlyValue);
  return {
    limit: fillLine(S.finder_limit, { used: L.used, hours: L.hours, free }),
    note: fillLine(S.finder_note, { slot: game.ctx.data.balance.part_time.slot_hours }),
    posts,
  };
}

// ── 진로·취업 활동(세션 7② [A]) ──
const trackName = (game, id) => game.ctx.data['defs/education'].tracks?.find((t) => t.id === id)?.name ?? id;

/** 공고·직업 요건 이유 → 문장(취업 이유 먼저, 없으면 알바와 같은 요건 문장) */
export function jobReason(game, r) {
  const S = WK(game);
  if (r.key === 'track') return fillLine(S.seek_reasons.track, { need: [].concat(r.need).map((t) => trackName(game, t)).join('·') });
  const tpl = S.seek_reasons[r.key];
  if (!tpl) return partTimeReason(game, r);
  return fillLine(tpl, {
    ...r,
    status: game.ctx.data['defs/work']?.statuses.find((s) => s.id === r.status)?.name ?? '',
    need: typeof r.need === 'number' ? roughWon(r.need) : r.need,
    have: typeof r.have === 'number' ? roughWon(r.have) : r.have,
  });
}

/** 가는 길 문구: 갈래 이름이 있으면 그 이름(대형 로펌 · 개업 …), 없으면 경로 이름 */
function routeText(game, g) {
  const R = WK(game).routes;
  return [...new Set(g.entries.map((e) => e.name ?? R[e.route] ?? e.route))].join(' · ');
}

/** 진로 카드: 꿈꾸는 직업 + 가는 길(트랙·시험·면허) + 모자란 것, 없으면 추천 */
export function careerView(game) {
  if (!game.ctx.has?.('jobs.wish')) return null;
  const age = game.state.time?.age ?? 0;
  if (age < (game.ctx.data['defs/work'].auto_wish_age ?? 16) - 2) return null; // 중학생 무렵부터
  const S = WK(game);
  const wish = game.select('jobs.wish');
  const g = wish ? game.select('jobs.guide', wish) : null;
  const route = g ? routeText(game, g) : '';
  const steps = [];
  if (g) {
    for (const t of g.tracks) {
      steps.push(fillLine(S.career_track, t));
      steps.push(t.stage === 'graduate' ? S.career_track_grad : fillLine(S.career_track_cut, { cut: t.cut }));
      if (t.license) steps.push(fillLine(S.career_license, { name: t.license }));
    }
    for (const e of g.entries) {
      if (e.exam) steps.push(fillLine(S.career_exam, { name: e.exam.name, month: e.exam.month, rate: Math.round(e.exam.pass_rate * 100) }));
      if (e.experience) steps.push(fillLine(S.career_experience, { name: e.name ?? S.routes[e.route] ?? e.route, n: e.experience }));
    }
    steps.push(fillLine(S.career_salary, { n: g.salary.toLocaleString('ko-KR') }));
  }
  return {
    wish: g ? { id: g.job, name: g.name, icon: g.icon ?? '💼' } : null,
    route,
    steps,
    need: g ? g.fails.map((f) => jobReason(game, f)) : [],
    rec: wish ? [] : game.select('jobs.recommend', 3).map((r) => ({ id: r.job, name: r.name, icon: r.icon ?? '💼' })),
  };
}

/** 꿈꾸는 직업 고르기 시트: 직업 목록(직군 순) */
export function wishList(game) {
  const fam = game.select('jobs.families');
  const order = new Map(fam.map((f, i) => [f.id, i]));
  return game.select('jobs.jobs').filter((j) => j.family !== 'transition')
    .sort((a, b) => (order.get(a.family) ?? 99) - (order.get(b.family) ?? 99))
    .map((j) => {
      const g = game.select('jobs.guide', j.id);
      return { id: j.id, name: j.name, icon: j.icon ?? '💼', family: fam.find((f) => f.id === j.family)?.name ?? '', intro: j.flavor.intro, route: routeText(game, g), salary: g.salary };
    });
}

const lvl = (arr, i) => arr[Math.max(0, Math.min(arr.length - 1, i))];

/** 취업 활동 카드(자격 없고 기록도 없으면 null) */
export function seekView(game) {
  if (!game.ctx.has?.('jobs.seekStatus')) return null;
  const S = WK(game);
  const sk = game.select('jobs.seekStatus');
  const seek = game.select('jobs.seek');
  const prep = game.select('jobs.prep');
  if (!sk.ok && !prep && !seek.offers.length && !seek.pending) return null;
  const lines = [];
  if (sk.kind === 'seeker' && seek.months >= 1) lines.push(fillLine(S.seek_months, { n: Math.floor(seek.months) }));
  const season = game.select('jobs.season');
  if (season?.open) lines.push(fillLine(S.seek_season_open, { name: game.ctx.data.balance.jobs.entry.seasons.find((x) => x.month === game.state.time.date.month)?.name ?? '', applied: season.applied, max: season.max, date: dateText(season.results) }));
  else if (season?.next && sk.ok) lines.push(fillLine(S.seek_season_next, { date: dateText(season.next) }));
  let prepLine = null;
  if (prep) {
    prepLine = fillLine(S.seek_prep, { exam: prep.exam, months: Math.floor(prep.months), level: Math.round(prep.level * 100), tries: prep.tries });
  }
  const ref = seek.referral;
  if (ref) lines.push(fillLine(S.seek_referral, { who: game.ctx.has('npc.brief') ? game.select('npc.brief', ref.npc)?.name ?? '' : '', date: dateText(ref.until) }));
  const cur = game.select('jobs.card');
  // 이직하면 직급·연차가 어떻게 되는지(S7-16): 같은 직업 경력 제안은 이어 가고, 다른 직업·공채 신입은 처음부터
  const prev = game.select('jobs.job') ?? game.select('jobs.past')?.at(-1) ?? null;
  const startLine = (p) => (!prev ? null : p.rank && prev.job === p.job ? S.seek_offer_carry ?? null : S.seek_offer_reset ?? null);
  const offers = seek.offers.map((o) => ({
    start: startLine(o.posting),
    id: o.posting.id, icon: o.posting.icon ?? '💼', name: o.posting.name, employer: o.posting.employer_name,
    salary: fillLine(o.scout && S.post_salary_offer ? S.post_salary_offer : S.post_salary, { n: (o.posting.salary ?? 0).toLocaleString('ko-KR') }),
    until: fillLine(cur && S.seek_offer_until_stay ? S.seek_offer_until_stay : S.seek_offer_until, { date: dateText(o.until) }),
    // 지금 직장이 있으면 비교(이직 제안 — 비교 카드)
    compare: cur && S.seek_offer_compare ? fillLine(S.seek_offer_compare, { employer: cur.employer, rank: cur.rank, from: cur.salary.toLocaleString('ko-KR'), to: (o.posting.salary ?? 0).toLocaleString('ko-KR') }) : null,
    acceptLabel: fillLine(S.seek_accept_label, { employer: o.posting.employer_name, name: o.posting.name }),
    declineLabel: fillLine(S.seek_decline_label, { employer: o.posting.employer_name, name: o.posting.name }),
  }));
  const pending = seek.pending ? fillLine(S.seek_pending, { employer: seek.pending.posting.employer_name, name: seek.pending.posting.name, date: dateText(seek.pending.start) }) : null;
  const results = seek.results.slice(-3).reverse().map((r) => {
    const j = game.select('jobs.jobDef', r.job);
    const e = r.employer ? game.select('jobs.employer', r.employer) : null;
    return fillLine(r.pass ? S.seek_result_pass : S.seek_result_fail, { employer: e?.name ?? '', name: j?.name ?? '' });
  });
  return { lines, prep: prepLine, offers, offersHint: cur && S.seek_offers_scout ? S.seek_offers_scout : S.seek_offers, pending, results, canFind: sk.ok };
}

/**
 * 일 찾기(세션 7④): 직장 공고·아르바이트 두 갈래 — 갈 수 있으면 열기, 아니면 잠긴 이유. 진로 칸(초점 '진로') 안내.
 * → { visible, rows: [{ id: 'jobs'|'part_time', icon, title, hint, ok, why }], career } — visible: 일 찾기를 보일 나이(진로 활동이 보이기 시작하는 때)
 */
export function findWorkView(game) {
  if (!game.ctx.has?.('jobs.seekStatus')) return null;
  const S = WK(game);
  const F = S.find;
  const age = game.state.time?.age ?? 0;
  const show = game.ctx.data['defs/focus'].activities.find((a) => a.career === 'explore')?.show;
  const visible = show ? game.check(show) : age >= 13;
  const sk = game.select('jobs.seekStatus');
  const jobWhy = sk.ok ? null
    : sk.reason === 'student' ? F.lock_student
      : !sk.status || sk.reason === 'young' ? F.lock_young
        : jobReason(game, { key: 'seek', status: sk.status });
  const pt = game.ctx.has('partTime.eligible') ? game.select('partTime.eligible') : { ok: false, reason: 'young' };
  const ptWhy = pt.ok ? null : partTimeReason(game, { key: pt.reason, status: pt.status });
  return {
    visible,
    rows: [
      { id: 'jobs', icon: '🏢', title: F.jobs, hint: F.jobs_hint, ok: sk.ok, why: jobWhy },
      { id: 'part_time', icon: '🧾', title: F.part_time, hint: F.part_time_hint, ok: pt.ok, why: ptWhy },
    ],
    career: F.career_hint,
  };
}

/** 공고 비교 카드: 연봉·근무 강도·거리·안정성·합격 가능성 */
export function jobPostingsView(game) {
  const S = WK(game);
  const styles = game.ctx.data['defs/work'].work_styles;
  const posts = game.select('jobs.postings').map((p) => {
    const route = S.routes[p.route] ?? p.route;
    const action = S.post_apply[p.route] ?? S.post_apply.open_recruit;
    const cap = p.route === 'startup' ? game.select('jobs.capital', p.job, p.entry) : null;
    return {
      id: p.id, ok: p.ok, route: p.route, routeName: route, icon: p.icon, name: p.name, employer: p.employer_name || '',
      dept: p.dept ?? '',
      salary: fillLine(S.post_salary, { n: (p.salary ?? 0).toLocaleString('ko-KR') }),
      style: styles.find((w) => w.id === p.work_style)?.name ?? '',
      distance: p.city ? lvl(S.post_distance, p.distance) : '',
      stability: lvl(S.post_stability, p.stability >= 0.95 ? 2 : p.stability >= 0.85 ? 1 : 0),
      chance: p.chance_level == null ? '' : fillLine(S.post_chance_line, { level: lvl(S.post_chance, p.chance_level) }),
      capital: cap ? fillLine(S.post_capital, { need: roughWon(cap.need), own: roughWon(cap.own), family: roughWon(cap.family), loan: roughWon(cap.loan) }) : '',
      action,
      reasons: p.reasons.map((r) => jobReason(game, r)),
      applyLabel: fillLine(S.post_apply_label, { employer: p.employer_name || route, name: p.name, route, salary: (p.salary ?? 0).toLocaleString('ko-KR'), action }),
      salaryValue: p.salary ?? 0,
    };
  });
  const rank = { open_recruit: 0, exam: 1, license: 0, scout: 0, startup: 2, instant: 3 };
  posts.sort((a, b) => Number(b.ok) - Number(a.ok) || rank[a.route] - rank[b.route] || b.salaryValue - a.salaryValue);
  return { note: S.post_note, posts };
}


/** 생활 결과 장면(세션 7③): { kind, emoji, title, text } | null — 문구는 scenes.life */
export function lifeScene(game, e) {
  const S = scenes(game).life;
  if (!S) return null;
  const T = S[`${e.type}.${e.id}`] ?? S[e.type];
  if (!T) return null;
  const data = game.ctx.data;
  const won = (n) => (n == null ? '' : roughWon(n));
  const cityName = data['defs/regions'].cities.find((c) => c.id === e.city)?.name ?? '';
  const typeName = data['defs/housing']?.types.find((t) => t.id === e.home_type)?.name ?? '';
  const kindName = data['defs/military']?.kinds.find((k) => k.id === e.kind)?.name ?? '';
  const vars = {
    ...e, deposit: won(e.deposit), rent: won(e.rent), price: won(e.price), monthly: won(e.monthly), city: cityName, home_type: typeName,
    first_text: e.first ? S.first_text ?? '' : '', kind_text: S.kinds?.[e.kind] ?? '', kind_name: kindName,
    start_text: e.start ? `${e.start.year}년 ${e.start.month}월` : '',
  };
  // 가족(세션 8-1): 끝이 _won인 금액은 '1억 4,000만 원' 꼴, 누가 청혼했는지·위자료 줄
  for (const [k, v] of Object.entries(e)) if (k.endsWith('_won') && typeof v === 'number') vars[k] = roughWon(v);
  if (e.type === 'family_proposal') vars.by_text = fillLine(S[e.by === 'hero' ? 'by_hero' : 'by_partner'] ?? '', vars);
  if (e.type === 'family_divorced') vars.alimony_text = e.alimony_won ? fillLine(S[e.fault === 'hero' ? 'alimony_pay' : 'alimony_get'] ?? '', vars) : '';
  return { kind: T.kind ?? 'moment', iconId: `life.${e.type}`, emoji: T.emoji ?? '🏠', title: fillLine(T.title, vars), text: T.text ? fillLine(T.text, vars) : '' };
}

/** 직업 결과 장면(세션 7②): { kind: 'moment'|'notice', emoji, title, text } | null — 문구는 scenes.jobs */
export function jobScene(game, e) {
  const S = scenes(game).jobs;
  if (!S) return null;
  const T = S[e.type === 'job_result' || e.type === 'job_exam' || e.type === 'edu_license' ? `${e.type}.${e.id}` : e.type];
  if (!T) return null;
  const won = (n) => (n == null ? '' : roughWon(n));
  const vars = { ...e, pay: won(e.pay), salary: won(e.salary), amount: won(e.amount), grade: e.grade ?? '', reason: S.reasons?.[e.reason] ?? '', where: e.city_changed ? S.transfer_city : S.transfer_same };
  return { kind: T.kind ?? 'moment', iconId: `jobs.${e.type}`, emoji: T.emoji ?? '💼', title: fillLine(T.title, vars), text: T.text ? fillLine(T.text, vars) : '' };
}

/** 사람 탭 '우리 가족'(세션 8-1): { title, partner, stageText, prep: { rows, date, total }, rows, modes, history } | null — 문구는 scenes.people.our_family */
export function familyPanel(game) {
  const F = scenes(game).people?.our_family;
  if (!F || !game.ctx.has('marriage.status')) return null;
  const st = game.select('marriage.status');
  const hist = game.select('marriage.history').filter((x) => F.history_kinds[x.kind]);
  if (!st.stage && !hist.length) return null;
  const won = (n) => roughWon(Math.max(0, Math.round(n)));
  const out = { title: F.title, partner: st.partner, stageText: '', prep: null, rows: [], modes: null, history: [] };
  if (st.partner) {
    const name = game.select('npc.brief', st.partner)?.name ?? '';
    const years = st.stage === 'cohabit' ? Math.floor((game.state.time.date.year - (game.state.marriage.cohabit_since?.year ?? game.state.time.date.year))) : st.years;
    out.stageText = fillLine(F.stage[st.stage] ?? '', { years: Math.max(1, years) });
    const prep = game.select('marriage.prep');
    if (st.stage === 'engaged' && prep) {
      out.prep = {
        title: F.prep_title, date: fillLine(F.prep_date, { date: `${prep.due.year}년 ${prep.due.month}월` }),
        total: { k: F.prep_total, v: won(prep.cost.total) },
        rows: [
          ...Object.entries(prep.split).filter(([, v]) => v > 0).map(([k, v]) => ({ k: fillLine(F.prep_split[k], { name }), v: won(v) })),
          { k: F.prep_gifts, v: `${won(prep.gifts)} · ${fillLine(F.prep_guests, { n: prep.guests })}` },
          prep.home_support > 0 ? { k: F.prep_home, v: won(prep.home_support) } : null,
        ].filter(Boolean),
      };
    }
    if (st.approval?.verdict && F.approval[st.approval.verdict]) out.rows.push({ k: '상견례', v: fillLine(F.approval[st.approval.verdict], { score: st.approval.score }) });
    if (st.stage === 'married') {
      out.modes = { label: F.income, now: st.income_mode, items: Object.entries(F.modes).map(([id, n]) => ({ id, name: n })), done: F.mode_done, blocked: fillLine(F.mode_blocked, { name }) };
      out.rows.push({ k: F.chores, v: fillLine(F.chores_text, { n: st.chores }) });
      out.rows.push({ k: F.conflict, v: st.conflict_total > 0 ? fillLine(F.conflict_text, { n: st.conflict_total, tag: game.select('marriage.tagName', st.top_tag) }) : F.conflict_none });
    }
  } else out.stageText = fillLine(F.single, { m: st.count.marriages, d: st.count.divorces });
  out.history = hist.slice(-4).reverse().map((x) => `${x.age}살 · ${x.name} · ${F.history_kinds[x.kind]}`);
  return out;
}
