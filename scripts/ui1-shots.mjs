// UI 1차 정비 확인 스크린샷 + 실측(360×640 · 390×844 · 430×932).
// 생성 단계별 · 장 카드 · 턴 장면 · 이벤트 선택/결과 · 초점 시트 · 사건 상세 · 축약 상단 · 여러 턴 진행 옵션/요약.
// 실측: 콘솔 오류(파비콘 404 포함) · 44px 미만 조작 요소 · 장면 중 배경 inert · 일반 턴 탭 수.
// 사용: npm run build && node scripts/ui1-shots.mjs   (결과: screenshots/ui1/<폭>/*.png, git에 올리지 않음)
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const PORT = Number(process.env.PORT ?? 4174);
const SCALE = Number(process.env.SCALE ?? 1);
const URL = `http://localhost:${PORT}/Life-sim/`;
const SIZES = [[360, 640], [390, 844], [430, 932]];

const server = spawn('npx', ['vite', 'preview', '--port', String(PORT), '--strictPort'], { stdio: 'pipe', detached: true });
const ready = new Promise((res, rej) => {
  server.stdout.on('data', (b) => String(b).includes(String(PORT)) && res());
  server.on('exit', (c) => rej(new Error(`preview 종료 ${c}`)));
  setTimeout(() => rej(new Error('preview 시작 시간 초과')), 20000);
});

