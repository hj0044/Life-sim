// 사건 상세 시트(P1-07, UI_RULES 6·7): 진행 탭의 사건 칩과 기록 탭의 사건 카드가 같은 화면을 연다.
// 선택 · 판정 · 결과 · 주요 변화 · 관련 인물(인물 상세는 이 안에서 연다). 표현은 present.eventDetail.
import { h, icon, sheet, delta } from './components/index.js';
import { eventDetail, personAvatarId, personName } from '../narration/present.js';
import { openPerson } from './tabs/people.js';

export function openEventDetail(app, e) {
  const { game } = app;
  const d = eventDetail(game, e);
  if (!d) return null;
  const row = (k, v) => (v ? [h('span', {}, k), h('b', {}, v)] : []);
  const who = d.npc ? personName(game, d.npc) : null;
  const close = sheet(
    `${d.icon ?? '✨'} ${d.title}`,
    h(
      'div',
      { class: `ev-detail${d.result ? ` ${d.result}` : ''}` },
      d.when ? h('div', { class: 'hint' }, d.when) : null,
      h('div', { class: 'kv' }, ...row('고른 것', d.choice ? `“${d.choice}”` : null), ...row('판정', d.judgment)),
      d.text ? h('p', { class: 'ev-detail-text' }, d.text) : null,
      d.changes.length
        ? h('div', { class: 'ev-detail-changes' }, h('div', { class: 'sub-title' }, '주요 변화'), h('ul', {}, ...d.changes.map((c) => h('li', {}, h('span', {}, c.name), c.small ? h('span', { class: `delta ${(c.delta > 0) === c.good ? 'pos' : 'neg'}` }, c.delta > 0 ? '조금 ▲' : '조금 ▼') : delta(c.delta, { good: c.good })))))
        : null,
      who
        ? h(
            'button',
            { class: 'btn person-link', 'aria-label': `${who} 인물 상세 열기`, onclick: () => { close({ handoff: true }); openPerson(app, d.npc); } }, // 처음 연 칩으로의 복귀는 인물 시트가 닫힐 때(review-6.5 B-01)
            h('span', { class: 'avatar sm', 'aria-hidden': 'true' }, icon(personAvatarId(game, d.npc))),
            h('span', {}, `${who} 상세 보기`),
            h('span', { 'aria-hidden': 'true' }, '›'),
          )
        : null,
    ),
    { cls: 'ev-detail-sheet' },
  );
  return close;
}
