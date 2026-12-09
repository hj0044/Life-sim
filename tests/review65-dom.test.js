// @vitest-environment jsdom
// 세션 7-1 [A]: 6.5 검수 보완 DOM — 공통 시트 배경 inert·시트 전환 포커스(B-01), 모임별 바로가기·머리 포커스(B-02),
// 인물 기록 → 사건 상세(B-03), 검색 빈 상태·숨김 안내(A-07), 초점 빈 칸 정책(B-04)
import { describe, it, expect, beforeAll, beforeEach } from 'vitest';
import { makeGame, data } from './helpers.js';
import { sheet } from '../src/ui/components/index.js';
import peopleTab, { openPerson } from '../src/ui/tabs/people.js';
import { emptyPolicy } from '../src/ui/focusbar.js';

const wait = (ms = 30) => new Promise((r) => setTimeout(r, ms));
const key = (el, k, opts = {}) => el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...opts }));

beforeAll(() => {
  Element.prototype.getClientRects = function () { return [{ width: 1, height: 1 }]; };
  Element.prototype.scrollIntoView = function () {};
  globalThis.CSS ??= {};
  CSS.escape ??= (s) => String(s).replace(/["\\]/g, '\\$&');
});

beforeEach(() => {
  document.body.innerHTML = '<div id="app"><main><button data-chip="ev1">사건 칩</button></main></div>';
});

let shared;
/** 30살까지 진행한 게임 + 사람 탭을 그리는 앱 껍데기 */
function app30() {
  shared ??= (() => {
    const g = makeGame(12345);
    g.runUntil((s) => s.time.age >= 30, { maxTurns: 100000 });
    return g;
  })();
  const app = { game: shared, data, prefs: () => ({}), setPref() {} };
  app.render = () => document.querySelector('main').replaceChildren(peopleTab.render(app));
  return app;
}

describe('B-01 공통 시트', () => {
  it('열려 있는 동안 배경은 inert, 시트→시트로 바꿔 열어도 Escape 한 번이면 닫히고 처음 칩으로 돌아간다', async () => {
    const chip = document.querySelector('[data-chip]');
    chip.focus();
    const closeA = sheet('사건', document.createElement('div'));
    expect(document.getElementById('app').inert).toBe(true);
    // 사건 상세 → 인물 상세(전환)
    closeA({ handoff: true });
    const body = document.createElement('div');
    body.append(Object.assign(document.createElement('button'), { textContent: '안쪽' }));
    sheet('인물', body);
    const top = [...document.querySelectorAll('.overlay')].at(-1);
    expect(top.contains(document.activeElement)).toBe(true);
    expect(document.getElementById('app').inert).toBe(true);
    await wait();
    expect(top.contains(document.activeElement)).toBe(true); // 다음 프레임에도 뒤로 새지 않는다
    key(document.activeElement, 'Escape');
    await wait(220);
    expect(document.querySelectorAll('.overlay').length).toBe(0);
    expect(document.getElementById('app').inert).toBe(false);
    expect(document.activeElement).toBe(chip);
  });
});

describe('사람 탭', () => {
  it('B-02 모임별 바로가기는 모임 머리 목록으로만 이동하고(펼치지 않음), 머리를 누르면 다시 그린 뒤에도 그 머리에 포커스', async () => {
    const app = app30();
    app.render();
    const tie = document.querySelector('[data-jump="tie"]');
    if (!tie) return; // 모임이 없는 판(드묾)
    expect(tie.getAttribute('aria-label')).toMatch(/겹치지 않게 센 인원/);
    tie.click();
    const sec = document.querySelector('[data-group="tie"]');
    expect(sec.querySelectorAll('.person-card').length).toBe(0);
    expect(document.activeElement).toBe(document.querySelector('[data-tie-title]'));
    expect(sec.querySelector('.tie-note')).toBeTruthy();
    const head = sec.querySelector('[data-group-head]');
    const k = head.getAttribute('data-group-head');
    head.click();
    const again = document.querySelector(`[data-group-head="${k}"]`);
    expect(again.getAttribute('aria-expanded')).toBe('true');
    expect(document.activeElement).toBe(again);
    // B-05 같은 모임 머리 이름이 겹치지 않는다
    const names = [...sec.querySelectorAll('.group-head.sub > span:first-child')].map((x) => x.firstChild.textContent);
    expect(new Set(names).size).toBe(names.length);
  });

  it('A-07 없는 이름 검색: 지금 기억하는 사람 기준 문구 + 숨김 안내가 검색 중에도 남는다', () => {
    const app = app30();
    app.render();
    const input = document.querySelector('[data-people-search]');
    input.value = '없는이름가나다';
    input.dispatchEvent(new Event('input'));
    expect(document.querySelector('[data-no-match]').textContent).toBe('지금 기억하는 사람 중에는 없어요.');
    if (app.game.select('relations.board').forgotten) expect(document.querySelector('.people-list').textContent).toMatch(/기억이 흐려진 \d+명/);
    input.value = '';
    input.dispatchEvent(new Event('input'));
  });

  it('B-03·B-05 인물 카드 이름에 배지 뜻, 함께한 일의 사건 줄은 공통 사건 상세를 연다', async () => {
    const app = app30();
    const g = app.game;
    const id = g.select('relations.ids').find((x) => g.select('relations.history', x).some((e) => e.kind === 'event' && g.select('events.def', e.id)));
    expect(id).toBeTruthy();
    document.querySelector('[data-chip]').focus();
    openPerson(app, id);
    const link = document.querySelector('.person-sheet .tl-link');
    expect(link.getAttribute('aria-label')).toMatch(/사건 상세 열기$/);
    link.click();
    await wait();
    const sheets = document.querySelectorAll('.overlay:not(.closing)');
    expect(sheets.length).toBe(1);
    expect(sheets[0].querySelector('.ev-detail-sheet')).toBeTruthy();
    key(document.activeElement, 'Escape');
    await wait(220);
    expect(document.activeElement).toBe(document.querySelector('[data-chip]'));
  });
});

describe('B-04 초점 빈 칸 정책', () => {
  it('지금 적용되는 상태 하나: 고르기 전 → 자동, 고른 뒤 → 설정(자동 채우기/비워두기)', () => {
    const g = makeGame(7);
    g.runUntil((s) => s.time.age >= 14, { maxTurns: 100000 });
    g.dispatch('focus.clear');
    const p0 = emptyPolicy(g);
    if (!g.select('focus.plan').chosen) expect(p0.id).toBe('before');
    g.dispatch('focus.setFill', { fill: 'empty' });
    g.dispatch('focus.setSlot', { index: g.select('focus.plan').slots.findIndex((x) => x == null), slot: 'study' });
    if (g.select('focus.plan').chosen) expect(emptyPolicy(g).id).toBe('empty');
  });
});
