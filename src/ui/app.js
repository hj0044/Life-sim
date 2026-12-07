// 게임 화면 셸: 상단 주인공 카드 + 탭 화면 + 하단 탭바.
// 엔진은 selectors로 읽고 actions/nextTurn으로만 바꾼다. 연출 판단은 src/narration/present.js.
import { createGame } from '../engine/game.js';
import { randomSeed } from '../engine/core/rng.js';
import { data } from '../data/bundle.js';
import { createNarrator, namesFromData } from '../narration/narrate.js';
import { validateUiData, themeOf, intSnapshot, chapterOf } from '../narration/present.js';
import { h, toast } from './components/index.js';
import { loadSlot, saveSlot, loadPrefs, savePrefs } from './storage.js';
import { tabs } from './tabs/index.js';
import { hero } from './hero.js';
import { beforeTurn } from './focusbar.js';
import { playTurn, chapterScene, eventScene } from './scenes.js';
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
    step,
    newGame,
    switchTab,
    playEvents,
  };

  /** 대기 중인 이벤트를 지금 고르게 한다(디버그 메뉴 '이벤트 띄우기'·스크린샷 스크립트) */
  async function playEvents() {
    if (busy) return;
    busy = true;
    try {
      for (const p of [...game.select('events.pending')]) await eventScene(app, p.uid, { fast: !!loadPrefs().fast });
    } catch (err) {
      console.error(err);
    }
    busy = false;
    render();
    autosave();
  }

  function render() {
    document.documentElement.dataset.theme = themeOf(game)?.id ?? 'youth';
    heroEl.replaceChildren(...hero(app));
    const tab = tabs.find((t) => t.id === current);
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

  /** 다음 턴: 장면 연출(빠르게 보기면 생략) → 화면 갱신 */
  async function step() {
    if (busy) return;
    busy = true;
    const before = intSnapshot(game);
    const beforeState = { chapter: chapterOf(game)?.id };
    const logFrom = game.state.log.length ? game.state.log[game.state.log.length - 1] : null;
    try {
      beforeTurn(game);
      game.nextTurn();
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
  } else {
    if (saved.reason === 'version') toast('세이브 버전이 바뀌어 새로 시작합니다');
    if (saved.reason === 'invalid') toast('세이브를 읽을 수 없어 새로 시작합니다');
    await newGame();
  }

  // 개발·스크린샷 스크립트용 핸들(읽기 위주)
  globalThis.__lifesim = app;
  return app;
}
