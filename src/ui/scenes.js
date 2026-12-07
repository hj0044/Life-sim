// 턴 연출: 다음 턴 → (장 전환) → 기간 카드 → 일정·이정표 → 성장 결과 카드. 탭으로 넘긴다.
// "빠르게 보기"면 연출을 건너뛰고 큰 변화만 토스트로 알린다.
// 무엇을 보여줄지는 src/narration/present.js가 정하고, 여기서는 그리기만 한다.
import { h, icon, bar, num, delta, fullscreen, choiceScreen, toast } from './components/index.js';
import {
  intSnapshot, intDiff, highlights, bigChanges, chapterOf, groupTurns, periodTitle, periodLine, focusLine, momentOf,
  personEvent, personAvatarId, eventCard, eventOutcome,
} from '../narration/present.js';

/** 장 타이틀 카드 */
export function chapterScene(ch) {
  return fullscreen(
    { cls: 'chapter', bg: `chapter.${ch.id}`, label: `제${ch.no}장 ${ch.title}` },
    h('div', { class: 'fs-kicker' }, `제${ch.no}장`),
    h('div', { class: 'fs-title' }, ch.title),
    ch.text ? h('div', { class: 'fs-text' }, ch.text) : null,
  );
}

/** 짧은 순간(생일·입학·졸업 등) */
export function momentScene({ iconId, emoji, title, text }) {
  return fullscreen(
    { cls: 'moment', label: title },
    h('div', { class: 'fs-big' }, icon(iconId ?? '', { fallback: emoji })),
    h('div', { class: 'fs-title' }, title),
    text ? h('div', { class: 'fs-text' }, text) : null,
  );
}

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

/** 성장 결과 카드: 눈에 띄는 변화 최대 N개(카운트업 + 막대 채움) */
export function resultScene(app, items) {
  const cfg = app.data.scenes.result;
  return fullscreen(
    { cls: 'result', label: '성장 결과' },
    h(
      'div',
      { class: 'scene-card' },
      h('div', { class: 'when' }, '이번에 달라진 것'),
      items.length
        ? h(
            'div',
            { class: 'result-list' },
            ...items.map((d) => {
              const max = d.kind === 'height' ? 200 : 100;
              const k = `res-${d.id}`;
              // 이전 값을 먼저 기억시킨 뒤 새 값으로 그려 막대·숫자가 움직이게 한다
              bar({ key: k, value: d.from, max });
              num({ key: k, value: d.from });
              return h(
                'div',
                { class: 'result-item' },
                h('span', { class: 'nm' }, `${d.icon ? `${d.icon} ` : ''}${d.name}`),
                num({ key: k, value: d.to, format: (n) => `${n}${d.unit ?? ''}` }),
                delta(d.delta, { good: d.good }),
                bar({ key: k, value: d.to, max, cls: d.good === false ? (d.delta > 0 ? 'neg' : 'pos') : '' }),
              );
            }),
          )
        : h('p', { class: 'result-quiet' }, cfg.quiet_line ?? ''),
    ),
  );
}

