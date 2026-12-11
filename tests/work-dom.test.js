// @vitest-environment jsdom
// 세션 7① [B]: 나 탭 섹션(학업/일 …)·직장 카드·아르바이트 카드·알바 찾기 시트
import { describe, it, expect, beforeAll, beforeEach } from 'vitest';
import { makeGame, data } from './helpers.js';
import meTab from '../src/ui/tabs/me.js';
import { workCard, partTimeCard, openPartTimeFinder } from '../src/ui/work.js';

beforeAll(() => {
  Element.prototype.getClientRects = function () { return [{ width: 1, height: 1 }]; };
  Element.prototype.scrollIntoView = function () {};
  globalThis.requestAnimationFrame ??= (fn) => setTimeout(fn, 0);
  globalThis.CSS ??= {};
  CSS.escape ??= (s) => String(s).replace(/["\\]/g, '\\$&');
});
beforeEach(() => { document.body.innerHTML = '<div id="app"><main></main></div>'; });

function student() {
  const g = makeGame(2468);
  g.runUntil((s) => s.time.age >= 20 && s.time.date.month === 3, { maxTurns: 100000 });
  const app = { game: g, data, prefs: () => ({}), setPref() {}, savePrefs() {} };
  app.render = () => document.querySelector('main').replaceChildren(meTab.render(app));
  return app;
}

describe('나 탭 · 직업', () => {
  it('섹션과 바로가기, 학업/일 안에 직장·아르바이트 카드', () => {
    const app = student();
    app.render();
    for (const id of ['me', 'ability', 'work', 'money']) expect(document.querySelector(`[data-me-sec="${id}"]`), id).toBeTruthy();
    expect(document.querySelectorAll('[data-me-jump]').length).toBeGreaterThanOrEqual(4);
    const work = document.querySelector('[data-me-sec="work"]');
    expect(work.querySelector('[data-work-card] [data-work-status]').textContent).toMatch(/학생/);
    expect(work.querySelector('[data-parttime-card] [data-parttime-find]')).toBeTruthy();
  });

  it('직장 카드: 고용처·직급·연차·세전 연봉·일상 한 줄', () => {
    const app = student();
    app.game.dispatch('jobs.employ', { job: 'job_banker', employer: 'emp_bank_hanul', years: 4 });
    const c = workCard(app);
    const text = c.textContent;
    expect(text).toMatch(/은행원/);
    expect(text).toMatch(/신한은행/);
    expect(text).toMatch(/연봉/);
    expect(text).toMatch(/만 원/);
    expect(c.querySelector('[data-work-line]').textContent.length).toBeGreaterThan(8);
    // 재직 중에도 시간 한도 안에서 투잡을 찾을 수 있다.
    expect(partTimeCard(app).querySelector('[data-parttime-find]')).toBeTruthy();
  });

  it('알바 찾기: 비교 카드 → 잡으면 시트가 닫히고 지금 하는 알바에 나온다', async () => {
    const app = student();
    // 자동 진행 중 이미 잡은 알바는 내려놓고 시작(시드 흐름이 바뀌어도 같은 상황)
    for (const j of app.game.select('partTime.list')) app.game.dispatch('partTime.quit', { uid: j.uid });
    app.render();
    const close = openPartTimeFinder(app);
    const sheet = document.querySelector('.parttime-sheet');
    expect(sheet.querySelector('[data-parttime-limit]').textContent).toMatch(/시간/);
    const posts = sheet.querySelectorAll('li[data-parttime-post]');
    expect(posts.length).toBeGreaterThan(0);
    // 못 하는 공고엔 이유가 보인다
    for (const li of posts) if (!li.querySelector('[data-parttime-take]')) expect(li.querySelector('[data-parttime-why]').textContent.length).toBeGreaterThan(0);
    const regular = [...posts].find((li) => li.querySelector('[data-parttime-take]') && !/하루/.test(li.textContent));
    regular.querySelector('[data-parttime-take]').click();
    await new Promise((r) => setTimeout(r, 250));
    close?.();
    expect(app.game.select('partTime.list').length).toBe(1);
    expect(document.querySelector('[data-parttime-job]')).toBeTruthy();
    expect(document.querySelector('[data-parttime-quit]')).toBeTruthy();
  });
});

describe('나 탭 생활 섹션(세션 7③ [B], UI_RULES 8.1)', () => {
  function adult() {
    const g = makeGame(13579);
    g.runUntil((s) => s.time.age >= 30, { maxTurns: 100000, auto: true });
    let prefs = {};
    const app = { game: g, data, prefs: () => prefs, setPref(k, v) { prefs = { ...prefs, [k]: v }; } };
    app.render = () => document.querySelector('main').replaceChildren(meTab.render(app));
    return app;
  }

  it('돈 카드: 지금 → 최근 변화, 투자 비율 프리셋을 누르면 비율이 바뀐다', () => {
    const app = adult();
    app.render();
    const sec = document.querySelector('[data-me-sec="money"]');
    expect(sec.open).toBe(true);
    const subs = [...sec.querySelectorAll('.sub-title')].map((x) => x.textContent);
    expect(subs[0]).toBe('지금');
    expect(sec.textContent).toMatch(/순자산/);
    sec.querySelector('[data-ratio-preset="growth"]').click();
    expect(app.game.select('money.summary').ratio.stock).toBeCloseTo(0.5, 2);
    expect(document.querySelector('[data-ratio-preset="growth"]').getAttribute('aria-pressed')).toBe('true');
  });

  it('건강 섹션에 건강 카드(앓는 병·향하는 값), 집 섹션에 내 집과 우리 집', () => {
    const app = adult();
    app.render();
    expect(document.querySelector('[data-me-sec="health"] .health-card').textContent).toMatch(/앓는 병/);
    expect(document.querySelector('[data-me-sec="home"] .home-card')).toBeTruthy();
  });

  it('지금 해당 없는 섹션은 접혀 있고(0~6세 학업/일), 펼친 상태는 기억한다', () => {
    const g = makeGame(13579);
    g.runUntil((s) => s.time.age >= 3, { maxTurns: 100000, auto: true });
    let prefs = {};
    const app = { game: g, data, prefs: () => prefs, setPref(k, v) { prefs = { ...prefs, [k]: v }; } };
    app.render = () => document.querySelector('main').replaceChildren(meTab.render(app));
    app.render();
    const money = document.querySelector('[data-me-sec="money"]');
    if (money) {
      expect(money.open).toBe(false);
      money.open = true;
      money.dispatchEvent(new Event('toggle'));
      expect(prefs.meSections.money).toBe(true);
    }
    expect(document.querySelector('[data-me-sec="health"]').open).toBe(true);
  });
});

describe('S7-15: 직접 퇴사 · 청약 통장 버튼', () => {
  const wait = () => new Promise((r) => setTimeout(r, 0));
  it('직장 카드 그만두기 → 확인 시트(퇴직금·실업급여 안내) → 계속 다니기는 그대로, 그만두기는 퇴사', async () => {
    const app = student();
    app.game.dispatch('jobs.employ', { job: 'job_banker', employer: 'emp_bank_hanul', years: 4 });
    app.render();
    document.querySelector('[data-work-quit]').click();
    let sh = document.querySelector('[data-quit-sheet]');
    expect(sh.textContent).toMatch(/퇴직금/);
    expect(sh.textContent).toMatch(/실업급여/);
    sh.querySelector('[data-quit-stay]').click();
    await wait();
    expect(app.game.select('jobs.job')).toBeTruthy();
    document.querySelector('[data-work-quit]').click();
    sh = [...document.querySelectorAll('[data-quit-sheet]')].pop();
    sh.querySelector('[data-quit-go]').click();
    await wait();
    expect(app.game.select('jobs.job')).toBeNull();
    expect(app.game.select('jobs.past').at(-1).reason).toBe('quit');
    expect(document.querySelector('[data-work-quit]')).toBeNull();
  });

  it('돈 카드: 청약 통장이 없으면 만들기 버튼, 누르면 사라지고 청약 줄이 생긴다', () => {
    const g = makeGame(13579);
    g.runUntil((s) => s.time.age >= 26, { maxTurns: 100000, auto: true });
    g.state.money.subscription.since = null;
    const app = { game: g, data, prefs: () => ({ meSections: { money: true } }), setPref() {} };
    app.render = () => document.querySelector('main').replaceChildren(meTab.render(app));
    app.render();
    const btn = document.querySelector('[data-sub-open-btn]');
    expect(btn).toBeTruthy();
    btn.click();
    expect(g.select('money.summary').subscription).toBeTruthy();
    expect(document.querySelector('[data-sub-open-btn]')).toBeNull();
  });
});
