// 상단 주인공 카드: 아바타(+기분), 이름, 학년·계절, 나이, 다음 이정표, 인생 진행도. 보조 탭에선 축약(이름·나이).
import { h, icon, bar, num } from './components/index.js';
import { avatarId, moodOf, countdown, lifeProgress, affiliationLabel } from '../narration/present.js';

export function avatar(app, { cls = '' } = {}) {
  const { game } = app;
  const mood = moodOf(game);
  return h(
    'div',
    { class: `avatar ${cls}` },
    icon(avatarId(game), { label: '주인공' }),
    mood ? h('span', { class: 'mood', title: mood.label, 'aria-label': `기분: ${mood.label}`, role: 'img' }, icon(`mood.${mood.id}`, { fallback: mood.emoji })) : null,
  );
}

/** compact: 나·사람·기록·메뉴 탭의 축약 상단(이름·나이만, P2-01) */
export function hero(app, { compact = false } = {}) {
  const { game } = app;
  const L = game.select('time.labels');
  const name = game.select('profile.name') ?? '이름 없음';
  if (compact) {
    return [
      avatar(app, { cls: 'sm' }),
      h('div', { class: 'hero-name' }, name),
      h('div', { class: 'hero-age' }, num({ key: 'hero-age', value: L.age }), h('small', {}, '살')),
    ];
  }
  const cd = countdown(game);
  const p = lifeProgress(game);
  return [
    avatar(app),
    h('div', {}, h('div', { class: 'hero-name' }, name), h('div', { class: 'hero-meta' }, `${affiliationLabel(game)} · ${L.date.year}년 ${L.season}`)),
    h('div', { class: 'hero-age' }, num({ key: 'hero-age', value: L.age }), h('small', {}, '살')),
    h(
      'div',
      { class: 'hero-foot' },
      cd ? h('span', { class: 'cd' }, `🎯 ${cd.text}`) : null,
      bar({ key: 'life', value: p * 100, cls: 'thin' }),
      h('span', { class: 'life' }, `${Math.floor(p * 100)}%`),
    ),
  ];
}
