// 진행 탭: 상태 3종, 최근 턴 카드, (하단 고정) 초점 바 + 다음 턴.
import { h, icon, card, bar, num, chip } from '../components/index.js';
import { groupTurns, periodTitle, focusLine, momentOf, personEvent, personAvatarId, eventOutcome, quietLine } from '../../narration/present.js';
import { focusBar } from '../focusbar.js';
import { openPerson } from './people.js';

const FEED_TURNS = 6;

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
              onclick: e.npc ? () => openPerson(app, e.npc) : null,
            }),
          ),
          ...evts.map((c) => chip({ cls: 'sm', iconId: `calendar.${c.id}`, emoji: '📅', text: momentOf(game, c)?.title ?? c.name })),
          ...t.milestones.map((m) => chip({ cls: 'sm accent', emoji: msIcon(app, m.id), text: m.name })),
          ...people.map((ev) => chip({ cls: 'sm person', iconId: personAvatarId(game, ev.id), emoji: ev.icon, text: ev.title, onclick: () => openPerson(app, ev.id) })),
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
    return h(
      'div',
      { style: { display: 'grid', gap: 'var(--s-2)' } },
      focusBar(app),
      h('button', { class: 'next-btn', onclick: () => app.step(), disabled: app.busy || null }, '다음 턴 ▶'),
    );
  },
};
