// 메뉴 탭: 새 게임, 저장/내보내기/불러오기, 설정(턴 연출 줄이기·초점 유지), 디버그.
import { h, icon, card, toast } from '../components/index.js';
import { saveSlot, exportFile, importFile } from '../storage.js';
import { CreationCancelled } from '../create.js';
import { openDebug } from '../debug.js';

function toggle(app, key, label, desc) {
  const input = h('input', { type: 'checkbox', 'data-pref': key });
  input.checked = !!app.prefs()[key];
  input.addEventListener('change', () => app.setPref(key, input.checked));
  return h('label', { class: 'toggle' }, h('span', {}, label, desc ? h('div', { class: 'hint' }, desc) : null), input);
}

const item = (emoji, text, onclick, cls = '') => h('button', { class: `menu-item ${cls}`, onclick }, h('span', { class: 'ic' }, emoji), h('span', {}, text));

export default {
  id: 'menu',
  label: '메뉴',
  order: 50,
  icon: () => icon('tab.menu'),
  render(app) {
    const { game } = app;
    return h(
      'div',
      { style: { display: 'grid', gap: 'var(--s-3)' } },
      card(
        { title: '설정' },
        toggle(app, 'fast', '턴 연출 줄이기', '턴 장면을 건너뛰고 큰 변화만 알림으로 보여줘요(시간은 한 턴씩)'),
        toggle(app, 'keepFocus', '초점 자동 유지', '매 턴 지난번 초점을 그대로 써요'),
        toggle(app, 'autoChoice', '선택 자동 결정', '이벤트 선택지를 성향대로 골라요(결과는 보여줘요)'),
      ),
      h(
        'div',
        { class: 'menu-list' },
        item('🌱', '새 인생 시작', async () => {
          try {
            await app.newGame();
            toast('새 인생이 시작됐어요');
          } catch (error) {
            if (!(error instanceof CreationCancelled)) throw error;
          }
        }),
        item('💾', '저장', async () => {
          await saveSlot(game.state);
          toast('저장했어요');
        }),
        item('📤', '세이브 내보내기 (파일)', () => exportFile(game.state)),
        item('📥', '세이브 불러오기 (파일)', async () => {
          const r = await importFile();
          if (r.ok) {
            await saveSlot(r.state);
            toast('불러왔어요');
            await app.loadState(r.state);
          } else if (r.reason !== 'cancel') {
            toast(r.reason === 'version' ? '세이브 버전이 달라 불러올 수 없어요' : '올바른 세이브 파일이 아니에요');
          }
        }),
        item('🛠', '디버그', () => openDebug(app), 'dim'),
      ),
      h('p', { class: 'hint', style: { textAlign: 'center' } }, icon('logo'), ' 라이프 · 자동 저장됨'),
    );
  },
};
