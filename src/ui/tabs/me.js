// 나 탭(UI_RULES 8.1): 섹션 바로가기 + 섹션(나 · 능력 · 학업/일 · 돈 · 집 · 건강).
// 내용이 없는 섹션은 빠지고, 지금 해당 없는 섹션은 접어 둔다(0~6세 학업/일, 미성년의 돈·집). 사용자가 펼치거나 접은 상태는 기억한다(prefs.meSections).
// 섹션 안 카드 순서는 지금 → 최근 변화 → 지난 기록.
// 나: 프로필·성격·가정환경 / 능력: 능력치 / 학업/일: 학업·군 복무·직장·아르바이트 / 돈: 내 돈(실수령·대출·투자 비율) / 집: 내 집·우리 집 / 건강: 상태·병·번아웃.
import { h, icon, card, bar, num, info, toast } from '../components/index.js';
import { avatar } from '../hero.js';
import { statusRow } from './progress.js';
import { ROUND, familyLines, educationLines, householdLines, moneyLines, affiliationLabel, militaryLines, homeView, moneyView, healthView, subscriptionOffer } from '../../narration/present.js';
import { formats } from '../../narration/narrate.js';
import { workCard, partTimeCard, careerCard, seekCard } from '../work.js';

const open = new Set(); // 펼친 계열(다시 그려도 유지)
let memo = null; // 섹션 펼침 기억 { id: true|false } — 사용자가 바꾼 것만(나머지는 '지금 해당' 기본값)

function remembered(app) {
  memo ??= { ...(app.prefs?.().meSections ?? {}) };
  return memo;
}

/** 섹션: 내용이 없으면 null(바로가기에서도 빠짐). applies=false면 기본으로 접는다 */
function section(app, id, title, children, applies = true) {
  const items = children.filter(Boolean);
  if (!items.length) return null;
  const m = remembered(app);
  const d = h('details', { class: 'me-sec', 'data-me-sec': id, 'data-applies': String(applies), id: `me-sec-${id}` }, h('summary', { 'data-me-sec-head': id }, title), ...items);
  d.open = m[id] ?? applies;
  d.addEventListener('toggle', () => {
    if (m[id] === d.open || (m[id] == null && d.open === applies)) return;
    m[id] = d.open;
    try { app.setPref?.('meSections', { ...m }); } catch { /* 저장 불가(사생활 모드 등) — 이번 실행 동안만 기억 */ }
  });
  return d;
}

const kv = (lines) => h('div', { class: 'kv' }, ...lines.flatMap((l) => [h('span', {}, l.k), h('b', {}, l.v)]));
const sub = (text) => h('div', { class: 'sub-title' }, text);

/** 지금 → 최근 변화 → 지난 기록 카드(빈 묶음은 빠진다) */
function lifeCard(app, title, cls, v, extra = []) {
  const C = app.data.scenes.life_cards ?? {};
  const parts = [];
  if (v.now?.length) parts.push(sub(C.now ?? '지금'), kv(v.now));
  if (v.recent?.length) parts.push(sub(C.recent ?? '최근 변화'), kv(v.recent));
  if (v.past?.length) parts.push(sub(C.past ?? '지난 기록'), kv(v.past));
  if (!parts.length && !extra.length) return null;
  return card({ title, cls: `family-card ${cls}` }, ...parts, ...extra);
}

