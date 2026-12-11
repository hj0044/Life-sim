// 나 탭 '학업/일' 섹션: 직장 카드 · 아르바이트(지금 하는 알바, 알바 찾기 시트 — 공고 비교 카드). 세션 7①.
// 세션 7②[A]: 진로 카드(꿈꾸는 직업·가는 길·추천, 고르기 시트) · 취업 활동 카드(시즌·준비·합격·결과, 공고 비교 시트).
// 엔진은 selectors로 읽고 actions(partTime.take / partTime.quit)로만 바꾼다.
import { h, card, sheet, toast } from './components/index.js';
import { workView, quitView, partTimeView, partTimePostings, fillLine, careerView, wishList, seekView, jobPostingsView, findWorkView } from '../narration/present.js';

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
    v.note ? h('p', { class: 'hint', 'data-hourly-note': '' }, v.note) : null,
    h('p', { class: 'work-line', 'data-work-line': '' }, `“${v.line}”`),
    v.canQuit ? h('button', { type: 'button', class: 'btn ghost sm work-quit', 'data-work-quit': '', onclick: () => openQuit(app) }, quitView(app.game)?.button ?? '') : null,
  );
}

/** 직접 퇴사 확인 시트(S7-15): 퇴직금 예상 · 실업급여 안내 → 계속 다니기 / 그만두기(jobs.quit) */
function openQuit(app) {
  const q = quitView(app.game);
  if (!q) return;
  let close;
  const foot = h('div', { class: 'sheet-foot' },
    h('button', { type: 'button', class: 'btn ghost', 'data-quit-stay': '', onclick: () => close() }, q.stay),
    h('button', { type: 'button', class: 'btn primary', 'data-quit-go': '', onclick: () => {
      const r = app.game.dispatch('jobs.quit', { reason: 'quit' });
      close();
      if (r?.ok) toast(q.done);
      app.render();
      app.saveNow?.();
      // 직장 카드가 '무직'으로 바뀌어 연 버튼이 사라진다 — 카드로 포커스(UI_RULES 2)
      requestAnimationFrame(() => (document.querySelector('[data-seek-card] button') ?? document.querySelector('#me-sec-work summary'))?.focus({ preventScroll: true }));
    } }, q.go));
  close = sheet(q.title, h('div', { 'data-quit-sheet': '' }, ...q.lines.map((l) => h('p', {}, l)), foot));
}

