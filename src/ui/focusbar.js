// 초점 UI: 하단 초점 바(칸) → 칸을 누르면 3열 아이콘 그리드 시트.
// 부모님이 정하는 시기에는 고르는 UI 대신 "부모님이 ○○를 시켰어요".
// 엔진은 focus 셀렉터로 읽고 focus 액션으로만 바꾼다.
import { h, icon, sheet, info, toast } from './components/index.js';
import { findWorkButton } from './work.js';
import { focusLine, personCard, personName, personAvatarId, activityEffect } from '../narration/present.js';
import { loadPrefs } from './storage.js';
import { personAvatar } from './tabs/people.js';

const won = (n) => (n >= 10000 ? `${Math.round(n / 10000)}만` : n >= 1000 ? `${Math.round(n / 1000)}천` : `${Math.round(n)}`);
// 숫자 표기(UI_RULES 3): 대상·단위·기간을 값 옆에 — '월 용돈 0 / 40만 원', '비용 월 30만 원'
const wonUnit = (n) => `${won(n)}${n >= 1000 ? '' : ''} 원`;
const int = (n) => String(Math.round(Math.max(0, n)));

function defOf(game, slot) {
  if (!slot) return null;
  if (slot.kind === 'person') return { ...game.ctx.data['defs/focus'].person, name: personName(game, slot.target), assetId: personAvatarId(game, slot.target), person: true };
  const d = game.ctx.data['defs/focus'].activities.find((a) => a.id === slot.id);
  return { ...d, assetId: `activity.${d.id}` };
}

/** 자원 한 줄 요약(정수) */
export function resLine(game) {
  const L = game.select('focus.limits');
  const u = game.select('focus.usage');
  const over = u.energy > L.energy;
  return h(
    'span',
    { class: `res-line` },
    h('span', {}, `⏱ 시간 ${int(u.time)} / ${int(L.time)}칸`),
    h('span', { class: over ? 'over' : '' }, `⚡ 에너지 ${int(u.energy)} / ${int(L.energy)}`),
    h('span', {}, `₩ 월 용돈 ${won(Math.max(0, u.money))} / ${wonUnit(L.money)}`),
  );
}

function planSlots(game) {
  return game.select('focus.plan').slots.map((s, i) => ({ slot: s, i, locked: game.select('focus.isLocked', i) }));
}

/** 하단 초점 바 */
export function focusBar(app) {
  const { game } = app;
  const c = game.select('focus.control');
  const plan = game.select('focus.plan');
  if (c.mode === 'parent') {
    const ids = plan.slots.filter(Boolean).map((s) => (s.kind === 'person' ? `person:${s.target}` : s.id));
    return h(
      'div',
      { class: 'focusbar' },
      h('div', { class: 'fb-parent' }, h('span', { class: 'ic' }, '👪'), h('span', {}, focusLine(game, { id: 'parent', slots: ids }))),
    );
  }
  const slots = planSlots(game);
  const L = game.select('focus.limits');
  const u = game.select('focus.usage');
  return h(
    'div',
    { class: 'focusbar' },
    h(
      'div',
      { class: 'fb-head' },
      h('span', { class: 'fb-title' }, plan.chosen ? (game.select('focus.fill') === 'auto' ? '이번 초점 · 남은 칸 자동' : '이번 초점') : '이번 초점 · 비우면 자동'),
      h('span', { class: `fb-res${u.energy > L.energy ? ' over' : ''}` }, `⚡ 에너지 ${int(u.energy)}/${int(L.energy)} · 월 용돈 ${won(Math.max(0, u.money))}/${wonUnit(L.money)}`),
    ),
    h(
      'div',
      { class: 'fb-slots', style: { '--n': slots.length } },
      ...slots.map(({ slot, i, locked }) => slotButton(app, slot, i, locked)),
    ),
  );
}

/** 빈 칸에 지금 적용되는 상태: before(아직 안 고름 → 전부 자동) | auto(고른 뒤 남은 칸 자동) | empty(고른 뒤 남은 칸 비움) */
export function emptyPolicy(game) {
  const plan = game.select('focus.plan');
  if (!plan.chosen) return { id: 'before', short: '자동(고르기 전)', long: '아직 고르지 않아 모든 칸을 성향대로 자동 배분' };
  return game.select('focus.fill') === 'auto'
    ? { id: 'auto', short: '자동 채우기', long: '직접 고른 칸 말고 남은 칸은 자동 채우기' }
    : { id: 'empty', short: '비워두기', long: '직접 고른 칸 말고 남은 칸은 비워두기(자유 시간)' };
}

