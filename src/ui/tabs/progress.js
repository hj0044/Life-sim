// 진행 탭: 상태 3종, 최근 턴 카드, (하단 고정) 초점 바 + 다음 턴.
import { h, icon, card, bar, num, chip, sheet } from '../components/index.js';
import { groupTurns, periodTitle, focusLine, momentOf, personEvent, personAvatarId, eventOutcome, quietLine, eventCard, fillLine, minorTurnCard, forwardEndLine, personName } from '../../narration/present.js';
import { focusBar } from '../focusbar.js';
import { openPerson } from './people.js';
import { openEventDetail } from '../event-detail.js';
import { findWorkButton } from '../work.js';

const FEED_TURNS = 6;
const eventTitle = (app, p) => eventCard(app.game, p.uid)?.title ?? '';

export function statusRow(app, keyPrefix = 'st') {
  const { game } = app;
  return h(
    'div',
    { class: 'status-row' },
    ...game.ctx.data['defs/status'].status.map((d) => {
      const v = Math.round(game.select('status.value', d.id));
      const bad = d.good ? v < 30 : v > 70;
      return h(
        'div',
        { class: 'status', title: d.name },
        h('span', { class: 'lbl' }, `${d.icon} ${d.name}`),
        num({ key: `${keyPrefix}-${d.id}`, value: v }),
        bar({ key: `${keyPrefix}-${d.id}`, value: v, cls: bad ? 'neg' : d.good ? 'pos' : 'warn' }),
      );
    }),
  );
}

/** 지난 턴 요약 카드(진행 탭·기록 탭 공용) */
export function turnCard(app, t, { latest = false } = {}) {
  const { game } = app;
  const data = game.ctx.data;
  const evts = t.calendars;
  const people = t.people.map((e) => personEvent(game, e)).filter(Boolean);
  const events = (t.events ?? []).map((e) => ({ e, o: eventOutcome(game, e) })).filter((x) => x.o);
  const quiet = quietLine(game, t.period);
  const L = data.scenes.lines;
  // 작은 턴(변화 작고 순간·이벤트 없음 — balance.pacing.minor_turn): 기록 한 줄
  if (!latest && minorTurnCard(game, t)) {
    return h('div', { class: 'turn-line' }, h('span', { class: 'when' }, `${periodTitle(t.period, data)} · ${t.period.age}살`), h('span', { class: 'line' }, quiet ?? (t.focus ? focusLine(game, t.focus) : L.free)));
  }
  return card(
    { cls: `turn-card${latest ? ' latest' : ''}${quiet ? ' quiet' : ''}` },
    h('div', { class: 'when' }, t.period ? `${periodTitle(t.period, data)} · ${t.period.age}살` : t.born ? '탄생' : ''),
    quiet ? h('div', { class: 'line quiet-line' }, `${quiet}.`) : null,
    t.focus ? h('div', { class: quiet ? 'acts' : 'line' }, focusLine(game, t.focus)) : t.born ? h('div', { class: 'line' }, '세상에 태어났다.') : null,
    t.focus && Object.keys(t.focus.gains ?? {}).length
      ? h('div', { class: 'acts' }, gainNames(app, t.focus.gains))
      : null,
    evts.length || t.milestones.length || people.length || events.length
      ? h(
          'div',
          { class: 'chips evts' },
          ...events.map(({ e, o }) =>
            chip({
              cls: `sm event${o.result ? ` ${o.result}` : ''}`,
              emoji: o.icon ?? '✨',
              text: `${o.title}${o.result === 'success' ? ` · ${L.event_success}` : o.result === 'fail' ? ` · ${L.event_fail}` : ''}`,
              onclick: () => openEventDetail(app, e), // 사건 상세(선택·판정·변화·관련 인물)
              label: `${o.title} 사건 상세`,
            }),
          ),
          ...evts.map((c) => chip({ cls: 'sm', iconId: `calendar.${c.id}`, emoji: '📅', text: momentOf(game, c)?.title ?? c.name })),
          ...t.milestones.map((m) => chip({ cls: 'sm accent', emoji: msIcon(app, m.id), text: m.name })),
          ...people.map((ev) => chip({ cls: 'sm person', iconId: personAvatarId(game, ev.id), emoji: ev.icon, text: ev.title, onclick: () => openPerson(app, ev.id), label: `${ev.title} — ${personName(game, ev.id)} 인물 상세` })),
        )
      : null,
  );
}

const msIcon = (app, id) => app.data.milestones.milestones.find((m) => m.id === id)?.icon ?? '⭐';

// 한 턴의 성장은 대부분 1 미만이라 숫자 대신 "무엇이 자랐는지"만 ▲로 보여준다
function gainNames(app, gains) {
  const names = Object.fromEntries(app.data['defs/stats'].stats.map((s) => [s.id, s.name]));
  const top = Object.entries(gains).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]).slice(0, 3);
  return top.length ? `${top.map(([id]) => names[id] ?? id).join(' · ')} ▲` : '';
}