/** 이번 턴 장면 목록을 만든다(그리기 전 단계 — 테스트·스크린샷에서도 씀) */
export function buildScenes(app, { before, beforeState, entries }) {
  const { game, data } = app;
  const out = [];
  const after = intSnapshot(game);
  const diffs = intDiff(data, before, after);
  const turns = groupTurns(entries);
  const t = turns.find((x) => x.period) ?? turns[0];

  const ch = chapterOf(game);
  if (ch && ch.id !== beforeState.chapter) out.push({ kind: 'chapter', ch });

  if (t?.period) out.push({ kind: 'period', t });
  for (const c of t?.calendars ?? []) {
    const m = momentOf(game, c);
    if (m) out.push({ kind: 'moment', iconId: `calendar.${c.id}`, emoji: '📅', ...m });
  }
  for (const turn of turns) {
    for (const m of turn.milestones) {
      const def = data.milestones.milestones.find((x) => x.id === m.id);
      out.push({ kind: 'moment', emoji: def?.icon ?? '⭐', title: def?.name ?? m.name, text: def?.desc ?? '' });
    }
  }
  // 사람: 첫 만남·관계 단계 변화·갈등·NPC 자율 사건(full인 것만 전체 화면, 한 턴 최대 max_scenes)
  const people = turns.flatMap((x) => x.people).map((e) => personEvent(game, e)).filter((ev) => ev?.full);
  for (const ev of people.slice(0, data.scenes.people.max_scenes)) {
    out.push({ kind: 'moment', person: ev.id, iconId: personAvatarId(game, ev.id), emoji: ev.icon, title: ev.title, text: ev.text });
  }
  // 이벤트: 선택 없이 지나간 것(선택지 없는 이벤트·자동 결정)은 결과 장면으로
  for (const e of turns.flatMap((x) => x.events)) {
    const o = eventOutcome(game, e);
    if (o) out.push({ kind: 'moment', person: e.npc, iconId: e.npc ? personAvatarId(game, e.npc) : '', emoji: '✨', title: o.title, text: o.text });
  }
  const items = highlights(diffs, data.scenes.result);
  if (items.length) out.push({ kind: 'result', items });
  return { scenes: out, diffs, big: bigChanges(diffs, data.scenes.result) };
}

/** 연출 재생 */
export async function playTurn(app, ctx) {
  const { scenes, big } = buildScenes(app, ctx);
  const fast = ctx.fast;
  if (!fast) {
    for (const s of scenes) {
      let r;
      if (s.kind === 'chapter') r = await chapterScene(s.ch);
      else if (s.kind === 'period') r = await periodScene(app, s.t);
      else if (s.kind === 'moment') r = await momentScene(s);
      else if (s.kind === 'result') r = await resultScene(app, s.items);
      if (r === 'skip') break;
    }
  } else {
    const ch = scenes.find((s) => s.kind === 'chapter');
    if (ch) toast(`제${ch.ch.no}장 · ${ch.ch.title}`);
    for (const s of scenes) if (s.kind === 'moment') toast(`${s.emoji ?? ''} ${s.title}`.trim());
  }
  for (const d of big) toast(h('span', {}, `${d.icon ? `${d.icon} ` : ''}${d.name} `, delta(d.delta, { good: d.good })), { tone: d.good === (d.delta > 0) ? 'good' : '' });
}

/** 대기 중인 이벤트 하나: 카드 + 선택지(성공 확률) → 고르면 결과 장면. 빠르게 보기여도 선택은 받는다 */
export async function eventScene(app, uid, { fast = false } = {}) {
  const { game } = app;
  const card = eventCard(game, uid);
  if (!card) return null;
  const body = [
    card.npc ? h('div', { class: 'fs-big' }, icon(personAvatarId(game, card.npc), { fallback: '✨' })) : null,
    h('div', { class: 'fs-kicker' }, '사건'),
    h('div', { class: 'fs-title' }, card.title),
    h('div', { class: 'fs-text' }, card.text),
  ];
  const options = card.choices.map((c) => ({ id: c.id, text: c.text, sub: c.pct == null ? null : `성공 ${c.pct}%`, disabled: !c.available }));
  const choice = await choiceScreen({ cls: 'event', label: card.title }, body, options);
  const r = game.dispatch('events.choose', { uid, choice });
  if (!r?.ok) return r;
  const e = game.state.log.findLast((x) => x.type === 'event' && x.uid === uid);
  const o = e && eventOutcome(game, e);
  if (o?.text) {
    const tag = o.result === 'success' ? '성공' : o.result === 'fail' ? '실패' : '';
    if (fast) toast(`${tag ? `${tag} · ` : ''}${o.text}`, { tone: o.result === 'success' ? 'good' : '' });
    else await momentScene({ iconId: card.npc ? personAvatarId(game, card.npc) : '', emoji: o.result === 'fail' ? '💧' : '✨', title: tag ? `${o.title} — ${tag}` : o.title, text: o.text });
  }
  return r;
}
