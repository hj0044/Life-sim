// 초점 UI: 하단 초점 바(요약) + 초점 선택 시트(슬롯 + 활동 카드 + 남은 자원).
// 엔진은 focus 셀렉터로 읽고 focus 액션으로만 바꾼다.
import { h, openSheet, toast } from './dom.js';
import { loadPrefs, savePrefs } from './storage.js';

const won = (n) => (n >= 10000 ? `${Math.round(n / 1000) / 10}만` : `${n}`);
const MODE_LABEL = { parent: '부모님이 정함', partial: '일부 직접', player: '직접 선택' };
const MODE_HINT = {
  parent: '0~7세는 부모님이 일과를 정해요. 결과만 지켜보세요.',
  partial: (n) => `초등학생은 ${n}칸만 직접 골라요. 나머지는 부모님이 정했어요.`,
  player: '모든 칸을 직접 골라요. 안 고르면 성향대로 자동 배분돼요.',
};

function slotLabel(game, slot, i) {
  const plan = game.select('focus.plan');
  const locked = game.select('focus.isLocked', i);
  if (!slot) return { icon: locked ? '👪' : plan.chosen ? '·' : '✨', name: locked ? '자유' : plan.chosen ? '자유 시간' : '자동', cls: 'empty' };
  if (slot.kind === 'person') return { icon: '🧑', name: slot.target, cls: locked ? 'locked' : '' };
  const def = game.ctx.data['defs/focus'].activities.find((a) => a.id === slot.id);
  return { icon: def.icon ?? '•', name: def.name, cls: locked ? 'locked' : '' };
}

function chips(game, { onTap } = {}) {
  return game.select('focus.plan').slots.map((s, i) => {
    const L = slotLabel(game, s, i);
    const locked = game.select('focus.isLocked', i);
    return h(
      onTap ? 'button' : 'span',
      { class: `chip ${L.cls}${locked ? ' locked' : ''}`, onclick: onTap ? () => onTap(i) : null, title: locked ? '부모님이 정한 칸' : '' },
      h('span', { class: 'ci' }, L.icon),
      h('span', {}, L.name),
    );
  });
}

function resources(game) {
  const L = game.select('focus.limits');
  const u = game.select('focus.usage');
  const over = u.energy > L.energy;
  return { L, u, over };
}

/** 하단 초점 바 */
export function focusBar(app) {
  const { game } = app;
  const c = game.select('focus.control');
  const t = game.select('focus.time');
  const { L, u, over } = resources(game);
  return h(
    'button',
    { class: 'focus-bar', onclick: () => openFocus(app), 'aria-label': '초점 고르기' },
    h(
      'div',
      { class: 'fb-head' },
      h('b', {}, `초점 ${t.free}칸`),
      h('span', { class: `badge ${c.mode}` }, MODE_LABEL[c.mode]),
      h('span', { class: `res${over ? ' over' : ''}` }, `⚡${fmt(Math.max(0, u.energy))}/${fmt(L.energy)} · ₩${won(u.money)}/${won(L.money)}`),
    ),
    h('div', { class: 'chips' }, ...chips(game)),
  );
}

const fmt = (n) => (Math.round(n * 10) / 10).toString();

function meter(label, rawUsed, limit, max = limit, unit = '') {
  const pct = (v) => Math.max(0, Math.min(100, (v / max) * 100));
  const used = Math.max(0, rawUsed); // 휴식(음수 비용)으로 남는 에너지는 0으로 표시
  const over = used > limit;
  return h(
    'div',
    { class: `rrow${over ? ' over' : ''}` },
    h('span', { class: 'name' }, label),
    h('div', { class: 'bar' }, h('i', { class: 'cap', style: `width:${pct(limit)}%` }), h('i', { class: 'val', style: `width:${pct(used)}%` })),
    h('b', { class: 'num' }, `${unit === '원' ? won(used) : fmt(used)}/${unit === '원' ? won(limit) : fmt(limit)}`),
  );
}

