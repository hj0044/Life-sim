// 390x844 세로 화면 스크린샷: 진행 / 장면 / 챕터 / 초점(활동·사람) / 나 / 사람·인물 상세 / 기록 (+ 이름, 결과)
// + 이벤트 선택·결과·체인(이어서)·건너뛰기 요약·기록의 사건 카드·함께한 일(세션 5-2).
// + 캐릭터 생성 단계별(00a~00g: 기본 정보·재능·성격·신체·가정환경·자유 모드·확인, 가정환경 세션)
// + 플레이테스트 보완: 17 빨리 넘기기 메뉴·결과(17c 다음 생일까지 — 생일 카드 합침, 360·430·390), 18 새로고침 후 대기 이벤트 복원, 19 360×640 초점 시트
// + 교육(DESIGN 13.2): 20 고3 성적표 · 20b 수능 당일 · 20c 결과 발표 · 20d 합격 챕터
// + 가계(세션 6.1): 00g 확인 화면(가구 구성 요약) · 05b 우리 집 · 05c 내 돈 · 21 연간 결산 카드(큰 변화) 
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
  // 캐릭터 생성: 기본 정보 → 재능 → 성격 → 신체 → 가정환경 → 확인
  await page.waitForSelector('.create');
  await page.fill('.create .name-input', '하늘');
  await page.click('.cr-sex .btn >> nth=1');
  await shot('00a-create-basic');
  await page.click('.cr-next');
  const sliders = page.locator('.cr-slider .cr-range');
  for (const [i, v] of [[0, 60], [1, 58], [4, 52]]) await sliders.nth(i).fill(String(v));
  await shot('00b-create-talent');
  await page.click('.cr-next');
  await sliders.nth(2).fill('78');
  await sliders.nth(4).fill('25');
  await shot('00c-create-personality');
  await page.click('.cr-next');
  await sliders.nth(0).fill('165');
  await shot('00d-create-body');
  await page.click('.cr-next');
  const choose = async (label, value) => page.locator('.cr-row').filter({ hasText: label }).locator('select').selectOption(value);
  await choose('시·도', 'busan');
  await choose('시·군·구', 'bs_haeundae');
  await choose('집안 소득', '7');
  await choose('형제', '1-0');
  await choose('반려동물', 'dog');
  await shot('00e-create-home');
  // 자유 모드 화면(전용 항목이 열림) — 기본 정보로 돌아가 켰다가 다시 끈다
  for (let i = 0; i < 4; i++) await page.click('.cr-foot .btn >> text=이전');
  await page.click('.create .toggle input');
  for (let i = 0; i < 4; i++) await page.click('.cr-next');
  await choose('집안 소득', '10');
  await shot('00f-create-free');
  await choose('집안 소득', '7');
  for (let i = 0; i < 4; i++) await page.click('.cr-foot .btn >> text=이전');
  await page.click('.create .toggle input');
  for (let i = 0; i < 5; i++) await page.click('.cr-next');
  await shot('00g-create-confirm');
  await page.click('.cr-next');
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
  await page.locator('.family-card:not(.money-card)').scrollIntoViewIfNeeded();
  await shot('05b-me-family');
  if (await page.locator('.money-card').count()) {
    await page.locator('.money-card').last().scrollIntoViewIfNeeded();
    await shot('05c-me-money');
  }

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

  // ── 교육(세션 6, DESIGN 13.2): 고3 성적표(큰 성적표만 카드) → 수능 당일 → 결과 발표 → 합격 챕터 ──
  await page.evaluate(() => {
    const app = globalThis.__lifesim;
    const g = app.game;
    g.runUntil(() => { const a = g.select('affiliation.of'); return a.type === 'high' && a.grade === 3 && g.state.time.date.month >= 6; }, { maxTurns: 20000 });
    app.switchTab('progress');
  });
  const eduLive = () => page.locator('.fullscreen:not(.leaving)');
  /** 다음 턴을 누르며 화면을 넘기다가 sel(+문구)이 뜨면 멈춘다. 그 밖의 선택 화면은 첫 선택지(결과 발표 선택은 진학) */
  const advanceToText = async (sel, text, tries = 60) => {
    for (let i = 0; i < tries; i++) {
      if (!(await eduLive().count())) await page.click('.next-btn');
      for (let j = 0; j < 16; j++) {
        await page.waitForTimeout(220);
        if (!(await eduLive().count())) break;
        const top = eduLive().last();
        if (await top.evaluate((el, [q, t]) => el.matches(q) && el.textContent.includes(t), [sel, text])) return true;
        if (await top.evaluate((el) => el.classList.contains('choice'))) await top.locator('.choice-btn:not([disabled])').first().click();
        else await top.click({ position: { x: 195, y: 420 } });
      }
    }
    return false;
  };
  const eduShots = [
    ['.fullscreen.moment', '성적표', '20-edu-report-card'],
    ['.fullscreen.moment', '수능 날', '20b-edu-suneung'],
    ['.fullscreen.moment', '성적 발표', '20c-edu-exam-result'],
    ['.fullscreen.chapter', '', '20d-edu-admit-chapter'],
  ];
  for (const [sel, text, name] of eduShots) {
    if (await advanceToText(sel, text)) await shot(name);
    else console.log(`  (${name} 장면이 안 나옴)`);
  }
  await tapThrough();

  // ── 연간 가계 결산 카드(세션 6.1): 큰 변화가 난 해의 12월로 되감아 두고 1월 턴을 직접 넘긴다 ──
  const foundBig = await page.evaluate(() => {
    const app = globalThis.__lifesim;
    const g = app.game;
    for (let y = 0; y < 5; y++) {
      g.runUntil((s) => s.time.date.month === 12, { maxTurns: 20000 });
      const snap = JSON.parse(JSON.stringify(g.state));
      g.runUntil((s) => s.time.date.month === 1, { maxTurns: 20000 });
      if (g.state.economy?.last?.big) { g.load(snap); app.switchTab('progress'); return true; }
    }
    app.switchTab('progress');
    return false;
  });
  if (foundBig && (await advanceToText('.fullscreen.moment', '우리 집 살림', 6))) await shot('21-economy-settlement');
  else console.log('  (21-economy-settlement 장면이 안 나옴)');
  await tapThrough();

  // 성인(청년 테마) 진행 화면
  await page.evaluate(() => {
    const app = globalThis.__lifesim;
    app.game.runUntil((s) => s.time.age >= 24, { maxTurns: 20000 });
    app.switchTab('progress');
  });
  await shot('07-progress-24');
  // ── 이벤트(세션 5-2) ──
  const live = () => page.locator('.fullscreen:not(.leaving)');
  /** 지금 떠 있는 전체 화면 중 마지막이 sel이면 true */
  const topIs = async (sel) => (await live().count()) > 0 && (await live().last().evaluate((el, s) => el.matches(s), sel));
  /** 다음 턴을 누르고 화면을 넘기다가 sel이 뜨면 멈춘다(그 밖의 선택 화면은 첫 선택지). 최대 tries턴 */
  const advanceUntil = async (sel, tries = 40) => {
    for (let i = 0; i < tries; i++) {
      if (!(await live().count())) await page.click('.next-btn');
      for (let j = 0; j < 16; j++) {
        await page.waitForTimeout(250);
        if (!(await live().count())) break;
        if (await topIs(sel)) return true;
        if (await topIs('.choice')) await live().last().locator('.choice-btn:not([disabled])').first().click();
        else await live().last().click({ position: { x: 195, y: 420 } });
      }
    }
    return false;
  };

  // 1) 풀에서 뽑힌 선택 이벤트 → 결과(성공/실패 + 변화)
  if (await advanceUntil('.fullscreen.choice')) {
    await shot('12-event');
    await live().last().locator('.choice-btn:not([disabled])').first().click();
    await page.waitForTimeout(400);
    if (await topIs('.event-result')) await shot('12b-event-result');
    await tapThrough();
  } else console.log('  (이벤트 선택 화면이 안 나옴)');

  // 2) 체인: 친구 다툼 → "이야기는 이어진다" → 다음 날 "이어서" 화해(같은 인물)
  const friend = await page.evaluate(() => {
    const { game } = globalThis.__lifesim;
    const g = game.select('relations.groups');
    const id = g.friends[0] ?? g.acquaintances[0];
    if (!id) return null;
    game.dispatch('events.trigger', { id: 'evt_friend_fight', npc: id });
    globalThis.__lifesim.playEvents();
    return id;
  });
  if (friend) {
    await page.waitForSelector('.fullscreen.choice');
    await shot('13-chain-start');
    await live().last().locator('.choice-btn').first().click(); // 먼저 사과한다 → next
    await page.waitForTimeout(400);
    await shot('13b-chain-result');
    await tapThrough();
    if (await advanceUntil('.fullscreen.choice.cont', 4)) {
      await shot('13c-chain-cont');
      await live().last().locator('.choice-btn').first().click();
      await page.waitForTimeout(400);
      if (await topIs('.event-result')) await shot('13d-chain-end');
      await tapThrough();
    } else console.log('  (체인 다음 단계가 안 나옴)');
  } else console.log('  (친구가 없어 체인 생략)');

  // 3) 건너뛰기 요약 카드
  if (await advanceUntil('.fullscreen.quiet', 30)) {
    await shot('14-quiet');
    await tapThrough();
  } else console.log('  (건너뛰기 턴이 안 나옴)');
  await tapThrough();
  await shot('07b-progress-events');

  // 4) 기록 탭(중요 사건 카드) · 인물 상세(함께한 일의 이벤트)
  await page.evaluate(() => {
    const app = globalThis.__lifesim;
    app.game.runUntil((s) => s.time.age >= 30, { maxTurns: 20000 });
    app.switchTab('album');
  });
  await page.waitForTimeout(300);
  const ev = page.locator('.tl-item.ev').first();
  if (await ev.count()) await ev.scrollIntoViewIfNeeded();
  await shot('15-album-events');
  if (friend) {
    await page.click('.tab[data-tab="people"]');
    const card = page.locator(`.person-card`).filter({ hasText: await page.evaluate((id) => globalThis.__lifesim.game.select('npc.brief', id).name, friend) }).first();
    if (await card.count()) {
      await card.click();
      await page.waitForSelector('.person-sheet');
      await page.locator('.person-sheet .tl-item.ev').first().scrollIntoViewIfNeeded().catch(() => {});
      await shot('16-person-events');
      await page.locator('.sheet .icon-btn').click();
      await page.waitForTimeout(300);
    }
  }
  // ── 플레이테스트 보완 ──
  // 17) 빨리 넘기기: 메뉴 → 다음 중요 순간까지 → 요약 카드(또는 멈춘 이유가 선택이면 선택 화면)
  await page.click('.tab[data-tab="progress"]');
  await page.click('.ff-more');
  await page.waitForSelector('.ff-sheet');
  await shot('17-ff-menu');
  await page.click('.ff-opt[data-ff="moment"]');
  await page.waitForSelector('.fullscreen.forward, .fullscreen.choice', { timeout: 15000 });
  await shot('17b-ff-result');
  await tapThrough();
  // 17c) 다음 생일까지 → 생일에 닿으면 요약 카드 한 장에 생일 순간(UI 규칙 5: 같은 계기는 한 화면). 360·390·430 폭
  for (let i = 0; i < 12; i++) {
    await page.click('.ff-more');
    await page.waitForSelector('.ff-sheet');
    if (!(await page.locator('.ff-opt[data-ff="birthday"]').count())) break;
    await page.click('.ff-opt[data-ff="birthday"]');
    await page.waitForSelector('.fullscreen.forward, .fullscreen.choice', { timeout: 15000 });
    if (await page.locator('.fullscreen.forward .ff-moment').count()) {
      for (const [w, hh] of [[360, 640], [430, 932], [390, 844]]) {
        await page.setViewportSize({ width: w, height: hh });
        await page.waitForTimeout(200);
        await shot(`17c-ff-birthday-${w}`);
      }
      break;
    }
    await tapThrough();
  }
  await tapThrough();

  // 18) 선택 대기 중 새로고침 → 진행 화면이 그 선택 장면부터 다시
  await page.evaluate(async () => {
    const app = globalThis.__lifesim;
    app.game.dispatch('events.trigger', { id: 'evt_adult_hobby' });
    app.render();
    await app.saveNow();
  });
  await page.reload();
  await page.waitForSelector('.fullscreen.choice', { timeout: 15000 });
  await shot('18-restore-pending');
  await tapThrough();

  // 19) 작은 화면(360×640) 초점 시트: 효과 한 줄 · 남은 칸 옵션 · 하단 고정 완료
  await page.setViewportSize({ width: 360, height: 640 });
  await page.click('.tab[data-tab="progress"]');
  await page.locator('.dock .slot:not(.locked)').first().click();
  await page.waitForSelector('.focus-sheet .grid3');
  await shot('19-focus-360');
  await page.locator('.focus-sheet .fill-opts').scrollIntoViewIfNeeded();
  await shot('19b-focus-360-options');
  // 시트 접근성: 포커스가 시트 안 · Tab이 시트 밖으로 안 나감 · aria 이름 · Escape로 닫힘 · 연 칸으로 포커스 복귀
  const inSheet = () => page.evaluate(() => !!document.activeElement?.closest('.sheet'));
  if (!(await inSheet())) errors.push('a11y: 시트를 열었는데 포커스가 시트 밖');
  for (let i = 0; i < 60; i++) {
    await page.keyboard.press(i % 7 === 6 ? 'Shift+Tab' : 'Tab');
    if (!(await inSheet())) { errors.push(`a11y: Tab ${i + 1}번째에 포커스가 시트 밖으로`); break; }
  }
  const name = await page.evaluate(() => {
    const d = document.querySelector('.focus-sheet');
    const id = d.getAttribute('aria-labelledby');
    return d.getAttribute('aria-modal') === 'true' && (d.getAttribute('aria-label') || (id && document.getElementById(id)?.textContent));
  });
  if (!name) errors.push('a11y: 시트에 aria 이름·aria-modal 없음');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(400);
  if (await page.locator('.focus-sheet').count()) errors.push('a11y: Escape로 시트가 안 닫힘');
  const back = await page.evaluate(() => document.activeElement?.matches('.dock .slot[data-slot]'));
  if (!back) errors.push('a11y: 시트를 닫은 뒤 연 칸으로 포커스가 돌아오지 않음');
  await page.setViewportSize({ width: 390, height: 844 });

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
