// 턴 연출: 다음 턴 → (장 전환) → 기간 카드(여러 주를 넘겼으면 요약 카드 한 장) → 일정·이정표·사람
//   → 이벤트(상황 → 선택지 → 성공/실패 결과 + 변화) → 성장 결과 카드. 탭으로 넘긴다.
// "턴 연출 줄이기"면 연출을 건너뛰고 큰 변화만 토스트로 알린다(이벤트 선택은 그래도 받는다).
// 무엇을 보여줄지는 src/narration/present.js가 정하고, 여기서는 그리기만 한다.
import { h, icon, bar, num, delta, fullscreen, choiceScreen, toast } from './components/index.js';
import {
  intSnapshot, periodTitle, periodLine, focusLine, personAvatarId, eventCard, eventOutcome, relSnapshot, eventChanges, quietLine,
  planTurn, forwardSummary, educationScene, peopleDigest, choiceBefore, choiceNotes,
} from '../narration/present.js';
import { openPerson } from './tabs/people.js';

/** 장 타이틀 카드 */
export function chapterScene(ch) {
  return fullscreen(
    { cls: 'chapter', bg: `chapter.${ch.id}`, label: `${ch.kicker ?? `제${ch.no}장`} ${ch.title}` },
    h('div', { class: 'fs-kicker' }, ch.kicker ?? `제${ch.no}장`),
    h('div', { class: 'fs-title' }, ch.title),
    ch.text ? h('div', { class: 'fs-text' }, ch.text) : null,
  );
}

/** 짧은 순간(생일·입학·졸업 등) */
export function momentScene({ iconId, emoji, title, text, also = [] }) {
  return fullscreen(
    { cls: 'moment', label: [title, ...also.map((a) => a.title)].join(' · ') },
    h('div', { class: 'fs-big' }, icon(iconId ?? '', { fallback: emoji })),
    h('div', { class: 'fs-title' }, title),
    text ? h('div', { class: 'fs-text' }, text) : null,
    ...alsoList(also),
  );
}

/** 같은 계기로 합친 장면(생일 + 첫 생일 이정표 …) */
const alsoList = (also = []) =>
  also.length ? [h('ul', { class: 'moment-also' }, ...also.map((a) => h('li', {}, h('span', { 'aria-hidden': 'true' }, `${a.emoji} `), h('b', {}, a.title), a.text ? h('span', { class: 'hint' }, ` — ${a.text}`) : null)))] : [];

/** 기간 카드 */
export function periodScene(app, t) {
  const { game } = app;
  const acts = t.focus?.slots ?? [];
  const uniq = [...new Set(acts)].filter((id) => !id.startsWith('person:'));
  return fullscreen(
    { cls: 'period', label: '이번 기간' },
    h(
      'div',
      { class: 'scene-card' },
      h('div', { class: 'when' }, `${periodTitle(t.period, game.ctx.data)} · ${t.period.age}살`),
      h('div', { class: 'line' }, periodLine(game, t.turn)),
      h('div', { class: 'acts' }, ...uniq.map((id) => icon(`activity.${id}`, { fallback: game.ctx.data['defs/focus'].activities.find((a) => a.id === id)?.icon })), h('span', {}, focusLine(game, t.focus))),
    ),
  );
}

/** 변화 목록(카운트업 + 막대 채움): 결과 카드·이벤트 결과·요약 카드 공용 */
function changeList(items, keyPrefix = 'res') {
  return h(
    'div',
    { class: 'result-list' },
    ...items.map((d) => {
      const max = d.kind === 'height' ? 200 : 100;
      const k = `${keyPrefix}-${d.id}`;
      const v = (x) => (d.kind === 'relation' ? Math.abs(x) : x);
      // 이전 값을 먼저 기억시킨 뒤 새 값으로 그려 막대·숫자가 움직이게 한다
      bar({ key: k, value: v(d.from), max });
      num({ key: k, value: d.from });
      return h(
        'div',
        { class: `result-item${d.kind === 'relation' ? ' rel' : ''}` },
        h('span', { class: 'nm' }, `${d.icon ? `${d.icon} ` : ''}${d.name}`),
        num({ key: k, value: d.to, format: (n) => `${n}${d.unit ?? ''}` }),
        delta(d.delta, { good: d.good }),
        bar({ key: k, value: v(d.to), max, cls: d.good === false ? (d.delta > 0 ? 'neg' : 'pos') : d.to < 0 ? 'neg' : '' }),
      );
    }),
  );
}

