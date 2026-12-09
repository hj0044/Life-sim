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
  const g = makeGame(13579);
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
    expect(text).toMatch(/한울은행/);
    expect(text).toMatch(/연봉/);
    expect(text).toMatch(/만 원/);
    expect(c.querySelector('[data-work-line]').textContent.length).toBeGreaterThan(8);
    // 재직 중엔 알바 찾기 버튼이 없다
    expect(partTimeCard(app)?.querySelector('[data-parttime-find]') ?? null).toBeNull();
  });

  it('알바 찾기: 비교 카드 → 잡으면 시트가 닫히고 지금 하는 알바에 나온다', async () => {
    const app = student();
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