export default {
  id: 'me',
  label: '나',
  order: 20,
  icon: () => icon('tab.me'),
  render(app) {
    const { game, data } = app;
    const L = game.select('time.labels');
    const sexName = data['defs/body'].sex[game.select('profile.sex')];
    const height = ROUND.height(game.select('body.height'));

    const profile = card(
      {},
      h(
        'div',
        { class: 'profile' },
        avatar(app),
        h(
          'div',
          {},
          h('div', { class: 'hero-name' }, game.select('profile.name') ?? '이름 없음'),
          h(
            'div',
            { class: 'kv', style: { marginTop: 'var(--s-2)' } },
            h('span', {}, '나이'), h('b', {}, `${L.age}살 · ${L.grade}`),
            h('span', {}, '생일'), h('b', {}, formats.date(game.select('time.birth'))),
            h('span', {}, '성별'), h('b', {}, sexName),
            h('span', {}, '소속'), h('b', {}, affiliationLabel(game, undefined, { classroom: true })),
            h('span', {}, '키'), h('b', {}, num({ key: 'me-height', value: height, format: (n) => `${n}cm` })),
            h('span', {}, '체형'), h('b', {}, game.select('body.buildLabel')),
          ),
        ),
      ),
    );

    const groups = game.select('stats.summary').map((g) => {
      const d = h(
        'details',
        { class: 'group', 'data-group': g.id },
        h(
          'summary',
          {},
          h('span', { class: 'name' }, g.name),
          bar({ key: `g-${g.id}`, value: g.value, marks: [{ at: g.talent }] }),
          h('span', { class: 'val', 'aria-label': `${g.name} 현재 ${ROUND.stat(g.value)}, 재능 ${Math.round(g.talent)}` }, num({ key: `g-${g.id}`, value: ROUND.stat(g.value) }), h('small', { 'aria-hidden': 'true' }, ` / ${Math.round(g.talent)}`)),
        ),
        ...g.stats.map((s) =>
          h(
            'div',
            { class: 'statrow sub' },
            h('span', { title: s.desc }, s.name),
            bar({ key: `s-${s.id}`, value: s.value, ghost: s.cap, marks: [{ at: s.talent }], cls: 'thin' }),
            h('span', { class: 'val', 'aria-label': `${s.name} 현재 ${ROUND.stat(s.value)}, 재능 ${Math.round(s.talent)}` }, num({ key: `s-${s.id}`, value: ROUND.stat(s.value) }), h('small', { 'aria-hidden': 'true' }, ` / ${Math.round(s.talent)}`)),
          ),
        ),
      );
      if (open.has(g.id)) d.open = true;
      d.addEventListener('toggle', () => (d.open ? open.add(g.id) : open.delete(g.id)));
      return d;
    });

    const pdefs = data['defs/personality'];
    const big5 = game.select('personality.big5');
    const personality = card(
      { title: '성격' },
      ...pdefs.big5.map((d) =>
        h(
          'div',
          { class: 'statrow' },
          h('span', {}, d.name),
          bar({ value: big5[d.id], cls: 'thin' }),
          h('span', { class: 'val' }, h('small', {}, big5[d.id] >= 50 ? d.high : d.low)),
        ),
      ),
      h('div', { class: 'tags' }, ...game.select('personality.tags').map((t) => h('span', { class: 'tag' }, t))),
    );

    const edu = educationLines(game);
    const T = data.scenes.work?.sections ?? {};
    const C = data.scenes.life_cards ?? {};
    const age = L.age;
    const old = (title, lines) => (lines.length ? card({ title, cls: 'family-card money-card' }, kv(lines)) : null);
    const mil = militaryLines(game);
    const home = homeView(game);
    const mv = moneyView(game);
    const hv = healthView(game);
    const sections = [
      section(app, 'me', T.me ?? '나', [profile, personality, card({ title: '가정환경', cls: 'family-card' }, kv(familyLines(game, { money: false })))]),
      section(app, 'ability', T.ability ?? '능력', [card(
        { title: h('span', { class: 'section-title' }, '능력치', info({ label: '능력치 표시 설명' }, h('p', {}, '계열을 누르면 세부 능력치가 펼쳐져요.'), h('p', {}, '진한 막대 = 현재, 옅은 막대 = 지금 나이에 닿을 수 있는 한계, 세로선 = 타고난 재능.'))) },
        // 숫자 기준은 설명을 열지 않아도 보이게(UI_RULES 3)
        h('div', { class: 'stat-legend', 'aria-hidden': 'true' }, h('span', {}, '계열'), h('span', {}, '현재 / 재능')),
        ...groups,
      )]),
      section(app, 'work', T.work ?? '학업/일', [
        // 지금: 직장·구직·아르바이트·복무 중 → 학업 → 지난 기록(경력)
        workCard(app), seekCard(app), partTimeCard(app),
        mil.some((l) => l.now) ? militaryCard(C, mil) : null,
        edu.length ? eduCard(app, edu) : null,
        mil.some((l) => l.now) ? null : militaryCard(C, mil),
        careerCard(app),
      ], age >= 7),
      section(app, 'money', T.money ?? '돈', mv && age >= 18
        ? [lifeCard(app, C.money?.title ?? '내 돈', 'money-card', mv, [mv.ratio ? ratioBlock(app, mv) : null, subBlock(app)].filter(Boolean))]
        : [old(data.scenes.economy?.money_title ?? '내 돈', moneyLines(game))], age >= 18),
      section(app, 'home', T.home ?? '집', [
        home ? lifeCard(app, C.home?.title ?? '내 집', 'home-card', home) : null,
        old(data.scenes.economy?.household_title ?? '우리 집', householdLines(game)),
      ], !!home),
      section(app, 'health', T.health ?? '건강', [
        card({ title: '상태' }, statusRow(app, 'me')),
        hv ? healthCard(C.health ?? {}, hv) : null,
      ]),
    ].filter(Boolean);
    const jump = h('nav', { class: 'me-jump', 'aria-label': data.scenes.work?.sections_label ?? '섹션 바로가기' },
      ...sections.map((sec) => {
        const id = sec.dataset.meSec;
        return h('button', { type: 'button', 'data-me-jump': id, onclick: () => {
          const el = document.getElementById(`me-sec-${id}`);
          if (!el) return;
          el.open = true;
          el.scrollIntoView({ block: 'start' });
          el.querySelector('summary')?.focus({ preventScroll: true });
        } }, T[id] ?? id);
      }));
    return h('div', { style: { display: 'grid', gap: 'var(--s-3)' } }, jump, ...sections);
  },
};