/** 성장 결과 카드: 눈에 띄는 변화 최대 N개 */
export function resultScene(app, items, { last = false } = {}) {
  const cfg = app.data.scenes.result;
  return fullscreen(
    { cls: 'result', label: '성장 결과', skip: !last }, // 마지막 장면(요약)엔 '요약으로'가 없다
    h(
      'div',
      { class: 'scene-card' },
      h('div', { class: 'when' }, '이번에 달라진 것'),
      items.length ? changeList(items) : h('p', { class: 'result-quiet' }, cfg.quiet_line ?? ''),
    ),
  );
}

/** 건너뛰기 요약 카드: "3주가 조용히 지나갔다" + 기간 + 한 일 + 변화(결과 카드를 겸한다) */
export function quietScene(app, t, items) {
  const { game } = app;
  return fullscreen(
    { cls: 'quiet', label: '조용히 지나간 시간' },
    h(
      'div',
      { class: 'scene-card' },
      h('div', { class: 'when' }, `${periodTitle(t.period, game.ctx.data)} · ${t.period.age}살`),
      h('div', { class: 'quiet-title' }, quietLine(game, t.period)),
      h('div', { class: 'acts' }, h('span', {}, focusLine(game, t.focus))),
      items.length ? changeList(items, 'quiet') : null,
    ),
  );
}

const L = (app) => app.data.scenes.lines;
const eventIcon = (game, npc, ic) => (npc ? icon(personAvatarId(game, npc), { fallback: ic ?? '✨' }) : h('span', { class: 'ev-emoji' }, ic ?? '✨'));

/** 이벤트 결과 장면: 성공/실패 연출 + 고른 것 + 결과 문장 + 변화 하이라이트 + (체인이면) 이어짐 */
export function eventResultScene(app, { npc, outcome: o, changes = [], notes = [] }) {
  const { game } = app;
  const tag = o.result === 'success' ? L(app).event_success : o.result === 'fail' ? L(app).event_fail : null;
  return fullscreen(
    { cls: `event-result${o.result ? ` ${o.result}` : ''}`, label: o.title },
    h('div', { class: 'fs-big' }, eventIcon(game, npc, o.icon)),
    tag ? h('div', { class: `ev-badge ${o.result}` }, tag) : o.cont ? h('div', { class: 'fs-kicker' }, L(app).event_cont) : null,
    h('div', { class: 'fs-title' }, o.title),
    o.choice ? h('div', { class: 'ev-choice' }, `“${o.choice}”`) : null,
    o.text ? h('div', { class: 'fs-text' }, o.text) : null,
    // 그 선택으로 바뀐 관계(연애 단계·양다리·함께 다시 만난 사람·부탁 결과) — review-6.5 A-01·A-02·A-04
    notes.length ? h('ul', { class: 'ev-notes' }, ...notes.map((t) => h('li', {}, t))) : null,
    changes.length ? h('div', { class: 'scene-card ev-changes' }, changeList(changes, `ev-${o.title}`)) : null,
    o.next ? h('div', { class: 'ev-next' }, L(app).event_next) : null,
  );
}

/** 이번 턴 장면 목록(계획은 present.planTurn — 밸런스 리포트의 버튼 입력 수와 같은 규칙) */
export function buildScenes(app, ctx) {
  return planTurn(app.game, ctx);
}

