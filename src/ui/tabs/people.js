// 사람 탭: 가족 / 친구 / 아는 사람 묶음의 인물 카드 → 누르면 인물 상세 시트.
// 엔진은 relations·npc 셀렉터로만 읽는다. 무엇을 보여줄지는 src/narration/present.js(personCard·personEvent).
import { h, icon, card, bar, sheet } from '../components/index.js';
import { personCard, personEvent, affiliationLabel, personDepth } from '../../narration/present.js';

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

/** 목록 카드(UI_RULES 6): 이름(+감정·짝사랑 아이콘) → 핵심 관계 라벨 → 소속 한 줄. 막대·긴 설명은 상세에서 */
function personRow(app, id, label) {
  const { game } = app;
  const c = personCard(game, id);
  const text = label ?? c.label;
  return card(
    { cls: 'person-card compact', onclick: () => openPerson(app, id), label: `${c.name}(${text}) 인물 상세 열기` },
    h(
      'div',
      { class: 'person-head' },
      personAvatar(c),
      h(
        'div',
        { class: 'person-id' },
        h('div', { class: 'person-name' }, c.name, ...c.marks.map((m) => h('span', { class: 'mark', title: m.label, 'aria-label': m.label }, ` ${m.icon}`))),
        h('div', { class: 'person-label' }, text),
        h('div', { class: 'person-meta' }, `${c.age}살 · ${affiliationLabel(game, id)}${c.moved ? ' · 이사 감' : ''}`),
      ),
    ),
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
  const depth = personDepth(game, id);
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
            h('span', {}, '연결'), h('b', {}, c.ties.join(' · ') || c.role),
            h('span', {}, '소속'), h('b', {}, affiliationLabel(game, id, { classroom: true })),
            p?.life?.region ? [h('span', {}, '사는 곳'), h('b', {}, `${p.life.region}${c.moved ? ' (이사)' : ''}`)] : null,
          ),
        ),
      ),
      tags.length ? h('div', { class: 'tags' }, ...tags.map((t) => h('span', { class: 'tag' }, t))) : null,
      c.speech ? h('div', { class: 'person-speech' }, `“${c.speech}”`) : null,
      c.hook ? h('div', { class: 'person-hook' }, c.hook) : null,
    ),
    card(
      { title: '관계' },
      ...axisRows(game, c, 'pd'),
      depth ? h('div', { class: 'kv', style: { marginTop: 'var(--s-2)' } },
        h('span', {}, '감정'), h('b', {}, [depth.sentiment, ...c.marks.filter((m) => m.label === '짝사랑').map((m) => `${m.icon} 짝사랑`)].join(' · ')),
        h('span', {}, '상대 마음'), h('b', {}, depth.their),
        h('span', {}, '지금'), h('b', {}, depth.recall),
      ) : null,
      depth?.compat.length ? h('div', { class: 'tags', style: { marginTop: 'var(--s-2)' } }, ...depth.compat.map((x) => h('span', { class: `tag ${x.good ? 'good' : 'bad'}` }, `${x.good ? '잘 맞음' : '부딪힘'} · ${x.name}`))) : null,
    ),
    depth?.memories.length
      ? card({ title: '함께한 기억' }, h('div', { class: 'kv' }, ...depth.memories.flatMap((m) => [h('span', {}, m.name), h('b', {}, m.strength)])))
      : null,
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
                ev.text ? h('div', { class: 'tl-sub' }, ev.text) : null,
              ),
            ),
          )
        : h('p', { class: 'hint' }, '아직 함께한 일이 없다.'),
    ),
  );
  return sheet(h('span', {}, c.name), body, { cls: 'person-sheet' });
}

/** 모임별 묶음: 열린 모임(사람 탭에 보이는 구성원이 있는 것), 닫힌 모임(인원만), 모임 밖 사람의 연결별 목록 */
function circleGroups(game, board) {
  const visible = new Set([...board.family, ...board.close, ...Object.values(board.byTie).flat(), ...board.faded]);
  const inCircle = new Set();
  const open = [];
  const closed = [];
  for (const c of game.select('circles.list')) {
    if (!c.active) { closed.push(c); continue; }
    const ids = c.members.filter((id) => visible.has(id));
    if (!ids.length) continue;
    ids.forEach((id) => inCircle.add(id));
    open.push({ ...c, ids });
  }
  const rest = {};
  for (const [tie, ids] of Object.entries(board.byTie)) {
    const left = ids.filter((id) => !inCircle.has(id));
    if (left.length) rest[tie] = left;
  }
  return { open, closed, rest, inCircle };
}

// 사람 탭 화면 상태(세이브 아님): 열린 묶음·검색어
const view = { open: null, query: '' };

