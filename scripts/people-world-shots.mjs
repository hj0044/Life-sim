// 생성·취소 브라우저 검증 및 390×844 스크린샷. npm run build 후 실행.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import { createRequire } from 'node:module';

const { chromium } = createRequire(import.meta.url)('playwright');

const port = Number(process.env.PEOPLE_SHOTS_PORT ?? 4177);
const url = `http://localhost:${port}/Life-sim/`;
const output = new URL('../screenshots/', import.meta.url);
await mkdir(output, { recursive: true });

const preview = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--port', String(port), '--strictPort'], { stdio: 'pipe' });
let browser;
try {
  await new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error('미리보기 시작 시간 초과')), 20000);
    let stderr = '';
    preview.stderr.on('data', (chunk) => { stderr += chunk; });
    preview.once('error', (error) => { clearTimeout(timeout); reject(error); });
    preview.once('exit', (code) => {
      clearTimeout(timeout);
      reject(new Error(`미리보기 종료 ${code}: ${stderr}`));
    });
    preview.stdout.on('data', (chunk) => {
      if (!String(chunk).includes(String(port))) return;
      clearTimeout(timeout);
      resolve();
    });
  });

  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE });
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() !== 'error' || message.location().url.endsWith('/favicon.ico')) return;
    errors.push(`${message.location().url} ${message.text()}`);
  });
  await page.addInitScript(() => {
    if (sessionStorage.getItem('people-shots')) return;
    sessionStorage.setItem('people-shots', '1');
    localStorage.setItem('life-sim:prefs', JSON.stringify({ fixedSeed: 12345, fast: true }));
  });
  const shot = (name) => page.screenshot({ path: new URL(`${name}.png`, output).pathname, animations: 'disabled' });
  const dialog = page.getByRole('dialog', { name: '새 인생 만들기', exact: true });
  const next = page.getByRole('button', { name: '다음', exact: true });
  const start = page.getByRole('button', { name: '이 인생 시작하기', exact: true });
  const summary = () => page.locator('.cr-summary .kv > *').allTextContents();
  const menu = () => page.evaluate(() => globalThis.__lifesim.switchTab('menu'));
  const openCreate = async () => {
    await menu();
    await page.getByRole('button', { name: /새 인생 시작/ }).click();
    await dialog.waitFor();
  };

  await page.goto(url);
  const nameField = dialog.getByRole('textbox', { name: '이름' });
  const random = dialog.getByRole('button', { name: /^🎲 랜덤 \(/ });
  const first = await nameField.inputValue();
  assert.ok(first);
  await dialog.getByRole('button', { name: '이름 추천' }).click();
  assert.notEqual(await nameField.inputValue(), first);
  await dialog.getByRole('button', { name: '여자', exact: true }).click();
  await random.click();
  const shownName = await nameField.inputValue();
  const shownGender = (await random.innerText()).match(/\(([^)]+)\)/)[1];
  await shot('people-01-random-sex-name');
  for (let i = 0; i < 4; i++) await next.click();
  const province = dialog.getByRole('combobox', { name: '지역(시·도)', exact: true });
  await province.selectOption('seoul');
  assert.equal(await dialog.getByRole('combobox', { name: '지역(시·군·구)', exact: true }).inputValue(), '');
  await shot('people-02-province');
  await next.click();
  assert.match(await dialog.locator('.cr-summary').innerText(), new RegExp(`${shownName} · ${shownGender}`));
  const previewRows = await summary();
  assert.match(previewRows[previewRows.indexOf('출생지') + 1], /^서울 /);
  await start.click();
  await page.waitForFunction(() => globalThis.__lifesim?.game?.state);
  await page.evaluate(() => globalThis.__lifesim.switchTab('me'));
  assert.equal(await page.locator('.hero-name').first().innerText(), shownName);
  const expectedFamily = previewRows.slice(previewRows.indexOf('출생지'));
  assert.deepEqual(await page.locator('.family-card .kv > *').allTextContents(), expectedFamily);

  const beforeCancel = await page.evaluate(() => structuredClone(globalThis.__lifesim.game.state));
  await openCreate();
  await dialog.getByRole('button', { name: '취소', exact: true }).click();
  await dialog.waitFor({ state: 'hidden' });
  assert.deepEqual(await page.evaluate(() => globalThis.__lifesim.game.state), beforeCancel);
  await openCreate();
  await next.click();
  await page.keyboard.press('Escape');
  await dialog.waitFor({ state: 'hidden' });
  await page.reload();
  await page.waitForFunction(() => globalThis.__lifesim?.game?.state);
  assert.deepEqual(await page.evaluate(() => globalThis.__lifesim.game.state), beforeCancel);

  await openCreate();
  await dialog.getByRole('button', { name: /전부 랜덤/ }).click();
  const randomRows = await summary();
  const randomTitle = (await dialog.locator('.cr-summary').innerText()).split('\n')[0];
  await start.click();
  await dialog.waitFor({ state: 'hidden' });
  await page.evaluate(() => globalThis.__lifesim.switchTab('me'));
  assert.deepEqual(await page.locator('.family-card .kv > *').allTextContents(), randomRows.slice(randomRows.indexOf('출생지')));
  assert.equal(await page.locator('.hero-name').first().innerText(), randomTitle.split(' · ')[0]);

  const schoolmate = await page.evaluate(() => {
    const { game, render } = globalThis.__lifesim;
    game.runUntil((state) => game.select('affiliation.of').grade === 3, { maxTurns: 1000 });
    render();
    const own = game.select('affiliation.of');
    const peers = game.select('npc.list', { generation: 'peer', age_offset: 0 });
    const classmates = peers.map((id) => ({ id, affiliation: game.select('affiliation.of', id) }))
      .filter(({ affiliation }) => affiliation.type === own.type && affiliation.grade === own.grade && affiliation.institution_id);
    const student = classmates.find(({ affiliation }) => affiliation.institution_id === own.institution_id) ?? classmates[0];
    if (!student) throw new Error('같은 학년 인물 없음');
    game.dispatch('npc.meet', { id: student.id });
    return {
      name: game.select('npc.brief', student.id).name,
      school: game.select('affiliation.institution', student.affiliation.institution_id).name,
    };
  });
  assert.match(await page.locator('.hero-meta').innerText(), /3학년/);
  await page.locator('.toast.show').waitFor({ state: 'hidden' });
  await page.waitForFunction(() => document.querySelector('.hero-age').textContent === '9살');
  await shot('people-03-hero-affiliation');
  await page.evaluate(() => globalThis.__lifesim.switchTab('people'));
  await page.locator('.person-card').filter({ hasText: schoolmate.name }).first().click();
  const detail = page.locator('.person-sheet');
  await detail.waitFor();
  const text = await detail.innerText();
  assert.ok(text.includes('소속') && text.includes(schoolmate.school) && text.includes('3학년'));
  await shot('people-04-npc-affiliation');
  assert.deepEqual(errors, []);
  console.log('생성 요약·실제 인생·지역 제한·취소 복귀·소속 확인 통과. screenshots/people-*.png');
} finally {
  await browser?.close();
  preview.kill();
}
