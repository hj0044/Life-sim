// 이름 짓기(새 게임 시작 시, 이름 없는 세이브를 불러왔을 때). 탭해도 닫히지 않는 전체 화면.
import { h, icon } from './components/index.js';
import { suggestName, avatarId } from '../narration/present.js';

export function askName(app) {
  const { game } = app;
  return new Promise((resolve) => {
    let salt = 0;
    const input = h('input', { class: 'name-input', type: 'text', maxlength: '12', placeholder: '이름', autocomplete: 'off', enterkeyhint: 'done', 'aria-label': '이름' });
    input.value = suggestName(game, salt);
    const bornLine = app.data.scenes.born?.[game.select('profile.sex')] ?? '아이가 태어났어요';
    const submit = () => {
      const r = game.dispatch('profile.setName', { name: input.value || suggestName(game, salt) });
      if (r?.ok === false) return;
      el.classList.add('leaving');
      setTimeout(() => el.remove(), 200);
      resolve(game.select('profile.name'));
    };
    input.addEventListener('keydown', (e) => e.key === 'Enter' && submit());
    const el = h(
      'div',
      { class: 'fullscreen name-dialog', role: 'dialog', 'aria-label': '이름 짓기', style: { cursor: 'default' } },
      h(
        'div',
        { class: 'fs-inner' },
        h('div', { class: 'fs-big' }, icon(avatarId(game))),
        h('div', { class: 'fs-kicker' }, bornLine),
        h('div', { class: 'fs-title' }, '이름을 지어 주세요'),
        h('div', { class: 'row', style: { width: '100%' } },
          input,
          h('button', { class: 'btn', style: { flex: '0 0 auto' }, 'aria-label': '다른 이름 추천', onclick: () => { salt++; input.value = suggestName(game, salt); } }, '🎲'),
        ),
        h('button', { class: 'btn primary', style: { width: '100%', minHeight: '52px' }, onclick: submit }, '이 이름으로 시작'),
      ),
    );
    document.body.append(el);
  });
}
