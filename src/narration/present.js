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
import { daysBetween, birthdayIn } from '../engine/core/dates.js';
import { validateData } from '../engine/core/data.js';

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
      result: {
        type: 'object',
        required: ['max', 'stat_weight', 'toast_stat', 'toast_status'],
        properties: { max: { type: 'integer', min: 1 }, stat_weight: { type: 'number' }, toast_stat: { type: 'number' }, toast_status: { type: 'number' }, quiet_line: { type: 'string' } },
      },
      lines: { type: 'object', values: { type: 'string' } },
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
const PEOPLE_LOGS = { npc_met: 'met', relation_stage: 'stage', relation_conflict: 'conflict', npc_event: 'npc_event' };

/** 로그 항목들을 턴 단위로 묶는다: [{ turn, period, calendars, focus, milestones, people, events }] */
export function groupTurns(entries) {
  const turns = new Map();
  for (const e of entries) {
    if (!turns.has(e.turn)) turns.set(e.turn, { turn: e.turn, period: null, calendars: [], focus: null, milestones: [], people: [], events: [], born: null });
    const t = turns.get(e.turn);
    if (PEOPLE_LOGS[e.type]) t.people.push(e);
    else if (e.type === 'period') t.period = e;
    else if (e.type === 'calendar') t.calendars.push(e);
    else if (e.type === 'focus_result') t.focus = e;
    else if (e.type === 'milestone') t.milestones.push(e);
    else if (e.type === 'born') t.born = e;
    else if (e.type === 'event') t.events.push(e);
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
    avatar: personAvatarId(game, id),
    label: game.select('relations.label', id) ?? '',
    role: game.select('npc.role', id)?.name ?? '',
    moved: !!b?.life?.moved,
    axes: ['intimacy', 'trust', 'romance'].map((k) => ({ id: k, value: Math.round(r?.[k] ?? 0) })),
    showRomance: (game.select('npc.role', id)?.axes ?? []).includes('romance') && (r?.romance ?? 0) !== 0,
    ...personBlurb(game, id),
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
    npc_event: [`npc_event.${e.variant ?? e.id}`],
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
  };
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
  return { key, id: personId, icon: ic, title: fillLine(tpl.title, vars), text: fillLine(tpl.text ?? '', vars), full: !!full, age: e.age };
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

/** 소속 표시는 기관 이름으로, 성인 직장·무직은 일반 구분명으로 표시한다. */
export function affiliationLabel(game, id, { classroom = false } = {}) {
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
function eventVars(game, npc) {
  return { npc: npc ? personName(game, npc) : '', name: game.select('profile.name') ?? '' };
}

/** 대기 중인 이벤트 카드: { uid, id, title, text, npc, choices:[{ id, text, available, pct }] } */
export function eventCard(game, uid) {
  const p = game.select('events.pending').find((x) => x.uid === uid);
  const def = p && game.select('events.def', p.id);
  if (!def) return null;
  const vars = eventVars(game, p.npc);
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
    icon: def.icon ?? null, cont: def.start === false, next: !!(c ? out?.next : def.next), album: !!def.album,
  };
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

/** 가정환경 요약 줄 [{ k, v }] — 확인 화면·나 탭 공통 */
export function familyLines(game) {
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
  const lines = [
    { k: '출생지', v: `${prov} ${city?.name ?? ''}`.trim() },
    { k: '집안 형편', v: `${income} · 월 ${won(f.monthly_income)}` },
    { k: '자산', v: `순자산 ${won(f.net_assets)}${f.debt ? ` · 빚 ${won(f.debt)}` : ''}` },
    { k: '집', v: `${name(H.housing.types, f.housing)}${f.housing === 'villa' || f.housing === 'house' ? `(${name(H.housing.tenures, f.tenure)})` : ''}` },
    { k: '가족', v: `${members.join(' · ') || '없음'}${S.younger && S.younger > members.filter((m) => /동생/.test(m)).length ? ' · 동생 예정' : ''}` },
    { k: '부모', v: game.select('family.parents').map((p) => `${personName(game, p.id)} ${p.job}`).join(' · ') || '조부모 손에서 자람' },
    { k: '양육·분위기', v: `${name(H.parenting, f.parenting)} · ${name(H.mood, f.mood)} · 돌봄 ${name(H.care, f.care)}${f.dual_income ? ' · 맞벌이' : ''}` },
    { k: '기타', v: [name(H.constitution, f.constitution), f.pet ? name(H.pets.list, f.pet) : null, f.class !== 'normal' ? name(H.classes, f.class) : null].filter(Boolean).join(' · ') },
  ];
  if (game.select('family.setup')?.mode === 'free') lines.push({ k: '모드', v: data.scenes.creation.free_badge });
  return lines;
}
