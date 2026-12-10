// 세션 7③ 화면 확인용 스크린샷(360·390·430). npm run build 후: node scripts/s73-shots.mjs
// 나 탭 섹션(어릴 때 접힘)·입대 시기 선택·군 복무 카드·독립 제안·내 돈(실수령·대출·투자 비율)·내 집·건강 섹션(병·번아웃)
import { spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import { createRequire } from 'node:module';

const { chromium } = createRequire(import.meta.url)('playwright');
const part = process.argv[2] ?? 'all';
const port = Number(process.env.S73_SHOTS_PORT ?? 4183);
const url = `http://localhost:${port}/Life-sim/`;
const output = new URL('../screenshots/s73/', import.meta.url);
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
      if (sessionStorage.getItem('s73')) return;
      sessionStorage.setItem('s73', '1');
      localStorage.clear();
      localStorage.setItem('life-sim:prefs', JSON.stringify({ fixedSeed: SEED }));
    }, Number(process.env.S73_SEED ?? 8642)); // 남자 주인공 시드(19살 입대 시기 선택)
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

    // d1 4살: 나 탭 — 해당 없는 섹션(학업/일·돈)은 접혀 있다
    await autoTo(4);
    await page.evaluate(() => globalThis.__lifesim.switchTab('me'));
    await page.waitForTimeout(200);
    await shot('d1-me-child-folded');
    // d2 입대 시기 선택(19~)
    await autoTo(18);
    await untilEvent('evt_mil_timing', 24);
    await shot('d2-military-timing');
    await closeDialogs();
    // d3 복무 중 군 복무 카드
    await page.evaluate(() => {
      const { game, render } = globalThis.__lifesim;
      for (let i = 0; i < 3000 && !game.select('military.summary').serving && game.state.time.age < 30; i++) game.nextTurn({ auto: true });
      render();
    });
    await meSec('work');
    const mil = page.locator('.mil-card');
    if (await mil.count()) await mil.scrollIntoViewIfNeeded();
    await shot('d3-me-military');
    // d4 독립 제안(27살까지 안 오면 화면 확인용 픽스처: 은행 입행 + 독립 제안 한 건)
    await untilEvent('evt_home_independence', 27);
    await page.evaluate(() => {
      const { game, render } = globalThis.__lifesim;
      if (game.select('events.pending').some((p) => p.id === 'evt_home_independence')) return;
      if (game.select('housing.summary').home) return;
      if (!game.state.jobs.job) game.dispatch('jobs.employ', { job: 'job_banker', employer: 'emp_bank_hanul', years: 1 });
      game.dispatch('housing.offer', { kind: 'independence', reason: 'independence', city: game.select('family.info').city });
      render();
    });
    await page.evaluate(() => globalThis.__lifesim.switchTab('progress'));
    void page.evaluate(() => globalThis.__lifesim.step());
    await page.waitForTimeout(900);
    await shot('d4-independence');
    await closeDialogs();
    // d5 32살: 내 돈(실수령·대출·투자 비율)
    await autoTo(32);
    await meSec('money');
    await shot('d5-me-money');
    // d6 내 집
    await meSec('home');
    await shot('d6-me-home');
    // d7 건강: 병·번아웃(화면 확인용 픽스처: 고혈압 + 스트레스 장기 평균)
    await page.evaluate(() => {
      const { game, render } = globalThis.__lifesim;
      game.dispatch('health.addCondition', { id: 'hypertension' });
      game.dispatch('health.addCondition', { id: 'injury', days: 20 });
      game.state.health.stress_avg = 72;
      game.dispatch('health.check', { days: 28 });
      render();
    });
    await meSec('health');
    await shot('d7-me-health');
    await page.close();
  }
  if (errors.length) { console.error(errors.join('\n')); process.exitCode = 1; }
  console.log('screenshots/s73/*.png');
} finally {
  await browser?.close();
  preview.kill();
}
