// 사람 탭(준비 중): 관계 시스템(세션 4) 이후 채운다.
import { h, icon, card } from '../components/index.js';

export default {
  id: 'people',
  label: '사람',
  order: 30,
  soon: true,
  icon: () => icon('tab.people'),
  render() {
    return card(
      { cls: 'flat' },
      h('div', { class: 'placeholder' }, icon('tab.people'), h('b', {}, '사람 · 준비 중'), h('p', { class: 'hint' }, '가족, 친구, 연인… 곧 이곳에서 만날 수 있어요.')),
    );
  },
};