/** 군 복무 카드: 복무 중·입대 예정이면 '지금', 마친 뒤엔 지난 기록 */
function militaryCard(C, lines) {
  if (!lines.length) return null;
  const now = lines.filter((l) => l.now);
  const past = lines.filter((l) => !l.now);
  return card({ title: C.military?.title ?? '군 복무', cls: 'family-card mil-card' },
    now.length ? sub(C.now ?? '지금') : null, now.length ? kv(now) : null,
    past.length ? sub(now.length ? (C.past ?? '지난 기록') : (C.military?.grade ?? '병역 판정')) : null, past.length ? kv(past) : null);
}

/** 청약 통장 만들기(S7-15): 아직 없고 나이가 되면 버튼(money.openSubscription) */
function subBlock(app) {
  const o = subscriptionOffer(app.game);
  if (!o) return null;
  return h('div', { class: 'sub-open', 'data-sub-open': '' },
    h('div', { class: 'sub-title' }, h('span', { class: 'section-title' }, o.title)),
    o.help ? h('p', { class: 'hint' }, o.help) : null,
    h('button', { type: 'button', class: 'btn sm ghost', 'data-sub-open-btn': '', onclick: () => {
      const r = app.game.dispatch('money.openSubscription', {});
      if (r?.ok) toast(o.done);
      app.render();
      app.saveNow?.();
      requestAnimationFrame(() => document.querySelector('#me-sec-money summary')?.focus({ preventScroll: true }));
    } }, o.label));
}

/** 투자 비율: 지금 비율 + 프리셋 버튼(money.setRatio) */
function ratioBlock(app, mv) {
  const M = app.data.scenes.life_cards?.money ?? {};
  const presets = app.data.balance.money?.invest?.presets ?? {};
  const names = M.ratio_names ?? {};
  const pct = (v) => `${Math.round(v * 100)}%`;
  const same = (p) => ['cash', 'savings', 'stock'].every((k) => Math.abs((p[k] ?? 0) - (mv.ratio[k] ?? 0)) < 0.005);
  return h('div', { class: 'ratio-block', 'data-ratio': '' },
    h('div', { class: 'sub-title' }, h('span', { class: 'section-title' }, M.ratio_title ?? '투자 비율', info({ label: `${M.ratio_title ?? '투자 비율'} 설명` }, h('p', {}, M.ratio_help ?? '')))),
    h('div', { class: 'ratio-now' }, ['cash', 'savings', 'stock'].map((k) => `${names[k] ?? k} ${pct(mv.ratio[k] ?? 0)}`).join(' · ')),
    h('div', { class: 'ratio-presets', role: 'group', 'aria-label': M.ratio_title ?? '투자 비율' },
      ...Object.entries(presets).map(([id, p]) => {
        const on = mv.ratioSet && same(p);
        return h('button', { type: 'button', class: `btn sm ${on ? 'primary' : 'ghost'}`, 'data-ratio-preset': id, 'aria-pressed': String(on), onclick: () => {
          const r = app.game.dispatch('money.setRatio', p);
          if (r?.ok) toast((M.ratio_done ?? '').replace('{name}', (M.presets ?? {})[id] ?? id));
          app.render();
        } }, (M.presets ?? {})[id] ?? id);
      })));
}

/** 건강 카드: 지금(번아웃·마음) → 앓는 병 → 건강이 향하는 값(구성) */
function healthCard(L, v) {
  return card({ title: h('span', { class: 'section-title' }, L.title ?? '건강', info({ label: `${L.title ?? '건강'} 설명` }, h('p', {}, L.help ?? ''))), cls: 'family-card health-card' },
    v.now.length ? kv(v.now) : null,
    sub(L.conditions ?? '앓는 병'),
    v.conds.length ? kv(v.conds) : h('p', { class: 'muted' }, L.none ?? '특별히 아픈 곳 없음'),
    sub(L.target ?? '건강이 향하는 값'),
    kv([{ k: String(v.target), v: v.parts }]));
}

/** 학업 카드: 지금(현재 소속·진행 중)과 지난 기록(시점을 밝힌 지표)을 나눈다(P2-01) */
function eduCard(app, edu) {
  const now = edu.filter((l) => l.now);
  const past = edu.filter((l) => !l.now);
  return card(
    { title: '학업', cls: 'family-card edu-card' },
    h('div', { class: 'sub-title' }, '지금'),
    kv([{ k: '소속', v: affiliationLabel(app.game, undefined, { classroom: true }) }, ...now]),
    past.length ? h('div', { class: 'sub-title' }, '지난 기록') : null,
    past.length ? kv(past) : null,
  );
}
