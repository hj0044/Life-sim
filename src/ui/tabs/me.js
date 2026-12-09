// 나 탭(UI_RULES 8.1): 섹션 바로가기 + 섹션(나 · 능력 · 학업/일 · 돈 · 집 · 건강). 지금 해당 없는 섹션은 빠지고, 접은 섹션은 기억한다.
// 나: 프로필·성격·가정환경 / 능력: 능력치(계열 5개 → 펼치면 12개) / 학업/일: 학업·직장 카드·아르바이트 / 돈: 내 돈 / 집: 우리 집 / 건강: 상태.
import { h, icon, card, bar, num, info } from '../components/index.js';
import { avatar } from '../hero.js';
import { statusRow } from './progress.js';
import { ROUND, familyLines, educationLines, householdLines, moneyLines, affiliationLabel } from '../../narration/present.js';
import { formats } from '../../narration/narrate.js';
import { workCard, partTimeCard, careerCard, seekCard } from '../work.js';

const open = new Set(); // 펼친 계열(다시 그려도 유지)
const folded = new Set(); // 접은 섹션(다시 그려도 유지)

/** 섹션: 내용이 없으면 null(바로가기에서도 빠짐) */
function section(id, title, children) {
  const items = children.filter(Boolean);
  if (!items.length) return null;
  const d = h('details', { class: 'me-sec', 'data-me-sec': id, id: `me-sec-${id}` }, h('summary', { 'data-me-sec-head': id }, title), ...items);
  if (!folded.has(id)) d.open = true;
  d.addEventListener('toggle', () => (d.open ? folded.delete(id) : folded.add(id)));
  return d;
}

