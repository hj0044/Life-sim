// 세션 6.5 관계 심화 화면 확인용 스크린샷(360·390·430). npm run build 후 실행: node scripts/rel65-shots.mjs
// 확인 화면 → 사람 탭 첫 화면·검색·모임별 → 인물 상세 → 재회·질투·바람 발각 장면.
// 장면은 다음 턴 안에서 실제 액션(재회·발각)이 일어나도록 버스 리스너로 한 번만 걸어 둔다(연출 경로는 실제와 같다).
import { spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import { createRequire } from 'node:module';

const { chromium } = createRequire(import.meta.url)('playwright');
const port = Number(process.env.REL65_SHOTS_PORT ?? 4179);
const url = `http://localhost:${port}/Life-sim/`;
const output = new URL('../screenshots/rel65/', import.meta.url);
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
    const page = await browser.newPage({ viewport: { width, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
    page.on('pageerror', (e) => errors.push(`${width} ${e.message}`));
    page.on('console', (m) => { if (m.type() === 'error' && !m.location().url.endsWith('/favicon.ico')) errors.push(`${width} ${m.text()}`); });
    await page.addInitScript(() => {
      if (sessionStorage.getItem('rel65')) return;
      sessionStorage.setItem('rel65', '1');
      localStorage.clear();
      localStorage.setItem('life-sim:prefs', JSON.stringify({ fixedSeed: 24680 }));
    });
    const shot = (name) => page.screenshot({ path: new URL(`${width}-${name}.png`, output).pathname, animations: 'disabled' });
    const dialog = page.getByRole('dialog', { name: '새 인생 만들기', exact: true });
    await page.goto(url);
    await dialog.waitFor();
    for (let i = 0; i < 5; i++) await dialog.getByRole('button', { name: '다음', exact: true }).click();
    await shot('01-confirm');
    await dialog.getByRole('button', { name: '이 인생 시작하기', exact: true }).click();
    await dialog.waitFor({ state: 'hidden' });
    // 첫 장 소개 장면을 넘긴다
    for (let i = 0; i < 10 && !(await page.evaluate(() => !!globalThis.__lifesim?.game?.state)); i++) { await page.keyboard.press('Enter'); await page.waitForTimeout(300); }
    await page.waitForFunction(() => globalThis.__lifesim?.game?.state);

    // 24살까지 자동 진행, 사귀는 사람 1명 + 같이 볼 이성 1명을 마련
    const cast = await page.evaluate(() => {
      const { game, render } = globalThis.__lifesim;
      game.runUntil((s) => s.time.age >= 24, { maxTurns: 1e6 });
      while (game.blocked()) for (const p of [...game.select('events.pending')]) game.dispatch('events.auto', { uid: p.uid });
      const sex = game.select('profile.sex');
      const opp = game.select('relations.ids').filter((id) => game.select('npc.brief', id)?.gender !== sex && game.select('npc.role', id)?.group !== 'family'
        && game.select('npc.brief', id).age >= 20);
      const partners = opp.filter((id) => game.select('relations.get', id).flags.includes('dating'));
      const partner = partners[0] ?? opp[0];
      if (!partners.length) game.dispatch('relations.change', { id: partner, intimacy: 50, trust: 40, romance: 50, romance_stage: 'lover' });
      const other = opp.find((id) => id !== partner);
      let faded = game.select('relations.board').faded[0] ?? null;
      if (!faded) {
        // 이 판에 멀어진 사람이 없으면 오래 연락 없던 학교 친구 하나를 멀어진 상태로(스크린샷 연출용)
        faded = game.select('relations.ids').find((id) => game.select('npc.role', id)?.group !== 'family' && ![partner, other].includes(id)
          && game.select('relations.get', id).ties?.some((t) => ['classmate', 'schoolmate'].includes(t)) && !game.select('relations.get', id).flags.includes('dating')) ?? null;
        if (faded) Object.assign(game.state.relations.people[faded], { recall: 'fading', no_contact: 800 });
      }
      render();
      return { partner, other, faded, partnerName: game.select('npc.brief', partner).name };
    });
    await page.evaluate(() => globalThis.__lifesim.switchTab('people'));
    await page.waitForTimeout(150);
    await shot('02-people');
    const search = page.locator('[data-people-search]');
    await search.fill(cast.partnerName.slice(0, 1));
    await shot('03-people-search');
    await search.fill('');
    await page.locator('[data-jump="tie"]').click();
    await page.waitForTimeout(200);
    await shot('04-people-circles');
    await page.locator('[data-group="tie"] .group-head').first().scrollIntoViewIfNeeded();
    await page.locator('.person-card').filter({ hasText: cast.partnerName }).first().click();
    await page.locator('.person-sheet').waitFor();
    await shot('05-person');
    await page.keyboard.press('Escape');
    await page.locator('.person-sheet').waitFor({ state: 'hidden' });

    // 다음 턴에 일어날 일을 걸고 진행 → 장면 캡처 → 장면을 끝까지 넘긴다
    const sceneTurn = async (name, want, setup) => {
      await page.evaluate(setup, cast);
      void page.evaluate(() => { globalThis.__lifesim.step(); });
      await page.locator('[role="dialog"]').last().waitFor({ timeout: 10000 });
      // 기간 카드 등 앞 장면을 넘겨 원하는 장면(제목)까지
      for (let i = 0; i < 12; i++) {
        await page.waitForTimeout(250);
        const text = await page.locator('[role="dialog"]').last().innerText().catch(() => '');
        if (want.test(text)) break;
        await page.keyboard.press('Enter');
      }
      await shot(name);
      for (let i = 0; i < 20 && await page.locator('[role="dialog"]').count(); i++) { await page.keyboard.press('Enter'); await page.waitForTimeout(120); }
    };
    if (cast.faded) {
      await sceneTurn('06-scene-reunion', /다시 만났다/, ({ faded }) => {
        const { game } = globalThis.__lifesim;
        const off = game.on('date_changed', () => { off(); game.dispatch('relations.reunite', { id: faded, trigger: 'class_reunion' }); });
      });
    }
    await sceneTurn('07-scene-jealousy', /질투한다/, ({ partner }) => {
      const { game } = globalThis.__lifesim;
      const off = game.on('date_changed', () => { off(); game.ctx.log({ type: 'romance_jealousy', npc: partner, name: game.select('npc.brief', partner).name }); });
    });
    await sceneTurn('08-scene-discovered', /바람이 들켰다/, ({ other }) => {
      const { game } = globalThis.__lifesim;
      game.dispatch('relations.change', { id: other, intimacy: 50, trust: 40, romance: 50, romance_stage: 'lover' });
      const off = game.on('date_changed', () => {
        off();
        const c = game.select('romance.cheating').find((x) => x.by === 'hero' && !x.discovered);
        if (c) game.dispatch('romance.discover', { id: c.id });
      });
    });
    await page.close();
  }
  if (errors.length) { console.error(errors.join('\n')); process.exitCode = 1; }
  console.log('screenshots/rel65/*.png');
} finally {
  await browser?.close();
  preview.kill();
}
