// 세션 7④ 리뷰 화면 확인용 스크린샷(360·390·430). npm run build 후: node scripts/s74-shots.mjs
// 진로 활동군(초점 시트) · 일 찾기 바로가기·시트 · 잠긴 이유(초점·일 찾기) · 시간형 본업 소득 카드(총수입·비용·실질) · 실명 고용처(공고·직장 카드)
import { spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import { createRequire } from 'node:module';

const { chromium } = createRequire(import.meta.url)('playwright');
const port = Number(process.env.S74_SHOTS_PORT ?? 4184);
const url = `http://localhost:${port}/Life-sim/`;
const output = new URL('../screenshots/s74/', import.meta.url);
await mkdir(output, { recursive: true });

const preview = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--port', String(port), '--strictPort'], { stdio: 'pipe' });
let browser;
try {
  await new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('미리보기 시작 시간 초과')), 20000);
    preview.once('exit', (code) => { clearTimeout(t); reject(new Error(`미리보기 종료 ${code}`)); });
    preview.stdout.on('data', (chunk) => { if (String(chunk).includes(String(port))) { clearTimeout(t); resolve(); } });
  });
  browser = await chromium.launch();
  const errors = [];
  for (const width of [360, 390, 430]) {
    const height = { 360: 640, 390: 844, 430: 932 }[width];
    const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
    page.on('pageerror', (e) => errors.push(`${width} ${e.message}`));
    page.on('console', (m) => { if (m.type() === 'error' && !m.location().url.endsWith('/favicon.ico')) errors.push(`${width} ${m.text()}`); });
    await page.addInitScript((SEED) => {
      if (sessionStorage.getItem('s74')) return;
      sessionStorage.setItem('s74', '1');
      localStorage.clear();
      localStorage.setItem('life-sim:prefs', JSON.stringify({ fixedSeed: SEED }));
    }, Number(process.env.S74_SEED ?? 8642));
    const shot = (name) => page.screenshot({ path: new URL(`${width}-${name}.png`, output).pathname, animations: 'disabled' });
    const dialog = page.getByRole('dialog', { name: '새 인생 만들기', exact: true });
    await page.goto(url);
    await dialog.waitFor();
    for (let i = 0; i < 5; i++) await dialog.getByRole('button', { name: '다음', exact: true }).click();
    await dialog.getByRole('button', { name: '이 인생 시작하기', exact: true }).click();
    await dialog.waitFor({ state: 'hidden' });
    for (let i = 0; i < 10 && !(await page.evaluate(() => !!globalThis.__lifesim?.game?.state)); i++) { await page.keyboard.press('Enter'); await page.waitForTimeout(300); }
    await page.waitForFunction(() => globalThis.__lifesim?.game?.state);
    const closeDialogs = async () => { for (let i = 0; i < 30 && await page.locator('[role="dialog"]').count(); i++) { await page.keyboard.press('Escape'); await page.waitForTimeout(120); } };
    const autoTo = (age) => page.evaluate((a) => {
      const { game, render } = globalThis.__lifesim;
      game.runUntil((s) => s.time.age >= a, { maxTurns: 1e6 });
      while (game.blocked()) for (const p of [...game.select('events.pending')]) game.dispatch('events.auto', { uid: p.uid });
      render();
    }, age);
    const progress = async () => { await page.evaluate(() => globalThis.__lifesim.switchTab('progress')); await page.waitForTimeout(200); };

    // a1 12살: 초점 시트의 진로 묶음 — 아직 못 하는 활동은 잠긴 이유('13살부터')와 함께
    await autoTo(12);
    await progress();
    await page.locator('[data-slot]:not(.locked)').first().click();
    await page.locator('[data-group="career"]').scrollIntoViewIfNeeded();
    await shot('a1-focus-career-locked');
    await closeDialogs();
    // a2 17살: 진로 탐색·자격증/시험 준비가 열린 진로 묶음
    await autoTo(17);
    await progress();
    await page.locator('[data-slot]:not(.locked)').first().click();
    await page.locator('[data-group="career"]').scrollIntoViewIfNeeded();
    await shot('a2-focus-career-open');
    await closeDialogs();
    // b1 진행 탭 아래 '일 찾기' 바로가기 → b2 시트(직장 공고 잠김 이유 · 아르바이트)
    await progress();
    await shot('b1-find-work-button');
    await page.locator('[data-find-work]').click();
    await page.locator('.find-work-sheet, [data-find-row]').first().waitFor();
    await shot('b2-find-work-sheet-student');
    await closeDialogs();
    // c1 25살 구직: 일 찾기 → 직장 공고(실명 고용처·첫 연봉) — 직장이 있으면 화면 확인용으로 그만둔 상태로
    await autoTo(25);
    await page.evaluate(() => {
      const { game, render } = globalThis.__lifesim;
      if (game.state.jobs.job) game.dispatch('jobs.quit', { reason: 'quit' });
      render();
    });
    await progress();
    await page.locator('[data-find-work]').click();
    await page.locator('[data-find-row]').first().waitFor();
    await shot('c1-find-work-sheet-seeker');
    const open = page.locator('[data-find-open="jobs"]');
    if (await open.count()) {
      await open.click();
      await page.waitForTimeout(400);
      await shot('c2-job-postings-employers');
    }
    await closeDialogs();
    // d1 시간형 본업(배달 전업): 나 탭 직장 카드 — 주당 시간·총수입·비용·실질 소득, 고용 구분(단기)
    await page.evaluate(() => {
      const { game, render } = globalThis.__lifesim;
      if (game.state.jobs.job) game.dispatch('jobs.quit', { reason: 'quit' });
      game.dispatch('jobs.employ', { job: 'job_rider' });
      render();
    });
    await page.evaluate(() => globalThis.__lifesim.switchTab('me'));
    await page.waitForTimeout(200);
    const sec = page.locator('[data-me-sec="work"]');
    if (await sec.count()) await sec.evaluate((el) => { el.open = true; });
    await page.locator('[data-work-card]').scrollIntoViewIfNeeded();
    await shot('d1-hourly-income-card');
    // d2 초점 시트: 시간형 근무 칸(시간제·야간)
    await progress();
    await page.locator('[data-slot]:not(.locked)').first().click();
    await page.locator('[data-group="work"]').scrollIntoViewIfNeeded();
    await shot('d2-focus-hourly-shifts');
    await closeDialogs();
    // e1 실명 고용처 직장 카드(시중은행)
    await page.evaluate(() => {
      const { game, render } = globalThis.__lifesim;
      if (game.state.jobs.job) game.dispatch('jobs.quit', { reason: 'quit' });
      game.dispatch('jobs.employ', { job: 'job_banker', employer: 'emp_bank_hanul', years: 1 });
      render();
    });
    await page.evaluate(() => globalThis.__lifesim.switchTab('me'));
    await page.waitForTimeout(200);
    if (await sec.count()) await sec.evaluate((el) => { el.open = true; });
    await page.locator('[data-work-card]').scrollIntoViewIfNeeded();
    await shot('e1-work-card-employer');
    await page.close();
  }
  if (errors.length) { console.error(errors.join('\n')); process.exitCode = 1; }
  console.log(`스크린샷: ${output.pathname}`);
} finally {
  await browser?.close();
  preview.kill();
}
