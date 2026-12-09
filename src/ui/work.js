// 나 탭 '학업/일' 섹션: 직장 카드 · 아르바이트(지금 하는 알바, 알바 찾기 시트 — 공고 비교 카드). 세션 7①.
// 엔진은 selectors로 읽고 actions(partTime.take / partTime.quit)로만 바꾼다.
import { h, card, sheet, toast } from './components/index.js';
import { workView, partTimeView, partTimePostings, fillLine } from '../narration/present.js';

const S = (app) => app.data.scenes.work;
const kv = (rows) => h('div', { class: 'kv' }, ...rows.flatMap((l) => [h('span', {}, l.k), h('b', {}, l.v)]));

/** 직장 카드(학령 전이면 null) */
export function workCard(app) {
  const v = workView(app.game);
  if (!v) return null;
  const s = S(app);
  if (!v.title) {
    return card({ title: s.card_title, cls: 'work-card', attrs: { 'data-work-card': '' } },
      h('div', { class: 'work-status', 'data-work-status': '' }, v.status),
      v.interim ? h('p', { class: 'hint' }, v.interim) : null);
  }
  return card(
    { title: h('span', { class: 'work-title' }, h('span', { 'aria-hidden': 'true' }, v.icon), ` ${v.title}`), cls: 'work-card', attrs: { 'data-work-card': '' } },
    h('div', { class: 'work-status', 'data-work-status': '' }, v.status),
    kv(v.rows),
    h('p', { class: 'work-line', 'data-work-line': '' }, `“${v.line}”`),
  );
}

/** 아르바이트 카드: 지금 하는 알바 + 알바 찾기 버튼 + 경험 */
export function partTimeCard(app) {
  const { game } = app;
  const v = partTimeView(game);
  if (!v) return null;
  // 알바를 할 수 없는 나이·상태이고 해 본 적도 없으면 카드를 안 보인다(지금 해당 없는 것은 접기 — UI_RULES 8.1)
  if (!v.jobs.length && !v.can.ok && !v.earned) return null;
  const s = S(app);
  const rows = v.jobs.map((j) => h('div', { class: 'pt-job', 'data-parttime-job': j.uid },
    h('div', { class: 'pt-job-head' }, h('span', { 'aria-hidden': 'true' }, j.icon), h('b', {}, j.title)),
    h('div', { class: 'pt-job-line' }, j.line),
    h('div', { class: 'pt-job-line hint' }, j.line2, j.until ? ` · ${j.until}` : ''),
    h('button', { class: 'btn ghost sm pt-quit', 'data-parttime-quit': j.uid, 'aria-label': j.quitLabel, onclick: () => {
      const r = game.dispatch('partTime.quit', { uid: j.uid });
      if (r?.ok) toast(fillLine(s.pt_quit_done, { shop: j.shop }));
      app.render();
      app.saveNow?.();
      requestAnimationFrame(() => document.querySelector('[data-parttime-find]')?.focus({ preventScroll: true }));
    } }, s.pt_quit),
  ));
  return card(
    { title: s.pt_title, cls: 'parttime-card', attrs: { 'data-parttime-card': '' } },
    ...(rows.length ? rows : [h('p', { class: 'hint' }, v.can.ok ? s.pt_none : fillLine(s.pt_cant, { why: v.can.why }))]),
    v.exp ? kv([{ k: s.pt_exp, v: v.exp }]) : null,
    v.earned ? kv([{ k: s.pt_earned_total, v: v.earnedText }]) : null,
    v.can.ok ? h('button', { class: 'btn primary pt-find', 'data-parttime-find': '', 'aria-label': s.pt_find_label, onclick: () => openPartTimeFinder(app) }, s.pt_find) : null,
  );
}

/** 알바 찾기 시트: 이달 공고를 비교 카드로(할 수 있는 것 먼저, 월 수입 순) */
export function openPartTimeFinder(app) {
  const { game } = app;
  const s = S(app);
  const body = h('div', { class: 'parttime-sheet' });
  let close = null;
  const draw = () => {
    const P = partTimePostings(game);
    body.replaceChildren(
      h('div', { class: 'pt-limit', 'data-parttime-limit': '' }, P.limit),
      h('p', { class: 'hint' }, P.note),
      P.posts.length
        ? h('ul', { class: 'pt-posts' }, ...P.posts.map((p) => h('li', { class: `pt-post${p.ok ? '' : ' off'}`, 'data-parttime-post': p.id },
          h('div', { class: 'pt-post-head' },
            h('span', { class: 'pt-icon', 'aria-hidden': 'true' }, p.icon),
            h('div', {}, h('b', {}, p.shop), h('div', { class: 'hint' }, `${p.name} · ${p.period}`))),
          h('div', { class: 'pt-post-nums' },
            h('span', { class: 'pt-money' }, p.money),
            h('span', {}, p.wage),
            h('span', {}, p.hours),
            h('span', {}, p.slots)),
          h('div', { class: 'pt-post-meta hint' }, [p.exp, p.burden, p.until].filter(Boolean).join(' · ')),
          p.ok
            ? h('button', { class: 'btn primary sm', 'data-parttime-take': p.id, 'aria-label': p.takeLabel, onclick: () => take(p) }, s.post_take)
            : h('div', { class: 'pt-why', 'data-parttime-why': '' }, p.reasons.join(' · ')),
        )))
        : h('p', { class: 'hint' }, s.finder_empty),
    );
  };
  function take(p) {
    const r = game.dispatch('partTime.take', { id: p.id });
    if (r?.ok) toast(r.pay != null ? fillLine(s.post_one_day_done, { pay: p.money.replace(/^\S+\s/, '') }) : fillLine(s.post_taken, { shop: p.shop }));
    app.render();
    app.saveNow?.();
    if (r?.ok && r.pay == null) {
      close?.();
      return;
    }
    draw();
  }
  draw();
  close = sheet(s.finder_title, body, { cls: 'parttime-finder' });
  return close;
}
