// 디버그 메뉴(개발용): 턴 정보(시드·턴 단위·날짜 범위), 나이 점프, 시드 고정, 세이브 초기화,
// state JSON 보기, 데이터 오류, 에셋 파일. 메인 화면에는 이런 정보를 두지 않는다.
import { h, sheet } from './components/index.js';
import { formats } from '../narration/narrate.js';
import { assetDefs, assetFileList } from './assets.js';
import { loadPrefs, savePrefs } from './storage.js';
import { CreationCancelled } from './create.js';

export function openDebug(app) {
  const { game } = app;
  const prefs = loadPrefs();

  const eventSelect = h('select', {}, ...game.select('events.all').filter((e) => !e.deprecated).map((e) => h('option', { value: e.id }, `${e.icon ?? ''} ${e.title} (${e.id})`)));

  const ageInput = h('input', { type: 'number', min: '0', max: '120', value: '20', inputmode: 'numeric' });
  const seedInput = h('input', { type: 'text', value: prefs.fixedSeed ?? String(game.state.meta.seed), inputmode: 'numeric' });
  const fixCheck = h('input', { type: 'checkbox', id: 'fix-seed' });
  fixCheck.checked = prefs.fixedSeed != null && prefs.fixedSeed !== '';
  const pre = h('pre', { class: 'json' });

  const parseSeed = (v) => (/^\d+$/.test(v.trim()) ? Number(v.trim()) : v.trim());

  const L = game.select('time.labels');
  const lastPeriod = [...game.state.log].reverse().find((e) => e.type === 'period');
  const body = h(
    'div',
    { class: 'debug' },
    h('section', {},
      h('h4', {}, '턴 정보'),
      h('div', { class: 'kv' },
        h('span', {}, '시드'), h('b', {}, String(game.state.meta.seed)),
        h('span', {}, '턴'), h('b', {}, String(game.state.turn)),
        h('span', {}, '날짜'), h('b', {}, formats.dateW(L.date)),
        h('span', {}, '다음 턴 단위'), h('b', {}, `${L.unit.name ?? L.unit.id}${L.dense ? ' (촘촘)' : ''}`),
        h('span', {}, '지난 기간'), h('b', {}, lastPeriod ? `${formats.short(lastPeriod.from)} → ${formats.short(lastPeriod.to)}` : '-'),
      ),
    ),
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
      h('h4', {}, '이벤트 띄우기'),
      h('p', { class: 'hint' }, '조건·쿨다운을 무시하고 지금 띄웁니다. 등장 인물은 규칙에 맞는 사람 중 첫 번째(없으면 아무도).'),
      h('div', { class: 'row' }, eventSelect, h('button', {
        onclick: () => {
          const id = eventSelect.value;
          const el = game.select('events.eligible', id);
          const def = game.select('events.def', id);
          const npc = el?.recruit ? null : el?.npcs?.[0] ?? (def?.npc ? game.select('relations.ids').find((x) => !game.select('family.isMember', x)) ?? null : null);
          const r = game.dispatch('events.trigger', { id, npc });
          close();
          if (r?.pending) app.playEvents();
          else { app.render(); app.toast(r?.ok ? '발생(선택지 없음)' : r?.reason ?? '실패'); }
        },
      }, '띄우기')),
    ),
    h('section', {},
      h('h4', {}, '시드'),
      h('p', { class: 'hint' }, `현재 시드: ${game.state.meta.seed}`),
      h('div', { class: 'row' }, seedInput, h('button', {
        onclick: () => {
          const seed = parseSeed(seedInput.value);
          if (fixCheck.checked) savePrefs({ ...loadPrefs(), fixedSeed: seed });
          close();
          app.newGame(seed, { ask: false }).then(() => app.toast(`시드 ${game.state.meta.seed}로 새 게임`));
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
          close();
          try {
            await app.newGame();
            app.toast('세이브 초기화');
          } catch (error) {
            if (!(error instanceof CreationCancelled)) throw error;
          }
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
      h('h4', {}, `데이터 검증 (${app.dataErrors.length}건)`),
      app.dataErrors.length ? h('pre', { class: 'json err' }, app.dataErrors.join('\n')) : h('p', { class: 'hint' }, '오류 없음'),
    ),
    h('section', {},
      h('h4', {}, `에셋 이미지 (${assetFileList.length}/${assetDefs.size})`),
      h('p', { class: 'hint' }, assetFileList.length ? assetFileList.join(', ') : 'public/assets/에 이미지가 없어 모두 이모지로 표시 중'),
    ),
  );

  fixCheck.addEventListener('change', () => {
    savePrefs({ ...loadPrefs(), fixedSeed: fixCheck.checked ? parseSeed(seedInput.value) : null });
  });

  const close = sheet('🛠 디버그', body);
}