/** 여러 턴 진행 메뉴: 중요 순간까지 / 한 학기·3개월(유아기엔 실제 단위 '1년') / 다음 생일까지. 옵션마다 예상 종료(UI_RULES 4). 초점은 지금 그대로 */
export function openForwardMenu(app) {
  const L = app.data.scenes.lines;
  const birthday = app.game.select('pacing.birthdayRule');
  // 한 턴이 기간보다 길어 실제 단위로 바뀐 '1년 진행'이 '다음 생일까지'와 같은 날에 끝나면 겹치는 옵션이라 숨긴다(UI_RULES 4)
  const same = (a, b) => a && b && a.year === b.year && a.month === b.month && a.day === b.day;
  const spanRule = app.game.select('pacing.spanRule');
  const span = spanRule?.adjusted && birthday && same(app.game.select('pacing.expectedEnd', 'span')?.date, app.game.select('pacing.expectedEnd', 'birthday')?.date) ? null : spanRule;
  const go = (mode) => {
    close();
    app.forward(mode);
  };
  const opt = (mode, emoji, title, sub) =>
    h(
      'button',
      { class: 'menu-item ff-opt', onclick: () => go(mode), 'data-ff': mode, 'aria-label': `${title}. ${forwardEndLine(app.game, mode)}` },
      h('span', { class: 'ic', 'aria-hidden': 'true' }, emoji),
      h('span', {}, h('b', {}, title), h('div', { class: 'ff-end' }, forwardEndLine(app.game, mode)), h('div', { class: 'hint' }, sub)),
    );
  const close = sheet(
    L.ff_sheet_title ?? '여러 턴 진행',
    h(
      'div',
      { class: 'menu-list' },
      opt('moment', '⏭', L.ff_moment ?? '중요 순간까지', L.ff_moment_hint ?? ''),
      span ? opt('span', '⏩', fillLine(L.ff_span ?? '{label} 진행', { label: span.label }), L.ff_span_hint ?? '') : null,
      birthday ? opt('birthday', '🎂', fillLine(L.ff_birthday ?? '{label}', { label: birthday.label }), L.ff_birthday_hint ?? '') : null,
      h('p', { class: 'hint' }, L.ff_note ?? ''),
    ),
    { cls: 'ff-sheet' },
  );
}

export default {
  id: 'progress',
  label: '진행',
  order: 10,
  icon: () => icon('tab.progress'),
  render(app) {
    const { game } = app;
    const turns = groupTurns(game.state.log).filter((t) => t.period || t.born).slice(-FEED_TURNS).reverse();
    return h(
      'div',
      { class: 'feed' },
      card({ cls: 'flat' }, statusRow(app)),
      turns.length ? turns.map((t, i) => turnCard(app, t, { latest: i === 0 })) : h('p', { class: 'feed-empty' }, '아래 “다음 턴”을 눌러 인생을 시작하세요.'),
    );
  },
  dock(app) {
    const pending = app.game.select('events.pending');
    // 선택을 기다리는 이벤트가 있으면 '다음 턴' 대신 그 선택 이어하기(턴은 엔진도 막는다)
    const next = pending.length
      ? h('button', { class: 'next-btn pending', onclick: () => app.playEvents(), disabled: app.busy || null, 'data-pending': pending.length, 'data-primary': '' }, `선택 이어하기 ▶ ${eventTitle(app, pending[0])}`)
      : h(
          'div',
          { class: 'next-row' },
          h('button', { class: 'next-btn', onclick: () => app.step(), disabled: app.busy || null, 'data-primary': '' }, app.busy ? '진행 중…' : '다음 턴 ▶'),
          h('button', { class: 'ff-btn', onclick: () => app.forward('moment'), disabled: app.busy || null, 'aria-label': app.data.scenes.lines.ff_moment, 'data-ff': 'go' }, h('span', { 'aria-hidden': 'true' }, '⏭'), h('span', { class: 'ff-lbl' }, app.data.scenes.lines.ff_moment)),
          h('button', { class: 'ff-more', onclick: () => openForwardMenu(app), disabled: app.busy || null, 'aria-label': `${app.data.scenes.lines.ff_sheet_title} 옵션`, 'aria-haspopup': 'dialog', 'data-ff': 'menu' }, '▾'),
        );
    // 일 찾기 바로가기(세션 7④): 진로를 고민할 나이부터 초점 바 옆에
    const find = findWorkButton(app, { cls: 'chip act find-work-btn' });
    return h('div', { style: { display: 'grid', gap: 'var(--s-2)' } }, focusBar(app), find ? h('div', { class: 'dock-extra' }, find) : null, next);
  },
};
