// @vitest-environment jsdom
// 세션 7② [A]: 진로 카드(꿈꾸는 직업·가는 길·추천)·취업 활동 카드·공고 비교 시트
import { describe, it, expect, beforeAll, beforeEach } from 'vitest';
import { makeGame, data } from './helpers.js';
import { careerCard, seekCard, openWishSheet, openJobPostings } from '../src/ui/work.js';
import meTab from '../src/ui/tabs/me.js';

beforeAll(() => {
  Element.prototype.getClientRects = function () { return [{ width: 1, height: 1 }]; };
  Element.prototype.scrollIntoView = function () {};
  globalThis.requestAnimationFrame ??= (fn) => setTimeout(fn, 0);
  globalThis.CSS ??= {};
  CSS.escape ??= (s) => String(s).replace(/["\\]/g, '\\$&');
});
beforeEach(() => { document.body.innerHTML = '<div id="app"><main></main></div>'; });

function at(age, month) {
  const g = makeGame(24680);
  g.runUntil((s) => s.time.age >= age && (!month || s.time.date.month === month), { maxTurns: 100000 });
  const app = { game: g, data, prefs: () => ({}), setPref() {}, savePrefs() {} };
  app.render = () => document.querySelector('main').replaceChildren(meTab.render(app));
  return app;
}

describe('진로 카드', () => {
  it('꿈꾸는 직업을 고르면 가는 길(트랙·국가시험)과 모자란 것이 나온다', () => {
    const app = at(16);
    app.game.dispatch('jobs.setWish', { job: null });
    app.render();
    const c = document.querySelector('[data-career-card]');
    expect(c).toBeTruthy();
    expect(c.querySelectorAll('[data-career-rec-job]').length).toBe(3);
    openWishSheet(app);
    document.querySelector('[data-wish-pick="job_doctor"]').click();
    const c2 = document.querySelector('[data-career-card]');
    expect(c2.querySelector('[data-career-steps]').textContent).toMatch(/의대/);
    expect(c2.querySelector('[data-career-steps]').textContent).toMatch(/국가시험/);
    expect(c2.querySelector('[data-career-need]').textContent).toMatch(/면허/);
  });
});

describe('취업 활동 카드', () => {
  it('시즌·공고 비교(연봉·근무·안정성·합격 가능성) → 지원하면 이미 지원 표시', () => {
    const app = at(23, 3);
    app.render();
    const c = seekCard(app);
    expect(c).toBeTruthy();
    openJobPostings(app);
    const posts = [...document.querySelectorAll('[data-job-post]')];
    expect(posts.length).toBeGreaterThan(3);
    const ok = document.querySelector('[data-job-post][data-route="open_recruit"] [data-job-apply]');
    if (ok) {
      const id = ok.getAttribute('data-job-apply');
      ok.click();
      expect(document.querySelector(`[data-job-post="${CSS.escape(id)}"] [data-job-why]`)?.textContent ?? '').toMatch(/지원/);
    }
    expect(document.querySelector('[data-job-chance]').textContent).toMatch(/합격 가능성/);
  });

  it('합격하면 입사 버튼 → 직장 카드', () => {
    const app = at(23, 3);
    const g = app.game;
    g.state.jobs.job = null;
    // 시드마다 학력 경로가 달라지므로 고졸도 갈 수 있는 일로 둔다(요건 능력치는 채워 둔다)
    for (const [k, v] of Object.entries(data.jobs.jobs.find((j) => j.id === 'job_factory').requires.stats)) g.state.stats[k].value = Math.max(g.state.stats[k].value, v);
    g.state.jobs.seek.offers.push({ posting: { id: 'x1', route: 'open_recruit', job: 'job_factory', name: '생산직', icon: '🏭', employer: null, employer_name: '테스트상사', employer_type: 'mid', salary: 3500, stability: 0.9 }, until: { year: 2099, month: 1, day: 1 } });
    app.render();
    document.querySelector('[data-seek-accept="x1"]').click();
    expect(g.select('jobs.job')?.job ?? g.select('jobs.seek').pending?.posting.job).toBe('job_factory');
  });
});
