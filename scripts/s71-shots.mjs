// 세션 7-1 화면 확인용 스크린샷(360·390·430). npm run build 후: node scripts/s71-shots.mjs [a|b|all]
// [A] 6.5 검수 보완: 모임별 머리 목록·검색 빈 상태·흔들림 결과(양다리 표시)·인물 상세(연애·도움 카드)·사건→인물 전환·여러 턴 요약 사람 소식·초점 빈 칸 정책
// [B] 직업 기반: 나 탭 직장 카드·알바 찾기·현재 알바
// 장면은 다음 턴 안에서 실제 액션이 일어나도록 버스 리스너로 한 번만 걸어 둔다(연출 경로는 실제와 같다).
import { spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import { createRequire } from 'node:module';

const { chromium } = createRequire(import.meta.url)('playwright');
const part = process.argv[2] ?? 'all';
const port = Number(process.env.S71_SHOTS_PORT ?? 4181);
const url = `http://localhost:${port}/Life-sim/`;
const output = new URL('../screenshots/s71/', import.meta.url);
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
      if (sessionStorage.getItem('s71')) return;
      sessionStorage.setItem('s71', '1');
      localStorage.clear();
      localStorage.setItem('life-sim:prefs', JSON.stringify({ fixedSeed: SEED }));
    }, Number(process.env.S71_SEED ?? (part === 'b' ? 13579 : 24680))); // b: 20살에 대학생인 시드(알바 찾기)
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

    if (part === 'a' || part === 'all') {
      await autoTo(24);
      const cast = await page.evaluate(() => {
        const { game, render } = globalThis.__lifesim;
        const sex = game.select('profile.sex');
        const opp = game.select('relations.ids').filter((id) => game.select('npc.brief', id)?.gender !== sex && game.select('npc.role', id)?.group !== 'family' && game.select('npc.brief', id).age >= 20 && !game.select('relations.get', id).conflict);
        const partner = opp.find((id) => game.select('relations.get', id).flags.includes('dating')) ?? opp[0];
        if (!game.select('relations.get', partner).flags.includes('dating')) game.dispatch('relations.change', { id: partner, intimacy: 50, trust: 40, romance: 50, romance_stage: 'lover' });
        const other = opp.find((id) => id !== partner);
        game.dispatch('relations.change', { id: other, intimacy: 40, romance: 25, attraction: 0.6 });
        const friend = game.select('relations.ids').find((id) => game.select('npc.role', id)?.group !== 'family' && ![partner, other].includes(id) && game.select('relations.get', id).friend_stage === 'friend') ?? game.select('relations.ids').find((id) => game.select('npc.role', id)?.group !== 'family' && ![partner, other].includes(id));
        render();
        return { partner, other, friend, otherName: game.select('npc.brief', other).name, partnerName: game.select('npc.brief', partner).name };
      });
      // a1 흔들림 → 선을 넘는다 → 결과(새 단계·기존 연인·양다리)
      await page.evaluate(({ other }) => globalThis.__lifesim.game.dispatch('events.trigger', { id: 'evt_rel_temptation', npc: other }), cast);
      void page.evaluate(() => globalThis.__lifesim.playEvents());
      await page.getByRole('button', { name: /선을 넘는다/ }).click();
      await page.locator('.ev-notes').waitFor({ timeout: 10000 });
      await shot('a1-temptation-result');
      await closeDialogs();
      // 부탁(받은 도움) + 경조사 → 인물 상세 도움 카드
      await page.evaluate(({ friend }) => globalThis.__lifesim.game.dispatch('relations.change', { id: friend, intimacy: 60, trust: 60 }), cast);
      await page.evaluate(({ friend }) => globalThis.__lifesim.game.dispatch('events.trigger', { id: 'evt_rel_ask_favor', npc: friend }), cast);
      void page.evaluate(() => globalThis.__lifesim.playEvents());
      await page.getByRole('button', { name: /도와 달라고 한다/ }).click();
      await page.locator('.ev-notes').waitFor({ timeout: 10000 });
      await shot('a2-favor-result');
      await closeDialogs();
      await page.evaluate(() => globalThis.__lifesim.switchTab('people'));
      await page.waitForTimeout(150);
      // a3 모임별 바로가기 → 모임 머리 목록(펼치지 않음, 포커스)
      if (await page.locator('[data-jump="tie"]').count()) {
        await page.locator('[data-jump="tie"]').click();
        await page.waitForTimeout(200);
        await shot('a3-people-circles');
      }
      // a4 없는 이름 검색
      const search = page.locator('[data-people-search]');
      await search.fill('없는이름');
      await shot('a4-search-empty');
      await search.fill('');
      // a5 인물 상세: 연애 카드(양다리)
      await page.evaluate(({ partner }) => { const { render } = globalThis.__lifesim; render(); return partner; }, cast);
      await search.fill(cast.partnerName);
      await page.locator('.person-card').first().click();
      await page.locator('.person-sheet').waitFor();
      await page.locator('.person-romance').scrollIntoViewIfNeeded();
      await shot('a5-person-romance');
      await page.keyboard.press('Escape');
      await page.locator('.person-sheet').waitFor({ state: 'hidden' });
      // a6 인물 상세: 도움·경조사 카드 → 사건 줄 → 사건 상세(시트 전환)
      const friendName = await page.evaluate(({ friend }) => globalThis.__lifesim.game.select('npc.brief', friend).name, cast);
      await search.fill(friendName);
      await page.locator('.person-card').first().click();
      await page.locator('.person-sheet').waitFor();
      if (await page.locator('.person-helps').count()) await page.locator('.person-helps').scrollIntoViewIfNeeded();
      await shot('a6-person-helps');
      const link = page.locator('.person-sheet .tl-link').first();
      if (await link.count()) {
        await link.click();
        await page.locator('.ev-detail-sheet').waitFor();
        await shot('a7-event-detail-from-person');
        await page.keyboard.press('Escape');
      } else await page.keyboard.press('Escape');
      await page.waitForTimeout(250);
      await search.fill('');
      // a8 여러 턴 요약의 사람 소식: 진행 중 재회·소개가 일어나게 걸어 둔다
      await page.evaluate(() => globalThis.__lifesim.switchTab('progress'));
      await page.evaluate(({ friend }) => {
        const { game } = globalThis.__lifesim;
        const others = game.select('relations.ids').filter((id) => game.select('npc.role', id)?.group !== 'family' && id !== friend).slice(-2);
        let n = 0;
        const off = game.on('date_changed', () => { n++; if (n === 2) { for (const id of others) game.dispatch('relations.reunite', { id, trigger: 'sns' }); off(); } });
      }, cast);
      void page.evaluate(() => globalThis.__lifesim.forward('span'));
      await page.locator('.ff-people').waitFor({ timeout: 15000 }).catch(() => {});
      await page.waitForTimeout(300);
      await shot('a8-forward-people');
      await closeDialogs();
      // a9 초점 시트: 빈 칸 정책(지금 적용되는 상태)
      await page.locator('[data-slot]').first().click().catch(() => {});
      await page.waitForTimeout(250);
      if (await page.locator('[data-fill-state]').count()) await shot('a9-focus-policy');
      await page.keyboard.press('Escape');
      await page.waitForTimeout(250);
    }

    if (part === 'b' || part === 'all') {
      // [B] 직업: 대학생 알바 찾기 → 현재 알바 → 직장 카드(데모 취업)
      await autoTo(20);
      await page.evaluate(() => globalThis.__lifesim.switchTab('me'));
      await page.waitForTimeout(200);
      const work = page.locator('[data-me-sec="work"]');
      if (await work.count()) await work.scrollIntoViewIfNeeded();
      await shot('b1-me-work-student');
      const find = page.locator('[data-parttime-find]');
      if (await find.count()) {
        await find.click();
        await page.locator('.parttime-sheet').waitFor();
        await shot('b2-parttime-find');
        const take = page.locator('[data-parttime-take]').first();
        if (await take.count()) { await take.click(); await page.waitForTimeout(250); }
        await page.keyboard.press('Escape').catch(() => {});
        await page.waitForTimeout(250);
        if (await work.count()) await work.scrollIntoViewIfNeeded();
        await shot('b3-me-parttime-now');
      }
      // 직장 카드: 진입 동작은 ②에서 — 여기선 데모 고용(엔진 액션)으로 표시만 확인
      await page.evaluate(() => {
        const { game, render } = globalThis.__lifesim;
        game.dispatch('jobs.employ', { job: 'job_banker', employer: 'emp_bank_hanul', years: 4 });
        render();
      });
      await page.waitForTimeout(200);
      if (await work.count()) await work.scrollIntoViewIfNeeded();
      await shot('b4-me-work-card');
    }
    await page.close();
  }
  if (errors.length) { console.error(errors.join('\n')); process.exitCode = 1; }
  console.log('screenshots/s71/*.png');
} finally {
  await browser?.close();
  preview.kill();
}
