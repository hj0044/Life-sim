// 게임 화면 셸: 상단 주인공 카드 + 탭 화면 + 하단 탭바.
// 엔진은 selectors로 읽고 actions/nextTurn으로만 바꾼다. 연출 판단은 src/narration/present.js.
import { createGame } from '../engine/game.js';
import { fastForward } from '../engine/systems/pacing.js';
import { randomSeed } from '../engine/core/rng.js';
import { data } from '../data/bundle.js';
import { createNarrator, namesFromData } from '../narration/narrate.js';
import { validateUiData, themeOf, intSnapshot, chapterOf } from '../narration/present.js';
import { h, toast, holdModal } from './components/index.js';
import { loadSlot, saveSlot, loadPrefs, savePrefs } from './storage.js';
import { tabs } from './tabs/index.js';
import { hero } from './hero.js';
import { beforeTurn } from './focusbar.js';
import { playTurn, chapterScene, eventScene, pendingEvents } from './scenes.js';
import { askName } from './name.js';
import { createCharacter } from './create.js';
import { suggestName } from '../narration/present.js';

export async function startApp(root) {
  const game = createGame({ data });
  const narrate = createNarrator(data['narration/ko'], { names: namesFromData(data) });
  const uiErrors = validateUiData(data);
  const dataErrors = [...game.dataErrors, ...uiErrors];
  if (dataErrors.length) console.error(`[데이터 검증 실패] ${dataErrors.length}건\n` + dataErrors.join('\n'));

  const heroEl = h('header', { class: 'hero' });
  const viewEl = h('main', { class: 'view' });
  const dockEl = h('div', { class: 'dock' });
  const tabbar = h('nav', { class: 'tabbar', style: { '--n': tabs.length }, 'aria-label': '탭' });
  const banner = dataErrors.length ? h('div', { class: 'banner' }, `데이터 오류 ${dataErrors.length}건 — 메뉴 › 디버그에서 확인`) : null;
  root.replaceChildren(...[heroEl, banner, viewEl, dockEl, tabbar].filter(Boolean));

  let current = tabs[0].id;
  let busy = false;

  const app = {
    game,
    data,
    narrate,
    dataErrors,
    toast,
    get busy() {
      return busy;
    },
    prefs: () => loadPrefs(),
    setPref(key, value) {
      savePrefs({ ...loadPrefs(), [key]: value });
    },
    render,
    autosave,
    saveNow,
    resumePending,
    loadState,
    step,
    forward,
    newGame,
    switchTab,
    playEvents,
  };

  /** 대기 중인 이벤트를 지금 고르게 한다(불러온 뒤 이어하기·'선택 이어하기' 버튼·디버그 '이벤트 띄우기'). 하나 고를 때마다 즉시 저장 */
  async function playEvents() {
    if (busy) return;
    busy = true;
    const release = holdModal();
    try {
      await pendingEvents(app, !!loadPrefs().fast);
    } catch (err) {
      console.error(err);
    }
    busy = false;
    render();
    release();
    await saveNow();
  }

  /** 불러온 세이브에 선택을 기다리는 이벤트가 있으면 진행 화면에서 그 선택 장면부터 다시 */
  async function resumePending() {
    if (!game.select('events.pending').length) return;
    current = 'progress';
    render();
    await playEvents();
  }

  /** 세이브 state를 붙이고 화면 갱신 → 대기 이벤트 이어하기(자동 저장 복원·파일 불러오기 공용) */
  async function loadState(state) {
    game.load(state);
    render();
    await resumePending();
  }

  function render() {
    document.documentElement.dataset.theme = themeOf(game)?.id ?? 'youth';
    const tab = tabs.find((t) => t.id === current);
    const compact = tab.id !== tabs[0].id; // 진행 탭만 전체 상단, 나머지는 축약(P2-01)
    heroEl.className = `hero${compact ? ' compact' : ''}`;
    heroEl.replaceChildren(...hero(app, { compact }));
    const scroll = tab.id === lastTab ? viewEl.scrollTop : 0;
    viewEl.className = `view ${tab.id}`;
    viewEl.replaceChildren(tab.render(app));
    viewEl.scrollTop = scroll;
    lastTab = tab.id;
    const dock = tab.dock?.(app);
    dockEl.hidden = !dock;
    dockEl.replaceChildren(...(dock ? [dock] : []));
    tabbar.replaceChildren(
      ...tabs.map((t) =>
        h(
          'button',
          { class: `tab${t.id === current ? ' on' : ''}${t.soon ? ' is-soon' : ''}`, onclick: () => switchTab(t.id), 'aria-current': t.id === current ? 'page' : null, 'data-tab': t.id },
          t.icon(),
          h('span', {}, t.label),
          t.soon ? h('span', { class: 'soon' }, '준비 중') : null,
        ),
      ),
    );
  }
  let lastTab = null;

  function switchTab(id) {
    if (busy) return;
    current = id;
    render();
  }

  let saveTimer;
  function autosave() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => saveSlot(game.state).catch((err) => console.error('자동 저장 실패', err)), 250);
  }
  /** 즉시 저장(이벤트 선택 직후·초점 배치 확정 — 창을 바로 닫아도 남게) */
  function saveNow() {
    clearTimeout(saveTimer);
    return saveSlot(game.state).catch((err) => console.error('저장 실패', err));
  }

  /** 다음 턴: 장면 연출('턴 연출 줄이기'면 생략) → 화면 갱신 */
  async function step() {
    if (busy) return;
    // 선택을 기다리는 이벤트가 있으면 턴을 넘기지 않고 그 선택부터(자동 결정은 '선택 자동 결정' 설정에서만)
    if (game.blocked() && !loadPrefs().autoChoice) return playEvents();
    busy = true;
    const release = holdModal(); // 장면 묶음이 끝나고 다시 그린 뒤 하단 주 동작으로 포커스 복귀
    const before = intSnapshot(game);
    const beforeState = { chapter: chapterOf(game)?.id };
    const logFrom = game.state.log.length ? game.state.log[game.state.log.length - 1] : null;
    try {
      beforeTurn(game);
      game.nextTurn({ auto: !!loadPrefs().autoChoice });
    } catch (err) {
      console.error(err);
      toast(`오류: ${err.message}`);
    }
    autosave();
    const idx = logFrom ? game.state.log.lastIndexOf(logFrom) + 1 : 0;
    const entries = game.state.log.slice(idx);
    try {
      await playTurn(app, { before, beforeState, entries, fast: !!loadPrefs().fast });
      autosave(); // 이벤트 선택 결과 저장(선택은 playTurn 안에서 받는다)
    } catch (err) {
      console.error(err);
    }
    busy = false;
    render();
    release();
  }

  /**
   * 여러 턴 진행: 현재 초점을 유지한 채 'moment'(다음 중요 순간까지) / 'span'(한 학기·3개월) 진행.
   * 선택 이벤트·챕터 전환·이정표·초점 무효·큰 변화에서 멈추고(엔진 pacing), 요약 카드 한 장 + 멈춘 순간 + 선택을 보여준다.
   */
  async function forward(mode) {
    if (busy) return;
    if (game.blocked()) return playEvents();
    busy = true;
    const release = holdModal();
    render();
    await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0))); // '진행 중' 화면을 먼저 그린다
    const before = intSnapshot(game);
    const beforeState = { chapter: chapterOf(game)?.id };
    let res = null;
    try {
      beforeTurn(game);
      const planned = game.select('pacing.expectedEnd', mode); // 옵션에 보였던 예상 종료 — 요약에 '예정'과 실제 멈춘 날을 함께(UI_RULES 4)
      res = fastForward(game, { mode, stopWhen: (g) => (chapterOf(g)?.id !== beforeState.chapter ? 'chapter' : null) });
      res.planned = planned;
    } catch (err) {
      console.error(err);
      toast(`오류: ${err.message}`);
    }
    await saveNow();
    if (res && res.turns) {
      const lastTurn = res.entries.at(-1)?.turn;
      const entries = res.entries.filter((e) => e.turn === lastTurn);
      try {
        await playTurn(app, { before, beforeState, entries, forward: res, fast: !!loadPrefs().fast });
      } catch (err) {
        console.error(err);
      }
      await saveNow();
    }
    busy = false;
    render();
    release();
  }

  /** 새 인생: ask면 캐릭터 생성 화면(기본 정보 → … → 확인)을 거친다. ask=false는 디버그·스크립트용 즉시 랜덤 시작 */
  async function newGame(seed, { ask = true } = {}) {
    const prefs = loadPrefs();
    const s = seed ?? (prefs.fixedSeed != null && prefs.fixedSeed !== '' ? prefs.fixedSeed : randomSeed());
    if (ask) {
      const r = await createCharacter(app, { seed: s });
      game.newGame({ seed: r.seed, preset: r.preset });
      if (!game.select('profile.name')) game.dispatch('profile.setName', { name: suggestName(game) });
    } else game.newGame({ seed: s });
    current = tabs[0].id;
    render();
    if (ask) {
      const ch = chapterOf(game);
      if (ch && !loadPrefs().fast) await chapterScene(ch);
    }
    render();
    autosave();
  }

  // 시작: 저장된 게임 불러오기
  const saved = await loadSlot();
  if (saved.ok) {
    game.load(saved.state);
    render();
    if (!game.select('profile.name')) {
      await askName(app);
      render();
      autosave();
    }
    await resumePending();
  } else {
    if (saved.reason === 'version') toast('세이브 버전이 바뀌어 새로 시작합니다');
    if (saved.reason === 'invalid') toast('세이브를 읽을 수 없어 새로 시작합니다');
    await newGame();
  }

  // 개발·스크린샷 스크립트용 핸들(읽기 위주)
  globalThis.__lifesim = app;
  return app;
}
