// 390x844 세로 화면 스크린샷: 진행 / 장면 / 챕터 / 초점(활동·사람) / 나 / 사람·인물 상세 / 기록 (+ 이름, 결과).
// 사용: npm run build && npm run shots   (결과: screenshots/*.png, git에 올리지 않음)
// 환경변수: SCALE(기본 2), SEED(기본 12345), PORT(기본 4173)
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const PORT = Number(process.env.PORT ?? 4173);
const SCALE = Number(process.env.SCALE ?? 2);
const SEED = process.env.SEED ?? '12345';
const URL = `http://localhost:${PORT}/Life-sim/`;
const OUT = 'screenshots';
mkdirSync(OUT, { recursive: true });

const server = spawn('npx', ['vite', 'preview', '--port', String(PORT), '--strictPort'], { stdio: 'pipe', detached: true });
const ready = new Promise((res, rej) => {
  server.stdout.on('data', (b) => String(b).includes(String(PORT)) && res());
  server.on('exit', (c) => rej(new Error(`preview 종료 ${c}`)));
  setTimeout(() => rej(new Error('preview 시작 시간 초과')), 20000);
});

const errors = [];
try {
  await ready;
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: SCALE, hasTouch: true, isMobile: true });
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.addInitScript((seed) => {
    if (!sessionStorage.getItem('shots')) {
      sessionStorage.setItem('shots', '1');
      localStorage.setItem('life-sim:prefs', JSON.stringify({ fixedSeed: Number(seed) }));
      indexedDB.deleteDatabase('life-sim');
    }
  }, SEED);
  const shot = async (name) => {
    await page.waitForTimeout(900); // 애니메이션 끝
    await page.screenshot({ path: `${OUT}/${name}.png` });
    console.log(`  ${OUT}/${name}.png`);
  };
  const tapThrough = async () => {
    for (let i = 0; i < 12 && (await page.locator('.fullscreen').count()); i++) {
      const last = page.locator('.fullscreen').last();
      // 이벤트 선택 화면은 탭으로 안 넘어간다 → 첫 선택지
      if (await last.evaluate((el) => el.classList.contains('choice'))) await last.locator('.choice-btn:not([disabled])').first().click();
      else await last.click({ position: { x: 195, y: 420 } });
      await page.waitForTimeout(260);
    }
  };

  await page.goto(URL);
  await page.waitForSelector('.name-dialog');
  await shot('00-name');
  await page.fill('.name-input', '하늘');
  await page.click('.name-dialog .btn.primary');
  await page.waitForSelector('.fullscreen.chapter');
  await shot('03-chapter');
  await tapThrough();
  await shot('01-progress');

  // 장면: 다음 턴 → 기간 카드 → … → 결과
  await page.click('.next-btn');
  await page.waitForSelector('.fullscreen.period');
  await shot('02-scene');
  for (let i = 0; i < 8; i++) {
    if (await page.locator('.fullscreen.result').count()) break;
    if (!(await page.locator('.fullscreen').count())) break;
    await page.locator('.fullscreen').last().click({ position: { x: 195, y: 420 } });
    await page.waitForTimeout(300);
  }
  if (await page.locator('.fullscreen.result').count()) await shot('02b-result');
  await tapThrough();

  // 초등학생(일부 직접 선택)까지 점프 → 초점 그리드
  await page.evaluate(() => {
    const app = globalThis.__lifesim;
    app.game.runUntil((s) => s.time.age >= 9, { maxTurns: 5000 });
    app.render();
  });
  await page.waitForTimeout(300);
  await shot('01b-progress-9');
  const free = page.locator('.dock .slot:not(.locked)').first();
  await free.click();
  await page.waitForSelector('.grid3');
  await shot('04-focus');
  // 사람 초점: 사람 칸 그리드까지 스크롤 → 한 사람 넣기
  await page.locator('.grid3.people').scrollIntoViewIfNeeded();
  await shot('04b-focus-people');
  const personCell = page.locator('.grid3.people .cell.person:not([disabled])').first();
  if (await personCell.count()) {
    await personCell.click();
    await page.waitForTimeout(200);
    await page.locator('.sheet .fb-slots').scrollIntoViewIfNeeded();
    await shot('04c-focus-person-placed');
  }
  await page.locator('.sheet .btn.primary').click();
  await page.waitForTimeout(300);

  // 나 탭(계열 하나 펼침)
  await page.click('.tab[data-tab="me"]');
  await page.locator('details.group').first().evaluate((d) => (d.open = true));
  await shot('05-me');

  // 사람 탭 → 인물 상세(첫 친구 또는 가족)
  await page.click('.tab[data-tab="people"]');
  await shot('09-people');
  const pick = page.locator('.people-group[data-group="friends"] .person-card, .people-group[data-group="acquaintances"] .person-card').first();
  await ((await pick.count()) ? pick : page.locator('.person-card').first()).click();
  await page.waitForSelector('.person-sheet');
  await shot('10-person');
  await page.locator('.person-sheet .timeline').scrollIntoViewIfNeeded();
  await shot('10b-person-history');
  await page.locator('.sheet .icon-btn').click();
  await page.waitForTimeout(300);

  // 기록 탭
  await page.click('.tab[data-tab="album"]');
  await shot('06-album');

  // 성인(청년 테마) 진행 화면
  await page.evaluate(() => {
    const app = globalThis.__lifesim;
    app.game.runUntil((s) => s.time.age >= 24, { maxTurns: 20000 });
    app.switchTab('progress');
  });
  await shot('07-progress-24');
  // 이벤트 선택 화면: 선택 이벤트가 나올 때까지 다음 턴 → 선택지 → 결과
  for (let i = 0; i < 40 && !(await page.locator('.fullscreen.choice').count()); i++) {
    await page.click('.next-btn');
    for (let j = 0; j < 12; j++) {
      if (await page.locator('.fullscreen.choice').count()) break;
      if (!(await page.locator('.fullscreen:not(.leaving)').count())) break;
      await page.locator('.fullscreen:not(.leaving)').last().click({ position: { x: 195, y: 420 } });
      await page.waitForTimeout(300);
    }
  }
  if (await page.locator('.fullscreen.choice').count()) {
    await shot('12-event');
    await page.locator('.fullscreen.choice .choice-btn:not([disabled])').first().click();
    await page.waitForTimeout(300);
    if (await page.locator('.fullscreen').count()) await shot('12b-event-result');
    await tapThrough();
  } else console.log('  (이벤트 선택 화면이 안 나옴)');
  await page.click('.tab[data-tab="people"]');
  await shot('11-people-24');
  await page.click('.tab[data-tab="menu"]');
  await shot('08-menu');

  await browser.close();
} finally {
  try { process.kill(-server.pid); } catch { server.kill(); }
}
if (errors.length) {
  console.error('페이지 오류:\n' + errors.join('\n'));
  process.exit(1);
}
