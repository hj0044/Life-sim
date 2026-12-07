// 스탯 화면: 계열 5개 평균 → 펼치면 12개(재능/현재값), 상태값, 키·체형, 성격.
import { h, openSheet } from './dom.js';

const r = (n) => Math.round(n);

/** 막대: 현재값(채움) / 실효상한(옅은 채움) / 재능(테두리 끝) */
function bar(value, cap = null, talent = 100) {
  return h(
    'div',
    { class: 'bar' },
    cap != null ? h('i', { class: 'cap', style: `width:${cap}%` }) : null,
    h('i', { class: 'val', style: `width:${value}%` }),
    talent < 100 ? h('i', { class: 'tal', style: `left:${talent}%` }) : null,
  );
}

export function statusMeters(game) {
  const defs = game.ctx.data['defs/status'].status;
  return defs.map((d) => {
    const v = game.select('status.value', d.id);
    const bad = d.good ? v < 30 : v > 70;
    return h('div', { class: `meter${bad ? ' bad' : ''}`, title: d.name }, h('span', {}, d.icon), bar(v), h('b', {}, r(v)));
  });
}

export function openStats(app) {
  const { game } = app;
  const data = game.ctx.data;
  const pdefs = data['defs/personality'];

  const profile = h(
    'section',
    {},
    h('h4', {}, '신체'),
    h(
      'div',
      { class: 'kv' },
      h('span', {}, '성별'), h('b', {}, data['defs/body'].sex[game.select('profile.sex')]),
      h('span', {}, '키'), h('b', {}, `${game.select('body.height').toFixed(1)} cm`),
      h('span', {}, '체형'), h('b', {}, game.select('body.buildLabel')),
    ),
  );

  const status = h(
    'section',
    {},
    h('h4', {}, '상태'),
    ...data['defs/status'].status.map((d) => {
      const v = game.select('status.value', d.id);
      return h('div', { class: 'srow' }, h('span', { class: 'name' }, `${d.icon} ${d.name}`), bar(v), h('b', { class: 'num' }, r(v)));
    }),
  );

  const groups = game.select('stats.summary').map((g) =>
    h(
      'details',
      { class: 'group' },
      h(
        'summary',
        {},
        h('span', { class: 'name' }, g.name),
        bar(g.value, null, g.talent),
        h('b', { class: 'num' }, r(g.value)),
        h('small', { class: 'tal-num' }, `/${r(g.talent)}`),
      ),
      ...g.stats.map((s) =>
        h(
          'div',
          { class: 'srow sub' },
          h('span', { class: 'name', title: s.desc }, s.name),
          bar(s.value, s.cap, s.talent),
          h('b', { class: 'num' }, r(s.value)),
          h('small', { class: 'tal-num' }, `/${r(s.talent)}`),
        ),
      ),
    ),
  );

  const stats = h(
    'section',
    {},
    h('h4', {}, '능력치'),
    h('p', { class: 'hint' }, '현재값 / 재능. 탭하면 펼쳐집니다. 옅은 막대 = 지금 나이의 상한, 세로선 = 재능.'),
    ...groups,
  );

  const big5 = game.select('personality.big5');
  const personality = h(
    'section',
    {},
    h('h4', {}, '성격'),
    ...pdefs.big5.map((d) =>
      h(
        'div',
        { class: 'srow' },
        h('span', { class: 'name' }, d.name),
        bar(big5[d.id]),
        h('b', { class: 'num' }, r(big5[d.id])),
        h('small', { class: 'tal-num trait' }, big5[d.id] >= 50 ? d.high : d.low),
      ),
    ),
    h('div', { class: 'tags' }, ...game.select('personality.tags').map((t) => h('span', { class: 'tag' }, t))),
  );

  openSheet(`${game.select('time.age')}살의 나`, h('div', { class: 'stats' }, profile, status, stats, personality));
}
