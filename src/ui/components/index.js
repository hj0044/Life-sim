// 공통 UI 컴포넌트. 모든 화면은 이것들(+ tokens.css의 토큰)로만 만든다.
//   h        DOM 생성
//   icon     에셋 ID → 이미지 또는 이모지
//   card     카드(제목·본문·꼬리)
//   chip     칩(아이콘+글자, 누를 수 있음)
//   bar      막대(값 바뀌면 이전 값에서 채워지는 애니메이션)
//   num      숫자(값 바뀌면 카운트업)
//   delta    ▲3 / ▼2 표시
//   info     ⓘ 접힘 설명
//   sheet    아래에서 올라오는 시트
//   toast    잠깐 뜨는 알림(큐)
//   fullscreen 전체 화면 연출(모달 — 하단 계속/요약으로, Promise)
//   choiceScreen 선택 장면(모달)
//   holdModal 장면 묶음 동안 배경 inert 유지
import { asset } from '../assets.js';

export function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props ?? {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
    else if (k === 'text') el.textContent = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat(Infinity)) {
    if (c == null || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

export const reducedMotion = () => globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
export const nextFrame = (fn) => requestAnimationFrame(() => requestAnimationFrame(fn));

/** 에셋 아이콘. size: CSS 길이 */
export function icon(id, { fallback, cls = '', label } = {}) {
  const a = asset(id, fallback);
  if (a.src) return h('img', { class: `ic img ${cls}`, src: a.src, alt: label ?? '', draggable: 'false' });
  return h('span', { class: `ic ${cls}`, 'aria-hidden': label ? null : 'true', 'aria-label': label ?? null, role: label ? 'img' : null }, a.emoji);
}

export function card({ title, sub, cls = '', onclick, tail, label, attrs } = {}, ...body) {
  return h(
    onclick ? 'button' : 'section',
    { class: `card ${cls}`, onclick, 'aria-label': label ?? null, ...(attrs ?? {}) },
    title || sub ? h('div', { class: 'card-head' }, title ? h('div', { class: 'card-title' }, title) : null, sub ? h('div', { class: 'card-sub' }, sub) : null) : null,
    ...body,
    tail ? h('div', { class: 'card-tail' }, tail) : null,
  );
}

export function chip({ iconId, emoji, text, cls = '', onclick, label, badge } = {}) {
  return h(
    onclick ? 'button' : 'span',
    { class: `chip ${cls}`, onclick, 'aria-label': label ?? null },
    iconId ? icon(iconId, { fallback: emoji }) : emoji ? h('span', { class: 'ic' }, emoji) : null,
    text != null ? h('span', { class: 'chip-text' }, text) : null,
    badge ? h('span', { class: 'chip-badge' }, badge) : null,
  );
}

// 이전에 그린 값 기억(키별) → 다시 그릴 때 이전 값에서 새 값으로 애니메이션
const last = new Map();

/** 막대. key가 있으면 이전 값에서 채워진다. marks: [{ at(0~100), cls }] */
export function bar({ key, value, max = 100, cls = '', ghost, marks = [], label, valueText }) {
  const pct = (v) => `${Math.max(0, Math.min(100, (v / max) * 100))}%`;
  const prev = key != null && last.has(key) ? last.get(key) : value;
  if (key != null) last.set(key, value);
  const fill = h('i', { class: 'bar-fill', style: { width: pct(prev) } });
  const el = h(
    'div',
    { class: `bar ${cls}`, role: 'progressbar', 'aria-valuenow': Math.round(value), 'aria-valuemin': 0, 'aria-valuemax': max, 'aria-label': label ?? null, 'aria-valuetext': valueText ?? null },
    ghost != null ? h('i', { class: 'bar-ghost', style: { width: pct(ghost) } }) : null,
    fill,
    ...marks.map((m) => h('i', { class: `bar-mark ${m.cls ?? ''}`, style: { left: pct(m.at) } })),
  );
  if (prev !== value) {
    if (reducedMotion()) fill.style.width = pct(value);
    else nextFrame(() => (fill.style.width = pct(value)));
  }
  return el;
}

/** 정수 숫자. key가 있으면 이전 값에서 카운트업 */
export function num({ key, value, cls = '', format = (n) => String(n) }) {
  const v = Math.round(value);
  const prev = key != null && last.has(`#${key}`) ? last.get(`#${key}`) : v;
  if (key != null) last.set(`#${key}`, v);
  const el = h('b', { class: `num ${cls}` }, format(prev));
  if (prev !== v) countUp(el, prev, v, format);
  return el;
}

export function countUp(el, from, to, format = (n) => String(n), ms = 700) {
  if (reducedMotion() || from === to) return void (el.textContent = format(to));
  el.classList.add(to > from ? 'up' : 'down');
  const t0 = performance.now();
  const tick = (t) => {
    const k = Math.min(1, (t - t0) / ms);
    const e = 1 - (1 - k) ** 3;
    el.textContent = format(Math.round(from + (to - from) * e));
    if (k < 1) requestAnimationFrame(tick);
    else setTimeout(() => el.classList.remove('up', 'down'), 400);
  };
  requestAnimationFrame(tick);
}

/** ▲3 / ▼2. good=false면 오를 때 나쁜 색(스트레스 등) */
export function delta(d, { good = true, unit = '' } = {}) {
  if (!d) return null;
  const up = d > 0;
  const tone = up === good ? 'pos' : 'neg';
  return h('span', { class: `delta ${tone}` }, `${up ? '▲' : '▼'}${Math.abs(d)}${unit}`);
}

/** ⓘ 설명 접힘 */
/** ⓘ 접힘 설명. 첫 인자 { label }로 대상을 접근성 이름에 넣는다(UI_RULES 9: '초점 자원 설명') */
export function info(...body) {
  const opt = body[0] && typeof body[0] === 'object' && !(body[0] instanceof Node) && 'label' in body[0] ? body.shift() : {};
  return h('details', { class: 'info' }, h('summary', { 'aria-label': opt.label ?? '설명' }, 'ⓘ'), h('div', { class: 'info-body' }, ...body));
}

const FOCUSABLE = 'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex]:not([tabindex="-1"])';
const focusables = (root) => [...root.querySelectorAll(FOCUSABLE)].filter((el) => !el.closest('[hidden]') && el.getClientRects().length);
let sheetSeq = 0;
let handoff = null; // 시트 → 시트 전환 때 처음 연 요소

/** 연 요소를 다시 찾는 열쇠: data-* 속성(화면을 다시 그려 원래 요소가 사라져도 같은 칸을 찾는다) */
function focusKey(el) {
  if (!el || el === document.body) return null;
  const attrs = [...el.attributes].filter((a) => a.name.startsWith('data-'));
  if (!attrs.length) return null;
  return `${el.tagName.toLowerCase()}${attrs.map((a) => `[${a.name}="${CSS.escape(a.value)}"]`).join('')}`;
}

/**
 * 시트(모달 대화상자). 반환: close()
 * 접근성: 열면 시트 안으로 포커스(본문의 [data-autofocus] → 첫 버튼), Tab은 시트 안에서만 돈다, Escape로 닫힘,
 * 닫으면 연 요소로 포커스 복귀(다시 그려졌으면 같은 data-* 속성의 요소). 이름: 제목(aria-labelledby) 또는 label.
 * 본문을 통째로 다시 그려 포커스가 시트 밖으로 빠지면 다시 시트 안으로 옮긴다.
 */
export function sheet(title, body, { cls = '', onClose, label } = {}) {
  let closed = false;
  // 시트에서 시트로 바꿔 열면(사건 상세 → 인물 상세) 처음 연 요소를 이어받는다 — 마지막 시트가 닫힐 때 그곳으로(review-6.5 B-01)
  const inherited = handoff;
  handoff = null;
  const opener = inherited ? inherited.opener : document.activeElement;
  const openerKey = inherited ? inherited.openerKey : focusKey(opener);
  const titleId = `sheet-title-${++sheetSeq}`;
  let restoreInert = () => {};
  /** close({ handoff: true }): 곧바로 다른 시트를 열 때 — 포커스를 돌려주지 않고 다음 시트에 연 요소를 넘긴다 */
  const close = ({ handoff: pass = false } = {}) => {
    if (closed) return;
    closed = true;
    observer.disconnect();
    restoreInert();
    overlay.classList.add('closing');
    setTimeout(() => overlay.remove(), reducedMotion() ? 0 : 180);
    onClose?.();
    if (pass) {
      handoff = { opener, openerKey };
      queueMicrotask(() => { handoff = null; }); // 같은 흐름에서 열리지 않으면 버린다
      return;
    }
    // 연 요소로 포커스 복귀(onClose·다시 그리기가 끝난 다음 프레임)
    requestAnimationFrame(() => {
      const back = opener?.isConnected ? opener : openerKey ? [...document.querySelectorAll(openerKey)].find((el) => !overlay.contains(el) && !el.closest('[inert]')) : null;
      back?.focus({ preventScroll: true });
    });
  };
  const bodyEl = h('div', { class: 'sheet-body' }, body);
  const dialog = h(
    'div',
    { class: `sheet ${cls}`, role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': label ? null : titleId, 'aria-label': label ?? null, tabindex: '-1' },
    h('div', { class: 'sheet-grip' }),
    h('div', { class: 'sheet-head' }, h('div', { class: 'sheet-title', id: titleId }, title), h('button', { class: 'icon-btn', onclick: close, 'aria-label': '닫기' }, '✕')),
    bodyEl,
  );
  const focusInside = () => {
    const target = bodyEl.querySelector('[data-autofocus]:not([disabled])') ?? focusables(bodyEl)[0] ?? dialog;
    target.focus({ preventScroll: true });
  };
  const overlay = h(
    'div',
    {
      class: 'overlay',
      onclick: (e) => e.target === overlay && close(),
      onkeydown: (e) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          close();
        } else if (e.key === 'Tab') {
          const list = focusables(dialog);
          if (!list.length) return void e.preventDefault();
          const first = list[0];
          const lastEl = list[list.length - 1];
          const i = list.indexOf(document.activeElement);
          if (e.shiftKey && (i <= 0)) {
            e.preventDefault();
            lastEl.focus();
          } else if (!e.shiftKey && (i === -1 || document.activeElement === lastEl)) {
            e.preventDefault();
            first.focus();
          }
        }
      },
    },
    dialog,
  );
  // 본문을 다시 그리면(replaceChildren) 포커스된 요소가 사라진다 → 시트 안으로 되돌린다
  const observer = new MutationObserver(() => {
    if (!closed && !dialog.contains(document.activeElement)) focusInside();
  });
  observer.observe(bodyEl, { childList: true, subtree: true });
  // 배경 비활성(UI_RULES 2): 시트가 떠 있는 동안 #app과 다른 층(장면·아래 시트)을 inert로 — 이 시트가 바꾼 것만 되돌린다
  const changed = [...document.body.children].filter((el) => el !== overlay && !el.inert && !el.classList.contains('toast'));
  for (const el of changed) el.inert = true;
  restoreInert = () => { for (const el of changed) el.inert = false; };
  document.body.append(overlay);
  focusInside();
  return close;
}

// 토스트 큐
const queue = [];
let showing = false;
export function toast(msg, { tone = '', ms = 1700 } = {}) {
  queue.push({ msg, tone, ms });
  if (!showing) pump();
}
function pump() {
  const next = queue.shift();
  if (!next) return void (showing = false);
  showing = true;
  let el = document.querySelector('.toast');
  if (!el) {
    el = h('div', { class: 'toast', role: 'status', 'aria-live': 'polite' });
    document.body.append(el);
  }
  el.className = `toast ${next.tone}`;
  // 상단 주인공 머리(이름·나이)를 가리지 않게 그 아래에 띄운다(세션 6.5 [0]). 머리가 화면 밖이면 기본 위치(CSS).
  const hero = document.querySelector('header.hero');
  const hb = hero?.getBoundingClientRect?.();
  el.style.top = hb && hb.bottom > 0 && hb.height > 0 ? `${Math.round(hb.bottom + 8)}px` : '';
  el.replaceChildren(next.msg instanceof Node ? next.msg : document.createTextNode(next.msg));
  nextFrame(() => el.classList.add('show'));
  setTimeout(() => {
    el.classList.remove('show');
    setTimeout(pump, 220);
  }, next.ms);
}

// ── 모달 층(UI_RULES 2) ─────────────────────────────────────────
// 전체 화면 장면(이벤트 선택·결과·장 전환·턴 장면)은 모달이다: 열려 있는 동안 #app은 inert(포커스·스크린리더 차단),
// Tab은 장면 안에서만 돈다. 장면이 연달아 열리면(선택 → 결과 → …) 층을 이어 쓰고, 마지막 장면이 닫히고 화면을
// 다시 그린 다음 프레임에 연 요소(다시 그려졌으면 같은 data-* 요소, 없으면 하단 주 동작)로 포커스를 돌려준다.
let modalDepth = 0;
let modalOpener = null;
function modalOpen() {
  if (modalDepth++ === 0) {
    const a = document.activeElement;
    modalOpener = a && a !== document.body ? { el: a, key: focusKey(a) } : null;
    const app = document.getElementById('app');
    if (app) app.inert = true;
  }
}
function modalClose() {
  // 다음 장면이 바로 이어 열리면(같은 작업 흐름) 층을 유지한다 — 판단은 다음 프레임에
  setTimeout(() => {
    if (--modalDepth > 0) return;
    const app = document.getElementById('app');
    if (app) app.inert = false;
    const o = modalOpener;
    modalOpener = null;
    requestAnimationFrame(() => {
      if (modalDepth > 0) return;
      const pick = (el) => (el && el.isConnected && !el.disabled && !el.closest('[inert]') ? el : null);
      const target = pick(o?.el) ?? (o?.key ? pick(document.querySelector(o.key)) : null) ?? pick(document.querySelector('[data-primary]'));
      target?.focus({ preventScroll: true });
    });
  }, 0);
}
/** 모달 안에서 Tab 순환(첫↔끝) */
function trapTab(e, root) {
  if (e.key !== 'Tab') return;
  const list = focusables(root);
  if (!list.length) return void e.preventDefault();
  const first = list[0];
  const lastEl = list[list.length - 1];
  const i = list.indexOf(document.activeElement);
  if (e.shiftKey && i <= 0) {
    e.preventDefault();
    lastEl.focus();
  } else if (!e.shiftKey && (i === -1 || document.activeElement === lastEl)) {
    e.preventDefault();
    first.focus();
  }
}
/** 장면 묶음(한 턴의 연출 전체) 동안 층을 잡아 둔다 — 장면 사이 비동기 저장 중에도 배경이 살아나지 않게. 반환: release() */
export function holdModal() {
  modalOpen();
  let released = false;
  return () => {
    if (released) return;
    released = true;
    modalClose();
  };
}
/** 장면이 열려 있는 동안 true(테스트·디버그용) */
export const modalActive = () => modalDepth > 0;

/**
 * 전체 화면 장면(모달). 하단 '계속'(next) / '요약으로'(skip). 빈 곳을 탭해도 계속.
 * Enter·Space는 포커스된 버튼이 받는다(터치와 같은 동작) — 장면 자체에 포커스가 있을 때만 '계속'. Escape = 요약으로.
 * 반환: Promise<'next'|'skip'>
 */
export function fullscreen({ cls = '', bg, skip = true, label, nextText = '계속', skipText = '요약으로' } = {}, ...body) {
  return new Promise((resolve) => {
    let done = false;
    const finish = (how) => {
      if (done) return;
      done = true;
      el.classList.add('leaving');
      setTimeout(() => el.remove(), reducedMotion() ? 0 : 200);
      modalClose();
      resolve(how);
    };
    const bgA = bg ? asset(bg) : null;
    const nextBtn = h('button', { class: 'btn primary fs-next', onclick: (e) => (e.stopPropagation(), finish('next')) }, nextText);
    const el = h(
      'div',
      {
        class: `fullscreen ${cls}`,
        role: 'dialog',
        'aria-modal': 'true',
        'aria-label': label ?? null,
        tabindex: '-1',
        style: bgA?.src ? { backgroundImage: `url("${bgA.src}")` } : null,
        onclick: () => finish('next'),
        onkeydown: (e) => {
          if (e.key === 'Escape') return void (e.preventDefault(), finish(skip ? 'skip' : 'next'));
          if ((e.key === 'Enter' || e.key === ' ') && e.target === el) return void (e.preventDefault(), finish('next'));
          trapTab(e, el);
        },
      },
      h('div', { class: 'fs-inner' }, ...body),
      h(
        'div',
        { class: 'fs-actions' },
        skip ? h('button', { class: 'btn fs-skip', onclick: (e) => (e.stopPropagation(), finish('skip')) }, skipText) : null,
        nextBtn,
      ),
    );
    modalOpen();
    document.body.append(el);
    nextBtn.focus({ preventScroll: true });
  });
}

/**
 * 선택 화면(모달): 탭으로 넘기지 않고 버튼 하나를 골라야 끝난다. Tab은 선택지 안에서 돈다.
 * options: [{ id, text, sub, disabled }] → 고른 id로 resolve. 이벤트 선택지(세션 5-1)에 쓴다.
 */
export function choiceScreen({ cls = '', label } = {}, body, options) {
  return new Promise((resolve) => {
    let done = false;
    const pick = (id) => {
      if (done) return;
      done = true;
      el.classList.add('leaving');
      setTimeout(() => el.remove(), reducedMotion() ? 0 : 200);
      modalClose();
      resolve(id);
    };
    const el = h(
      'div',
      { class: `fullscreen choice ${cls}`, role: 'dialog', 'aria-modal': 'true', 'aria-label': label ?? null, tabindex: '-1', onkeydown: (e) => trapTab(e, el) },
      h(
        'div',
        { class: 'fs-inner' },
        ...body,
        h(
          'div',
          { class: 'choice-list' },
          ...options.map((o) =>
            h(
              'button',
              { class: 'btn choice-btn', disabled: o.disabled ? true : null, onclick: (e) => (e.stopPropagation(), pick(o.id)) },
              h('span', { class: 'choice-text' }, o.text),
              o.sub ? h('span', { class: 'choice-sub' }, o.sub) : null,
            ),
          ),
        ),
      ),
    );
    modalOpen();
    document.body.append(el);
    (el.querySelector('.choice-btn:not([disabled])') ?? el).focus({ preventScroll: true });
  });
}