/** 묶음 하나(머리 = 이름·인원·기준, 닫혀 있으면 인원만) */
function groupSection(app, key, name, hint, ids, labels, { sub = false } = {}) {
  const open = view.open.has(key);
  const head = h(
    'button',
    { class: `group-head${sub ? ' sub' : ''}`, 'aria-expanded': String(open), 'data-group-head': key, onclick: () => { open ? view.open.delete(key) : view.open.add(key); app.render(); } },
    h('span', {}, name, ' ', h('small', {}, `${ids.length}명`)),
    hint ? h('span', { class: 'hint' }, hint) : null,
    h('span', { class: 'chev', 'aria-hidden': 'true' }, open ? '▾' : '▸'),
  );
  return h('section', { class: 'people-group', 'data-group': key }, head, open ? ids.map((id) => personRow(app, id, labels[id])) : null);
}

export default {
  id: 'people',
  label: '사람',
  order: 30,
  icon: () => icon('tab.people'),
  render(app) {
    const { game } = app;
    const B = app.data.scenes.people.board;
    view.open ??= new Set(B.open);
    const board = game.select('relations.board');
    const labels = board.labels;
    const visible = [...board.family, ...board.close, ...Object.values(board.byTie).flat(), ...board.faded];
    const uniq = [...new Set([...visible, ...board.other])];
    const counts = { family: board.family.length, close: board.close.length, tie: [...new Set(Object.values(board.byTie).flat())].length, faded: board.faded.length };
    const cg = circleGroups(game, board);
    const list = h('div', { class: 'people-list', style: { display: 'grid', gap: 'var(--s-3)' } });
    const draw = () => {
      const q = view.query.trim();
      if (q) {
        const hits = uniq.filter((id) => personCard(game, id).fullName.includes(q) || personCard(game, id).name.includes(q));
        list.replaceChildren(...(hits.length ? hits.map((id) => personRow(app, id, labels[id])) : [h('p', { class: 'hint' }, B.no_match)]));
        return;
      }
      if (!uniq.length) return list.replaceChildren(h('p', { class: 'hint' }, B.empty));
      const g = Object.fromEntries(B.groups.map((x) => [x.id, x]));
      // 모임별(세션 6.5-2): 열린 모임은 펼쳐 보는 묶음(머리 = 종류·평판), 닫힌 모임(동창 등)은 인원만. 어느 모임에도 없는 사람은 연결별로
      const { open: openCircles, closed: closedCircles, rest } = circleGroups(game, board);
      const ties = Object.entries(rest).sort((a, b) => b[1].length - a[1].length);
      const tieBlock = openCircles.length || closedCircles.length || ties.length
        ? h('section', { class: 'people-group', 'data-group': 'tie' }, h('div', { class: 'section-title' }, h('span', {}, `${g.tie.name} `, h('small', {}, g.tie.hint))),
          ...openCircles.map((c) => groupSection(app, `circle:${c.id}`, c.name, B.circle_hint.replace('{kind}', c.kind_name).replace('{rep}', c.reputation_name), c.ids, labels, { sub: true })),
          ...ties.map(([tie, ids]) => groupSection(app, `tie:${tie}`, game.select('relations.tieName', tie), null, ids, labels, { sub: true })),
          closedCircles.length
            ? h('div', { class: 'closed-circles', 'data-closed-circles': '' }, h('small', { class: 'hint' }, B.closed_circles),
              ...closedCircles.map((c) => h('div', { class: 'closed-circle' }, h('span', {}, c.name), h('small', {}, `${c.members.length}명`))))
            : null)
        : null;
      list.replaceChildren(
        board.family.length ? groupSection(app, 'family', g.family.name, g.family.hint, board.family, labels) : null,
        groupSection(app, 'close', g.close.name, g.close.hint, board.close, labels),
        tieBlock,
        board.faded.length ? groupSection(app, 'faded', g.faded.name, g.faded.hint, board.faded, labels) : null,
        board.forgotten ? h('p', { class: 'hint' }, B.hidden.replace('{n}', board.forgotten)) : null,
      );
    };
    const search = h('input', { type: 'search', class: 'people-search', placeholder: B.search, 'aria-label': B.search, value: view.query, 'data-people-search': '' });
    search.addEventListener('input', () => { view.query = search.value; draw(); });
    const jump = (id) => () => {
      view.query = '';
      if (id === 'tie') { for (const t of Object.keys(cg.rest)) view.open.add(`tie:${t}`); for (const c of cg.open) view.open.add(`circle:${c.id}`); }
      else view.open.add(id);
      app.render();
      requestAnimationFrame(() => document.querySelector(`[data-group="${id}"]`)?.scrollIntoView({ block: 'start' }));
    };
    const shortcuts = h('div', { class: 'chips people-jump' },
      ...B.groups.filter((x) => counts[x.id]).map((x) => h('button', { class: 'chip', 'data-jump': x.id, onclick: jump(x.id), 'aria-label': `${x.name} ${counts[x.id]}명으로 이동` }, `${x.name} `, h('b', {}, counts[x.id]))));
    draw();
    return h('div', { style: { display: 'grid', gap: 'var(--s-3)' } }, search, shortcuts, list);
  },
};
