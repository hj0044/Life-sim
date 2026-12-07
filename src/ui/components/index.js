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
//   fullscreen 전체 화면 연출(탭하면 닫힘, Promise)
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

export function card({ title, sub, cls = '', onclick, tail } = {}, ...body) {
  return h(
    onclick ? 'button' : 'section',
    { class: `card ${cls}`, onclick },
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
export function bar({ key, value, max = 100, cls = '', ghost, marks = [] }) {
  const pct = (v) => `${Math.max(0, Math.min(100, (v / max) * 100))}%`;
  const prev = key != null && last.has(key) ? last.get(key) : value;
  if (key != null) last.set(key, value);
  const fill = h('i', { class: 'bar-fill', style: { width: pct(prev) } });
  const el = h(
    'div',
    { class: `bar ${cls}`, role: 'progressbar', 'aria-valuenow': Math.round(value), 'aria-valuemax': max },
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
export function info(...body) {
  return h('details', { class: 'info' }, h('summary', { 'aria-label': '설명' }, 'ⓘ'), h('div', { class: 'info-body' }, ...body));
}

/** 시트. 반환: close() */
export function sheet(title, body, { cls = '', onClose } = {}) {
  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    overlay.classList.add('closing');
    setTimeout(() => overlay.remove(), reducedMotion() ? 0 : 180);
    onClose?.();
  };
  const overlay = h(
    'div',
    { class: 'overlay', onclick: (e) => e.target === overlay && close() },
    h(
      'div',
      { class: `sheet ${cls}`, role: 'dialog', 'aria-label': typeof title === 'string' ? title : null },
      h('div', { class: 'sheet-grip' }),
      h('div', { class: 'sheet-head' }, h('div', { class: 'sheet-title' }, title), h('button', { class: 'icon-btn', onclick: close, 'aria-label': '닫기' }, '✕')),
      h('div', { class: 'sheet-body' }, body),
    ),
  );
  document.body.append(overlay);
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
  el.replaceChildren(next.msg instanceof Node ? next.msg : document.createTextNode(next.msg));
  nextFrame(() => el.classList.add('show'));
  setTimeout(() => {
    el.classList.remove('show');
    setTimeout(pump, 220);
  }, next.ms);
}

/** 전체 화면 연출. 탭하면(또는 skip) 닫힌다. 반환: Promise<'next'|'skip'> */
export function fullscreen({ cls = '', bg, skip = true, label } = {}, ...body) {
  return new Promise((resolve) => {
    let done = false;
    const finish = (how) => {
      if (done) return;
      done = true;
      el.classList.add('leaving');
      setTimeout(() => el.remove(), reducedMotion() ? 0 : 200);
      resolve(how);
    };
    const bgA = bg ? asset(bg) : null;
    const el = h(
      'div',
      {
        class: `fullscreen ${cls}`,
        role: 'dialog',
        'aria-label': label ?? null,
        tabindex: '-1',
        style: bgA?.src ? { backgroundImage: `url("${bgA.src}")` } : null,
        onclick: () => finish('next'),
        onkeydown: (e) => (e.key === 'Escape' ? finish('skip') : e.key === 'Enter' || e.key === ' ' ? finish('next') : null),
      },
      h('div', { class: 'fs-inner' }, ...body),
      h('div', { class: 'fs-hint' }, '탭해서 계속'),
      skip ? h('button', { class: 'fs-skip', onclick: (e) => (e.stopPropagation(), finish('skip')) }, '건너뛰기') : null,
    );
    document.body.append(el);
    el.focus({ preventScroll: true });
  });
}

/**
 * 선택 화면: fullscreen처럼 덮지만 탭으로 넘기지 않고 버튼 하나를 골라야 끝난다.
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
      resolve(id);
    };
    const el = h(
      'div',
      { class: `fullscreen choice ${cls}`, role: 'dialog', 'aria-label': label ?? null, tabindex: '-1' },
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
    document.body.append(el);
    el.querySelector('.choice-btn:not([disabled])')?.focus({ preventScroll: true });
  });
}