function slotButton(app, slot, i, locked, { active = false, onclick } = {}) {
  const d = defOf(app.game, slot);
  const plan = app.game.select('focus.plan');
  const autoFills = !plan.chosen || app.game.select('focus.fill') === 'auto';
  return h(
    'button',
    {
      class: `slot${d ? '' : ' empty'}${d?.person ? ' person' : ''}${locked ? ' locked' : ''}${active ? ' active' : ''}`,
      onclick: onclick ?? (() => (locked ? toast('부모님이 정한 칸이에요') : openFocusGrid(app, i))),
      'aria-label': `${i + 1}번 칸: ${d ? d.name : autoFills ? '자동' : '비어 있음'}${locked ? ' (부모님)' : ''}`,
      'aria-current': active ? 'true' : null,
      'data-slot': i,
      'data-autofocus': active ? '' : null,
    },
    d ? icon(d.assetId, { fallback: d.icon }) : h('span', { class: 'ic' }, autoFills ? '✨' : '＋'),
    h('span', {}, d ? d.name : autoFills ? '자동' : '빈 칸'),
  );
}

const MODE_HINT = {
  partial: (c) => `초등학생은 ${c.playerSlots}칸만 직접 골라요. 👪 표시 칸은 부모님이 정했어요.`,
  player: () => '모든 칸을 직접 골라요. 비워 두면 성향대로 자동 배분돼요.',
};

