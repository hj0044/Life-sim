// 사람 탭: 가족 / 친구 / 아는 사람 묶음의 인물 카드 → 누르면 인물 상세 시트.
// 엔진은 relations·npc 셀렉터로만 읽는다. 무엇을 보여줄지는 src/narration/present.js(personCard·personEvent).
import { h, icon, card, bar, sheet } from '../components/index.js';
import { personCard, personEvent, affiliationLabel } from '../../narration/present.js';

const AXIS_NAMES = (game) => Object.fromEntries(game.select('relations.defs').axes.map((a) => [a.id, a.name]));

/** 관계 3축 막대(-100~100: 음수는 빨간 막대로 크기만) */
export function axisRows(game, c, keyPrefix) {
  const names = AXIS_NAMES(game);
  return c.axes
    .filter((a) => a.id !== 'romance' || c.showRomance)
    .map((a) =>
      h(
        'div',
        { class: 'statrow' },
        // 축 이름과 값은 막대 하나가 한 번만 읽힌다(UI_RULES 9) — 글자는 보이기만
        h('span', { 'aria-hidden': 'true' }, names[a.id]),
        bar({ key: `${keyPrefix}-${c.id}-${a.id}`, value: Math.abs(a.value), cls: `thin${a.value < 0 ? ' neg' : a.id === 'romance' ? ' warn' : ''}`, label: names[a.id], valueText: String(a.value) }),
        h('span', { class: 'val', 'aria-hidden': 'true' }, h('b', {}, a.value)),
      ),
    );
}

/** 작은 인물 아바타 */
export function personAvatar(c, { cls = '' } = {}) {
  return h('div', { class: `avatar ${cls}` }, icon(c.avatar, { label: c.name }));
}

function personRow(app, id) {
  const { game } = app;
  const c = personCard(game, id);
  return card(
    { cls: 'person-card', onclick: () => openPerson(app, id), label: `${c.name}${c.label !== c.name ? `(${c.label})` : ''} 인물 상세 열기` },
    h(
      'div',
      { class: 'person-head' },
      personAvatar(c),
      h(
        'div',
        { class: 'person-id' },
        h('div', { class: 'person-name' }, c.name, c.name !== c.fullName ? h('small', {}, ` ${c.fullName}`) : null),
        h(
          'div',
          { class: 'person-meta' },
          c.label !== c.name ? h('span', { class: 'tag' }, c.label) : null,
          ` ${c.genderLabel ? `${c.genderLabel} · ` : ''}${c.age}살${c.label !== c.role && c.role !== c.name ? ` · ${c.role}` : ''}${c.moved ? ' · 이사 감' : ''}`,
        ),
        h('div', { class: 'person-meta' }, affiliationLabel(game, id)),
      ),
    ),
    h('div', { class: 'person-axes' }, ...axisRows(game, c, 'pc')),
    c.hook ? h('div', { class: 'person-hook' }, c.hook) : null,
  );
}

/** 인물 상세 시트: 프로필 · 관계 3축 · 함께한 일 */
export function openPerson(app, id) {
  const { game } = app;
  const c = personCard(game, id);
  const p = game.select('npc.person', id);
  // 외모 태그는 성인 기준 묘사라 어린 인물에게는 숨긴다(scenes.people.appearance_min_age)
  const showLooks = c.age >= (app.data.scenes.people.appearance_min_age ?? 0);
  const tags = [...(p?.personality?.tags ?? []), ...(showLooks ? p?.appearance_tags ?? [] : [])];
  const history = game.select('relations.history', id).map((e) => ({ e, ev: personEvent(game, e, id) })).filter((x) => x.ev).reverse();

  const body = h(
    'div',
    { style: { display: 'grid', gap: 'var(--s-3)' } },
    card(
      {},
      h(
        'div',
        { class: 'profile' },
        personAvatar(c),
        h(
          'div',
          {},
          h('div', { class: 'hero-name' }, c.fullName),
          h(
            'div',
            { class: 'kv', style: { marginTop: 'var(--s-2)' } },
            h('span', {}, '나이'), h('b', {}, `${c.age}살`),
            c.genderLabel ? [h('span', {}, '성별'), h('b', {}, c.genderLabel)] : null,
            h('span', {}, '관계'), h('b', {}, c.label),
            h('span', {}, '역할'), h('b', {}, c.role),
            h('span', {}, '소속'), h('b', {}, affiliationLabel(game, id, { classroom: true })),
            p?.life?.region ? [h('span', {}, '사는 곳'), h('b', {}, `${p.life.region}${c.moved ? ' (이사)' : ''}`)] : null,
          ),
        ),
      ),
      tags.length ? h('div', { class: 'tags' }, ...tags.map((t) => h('span', { class: 'tag' }, t))) : null,
      c.speech ? h('div', { class: 'person-speech' }, `“${c.speech}”`) : null,
      c.hook ? h('div', { class: 'person-hook' }, c.hook) : null,
    ),
    card({ title: '관계' }, ...axisRows(game, c, 'pd')),
    card(
      { title: '함께한 일' },
      history.length
        ? h(
            'div',
            { class: 'timeline' },
            ...history.map(({ e, ev }) =>
              h(
                'div',
                { class: `tl-item${e.kind === 'event' ? ' ev' : ''}` },
                h('div', { class: 'tl-line' }, h('span', { class: 'ic' }, ev.icon), h('span', {}, h('b', {}, `${e.age}살 `), ev.title)),
                e.kind === 'event' && ev.text ? h('div', { class: 'tl-sub' }, ev.text) : null,
              ),
            ),
          )
        : h('p', { class: 'hint' }, '아직 함께한 일이 없다.'),
    ),
  );
  return sheet(h('span', {}, c.name), body, { cls: 'person-sheet' });
}

export default {
  id: 'people',
  label: '사람',
  order: 30,
  icon: () => icon('tab.people'),
  render(app) {
    const { game } = app;
    const groups = game.select('relations.groups');
    return h(
      'div',
      { style: { display: 'grid', gap: 'var(--s-3)' } },
      ...app.data.scenes.people.groups.map((g) => {
        const ids = groups[g.id] ?? [];
        if (!ids.length && !g.empty) return null;
        return h(
          'section',
          { class: 'people-group', 'data-group': g.id },
          h('div', { class: 'section-title' }, h('span', {}, `${g.name} `, h('small', {}, ids.length))),
          ids.length ? ids.map((id) => personRow(app, id)) : h('p', { class: 'hint' }, g.empty),
        );
      }),
    );
  },
};
