// 세션 8 화면 확인용 스크린샷(360·390·430). npm run build 후: node scripts/s8-shots.mjs
// 8-1: 사람 탭 '우리 가족'(연인) → 결혼 준비(날짜·총비용·분담·축의금) → 결혼식 결과 카드 → 부부(맞벌이/외벌이·가사·갈등)
import { spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import { createRequire } from 'node:module';

const { chromium } = createRequire(import.meta.url)('playwright');
const port = Number(process.env.S8_SHOTS_PORT ?? 4185);
const url = `http://localhost:${port}/Life-sim/`;
const output = new URL('../screenshots/s8/', import.meta.url);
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
      if (sessionStorage.getItem('s8')) return;
      sessionStorage.setItem('s8', '1');
      localStorage.clear();
      localStorage.setItem('life-sim:prefs', JSON.stringify({ fixedSeed: SEED }));
    }, Number(process.env.S8_SEED ?? 8642));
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
    const people = async () => { await page.evaluate(() => globalThis.__lifesim.switchTab('people')); await page.waitForTimeout(200); await page.locator('[data-group="our-family"]').scrollIntoViewIfNeeded(); };
    // 29살까지 자동 진행 → 연인이 없으면 아는 이성 한 명을 연인으로(화면 확인용)
    const partner = await page.evaluate(() => {
      const { game, render } = globalThis.__lifesim;
      game.runUntil((s) => s.time.age >= 29, { maxTurns: 1e6 });
      while (game.blocked()) for (const p of [...game.select('events.pending')]) game.dispatch('events.auto', { uid: p.uid });
      const st = game.select('marriage.status');
      let id = st?.partner ?? Object.entries(game.state.relations.people).find(([, r]) => r.romance_stage === 'lover')?.[0];
      if (!id) {
        const sex = game.select('profile.sex');
        const cand = Object.entries(game.state.relations.people).find(([nid, r]) => r.friend_stage && !r.romance_stage && (game.state.npc.people[nid]?.gender ?? game.state.npc.people[nid]?.definition?.gender) && (game.state.npc.people[nid]?.gender ?? game.state.npc.people[nid]?.definition?.gender) !== sex);
        id = cand?.[0];
        if (id) game.dispatch('relations.change', { id, romance_stage: 'lover', romance: 40, trust: 30, intimacy: 30, cause: 'event', ref: 'shots' });
      }
      render();
      return id ?? null;
    });
    await people();
    await shot('a1-our-family-lover');
    // 약혼 → 상견례 → 결혼 준비 카드
    await page.evaluate((id) => {
      const { game, render } = globalThis.__lifesim;
      if (game.select('marriage.status').stage !== 'engaged') game.dispatch('marriage.engage', { id });
      for (let i = 0; i < 5 && game.select('marriage.pending'); i++) game.dispatch('marriage.decide', { choice: 'force' });
      for (const p of [...game.select('events.pending')]) game.dispatch('events.auto', { uid: p.uid });
      render();
    }, partner);
    await closeDialogs();
    await people();
    await shot('a2-wedding-prep');
    // 결혼식 → 결과 카드
    await page.evaluate(() => { const { game, render } = globalThis.__lifesim; game.dispatch('marriage.wedding', {}); render(); });
    await page.evaluate(() => { globalThis.__lifesim.playEvents(); });
    await page.locator('[role="dialog"]').first().waitFor();
    await page.waitForTimeout(300);
    await shot('a3-wedding-scene');
    const choice = page.getByRole('button', { name: /짧게 웃으며/ }).first();
    if (await choice.count()) { await choice.click(); await page.waitForTimeout(400); await shot('a3b-wedding-result'); }
    // 결과 '계속' → 신혼집(15B 선택) → 지금 집에서 함께 산다
    const go = page.getByRole('button', { name: '계속', exact: true });
    if (await go.count()) { await go.first().click(); await page.waitForTimeout(400); }
    const home = page.getByRole('button', { name: /함께 산다/ });
    if (await home.count()) {
      await shot('a3c-newlywed-home');
      await home.first().click();
      await page.waitForTimeout(400);
      for (let i = 0; i < 5 && await go.count(); i++) { await go.first().click(); await page.waitForTimeout(300); }
    }
    await closeDialogs();
    await page.evaluate(() => { const { game, render } = globalThis.__lifesim; while (game.blocked()) for (const p of [...game.select('events.pending')]) game.dispatch('events.auto', { uid: p.uid }); render(); });
    await closeDialogs();
    await people();
    await shot('a4-our-family-married');
    await page.close();
  }
  if (errors.length) { console.error(errors.join('\n')); process.exitCode = 1; }
  console.log(`스크린샷: ${output.pathname}`);
} finally {
  await browser?.close();
  preview.kill();
}