/** 칸 하나를 고르는 3열 그리드 시트 */
export function openFocusGrid(app, startIndex) {
  const { game } = app;
  let index = startIndex;
  let lastMsg = null; // 방금 바꾼 칸과 값(UI_RULES 7: '3번 칸에 어머니 추가')
  const body = h('div', { class: 'fs-sheet-body' });
  const titleEl = h('span', {});

  // 배치를 바꿀 때마다 즉시 저장 — 다음 턴 전에 창을 닫아도 그대로 복원
  function act(path, payload) {
    const r = game.dispatch(path, payload);
    if (r && r.ok === false) toast(r.reason);
    app.render();
    app.saveNow?.();
    return r;
  }

  function nextEmpty(from) {
    const s = planSlots(game);
    for (let k = 1; k <= s.length; k++) {
      const x = s[(from + k) % s.length];
      if (!x.slot && !x.locked) return x.i;
    }
    return -1;
  }

  function pick(slot) {
    const prev = planSlots(game)[index]?.slot;
    const r = act('focus.setSlot', { index, slot });
    if (r?.ok === false) return;
    const nm = (x) => defOf(game, x)?.name;
    lastMsg = slot ? `${index + 1}번 칸에 ${nm(slot)} ${prev ? `(${nm(prev)} 대신) ` : ''}추가` : `${index + 1}번 칸 비움${prev ? `(${nm(prev)})` : ''}`;
    const n = nextEmpty(index);
    if (n < 0) {
      toast(lastMsg);
      return close();
    }
    index = n;
    draw();
    // 결과는 위 고정 영역에서 보이고, 다음 칸을 고르러 목록 처음으로
    body.closest('.sheet-body')?.scrollTo?.({ top: 0 });
  }

  function draw() {
    const c = game.select('focus.control');
    const t = game.select('focus.time');
    const slots = planSlots(game);
    const curSlot = slots[index]?.slot;
    const opts = game.select('focus.options', index);
    const statNames = Object.fromEntries(game.ctx.data['defs/stats'].stats.map((d) => [d.id, d.name]));
    titleEl.textContent = `${index + 1}번 칸`;

    // 묶음(생활·진로·일)별로. 잠긴 진로 활동은 이유와 함께 보인다(shown)
    const cellOf = (a) => {
        const isCur = curSlot?.kind === 'activity' && curSlot.id === a.id;
        const ok = (a.unlocked && a.place.ok) || isCur;
        return h(
          'button',
          {
            class: `cell${isCur ? ' cur' : ''}`,
            disabled: ok ? null : true,
            onclick: () => pick({ kind: 'activity', id: a.id }),
            'data-act': a.id,
            title: Object.keys(a.stats).map((s) => statNames[s]).join(' · '),
          },
          a.count ? h('span', { class: 'cnt' }, `×${a.count}`) : null,
          icon(`activity.${a.id}`, { fallback: a.icon }),
          h('span', { class: 'nm' }, a.name),
          h('span', { class: 'eff' }, ...activityEffect(game.ctx.data, a).split(' / ').map((part) => h('span', {}, part))),
          ok
            ? h('span', { class: 'cost' }, `⚡${a.cost.energy > 0 ? a.cost.energy : `+${-a.cost.energy}`}${a.cost.money ? ` · 월 ${wonUnit(a.cost.money)}` : ''}`)
            : h('span', { class: 'why' }, a.unlocked ? a.place.reason : a.lock_hint ?? '아직 못 함'),
        );
      };
    const groups = game.select('focus.groups').map((g) => ({ ...g, acts: opts.activities.filter((a) => a.shown && a.group === g.id) })).filter((g) => g.acts.length);
    const clearCell = h('button', { class: 'cell clear', onclick: () => pick(null), disabled: curSlot ? null : true }, h('span', { class: 'ic' }, '⌫'), h('span', { class: 'nm' }, '비우기'));
    const groupBlocks = groups.flatMap((g, gi) => [
      h('div', { class: 'grid-title', 'data-sec': gi === 0 ? 'acts' : `group-${g.id}`, 'data-group': g.id }, g.name || '활동'),
      h('div', { class: 'grid3' }, ...g.acts.map(cellOf), gi === 0 ? clearCell : null),
    ]);

    // 사람 칸: 아바타·이름·관계 단계·비용(사람마다 다름). 친한 순(relations.groups 순서)
    const p = opts.person;
    const order = Object.values(game.select('relations.groups')).flat();
    const personCells = [...p.targets]
      .sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id))
      .map((tg) => {
        const pc = personCard(game, tg.id);
        const isCur = curSlot?.kind === 'person' && curSlot.target === tg.id;
        const ok = tg.place.ok || isCur;
        return h(
          'button',
          {
            class: `cell person${isCur ? ' cur' : ''}`,
            disabled: ok ? null : true,
            onclick: () => pick({ kind: 'person', target: tg.id }),
            'data-person': tg.id,
            'aria-label': `${pc.name}${pc.label !== pc.name ? `(${pc.label})` : ''}과 시간 보내기${ok ? `, 에너지 ${tg.cost.energy}` : `, 못 고름: ${tg.place.reason}`}`,
          },
          tg.placed && !isCur ? h('span', { class: 'cnt' }, '✓') : null,
          personAvatar(pc),
          h('span', { class: 'nm' }, pc.name),
          pc.label !== pc.name ? h('span', { class: 'lbl' }, pc.label) : null,
          ok
            ? h('span', { class: 'cost' }, `⚡${tg.cost.energy}${tg.cost.money ? ` · 월 ${wonUnit(tg.cost.money)}` : ''}`)
            : h('span', { class: 'why' }, tg.place.reason),
        );
      });

    const keep = h('input', { type: 'checkbox' });
    keep.checked = !!app.prefs().keepFocus;
    keep.addEventListener('change', () => app.setPref('keepFocus', keep.checked));

    // 남은 빈 칸 처리(설정, 턴이 지나도 유지): 비워두기(자유 시간) / 자동 채우기(성향대로)
    const fill = game.select('focus.fill');
    const fillOpt = (value, label, hint) => {
      const input = h('input', { type: 'radio', name: 'fb-fill', value, 'data-fill': value });
      input.checked = fill === value;
      input.addEventListener('change', () => input.checked && (act('focus.setFill', { fill: value }), draw()));
      return h('label', { class: 'radio' }, input, h('span', {}, h('b', {}, label), h('span', { class: 'hint' }, hint)));
    };

    const statLines = opts.activities.filter((a) => a.shown).map((a) => `${a.icon} ${a.name}: ${Object.keys(a.stats).map((s) => statNames[s]).join('·') || '능력치 없음'}${a.desc ? ` — ${a.desc}` : ''}`);

    const jump = (sel) => () => body.querySelector(sel)?.scrollIntoView({ block: 'start', behavior: 'smooth' });
    // 빈 칸 정책은 '지금 적용되는 상태' 하나로(review-6.5 B-04): 아직 고르기 전이면 설정과 상관없이 전부 자동
    const policy = emptyPolicy(game);
    body.replaceChildren(
      // 위 고정: 칸·자원·편집 중인 칸·방금 바꾼 것·바로가기(P1-05)
      h(
        'div',
        { class: 'fg-top' },
        h(
          'div',
          { class: 'fb-slots', style: { '--n': slots.length } },
          ...slots.map(({ slot, i, locked }) =>
            slotButton(app, slot, i, locked, { active: i === index, onclick: () => (locked ? toast('부모님이 정한 칸이에요') : ((index = i), (lastMsg = null), draw())) }),
          ),
        ),
        h('div', { class: 'fg-state', 'aria-live': 'polite' },
          h('b', {}, `편집 중: ${index + 1}번 칸${curSlot ? ` (${defOf(game, curSlot).name})` : ''}`),
          lastMsg ? h('span', { class: 'fg-msg' }, `✓ ${lastMsg}`) : null),
        h('div', { class: 'row', style: { justifyContent: 'space-between' } }, resLine(game), info({ label: '초점 자원 설명' },
        h('p', {}, MODE_HINT[c.mode]?.(c) ?? ''),
        t.fixed.length ? h('p', {}, `고정 일정: ${t.fixed.map((f) => `${f.name} ${f.slots}칸`).join(', ')}`) : null,
        h('p', {}, '⏱ 시간 · ⚡ 에너지 · ₩ 한 달 용돈. 에너지를 넘기면 넘긴 만큼 스트레스가 쌓이고, 휴식은 에너지를 돌려줘요.'),
        h('p', {}, '🧑 사람 칸: 그 사람과 시간을 보내 친밀·신뢰가 올라요. 비용은 사람마다 다르고(멀리 이사 간 사람은 더 들어요), 한 사람은 한 칸만.'),
        ...statLines.map((l) => h('p', {}, l)),
      )),
        h('div', { class: 'fg-jumps' },
          h('button', { class: 'chip act', onclick: jump('[data-sec="acts"]') }, '활동'),
          groups.some((g) => g.id === 'career') ? h('button', { class: 'chip act', onclick: jump('[data-group="career"]'), 'data-jump-career': '' }, groups.find((g) => g.id === 'career').name) : null,
          findWorkButton(app),
          personCells.length ? h('button', { class: 'chip act', onclick: jump('[data-sec="people"]') }, '사람') : null,
          h('button', { class: 'chip act', onclick: jump('[data-sec="fill"]'), 'aria-label': `빈 칸 설정 — 지금: ${policy.long}`, 'data-fill-state': policy.id }, `빈 칸: ${policy.short}`)),
      ),
      ...groupBlocks,
      personCells.length ? h('div', { class: 'grid-title', 'data-sec': 'people' }, `${p.icon} 함께 보낼 사람`) : null,
      personCells.length ? h('div', { class: 'grid3 people' }, ...personCells) : null,
      h(
        'fieldset',
        { class: 'fill-opts', 'data-sec': 'fill' },
        h('legend', {}, '남은 칸'),
        h('p', { class: 'hint', 'data-fill-now': '' }, `지금: ${policy.long}`),
        fillOpt('empty', '남은 칸 비워두기', '자유 시간(효과 없음)'),
        fillOpt('auto', '남은 칸 자동 채우기', '성향대로 골라 줘요'),
      ),
      h(
        'div',
        { class: 'btn-row' },
        h('button', { class: 'btn', onclick: () => (act('focus.autoFill'), draw()) }, '지금 채우기'),
        h('button', { class: 'btn', onclick: () => (act('focus.clear'), draw()) }, '모두 비우기'),
      ),
      h('label', { class: 'toggle' }, h('span', {}, '매 턴 지난번처럼 자동 유지'), keep),
      // 하단 고정: 지난번처럼 · 완료
      h(
        'div',
        { class: 'sheet-foot' },
        h('button', { class: 'btn', onclick: () => (act('focus.keepLast'), draw()), disabled: game.select('focus.last') ? null : true }, '지난번처럼'),
        h('button', { class: 'btn primary', onclick: () => close(), 'data-done': '' }, '완료'),
      ),
    );
  }

  draw();
  const close = sheet(titleEl, body, { cls: 'focus-sheet', onClose: () => app.saveNow?.() });
}

/** "다음 턴" 직전: 설정에 따라 이전 배분 유지 */
export function beforeTurn(game) {
  const plan = game.select('focus.plan');
  if (loadPrefs().keepFocus && !plan.chosen && game.select('focus.last') && game.select('focus.control').playerSlots > 0) {
    game.dispatch('focus.keepLast');
  }
}
