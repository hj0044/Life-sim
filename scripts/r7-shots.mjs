// 세션 7 검수 반영 화면 확인(360·390·430). npm run build 후: node scripts/r7-shots.mjs
// S7-15 직장 카드 '회사 그만두기' 확인 시트 · 돈 카드 '청약 통장 만들기' · S7-16 이직 제안 카드(직급·연차 안내)
import { spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import { createRequire } from 'node:module';

const { chromium } = createRequire(import.meta.url)('playwright');
const part = process.argv[2] ?? 'all';
const port = Number(process.env.R7_SHOTS_PORT ?? 4187);
const url = `http://localhost:${port}/Life-sim/`;
const output = new URL('../screenshots/r7/', import.meta.url);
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
      if (sessionStorage.getItem('r7')) return;
      sessionStorage.setItem('r7', '1');
      localStorage.clear();
      localStorage.setItem('life-sim:prefs', JSON.stringify({ fixedSeed: SEED }));
    }, Number(process.env.R7_SEED ?? 8642)); // 남자 주인공 시드(19살 입대 시기 선택)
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
    // 이 이벤트가 뜰 때까지 진행(다른 선택은 자동) → 그 이벤트 화면
    const untilEvent = async (id, maxAge) => {
      await page.evaluate(([id, maxAge]) => {
        const { game } = globalThis.__lifesim;
        for (let i = 0; i < 5000 && game.state.time.age < maxAge; i++) {
          let found = false;
          for (let k = 0; k < 20 && game.select('events.pending').length; k++) {
            if (game.select('events.pending').some((p) => p.id === id)) { found = true; break; }
            for (const p of [...game.select('events.pending')]) game.dispatch('events.auto', { uid: p.uid });
          }
          if (found) break;
          game.nextTurn({ auto: false });
        }
        for (const p of [...game.select('events.pending')]) if (p.id !== id) game.dispatch('events.auto', { uid: p.uid });
        globalThis.__lifesim.render();
      }, [id, maxAge]);
      await page.evaluate(() => globalThis.__lifesim.switchTab('progress'));
      void page.evaluate(() => globalThis.__lifesim.step());
      await page.waitForTimeout(900);
    };
    const meSec = async (id) => {
      await page.evaluate(() => globalThis.__lifesim.switchTab('me'));
      await page.waitForTimeout(200);
      const s = page.locator(`[data-me-sec="${id}"]`);
      if (await s.count()) { await s.evaluate((el) => { el.open = true; }); await s.scrollIntoViewIfNeeded(); }
    };
    const autoTo = (age) => page.evaluate((a) => {
      const { game, render } = globalThis.__lifesim;
      game.runUntil((s) => s.time.age >= a, { maxTurns: 1e6 });
      while (game.blocked()) for (const p of [...game.select('events.pending')]) game.dispatch('events.auto', { uid: p.uid });
      render();
    }, age);

    // r1 26살 은행원: 직장 카드의 '회사 그만두기' 버튼
    await autoTo(26);
    await page.evaluate(() => {
      const { game, render } = globalThis.__lifesim;
      if (game.state.jobs.job) game.dispatch('jobs.quit', { reason: 'quit' });
      game.dispatch('jobs.employ', { job: 'job_banker', employer: 'emp_bank_hanul', years: 4, rank: 'assistant_manager' });
      game.state.money.subscription.since = null;
      render();
    });
    await meSec('work');
    await page.locator('[data-work-card]').scrollIntoViewIfNeeded();
    await shot('r1-work-card');
    // r2 확인 시트
    await page.locator('[data-work-quit]').click();
    await page.waitForTimeout(400);
    await shot('r2-quit-sheet');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(400);
    // r3 이직 제안(같은 직업 경력 → 직급·연차 이어 감)
    await page.evaluate(async () => {
      const { game, render } = globalThis.__lifesim;
      const job = game.select('jobs.jobDef', 'job_banker');
      const rec = game.state.jobs.job;
      game.state.jobs.seek.offers.push({ posting: { id: 'shot-offer', key: 'offer', route: 'scout', job: 'job_banker', name: job.name, icon: job.icon, employer: 'emp_bank_hanul', employer_name: '다른 은행', employer_type: rec.employer_type, salary: 6500, work_style: job.work_style, stability: 0.95, rank: rec.rank }, until: { ...game.state.time.date, year: game.state.time.date.year + 1 }, scout: true });
      render();
    });
    await meSec('work');
    const off = page.locator('[data-seek-offers]');
    if (await off.count()) await off.scrollIntoViewIfNeeded();
    await shot('r3-offer-card');
    // r4 돈 카드: 청약 통장 만들기
    await meSec('money');
    await page.locator('[data-sub-open]').scrollIntoViewIfNeeded();
    await shot('r4-money-sub');
    await page.close();
  }
  if (errors.length) { console.error(errors.join('\n')); process.exitCode = 1; }
  console.log('screenshots/r7/*.png');
} finally {
  await browser?.close();
  preview.kill();
}