export default {
  id: 'me',
  label: '나',
  order: 20,
  icon: () => icon('tab.me'),
  render(app) {
    const { game, data } = app;
    const L = game.select('time.labels');
    const sexName = data['defs/body'].sex[game.select('profile.sex')];
    const height = ROUND.height(game.select('body.height'));

    const profile = card(
      {},
      h(
        'div',
        { class: 'profile' },
        avatar(app),
        h(
          'div',
          {},
          h('div', { class: 'hero-name' }, game.select('profile.name') ?? '이름 없음'),
          h(
            'div',
            { class: 'kv', style: { marginTop: 'var(--s-2)' } },
            h('span', {}, '나이'), h('b', {}, `${L.age}살 · ${L.grade}`),
            h('span', {}, '생일'), h('b', {}, formats.date(game.select('time.birth'))),
            h('span', {}, '성별'), h('b', {}, sexName),
            h('span', {}, '소속'), h('b', {}, affiliationLabel(game, undefined, { classroom: true })),
            h('span', {}, '키'), h('b', {}, num({ key: 'me-height', value: height, format: (n) => `${n}cm` })),
            h('span', {}, '체형'), h('b', {}, game.select('body.buildLabel')),
          ),
        ),
      ),
    );

    const groups = game.select('stats.summary').map((g) => {
      const d = h(
        'details',
        { class: 'group', 'data-group': g.id },
        h(
          'summary',
          {},
          h('span', { class: 'name' }, g.name),
          bar({ key: `g-${g.id}`, value: g.value, marks: [{ at: g.talent }] }),
          h('span', { class: 'val', 'aria-label': `${g.name} 현재 ${ROUND.stat(g.value)}, 재능 ${Math.round(g.talent)}` }, num({ key: `g-${g.id}`, value: ROUND.stat(g.value) }), h('small', { 'aria-hidden': 'true' }, ` / ${Math.round(g.talent)}`)),
        ),
        ...g.stats.map((s) =>
          h(
            'div',
            { class: 'statrow sub' },
            h('span', { title: s.desc }, s.name),
            bar({ key: `s-${s.id}`, value: s.value, ghost: s.cap, marks: [{ at: s.talent }], cls: 'thin' }),
            h('span', { class: 'val', 'aria-label': `${s.name} 현재 ${ROUND.stat(s.value)}, 재능 ${Math.round(s.talent)}` }, num({ key: `s-${s.id}`, value: ROUND.stat(s.value) }), h('small', { 'aria-hidden': 'true' }, ` / ${Math.round(s.talent)}`)),
          ),
        ),
      );
      if (open.has(g.id)) d.open = true;
      d.addEventListener('toggle', () => (d.open ? open.add(g.id) : open.delete(g.id)));
      return d;
    });

    const pdefs = data['defs/personality'];
    const big5 = game.select('personality.big5');
    const personality = card(
      { title: '성격' },
      ...pdefs.big5.map((d) =>
        h(
          'div',
          { class: 'statrow' },
          h('span', {}, d.name),
          bar({ value: big5[d.id], cls: 'thin' }),
          h('span', { class: 'val' }, h('small', {}, big5[d.id] >= 50 ? d.high : d.low)),
        ),
      ),
      h('div', { class: 'tags' }, ...game.select('personality.tags').map((t) => h('span', { class: 'tag' }, t))),
    );

    const edu = educationLines(game);
    const T = data.scenes.work?.sections ?? {};
    const money = (title, lines) => (lines.length ? card({ title, cls: 'family-card money-card' }, h('div', { class: 'kv' }, ...lines.flatMap((l) => [h('span', {}, l.k), h('b', {}, l.v)]))) : null);
    const sections = [
      section('me', T.me ?? '나', [profile, personality, card({ title: '가정환경', cls: 'family-card' }, h('div', { class: 'kv' }, ...familyLines(game, { money: false }).flatMap((l) => [h('span', {}, l.k), h('b', {}, l.v)])))]),
      section('ability', T.ability ?? '능력', [card(
        { title: h('span', { class: 'section-title' }, '능력치', info({ label: '능력치 표시 설명' }, h('p', {}, '계열을 누르면 세부 능력치가 펼쳐져요.'), h('p', {}, '진한 막대 = 현재, 옅은 막대 = 지금 나이에 닿을 수 있는 한계, 세로선 = 타고난 재능.'))) },
        // 숫자 기준은 설명을 열지 않아도 보이게(UI_RULES 3)
        h('div', { class: 'stat-legend', 'aria-hidden': 'true' }, h('span', {}, '계열'), h('span', {}, '현재 / 재능')),
        ...groups,
      )]),
      section('work', T.work ?? '학업/일', [edu.length ? eduCard(app, edu) : null, workCard(app), seekCard(app), careerCard(app), partTimeCard(app)]),
      section('money', T.money ?? '돈', [money(data.scenes.economy?.money_title ?? '내 돈', moneyLines(game))]),
      section('home', T.home ?? '집', [money(data.scenes.economy?.household_title ?? '우리 집', householdLines(game))]),
      section('health', T.health ?? '건강', [card({ title: '상태' }, statusRow(app, 'me'))]),
    ].filter(Boolean);
    const jump = h('nav', { class: 'me-jump', 'aria-label': data.scenes.work?.sections_label ?? '섹션 바로가기' },
      ...sections.map((sec) => {
        const id = sec.dataset.meSec;
        return h('button', { type: 'button', 'data-me-jump': id, onclick: () => {
          const el = document.getElementById(`me-sec-${id}`);
          if (!el) return;
          el.open = true;
          el.scrollIntoView({ block: 'start' });
          el.querySelector('summary')?.focus({ preventScroll: true });
        } }, T[id] ?? id);
      }));
    return h('div', { style: { display: 'grid', gap: 'var(--s-3)' } }, jump, ...sections);
  },
};

/** 학업 카드: 지금(현재 소속·진행 중)과 지난 기록(시점을 밝힌 지표)을 나눈다(P2-01) */
function eduCard(app, edu) {
  const kv = (lines) => h('div', { class: 'kv' }, ...lines.flatMap((l) => [h('span', {}, l.k), h('b', {}, l.v)]));
  const now = edu.filter((l) => l.now);
  const past = edu.filter((l) => !l.now);
  return card(
    { title: '학업', cls: 'family-card edu-card' },
    h('div', { class: 'sub-title' }, '지금'),
    kv([{ k: '소속', v: affiliationLabel(app.game, undefined, { classroom: true }) }, ...now]),
    past.length ? h('div', { class: 'sub-title' }, '지난 기록') : null,
    past.length ? kv(past) : null,
  );
}