/** 빨리 넘기기 요약 카드: "3달이 지나갔다" + 기간 + 한 일 + 그동안 달라진 것 + 멈춘 이유. moment: 생일에 닿아 끝난 '다음 생일까지'면 생일 순간을 카드 머리에 */
export function forwardScene(app, f, items, moment = null) {
  const { game } = app;
  const sum = forwardSummary(game, f);
  const focus = [...f.entries].reverse().find((e) => e.type === 'focus_result');
  const evs = f.entries.filter((e) => e.type === 'event').map((e) => eventOutcome(game, e)).filter(Boolean);
  // 기간 전체의 사람 소식(첫 만남·재회·소개·발각) — 누르면 인물 상세(review-6.5 A-01)
  const dg = peopleDigest(game, f.entries);
  const D = game.ctx.data.scenes.people.digest ?? {};
  return fullscreen(
    { cls: 'quiet forward', label: sum.title },
    h(
      'div',
      { class: 'scene-card' },
      h('div', { class: 'when' }, sum.when),
      moment ? h('div', { class: 'ff-moment' }, h('div', { class: 'fs-title' }, `📅 ${moment.title}`), moment.text ? h('div', { class: 'fs-text' }, moment.text) : null, ...alsoList(moment.also)) : null,
      h('div', { class: 'quiet-title' }, sum.title),
      focus ? h('div', { class: 'acts' }, h('span', {}, focusLine(game, focus))) : null,
      evs.length ? h('div', { class: 'chips evts' }, ...evs.slice(-4).map((o) => h('span', { class: 'chip sm' }, `${o.icon ?? '✨'} ${o.title}`))) : null,
      items.length ? changeList(items, 'ff') : null,
      dg.rows.length
        ? h('div', { class: 'ff-people', 'data-ff-people': '' },
          h('div', { class: 'sub-title' }, D.title ?? ''),
          ...dg.rows.map((r) => h('button', { class: 'ff-person', 'data-ff-person': r.npc, onclick: () => openPerson(app, r.npc), 'aria-label': (D.open ?? '{text}').replace('{text}', r.text) },
            h('span', { 'aria-hidden': 'true' }, r.icon), h('span', {}, r.text), h('span', { class: 'chev', 'aria-hidden': 'true' }, '›'))),
          dg.more ? h('div', { class: 'hint' }, (D.more ?? '').replace('{n}', dg.more)) : null)
        : null,
      sum.notes.length ? h('ul', { class: 'ff-notes', 'data-ff-notes': '' }, ...sum.notes.map((t) => h('li', {}, t))) : null,
      h('div', { class: 'ff-stop' }, h('div', {}, sum.stopped), sum.planned ? h('div', { class: 'hint' }, sum.planned) : null),
      sum.reason ? h('div', { class: 'ff-reason' }, sum.reason) : null,
    ),
  );
}

/** 대기 중인 이벤트 전부 고르기 */
export async function pendingEvents(app, fast) {
  // 선택이 다음 선택을 부를 수 있다(합격 발표 → 전공). 빌 때까지, 선택으로 생긴 교육 장면(합격 장 카드 등)도 바로 보여 준다
  for (let guard = 0; guard < 8 && app.game.select('events.pending').length; guard++) {
    for (const p of [...app.game.select('events.pending')]) {
      const logs = [];
      const off = app.game.on('log_added', (e) => logs.push(e));
      try {
        await eventScene(app, p.uid, { fast });
      } finally {
        off();
      }
      for (const s of logs.map((e) => educationScene(app.game, e)).filter(Boolean)) {
        if (s.kind === 'notice') toast(`${s.outcome.icon} ${s.outcome.text}`);
        else if (fast) toast(s.kind === 'chapter' ? `${s.ch.kicker} · ${s.ch.title}` : `${s.emoji} ${s.title}`);
        else await (s.kind === 'chapter' ? chapterScene(s.ch) : momentScene(s));
      }
    }
  }
}

