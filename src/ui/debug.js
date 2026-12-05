// 디버그 메뉴(개발용): 나이 점프, 시드 고정, 세이브 초기화, state JSON 보기, 데이터 오류.
import { h, openSheet } from './dom.js';
import { clearSlot, loadPrefs, savePrefs } from './storage.js';

export function openDebug(app) {
  const { game } = app;
  const prefs = loadPrefs();

  const ageInput = h('input', { type: 'number', min: '0', max: '120', value: '20', inputmode: 'numeric' });
  const seedInput = h('input', { type: 'text', value: prefs.fixedSeed ?? String(game.state.meta.seed), inputmode: 'numeric' });
  const fixCheck = h('input', { type: 'checkbox', id: 'fix-seed' });
  fixCheck.checked = prefs.fixedSeed != null && prefs.fixedSeed !== '';
  const pre = h('pre', { class: 'json' });

  const parseSeed = (v) => (/^\d+$/.test(v.trim()) ? Number(v.trim()) : v.trim());

  const body = h(
    'div',
    { class: 'debug' },
    h('section', {},
      h('h4', {}, '나이 점프'),
      h('p', { class: 'hint' }, '자동 결정으로 턴을 빠르게 진행합니다(앞으로만).'),
      h('div', { class: 'row' }, ageInput, h('button', {
        onclick: () => {
          const target = Number(ageInput.value);
          if (!(target > game.state.time.age)) return app.toast('현재 나이보다 커야 합니다');
          try {
            const n = game.runUntil((s) => s.time.age >= target, { maxTurns: 20000 });
            app.toast(`${n}턴 진행 → ${game.state.time.age}살`);
          } catch (err) {
            console.error(err);
            app.toast(`오류: ${err.message}`);
          }
          app.render();
          app.autosave();
          close();
        },
      }, '점프')),
    ),
    h('section', {},
      h('h4', {}, '시드'),
      h('p', { class: 'hint' }, `현재 시드: ${game.state.meta.seed}`),
      h('div', { class: 'row' }, seedInput, h('button', {
        onclick: () => {
          const seed = parseSeed(seedInput.value);
          if (fixCheck.checked) savePrefs({ ...loadPrefs(), fixedSeed: seed });
          app.newGame(seed);
          app.toast(`시드 ${game.state.meta.seed}로 새 게임`);
          close();
        },
      }, '이 시드로 새 게임')),
      h('label', { class: 'check', for: 'fix-seed' }, fixCheck, ' 시드 고정 (새 게임마다 이 시드 사용)'),
    ),
    h('section', {},
      h('h4', {}, '세이브'),
      h('button', {
        class: 'danger',
        onclick: async () => {
          if (!confirm('저장된 세이브를 지우고 새로 시작할까요?')) return;
          await clearSlot();
          app.newGame();
          app.toast('세이브 초기화');
          close();
        },
      }, '세이브 초기화'),
    ),
    h('section', {},
      h('h4', {}, 'state JSON'),
      h('div', { class: 'row' },
        h('button', { onclick: () => (pre.textContent = JSON.stringify(game.state, null, 2)) }, '보기'),
        h('button', {
          onclick: async () => {
            await navigator.clipboard?.writeText(JSON.stringify(game.state, null, 2));
            app.toast('복사했습니다');
          },
        }, '복사'),
      ),
      pre,
    ),
    h('section', {},
      h('h4', {}, `데이터 검증 (${game.dataErrors.length}건)`),
      game.dataErrors.length ? h('pre', { class: 'json err' }, game.dataErrors.join('\n')) : h('p', { class: 'hint' }, '오류 없음'),
    ),
  );

  fixCheck.addEventListener('change', () => {
    savePrefs({ ...loadPrefs(), fixedSeed: fixCheck.checked ? parseSeed(seedInput.value) : null });
  });

  const close = openSheet('디버그', body);
}
