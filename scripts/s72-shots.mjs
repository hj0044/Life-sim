// 세션 7② 화면 확인용 스크린샷(360·390·430). npm run build 후: node scripts/s72-shots.mjs
// 직장 카드(최근 인사평가)·1월 인사평가/승진 결과 카드·이직 제안 비교·사람 탭 '직업명 · 직급'·진로/취업 활동 카드
import { spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import { createRequire } from 'node:module';

const { chromium } = createRequire(import.meta.url)('playwright');
const part = process.argv[2] ?? 'all';
const port = Number(process.env.S72_SHOTS_PORT ?? 4182);
const url = `http://localhost:${port}/Life-sim/`;
const output = new URL('../screenshots/s72/', import.meta.url);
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
      if (sessionStorage.getItem('s72')) return;
      sessionStorage.setItem('s72', '1');
      localStorage.clear();
      localStorage.setItem('life-sim:prefs', JSON.stringify({ fixedSeed: SEED }));
    }, Number(process.env.S72_SEED ?? 13579)); // b: 20살에 대학생인 시드(알바 찾기)
    const shot = (name) => page.screenshot({ path: new URL(`${width}-${name}.png`, output).pathname, animations: 'disabled' });
    const dialog = page.getByRole('dialog', { name: '새 인생 만들기', exact: true });
    await page.goto(url);
    await dialog.waitFor();
    for (let i = 0; i < 5; i++) await dialog.getByRole('button', { name: '다음', exact: true }).click();
    await dialog.getByRole('button', { name: '이 인생 시작하기', exact: true }).click();
    await dialog.waitFor({ state: 'hidden' });
    for (let i = 0; i < 10 && !(await page.evaluate(() => !!globalThis.__lifesim?.game?.state)); i++) { await page.keyboard.press('Enter'); await page.waitForTimeout(300); }
    await page.waitForFunction(() => globalThis.__lifesim?.game?.state);
    const closeDialogs = async () => { for (let i = 0; i < 30 && await page.locator('[role="dialog"]').count(); i++) { await page.keyboard.press('Enter'); await page.waitForTimeout(120); } };
    const autoTo = (age) => page.evaluate((a) => {
      const { game, render } = globalThis.__lifesim;
      game.runUntil((s) => s.time.age >= a, { maxTurns: 1e6 });
      while (game.blocked()) for (const p of [...game.select('events.pending')]) game.dispatch('events.auto', { uid: p.uid });
      render();
    }, age);

    // c1 18살: 진로 카드(꿈꾸는 직업)·취업 활동
    await autoTo(18);
    await page.evaluate(() => globalThis.__lifesim.switchTab('me'));
    await page.waitForTimeout(200);
    const work = page.locator('[data-me-sec="work"]');
    if (await work.count()) await work.scrollIntoViewIfNeeded();
    await shot('c1-me-career');
    // c2 27살 자동 진행 뒤 직장 카드(지금 직업이 없으면 은행 입행 3년차로 둔다 — 다음 1월 대리 승진)
    await autoTo(27);
    await page.evaluate(() => {
      const { game, render } = globalThis.__lifesim;
      if (game.state.jobs.job) game.dispatch('jobs.quit', { reason: 'move' });
      game.dispatch('jobs.employ', { job: 'job_banker', employer: 'emp_bank_hanul', years: 2 });
      const d = game.state.time.date;
      game.state.jobs.job.start = { year: d.year - 3, month: d.month, day: d.day };
      game.state.jobs.job.evals = [{ year: d.year - 1, grade: 'A' }];
      render();
    });
    await page.waitForTimeout(200);
    if (await work.count()) await work.scrollIntoViewIfNeeded();
    await shot('c2-me-work-card');
    // c3 12월 말까지 진행 → 다음 턴(1월) 인사평가·승진 결과 카드
    await page.evaluate(() => {
      const { game, render } = globalThis.__lifesim;
      game.runUntil((s) => s.time.date.month === 12 && s.time.date.day >= 22, { maxTurns: 1e6 });
      while (game.blocked()) for (const p of [...game.select('events.pending')]) game.dispatch('events.auto', { uid: p.uid });
      game.state.jobs.job.rank = 'clerk';
      game.state.jobs.job.rank_years = 3;
      render();
    });
    await page.evaluate(() => globalThis.__lifesim.switchTab('progress'));
    void page.evaluate(() => globalThis.__lifesim.step());
    for (let i = 0; i < 12 && !(await page.getByText(/승진 · /).count()); i++) { await page.waitForTimeout(400); if (await page.locator('[role="dialog"]').count() && !(await page.getByText(/승진 · /).count())) await page.keyboard.press('Enter'); }
    await page.waitForTimeout(300);
    await shot('c3-promotion-card');
    await closeDialogs();
    // c4 이직 제안 비교(화면 확인용 픽스처: 같은 직업 다른 은행 제안 한 건)
    await page.evaluate(() => {
      const { game, render } = globalThis.__lifesim;
      const d = game.state.time.date;
      const cur = game.state.jobs.job;
      game.state.jobs.seek.offers.push({ scout: true, until: { year: d.year, month: d.month, day: Math.min(28, d.day + 20) },
        posting: { id: 'of:demo', key: 'offer', route: 'scout', job: 'job_banker', name: '은행원', icon: '🏦', employer: 'emp_bank_daeyang', employer_name: '대양은행', employer_type: 'large', salary: Math.round((cur.pay ?? 5600) * 1.12 / 10) * 10, rank: cur.rank, work_style: 'office', stability: 0.95 } });
      globalThis.__lifesim.switchTab('me');
      render();
    });
    await page.waitForTimeout(200);
    const offers = page.locator('[data-seek-offers]');
    if (await offers.count()) await offers.scrollIntoViewIfNeeded();
    await shot('c4-offer-compare');
    // c5 사람 탭: 부모·직장 사람 '직업명 · 직급'
    await page.evaluate(() => { globalThis.__lifesim.game.state.jobs.seek.offers = []; globalThis.__lifesim.switchTab('people'); });
    await page.waitForTimeout(300);
    await shot('c5-people-jobs');
    await page.close();
  }
  if (errors.length) { console.error(errors.join('\n')); process.exitCode = 1; }
  console.log('screenshots/s72/*.png');
} finally {
  await browser?.close();
  preview.kill();
}
