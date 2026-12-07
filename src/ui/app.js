// 최소 UI 셸(세로 모바일). 엔진은 selectors로 읽고 actions/nextTurn으로만 바꾼다.
import { createGame } from '../engine/game.js';
import { randomSeed } from '../engine/core/rng.js';
import { data } from '../data/bundle.js';
import { createNarrator, namesFromData, formats } from '../narration/narrate.js';
import { h, openSheet, toast } from './dom.js';
import { loadSlot, saveSlot, exportFile, importFile, loadPrefs } from './storage.js';
import { openDebug } from './debug.js';
import { openStats, statusMeters } from './stats.js';
import { focusBar, beforeTurn } from './focus.js';

const LOG_RENDER_MAX = 300;

export async function startApp(root) {
  const game = createGame({ data });
  const narrate = createNarrator(data['narration/ko'], { names: namesFromData(data) });
  if (game.dataErrors.length) {
    console.error(`[데이터 검증 실패] ${game.dataErrors.length}건\n` + game.dataErrors.join('\n'));
  }

  // ── 레이아웃 ──
  const ageEl = h('div', { class: 'age' });
  const dateEl = h('div', { class: 'date' });
  const gradeEl = h('div', { class: 'grade' });
  const unitEl = h('div', { class: 'unit' });
  const logEl = h('div', { class: 'log', role: 'log', 'aria-live': 'polite' });
  const nextBtn = h('button', { class: 'next', onclick: () => step() }, '다음 턴');
  const focusEl = h('div', { class: 'focus-wrap' });
  const menuBtn = h('button', { class: 'icon menu', 'aria-label': '메뉴', onclick: () => openMenu() }, '☰');
  const statsBtn = h('button', { class: 'icon stats-btn', 'aria-label': '스탯', onclick: () => openStats(app) }, '👤');
  const statusEl = h('button', { class: 'status-row', 'aria-label': '상태 · 스탯 보기', onclick: () => openStats(app) });
  const errBanner = game.dataErrors.length
    ? h('div', { class: 'banner' }, `데이터 오류 ${game.dataErrors.length}건 — 디버그 메뉴에서 확인`)
    : null;

  root.replaceChildren(
    ...[h('header', { class: 'top' },
      h('div', { class: 'top-line' }, h('div', { class: 'top-main' }, ageEl, h('div', { class: 'top-sub' }, dateEl, h('div', { class: 'row' }, gradeEl, unitEl))), statsBtn, menuBtn),
      statusEl),
    errBanner,
    logEl,
    h('footer', { class: 'bottom' }, focusEl, nextBtn)].filter(Boolean),
  );

  // ── 렌더 ──
  function render() {
    const L = game.select('time.labels');
    ageEl.textContent = `${L.age}살`;
    dateEl.textContent = formats.dateW(L.date);
    gradeEl.textContent = `${L.grade} · ${L.season}`;
    unitEl.textContent = `턴: ${L.unit.name ?? L.unit.id}${L.dense ? ' (촘촘)' : ''}`;
    statusEl.replaceChildren(...statusMeters(game));
    focusEl.replaceChildren(focusBar(app));
    renderLog();
  }

  function renderLog() {
    const entries = game.state.log.slice(-LOG_RENDER_MAX);
    const frag = document.createDocumentFragment();
    for (const e of entries) {
      const cls = e.type === 'period' ? 'entry period' : `entry ${e.type}`;
      frag.append(h('div', { class: cls }, narrate(e)));
    }
    logEl.replaceChildren(frag);
    logEl.scrollTop = logEl.scrollHeight;
  }

  // ── 저장(자동) ──
  let saveTimer;
  function autosave() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      saveSlot(game.state).catch((err) => console.error('자동 저장 실패', err));
    }, 250);
  }

  function step() {
    try {
      beforeTurn(game);
      game.nextTurn();
    } catch (err) {
      console.error(err);
      toast(`오류: ${err.message}`);
    }
    render();
    autosave();
  }

  function newGame(seed) {
    const prefs = loadPrefs();
    const s = seed ?? (prefs.fixedSeed != null && prefs.fixedSeed !== '' ? prefs.fixedSeed : randomSeed());
    game.newGame({ seed: s });
    render();
    autosave();
  }

  // ── 메뉴 ──
  function openMenu() {
    const close = openSheet(
      '메뉴',
      h(
        'div',
        { class: 'menu-list' },
        h('button', {
          onclick: () => {
            if (confirm('지금 인생을 버리고 새로 시작할까요?')) {
              close();
              newGame();
              toast('새 게임');
            }
          },
        }, '새 게임'),
        h('button', {
          onclick: async () => {
            await saveSlot(game.state);
            close();
            toast('저장했습니다');
          },
        }, '저장'),
        h('button', { onclick: () => exportFile(game.state) }, '세이브 내보내기 (JSON)'),
        h('button', {
          onclick: async () => {
            const r = await importFile();
            if (r.ok) {
              game.load(r.state);
              render();
              await saveSlot(game.state);
              close();
              toast('불러왔습니다');
            } else if (r.reason !== 'cancel') {
              toast(r.reason === 'version' ? '세이브 버전이 달라 불러올 수 없습니다' : '올바른 세이브 파일이 아닙니다');
            }
          },
        }, '세이브 불러오기 (JSON)'),
        h('button', { class: 'ghost', onclick: () => (close(), openDebug(app)) }, '🛠 디버그'),
      ),
    );
  }

  const app = { game, render, autosave, newGame, toast };

  // ── 시작: 저장된 게임 불러오기 ──
  const saved = await loadSlot();
  if (saved.ok) {
    game.load(saved.state);
    render();
  } else {
    newGame();
    if (saved.reason === 'version') toast('세이브 버전이 바뀌어 새로 시작합니다');
    if (saved.reason === 'invalid') toast('세이브를 읽을 수 없어 새로 시작합니다');
  }

  if (import.meta.env?.DEV) globalThis.__game = game;
  return app;
}