/** 아르바이트 카드: 지금 하는 알바 + 알바 찾기 버튼 + 경험 */
export function partTimeCard(app) {
  const { game } = app;
  const v = partTimeView(game);
  if (!v) return null;
  // 일 찾기가 보이기 전 나이에 할 수 없고 해 본 적도 없으면 접는다(UI_RULES 8.1). 그 뒤엔 잠긴 이유와 함께 보인다(세션 7④)
  if (!v.jobs.length && !v.can.ok && !v.earned && !findWorkView(game)?.visible) return null;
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

/** 일 찾기 바로가기 버튼(진행 탭 아래·초점 시트) — 보일 나이가 아니면 null */
export function findWorkButton(app, { cls = 'chip act' } = {}) {
  const v = findWorkView(app.game);
  if (!v?.visible) return null;
  const F = S(app).find;
  return h('button', { class: cls, 'data-find-work': '', 'aria-label': F.label, 'aria-haspopup': 'dialog', onclick: () => openFindWork(app) }, F.button);
}

/** 일 찾기 시트: 직장 공고 · 아르바이트 — 못 하면 잠긴 이유(UI_RULES 8: 잠금은 이유와 함께) */
export function openFindWork(app) {
  const v = findWorkView(app.game);
  const F = S(app).find;
  let close = null;
  const go = (id) => {
    close?.();
    if (id === 'jobs') openJobPostings(app);
    else openPartTimeFinder(app);
  };
  const rows = v.rows.map((r) => h('div', { class: `menu-item find-row${r.ok ? '' : ' off'}`, 'data-find-row': r.id },
    h('span', { class: 'ic', 'aria-hidden': 'true' }, r.icon),
    h('span', { class: 'find-body' }, h('b', {}, r.title), h('div', { class: 'hint' }, r.ok ? r.hint : r.why)),
    r.ok
      ? h('button', { class: 'btn primary sm', 'data-find-open': r.id, 'aria-label': `${r.title} ${F.open}`, onclick: () => go(r.id) }, F.open)
      : h('span', { class: 'lock', 'aria-label': `잠김: ${r.why}` }, '🔒')));
  close = sheet(F.title, h('div', { class: 'menu-list find-work' }, ...rows, h('p', { class: 'hint' }, v.career)), { cls: 'find-work-sheet' });
  return close;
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

const after = (app, sel) => {
  app.render();
  app.saveNow?.();
  if (sel) requestAnimationFrame(() => document.querySelector(sel)?.focus({ preventScroll: true }));
};

/** 진로 카드: 꿈꾸는 직업 + 가는 길 + 모자란 것 · 없으면 추천 */
export function careerCard(app) {
  const v = careerView(app.game);
  if (!v) return null;
  const s = S(app);
  const btn = h('button', { class: 'btn ghost sm', 'data-career-set': '', 'aria-label': s.career_set_label, onclick: () => openWishSheet(app) }, v.wish ? s.career_change : s.career_set);
  if (!v.wish) {
    return card({ title: s.career_title, cls: 'career-card', attrs: { 'data-career-card': '' } },
      kv([{ k: s.career_wish, v: s.career_none }]),
      v.rec.length ? h('div', { class: 'career-rec', 'data-career-rec': '' }, h('div', { class: 'hint' }, s.career_rec),
        h('div', { class: 'chips' }, ...v.rec.map((r) => h('button', { class: 'chip', 'data-career-rec-job': r.id, onclick: () => { app.game.dispatch('jobs.setWish', { job: r.id }); toast(fillLine(s.wish_done, { name: r.name })); after(app, '[data-career-set]'); } }, `${r.icon} ${r.name}`)))) : null,
      h('p', { class: 'hint' }, s.career_rec_hint),
      btn);
  }
  return card({ title: s.career_title, cls: 'career-card', attrs: { 'data-career-card': '' } },
    kv([{ k: s.career_wish, v: `${v.wish.icon} ${v.wish.name}` }, { k: s.career_route, v: v.route }]),
    h('ol', { class: 'career-steps', 'data-career-steps': '' }, ...v.steps.map((t) => h('li', {}, t))),
    v.need.length
      ? h('div', { class: 'career-need', 'data-career-need': '' }, h('div', { class: 'hint' }, s.career_need), h('ul', {}, ...v.need.map((t) => h('li', {}, t))))
      : h('p', { class: 'hint', 'data-career-ok': '' }, s.career_ok),
    btn);
}

/** 꿈꾸는 직업 고르기 시트 */
export function openWishSheet(app) {
  const { game } = app;
  const s = S(app);
  const cur = game.select('jobs.wish');
  let close = null;
  const pick = (id, name) => {
    game.dispatch('jobs.setWish', { job: id });
    toast(id ? fillLine(s.wish_done, { name }) : s.wish_clear);
    close?.();
    after(app, '[data-career-set]');
  };
  const body = h('div', { class: 'wish-sheet' },
    h('p', { class: 'hint' }, s.wish_note),
    h('ul', { class: 'pt-posts' }, ...wishList(game).map((j) => h('li', { class: `pt-post${j.id === cur ? ' on' : ''}`, 'data-wish-job': j.id },
      h('div', { class: 'pt-post-head' }, h('span', { class: 'pt-icon', 'aria-hidden': 'true' }, j.icon), h('div', {}, h('b', {}, j.name), h('div', { class: 'hint' }, `${j.family} · ${j.route}`))),
      h('div', { class: 'pt-post-meta hint' }, j.intro),
      h('div', { class: 'pt-post-nums' }, h('span', { class: 'pt-money' }, fillLine(s.career_salary, { n: j.salary.toLocaleString('ko-KR') }))),
      h('button', { class: 'btn primary sm', 'data-wish-pick': j.id, 'aria-label': fillLine(s.wish_pick_label, { name: j.name }), onclick: () => pick(j.id, j.name) }, s.wish_pick)))),
    cur ? h('button', { class: 'btn ghost', 'data-wish-clear': '', onclick: () => pick(null) }, s.wish_clear) : null,
  );
  close = sheet(s.wish_title, body, { cls: 'wish-finder' });
  return close;
}

/** 취업 활동 카드 */
export function seekCard(app) {
  const { game } = app;
  const v = seekView(game);
  if (!v) return null;
  const s = S(app);
  return card({ title: s.seek_title, cls: 'seek-card', attrs: { 'data-seek-card': '' } },
    ...v.lines.map((t) => h('div', { class: 'seek-line' }, t)),
    v.prep ? h('div', { class: 'seek-prep', 'data-seek-prep': '' }, h('span', {}, v.prep),
      h('button', { class: 'btn ghost sm', 'data-seek-prep-stop': '', onclick: () => { game.dispatch('jobs.stopPrep', {}); after(app, '[data-seek-find]'); } }, s.seek_prep_stop)) : null,
    v.pending ? h('div', { class: 'seek-pending', 'data-seek-pending': '' }, v.pending) : null,
    v.offers.length ? h('div', { class: 'seek-offers', 'data-seek-offers': '' }, h('div', { class: 'hint' }, v.offersHint ?? s.seek_offers),
      ...v.offers.map((o) => h('div', { class: 'pt-job', 'data-seek-offer': o.id },
        h('div', { class: 'pt-job-head' }, h('span', { 'aria-hidden': 'true' }, o.icon), h('b', {}, `${o.employer} · ${o.name}`)),
        h('div', { class: 'pt-job-line' }, o.salary),
        o.compare ? h('div', { class: 'pt-job-line', 'data-seek-compare': '' }, o.compare) : null,
        o.start ? h('div', { class: 'pt-job-line hint', 'data-seek-start': '' }, o.start) : null,
        h('div', { class: 'pt-job-line hint' }, o.until),
        h('div', { class: 'row' },
          h('button', { class: 'btn primary sm', 'data-seek-accept': o.id, 'aria-label': o.acceptLabel, onclick: () => {
            const r = game.dispatch('jobs.accept', { id: o.id });
            if (r?.ok) toast(fillLine(r.pending ? s.seek_accepted_later : s.seek_accepted, { employer: o.employer }));
            after(app, '[data-work-card]');
          } }, s.seek_accept),
          h('button', { class: 'btn ghost sm', 'data-seek-decline': o.id, 'aria-label': o.declineLabel, onclick: () => { game.dispatch('jobs.decline', { id: o.id }); after(app, '[data-seek-find]'); } }, s.seek_decline))))) : null,
    v.results.length ? kv([{ k: s.seek_results, v: v.results.join(' · ') }]) : null,
    v.canFind ? h('button', { class: 'btn primary', 'data-seek-find': '', 'aria-label': s.seek_find_label, onclick: () => openJobPostings(app) }, s.seek_find) : null,
  );
}

/** 공고 비교 시트 */
export function openJobPostings(app) {
  const { game } = app;
  const s = S(app);
  const body = h('div', { class: 'jobs-sheet' });
  let close = null;
  const draw = () => {
    const P = jobPostingsView(game);
    body.replaceChildren(
      h('p', { class: 'hint' }, P.note),
      P.posts.length
        ? h('ul', { class: 'pt-posts' }, ...P.posts.map((p) => h('li', { class: `pt-post${p.ok ? '' : ' off'}`, 'data-job-post': p.id, 'data-route': p.route },
          h('div', { class: 'pt-post-head' },
            h('span', { class: 'pt-icon', 'aria-hidden': 'true' }, p.icon),
            h('div', {}, h('b', {}, p.employer ? `${p.employer} · ${p.name}` : p.name), h('div', { class: 'hint' }, [p.routeName, p.dept].filter(Boolean).join(' · ')))),
          h('div', { class: 'pt-post-nums' },
            h('span', { class: 'pt-money' }, p.salary),
            p.style ? h('span', {}, p.style) : null,
            p.distance ? h('span', {}, p.distance) : null,
            h('span', {}, p.stability),
            p.chance ? h('span', { 'data-job-chance': '' }, p.chance) : null),
          p.capital ? h('div', { class: 'pt-post-meta hint' }, p.capital) : null,
          p.ok
            ? h('button', { class: 'btn primary sm', 'data-job-apply': p.id, 'aria-label': p.applyLabel, onclick: () => apply(p) }, p.action)
            : h('div', { class: 'pt-why', 'data-job-why': '' }, p.reasons.join(' · ')),
        )))
        : h('p', { class: 'hint' }, s.post_empty),
    );
  };
  function apply(p) {
    const r = game.dispatch('jobs.apply', { id: p.id });
    if (r?.ok) {
      if (p.route === 'open_recruit') toast(fillLine(s.post_applied, { employer: p.employer, name: p.name, date: r.results ? `${r.results.month}월 ${r.results.day}일` : '' }));
      else if (p.route === 'exam') toast(fillLine(s.post_prep_started, { name: p.name }));
      else if (p.route === 'startup') toast(fillLine(s.post_startup_done, { name: p.name, total: p.capital }));
      else toast(fillLine(r.pass ? s.post_pass : s.post_fail, { employer: p.employer, name: p.name }));
    }
    app.render();
    app.saveNow?.();
    if (r?.ok && ['startup', 'exam'].includes(p.route)) { close?.(); return; }
    draw();
  }
  draw();
  close = sheet(s.post_title, body, { cls: 'jobs-finder' });
  return close;
}
