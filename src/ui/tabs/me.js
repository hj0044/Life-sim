// 나 탭: 프로필, 상태, 능력치(계열 5개 → 펼치면 12개, 현재/재능), 키·체형, 성격, 학업(성적·고교·수능·대학), 가정환경.
import { h, icon, card, bar, num, info } from '../components/index.js';
import { avatar } from '../hero.js';
import { statusRow } from './progress.js';
import { ROUND, familyLines, educationLines, householdLines, moneyLines, affiliationLabel } from '../../narration/present.js';
import { formats } from '../../narration/narrate.js';

const open = new Set(); // 펼친 계열(다시 그려도 유지)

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
    return h(
      'div',
      { style: { display: 'grid', gap: 'var(--s-3)' } },
      profile,
      card({ title: '상태' }, statusRow(app, 'me')),
      card(
        { title: h('span', { class: 'section-title' }, '능력치', info({ label: '능력치 표시 설명' }, h('p', {}, '계열을 누르면 세부 능력치가 펼쳐져요.'), h('p', {}, '진한 막대 = 현재, 옅은 막대 = 지금 나이에 닿을 수 있는 한계, 세로선 = 타고난 재능.'))) },
        // 숫자 기준은 설명을 열지 않아도 보이게(UI_RULES 3)
        h('div', { class: 'stat-legend', 'aria-hidden': 'true' }, h('span', {}, '계열'), h('span', {}, '현재 / 재능')),
        ...groups,
      ),
      personality,
      edu.length ? eduCard(app, edu) : null,
      ...[[game.ctx.data.scenes.economy?.household_title ?? '우리 집', householdLines(game)], [game.ctx.data.scenes.economy?.money_title ?? '내 돈', moneyLines(game)]]
        .map(([title, lines]) => (lines.length ? card({ title, cls: 'family-card money-card' }, h('div', { class: 'kv' }, ...lines.flatMap((l) => [h('span', {}, l.k), h('b', {}, l.v)]))) : null)),
      card({ title: '가정환경', cls: 'family-card' }, h('div', { class: 'kv' }, ...familyLines(game, { money: false }).flatMap((l) => [h('span', {}, l.k), h('b', {}, l.v)]))),
    );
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
