// 기록 탭 = 인생 앨범: 이정표 카드 + 해마다의 성장 카드 + 최근 턴 카드를 시간 역순 타임라인으로.
// 이정표 정의는 data/milestones.json(조건식), 기록은 milestones 시스템(state.milestones)이 남긴다.
import { h, icon, card, delta } from '../components/index.js';
import { groupTurns, ROUND } from '../../narration/present.js';
import { toJD } from '../../engine/core/dates.js';
import { formats } from '../../narration/narrate.js';
import { turnCard } from './progress.js';

const RECENT_TURNS = 12;

function yearCard(app, prev, cur) {
  const { data } = app;
  const ups = data['defs/stats'].stats
    .map((s) => ({ s, d: ROUND.stat(cur.stats[s.id]) - ROUND.stat(prev.stats[s.id]) }))
    .filter((x) => x.d > 0)
    .sort((a, b) => b.d - a.d)
    .slice(0, 3);
  const dh = ROUND.height(cur.height) - ROUND.height(prev.height);
  const fav = Object.entries(cur.focus ?? {}).sort((a, b) => b[1] - a[1])[0];
  const favDef = fav ? data['defs/focus'].activities.find((a) => a.id === fav[0]) : null;
  return card(
    { cls: 'year-card' },
    h('div', { class: 'card-head' }, h('span', { class: 'year-title' }, `${cur.age}살`), h('span', { class: 'card-sub' }, formats.short(cur.date))),
    h(
      'div',
      { class: 'ups' },
      ...ups.map((x) => h('span', {}, `${x.s.name} `, delta(x.d))),
      dh > 0 ? h('span', {}, '키 ', delta(dh, { unit: 'cm' })) : null,
      !ups.length && dh <= 0 ? h('span', { class: 'hint' }, '조용히 지나간 한 해') : null,
    ),
    favDef ? h('div', { class: 'card-tail' }, '가장 많이 한 것 ', icon(`activity.${favDef.id}`, { fallback: favDef.icon }), ` ${favDef.name}`) : null,
  );
}

function msCard(app, rec) {
  const def = app.data.milestones.milestones.find((m) => m.id === rec.id);
  return card(
    { cls: 'ms-card' },
    h('span', { class: 'ic' }, def?.icon ?? '⭐'),
    h('div', {}, h('div', { class: 'ms-name' }, def?.name ?? rec.id), h('div', { class: 'ms-desc' }, `${rec.age}살 · ${formats.short(rec.date)}${def?.desc ? ` — ${def.desc}` : ''}`)),
  );
}

export default {
  id: 'album',
  label: '기록',
  order: 40,
  icon: () => icon('tab.album'),
  render(app) {
    const { game } = app;
    const achieved = game.select('milestones.achieved');
    const years = game.select('milestones.years');
    const items = [];
    for (const rec of achieved) items.push({ jd: toJD(rec.date), w: 2, cls: 'ms', el: () => msCard(app, rec) });
    for (let i = 1; i < years.length; i++) items.push({ jd: toJD(years[i].date), w: 1, cls: 'year', el: () => yearCard(app, years[i - 1], years[i]) });
    const turns = groupTurns(game.state.log).filter((t) => t.period).slice(-RECENT_TURNS);
    for (const t of turns) items.push({ jd: toJD(t.period.to), w: 0, cls: 'turn', el: () => turnCard(app, t) });
    items.sort((a, b) => b.jd - a.jd || b.w - a.w);

    return h(
      'div',
      { style: { display: 'grid', gap: 'var(--s-3)' } },
      card(
        { cls: 'flat' },
        h(
          'div',
          { class: 'album-head' },
          h('div', {}, h('b', {}, game.select('time.age')), h('span', {}, '살')),
          h('div', {}, h('b', {}, achieved.length), h('span', {}, '이정표')),
          h('div', {}, h('b', {}, Math.max(0, years.length - 1)), h('span', {}, '지나온 해')),
        ),
      ),
      h('div', { class: 'timeline' }, ...items.map((it) => h('div', { class: `tl-item ${it.cls}` }, it.el()))),
    );
  },
};