const report = [];
try {
  await ready;
  const browser = await chromium.launch();
  for (const [w, hgt] of SIZES) {
    const OUT = `screenshots/ui1/${w}`;
    mkdirSync(OUT, { recursive: true });
    const errors = [];
    const ctx = await browser.newContext({ viewport: { width: w, height: hgt }, deviceScaleFactor: SCALE, hasTouch: true, isMobile: true });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(String(e)));
    page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
    page.on('response', (r) => r.status() >= 400 && errors.push(`${r.status()} ${r.url()}`));
    await page.addInitScript(() => {
      if (!sessionStorage.getItem('ui1')) {
        sessionStorage.setItem('ui1', '1');
        localStorage.setItem('life-sim:prefs', JSON.stringify({ fixedSeed: 12345 }));
        indexedDB.deleteDatabase('life-sim');
      }
    });
    const shot = async (name) => {
      await page.waitForTimeout(800);
      await page.screenshot({ path: `${OUT}/${name}.png` });
    };
    /** 보이는 조작 요소 중 44px 미만(높이 또는 너비) */
    const small = () =>
      page.evaluate(() =>
        [...document.querySelectorAll('button, [role=button], input, select, summary, a[href]')]
          .filter((el) => !el.closest('[inert]') && el.getClientRects().length && getComputedStyle(el).visibility !== 'hidden')
          .map((el) => ({ el, r: el.getBoundingClientRect() }))
          .filter(({ el, r }) => r.width > 0 && (r.height < 43.5 || (r.width < 43.5 && el.type !== 'checkbox' && el.type !== 'radio')))
          .map(({ el, r }) => `${el.tagName.toLowerCase()}.${[...el.classList].join('.')}「${(el.getAttribute('aria-label') ?? el.textContent).trim().slice(0, 20)}」${Math.round(r.width)}×${Math.round(r.height)}`),
      );
    const smalls = new Set();
    const collect = async () => (await small()).forEach((s) => smalls.add(s));
    const cont = async () => {
      // 이벤트 선택이면 첫 선택지, 아니면 하단 '계속'
      const last = page.locator('.fullscreen:not(.leaving)').last();
      if (await last.evaluate((el) => el.classList.contains('choice'))) await last.locator('.choice-btn:not([disabled])').first().click();
      else await last.locator('.fs-next').click();
      await page.waitForTimeout(280);
    };
    const drain = async () => {
      for (let i = 0; i < 20 && (await page.locator('.fullscreen:not(.leaving)').count()); i++) await cont();
      await page.waitForTimeout(300);
    };

    await page.goto(URL);
    await page.waitForSelector('.create');
    // 생성 단계별(하단 고정 다음 위치 기록)
    const nextPos = [];
    for (let i = 0; i < 6; i++) {
      await shot(`0${i}-create`);
      await collect();
      nextPos.push(await page.locator('.cr-next').evaluate((el) => Math.round(el.getBoundingClientRect().top)));
      if (i < 5) await page.click('.cr-next');
    }
    await page.click('.cr-next');
    await page.waitForSelector('.fullscreen.chapter');
    const inertDuringScene = await page.evaluate(() => document.getElementById('app').inert);
    await shot('10-scene-chapter');
    await collect();
    await drain();
    const focusAfter = await page.evaluate(() => document.activeElement?.className ?? '');
    await shot('11-progress');
    await collect();

    // 턴 장면: 다음 턴 → 장면들(계속) — 일반 턴 탭 수 측정
    const taps = [];
    for (let t = 0; t < 6; t++) {
      await page.click('.next-btn');
      await page.waitForTimeout(350);
      let n = 1;
      if (t === 0 && (await page.locator('.fullscreen:not(.leaving)').count())) await shot('12-scene-turn');
      for (let i = 0; i < 12 && (await page.locator('.fullscreen:not(.leaving)').count()); i++) {
        if (t === 0) await collect();
        await cont();
        n++;
      }
      taps.push(n);
      await page.waitForTimeout(300);
    }
    // 요약으로: 한 턴을 '요약으로'로
    await page.click('.next-btn');
    await page.waitForTimeout(350);
    let summaryTaps = 1;
    if (await page.locator('.fullscreen:not(.leaving) .fs-skip').count()) {
      await page.locator('.fullscreen:not(.leaving) .fs-skip').click();
      summaryTaps++;
      await page.waitForTimeout(300);
    }
    while (await page.locator('.fullscreen:not(.leaving)').count()) {
      await cont();
      summaryTaps++;
    }

    // 이벤트 선택·결과(벽에 그린 그림) → 사건 상세
    await page.evaluate(() => {
      const app = globalThis.__lifesim;
      app.game.dispatch('events.trigger', { id: 'evt_kid_crayon', npc: null });
      app.playEvents();
    });
    await page.waitForSelector('.fullscreen.choice');
    await shot('13-event-choice');
    await collect();
    await page.locator('.choice-btn:not([disabled])').first().click();
    await page.waitForSelector('.fullscreen.event-result');
    await shot('14-event-result');
    await collect();
    await drain();
    const evChip = page.locator('.turn-card.latest button.chip.event').first();
    if (await evChip.count()) {
      await evChip.click();
      await page.waitForSelector('.ev-detail-sheet');
      await shot('15-event-detail');
      await collect();
      await page.keyboard.press('Escape');
      await page.waitForTimeout(300);
    }

    // 여러 턴 진행: 옵션(예상 종료) → 3개월/1년 진행 → 요약(멈춘 날)
    await page.click('.ff-more');
    await page.waitForSelector('.ff-sheet');
    await shot('16-forward-options');
    await collect();
    // 유아기는 '1년 진행'이 '다음 생일까지'와 같아 숨겨진다 → 있으면 기간 진행, 없으면 생일까지
    await page.click((await page.locator('.ff-opt[data-ff="span"]').count()) ? '.ff-opt[data-ff="span"]' : '.ff-opt[data-ff="birthday"]');
    await page.waitForTimeout(600);
    if (await page.locator('.fullscreen.forward').count()) await shot('17-forward-summary');
    await drain();

    // 초점 시트: 7세까지 진행해 직접 고르는 칸이 생기면
    await page.evaluate(() => {
      const app = globalThis.__lifesim;
      app.game.runUntil((s) => s.time.age >= 8, { maxTurns: 5000, auto: true });
      while (app.game.blocked()) for (const p of [...app.game.select('events.pending')]) app.game.dispatch('events.auto', { uid: p.uid });
      app.render();
    });
    await page.waitForTimeout(300);
    const slot = page.locator('.focusbar .slot:not(.locked)').first();
    if (await slot.count()) {
      await slot.click();
      await page.waitForSelector('.focus-sheet');
      await shot('18-focus-sheet');
      await collect();
      const person = page.locator('.focus-sheet .cell.person:not([disabled])').first();
      if (await person.count()) {
        await person.scrollIntoViewIfNeeded();
        await person.click();
        await page.waitForTimeout(400);
        await shot('19-focus-after-pick');
      }
      await page.keyboard.press('Escape');
      await page.waitForTimeout(300);
    }

    // 축약 상단: 나 · 사람 · 기록 · 메뉴
    for (const tab of ['me', 'people', 'album', 'menu']) {
      await page.click(`.tab[data-tab="${tab}"]`);
      await page.waitForTimeout(300);
      await shot(`2${['me', 'people', 'album', 'menu'].indexOf(tab)}-tab-${tab}`);
      await collect();
    }
    const heroH = await page.locator('.hero').evaluate((el) => Math.round(el.getBoundingClientRect().height));
    report.push({ size: `${w}×${hgt}`, nextPos, inertDuringScene, focusAfter, taps, summaryTaps, heroCompactH: heroH, errors, small: [...smalls] });
    await ctx.close();
  }
  await browser.close();
} finally {
  process.kill(-server.pid);
}
console.log(JSON.stringify(report, null, 1));