/** 초점 선택 시트 */
export function openFocus(app) {
  const { game } = app;
  const body = h('div', { class: 'focus' });

  function act(path, payload) {
    const r = game.dispatch(path, payload);
    if (r && r.ok === false) toast(r.reason);
    app.render();
    draw();
  }

  function draw() {
    const c = game.select('focus.control');
    const t = game.select('focus.time');
    const { L, u, over } = resources(game);
    const opts = game.select('focus.options');
    const statNames = Object.fromEntries(game.ctx.data['defs/stats'].stats.map((d) => [d.id, d.name]));
    const prefs = loadPrefs();
    const keep = h('input', { type: 'checkbox', id: 'keep-focus' });
    keep.checked = !!prefs.keepFocus;
    keep.addEventListener('change', () => savePrefs({ ...loadPrefs(), keepFocus: keep.checked }));

    const hint = typeof MODE_HINT[c.mode] === 'function' ? MODE_HINT[c.mode](c.playerSlots) : MODE_HINT[c.mode];

    const cards = opts.activities.map((a) => {
      const disabled = c.playerSlots === 0 || !a.place.ok;
      const reason = c.playerSlots === 0 ? '' : !a.unlocked ? '아직 못 함' : a.place.ok ? '' : a.place.reason;
      return h(
        'button',
        {
          class: `card${disabled ? ' off' : ''}`,
          disabled: disabled || null,
          onclick: () => act('focus.setSlot', { index: opts.index, slot: { kind: 'activity', id: a.id } }),
        },
        h('div', { class: 'card-top' }, h('span', { class: 'ci' }, a.icon), h('b', {}, a.name), a.count ? h('span', { class: 'cnt' }, `×${a.count}`) : null),
        h('div', { class: 'card-stats' }, Object.keys(a.stats).length ? Object.keys(a.stats).map((s) => statNames[s]).join(' · ') : '능력치 없음'),
        h(
          'div',
          { class: 'card-cost' },
          `⚡${a.cost.energy > 0 ? a.cost.energy : `+${-a.cost.energy}`}`,
          a.cost.money ? ` · ₩${won(a.cost.money)}/월` : '',
          reason ? h('span', { class: 'why' }, ` ${reason}`) : '',
        ),
      );
    });
    const p = opts.person;
    cards.push(
      h(
        'button',
        { class: 'card off', disabled: true },
        h('div', { class: 'card-top' }, h('span', { class: 'ci' }, p.icon), h('b', {}, p.name)),
        h('div', { class: 'card-stats' }, '특정 사람에게 집중'),
        h('div', { class: 'card-cost' }, h('span', { class: 'why' }, p.targets.length ? '' : '인물 시스템 이후')),
      ),
    );

    body.replaceChildren(...[
      h('p', { class: 'hint' }, hint),
      t.fixed.length ? h('p', { class: 'hint' }, `고정 일정: ${t.fixed.map((f) => `${f.name} ${f.slots}칸`).join(', ')} (전체 ${t.total}칸)`) : null,
      h(
        'section',
        {},
        meter('⏱ 시간', u.time, L.time),
        meter('⚡ 에너지', u.energy, L.energy, L.energyMax),
        meter('₩ 월 예산', u.money, L.money, L.money, '원'),
        over ? h('p', { class: 'warn' }, '에너지를 초과했어요. 초과한 만큼 스트레스가 쌓여요.') : null,
      ),
      h('div', { class: 'chips big' }, ...chips(game, { onTap: (i) => !game.select('focus.isLocked', i) && act('focus.setSlot', { index: i, slot: null }) })),
      c.playerSlots ? h('p', { class: 'hint' }, '칸을 누르면 비워져요. 카드를 누르면 빈 칸에 들어가요.') : null,
      c.playerSlots
        ? h(
            'div',
            { class: 'row btns' },
            h('button', { onclick: () => act('focus.keepLast'), disabled: !game.select('focus.last') || null }, '이전 배분 유지'),
            h('button', { onclick: () => act('focus.autoFill') }, '성향대로 채우기'),
            h('button', { onclick: () => act('focus.clear') }, '비우기'),
          )
        : null,
      h('div', { class: 'cards' }, ...cards),
      c.playerSlots ? h('label', { class: 'check', for: 'keep-focus' }, keep, ' 매 턴 이전 배분 자동 유지') : null,
      h('button', { class: 'next small', onclick: () => close() }, '확인'),
    ].filter(Boolean));
  }

  draw();
  const close = openSheet('이번 턴 초점', body);
}

/** "다음 턴" 직전: 설정에 따라 이전 배분 유지 */
export function beforeTurn(game) {
  const plan = game.select('focus.plan');
  if (loadPrefs().keepFocus && !plan.chosen && game.select('focus.last') && game.select('focus.control').playerSlots > 0) {
    game.dispatch('focus.keepLast');
  }
}