/** 연출 재생 */
export async function playTurn(app, ctx) {
  const { scenes, big } = buildScenes(app, ctx);
  const fast = ctx.fast;
  if (!fast) {
    let skipping = false; // '요약으로': 남은 장면을 건너뛰고 성장 결과(요약)만 — 이벤트 선택은 그래도 받는다
    for (const s of scenes) {
      if (s.kind === 'events') { await pendingEvents(app, false); continue; }
      if (skipping && s.kind !== 'result') continue;
      let r;
      if (s.kind === 'chapter') r = await chapterScene(s.ch);
      else if (s.kind === 'period') r = await periodScene(app, s.t);
      else if (s.kind === 'quiet') r = await quietScene(app, s.t, s.items);
      else if (s.kind === 'forward') r = await forwardScene(app, s.forward, s.items, s.moment);
      else if (s.kind === 'notice') { toast(`${s.outcome.icon ?? 'ℹ️'} ${s.outcome.text || s.outcome.title}`); continue; }
      else if (s.kind === 'moment') r = await momentScene(s);
      else if (s.kind === 'event_result') r = await eventResultScene(app, s);
      else if (s.kind === 'result') r = await resultScene(app, s.items, { last: true });
      if (r === 'skip') skipping = true;
    }
  } else {
    const ch = scenes.find((s) => s.kind === 'chapter');
    if (ch) toast(`${ch.ch.kicker ?? `제${ch.ch.no}장`} · ${ch.ch.title}`);
    const q = scenes.find((s) => s.kind === 'quiet');
    if (q) toast(quietLine(app.game, q.t.period));
    const f = scenes.find((s) => s.kind === 'forward');
    if (f) {
      const sum = forwardSummary(app.game, f.forward);
      toast(sum.reason ? `${sum.line} — ${sum.reason}` : sum.line);
      for (const t of sum.notes) toast(t);
      if (f.moment) toast(`📅 ${f.moment.title}`);
      for (const r of peopleDigest(app.game, f.forward.entries).rows.filter((x) => x.kind !== 'met')) toast(`${r.icon} ${r.text}`);
    }
    for (const s of scenes) if (s.kind === 'notice') toast(`${s.outcome.icon ?? 'ℹ️'} ${s.outcome.text || s.outcome.title}`);
    for (const s of scenes) if (s.kind === 'moment') toast(`${s.emoji ?? ''} ${s.title}`.trim());
    for (const s of scenes) if (s.kind === 'event_result') toast(`${s.outcome.icon ?? '✨'} ${s.outcome.title}`);
    await pendingEvents(app, true);
  }
  for (const d of big) toast(h('span', {}, `${d.icon ? `${d.icon} ` : ''}${d.name} `, delta(d.delta, { good: d.good })), { tone: d.good === (d.delta > 0) ? 'good' : '' });
}

/** 대기 중인 이벤트 하나: 상황 → 선택지(성공 %) → 결과(성공/실패 + 변화). 체인 다음 단계면 "이어서" + 앞 단계 제목 */
const showing = new Set(); // 화면에 떠 있는 이벤트 uid — 같은 이벤트가 두 장면으로 겹치지 않게

export async function eventScene(app, uid, { fast = false } = {}) {
  if (showing.has(uid)) return null;
  showing.add(uid);
  try {
    return await eventSceneInner(app, uid, { fast });
  } finally {
    showing.delete(uid);
  }
}

async function eventSceneInner(app, uid, { fast }) {
  const { game } = app;
  const card = eventCard(game, uid);
  if (!card) return null;
  const body = [
    h('div', { class: 'fs-big' }, eventIcon(game, card.npc, card.icon)),
    h('div', { class: `fs-kicker${card.cont ? ' cont' : ''}` }, card.cont ? L(app).event_cont : L(app).event_kicker),
    card.prevTitle ? h('div', { class: 'ev-prev' }, `← ${card.prevTitle}`) : null,
    h('div', { class: 'fs-title' }, card.title),
    h('div', { class: 'fs-text' }, card.text),
  ];
  const options = card.choices.map((c) => ({ id: c.id, text: c.text, sub: c.pct == null ? null : `성공 ${c.pct}%`, disabled: !c.available }));
  const choice = await choiceScreen({ cls: `event${card.cont ? ' cont' : ''}`, label: card.title }, body, options);
  const before = intSnapshot(game);
  const relBefore = relSnapshot(game, card.npc);
  const noteBefore = choiceBefore(game, card.npc);
  const logs = [];
  const offLog = game.on('log_added', (x) => logs.push(x));
  let r;
  try {
    r = game.dispatch('events.choose', { uid, choice });
  } finally {
    offLog();
  }
  if (!r?.ok) return r;
  await app.saveNow?.(); // 답한 직후 즉시 저장 — 결과 장면 중에 창을 닫아도 같은 이벤트를 다시 묻지 않는다
  const changes = eventChanges(game, before, intSnapshot(game), relBefore, relSnapshot(game, card.npc), card.npc);
  const notes = choiceNotes(game, card.npc, noteBefore, logs);
  const e = game.state.log.findLast((x) => x.type === 'event' && x.uid === uid);
  const o = e && eventOutcome(game, e);
  if (!o) return r;
  if (fast) {
    const tag = o.result === 'success' ? L(app).event_success : o.result === 'fail' ? L(app).event_fail : '';
    toast(`${tag ? `${tag} · ` : ''}${o.text || o.title}`, { tone: o.result === 'success' ? 'good' : '' });
    for (const t of notes) toast(t);
  } else await eventResultScene(app, { npc: card.npc, outcome: o, changes, notes });
  return r;
}
