// 캐릭터 생성(DESIGN 11.5): 기본 정보 → 재능 → 성격 → 신체 → 가정환경 → 확인.
// 규칙(비용·예산·자유 모드 전용)은 엔진 gen/custom.js의 순수 함수, 문구는 data/scenes.json creation.
// 확인 단계에서 같은 시드·선택으로 미리 생성해 보여 주고, "이 인생 시작하기"면 { seed, preset }을 돌려준다.
import { h, card } from './components/index.js';
import { createGame } from '../engine/game.js';
import { randomSeed } from '../engine/core/rng.js';
import { checkSetup, creationIdentity, customOptions, heightRange, decileLabel, roughWon, isFreeOnly } from '../engine/gen/custom.js';
import { personalityLine, familyLines } from '../narration/present.js';

const STEPS = ['basic', 'talent', 'personality', 'body', 'home', 'confirm'];

export class CreationCancelled extends Error {}

export function createCharacter(app, { seed } = {}) {
  const { data } = app;
  const T = data.scenes.creation;
  const opts = customOptions(data);
  const stats = data['defs/stats'].stats;
  const big5Defs = data['defs/personality'].big5;
  const st = { step: 0, mode: 'points', name: null, sex: null, talents: {}, big5: {}, height: null, env: {}, seed: seed ?? randomSeed(), nameSalt: 0 };

  const canCancel = !!app.game.state;
  return new Promise((resolve, reject) => {
    const root = h('div', { class: 'create', role: 'dialog', 'aria-label': T.title });
    document.body.append(root);
    // 스크롤 위치는 스크롤할 때마다 기억한다. 같은 단계를 다시 그린 직후 잠깐(hold)은 그 위치를 지킨다 —
    // iOS는 선택 상자(피커)를 닫거나 포커스를 돌려줄 때 한 박자 늦게 스크롤을 옮기므로 몇 번 더 되돌린다. 손가락·휠로 스크롤하면 바로 놓는다.
    let lastScroll = 0;
    let hold = null;
    root.addEventListener('scroll', () => { lastScroll = root.scrollTop; }, { passive: true });
    const release = () => { hold = null; };
    root.addEventListener('touchstart', release, { passive: true });
    root.addEventListener('wheel', release, { passive: true });
    const coarse = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;

    function close() {
      window.removeEventListener('keydown', onKey);
      root.remove();
    }
    function cancel() {
      close();
      reject(new CreationCancelled());
    }
    function onKey(event) {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        cancel();
      }
    }
    if (canCancel) window.addEventListener('keydown', onKey);

    const identity = () => creationIdentity(data, { seed: st.seed, sex: st.sex, salt: st.nameSalt });
    /** 이름을 직접 입력했나(비었거나 추천 이름 그대로면 아니다) */
    const typed = () => !!st.name?.trim() && st.name.trim() !== identity().name;
    const setup = () => ({
      mode: st.mode,
      sex: identity().sex,
      talents: { ...st.talents },
      personality: { big5: { ...st.big5 } },
      adult_height: st.height ?? undefined,
      env: { ...st.env },
    });
    const check = () => checkSetup(data, setup());
    const preset = () => {
      const { sex, ...s } = setup();
      const clean = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined));
      return { profile: clean({ sex, name: st.name?.trim() || identity().name }), family: { setup: clean({ ...s, talents: s.talents, personality: s.personality, env: clean(s.env) }) } };
    };

    // ── 공통 조각 ──
    const costText = (c) => (c > 0 ? ` (+${c})` : c < 0 ? ` (${c})` : '');
    const meter = (label, used, budget) =>
      st.mode === 'free'
        ? h('div', { class: 'cr-meter free' }, T.free_toggle)
        : h('div', { class: `cr-meter ${used > budget ? 'over' : ''}` }, `${label} `, h('b', {}, `${budget - used}`), ` / ${budget} 남음`);
    // 반복 버튼은 대상을 이름에 넣는다(UI_RULES 9: '이해력 랜덤'). data-cr = 부분 갱신 때 포커스를 되찾는 열쇠
    const dice = (on, onclick, target) => h('button', { class: `cr-dice ${on ? 'on' : ''}`, 'aria-label': `${target} ${T.random}`, 'aria-pressed': String(on), title: `${target} ${T.random}`, onclick, 'data-cr': `dice-${target}` }, '🎲');
    function selectRow(label, value, options, onchange, { disabled = false, hint } = {}) {
      const sel = h('select', { class: 'cr-select', 'aria-label': label, disabled, 'data-cr': `sel-${label}` });
      sel.append(h('option', { value: '' }, `🎲 ${T.random}`));
      for (const o of options) {
        const locked = st.mode !== 'free' && o.free_only;
        const opt = h('option', { value: String(o.value), disabled: locked }, `${o.label}${locked ? ` · ${T.free_only}` : costText(o.cost ?? 0)}`);
        if (String(o.value) === String(value ?? '')) opt.selected = true;
        sel.append(opt);
      }
      sel.addEventListener('change', () => {
        const o = options.find((x) => String(x.value) === sel.value);
        onchange(o ? o.value : undefined);
        render();
      });
      return h('label', { class: 'cr-row' }, h('span', { class: 'cr-label' }, label, hint ? h('small', {}, hint) : null), sel);
    }
    function slider(label, value, { min, max, step = 1, def, onset, fmt = (v) => String(v), sub }) {
      const input = h('input', { type: 'range', class: 'cr-range', min, max, step, 'aria-label': label, 'data-cr': `sl-${label}` });
      input.value = String(value ?? def);
      const out = h('b', { class: 'cr-val' }, value == null ? '–' : fmt(value));
      input.addEventListener('input', () => {
        onset(Number(input.value));
        out.textContent = fmt(Number(input.value));
        refreshHead();
      });
      input.addEventListener('change', render);
      return h(
        'div',
        { class: `cr-slider ${value == null ? 'unset' : ''}` },
        h('span', { class: 'cr-label' }, label, sub ? h('small', {}, sub) : null),
        input,
        out,
        dice(value == null, () => { onset(undefined); render(); }, label),
      );
    }

    // ── 단계별 본문 ──
    const steps = {
      basic() {
        const input = h('input', { class: 'name-input', type: 'text', maxlength: '12', placeholder: '이름(비우면 추천)', autocomplete: 'off', 'aria-label': '이름', 'data-cr': 'name' });
        input.value = st.name ?? identity().name;
        input.addEventListener('input', () => (st.name = input.value));
        const sexBtn = (v, label) => h('button', {
          class: `btn ${st.sex === v ? 'primary' : ''}`,
          'aria-pressed': String(st.sex === v),
          'data-cr': `sex-${v ?? 'random'}`,
          onclick: () => {
            if (st.sex !== v) {
              st.height = null;
              // 성별을 바꾸면 추천 이름만 새로(P1-09). 직접 입력한 이름은 그대로 둔다
              if (!typed()) {
                st.name = null;
                st.nameSalt++;
              }
            }
            st.sex = v;
            render();
          },
        }, label);
        const free = h('input', { type: 'checkbox', 'aria-label': T.free_toggle, 'data-cr': 'free' });
        free.checked = st.mode === 'free';
        free.addEventListener('change', () => { setMode(free.checked ? 'free' : 'points'); render(); });
        return [
          h('div', { class: 'row' }, input, h('button', { class: 'btn', 'aria-label': '이름 추천', 'data-cr': 'name-dice', onclick: () => { const oldName = input.value;
            st.name = null;
            do st.nameSalt++; while (identity().name === oldName);
            render(); } }, '🎲')),
          h('div', { class: 'btn-row cr-sex' }, sexBtn('M', '남자'), sexBtn('F', '여자'), sexBtn(null, `🎲 ${T.random} (${data['defs/body'].sex[identity().sex]})`)),
          h('label', { class: 'toggle' }, h('span', {}, T.free_toggle, h('div', { class: 'hint' }, T.free_hint)), free),
        ];
      },
      talent() {
        const C = st.mode === 'free' ? { ...data.balance.custom.talent, ...data.balance.custom.free_talent } : data.balance.custom.talent;
        return [
          h('p', { class: 'hint' }, T.talent_random),
          ...stats.map((s) => slider(s.name, st.talents[s.id], { min: C.min, max: C.max, def: data.balance.custom.talent.base, onset: (v) => (st.talents[s.id] = v), sub: s.desc })),
        ];
      },
      personality() {
        return [
          ...big5Defs.map((d) => slider(d.name, st.big5[d.id], { min: 0, max: 100, def: 50, onset: (v) => (st.big5[d.id] = v), sub: `${d.low} ↔ ${d.high}` })),
          card({ title: '성향 미리보기' }, h('div', { class: 'cr-preview' }, personalityLine(data, st.big5))),
        ];
      },
      body() {
        const sex = identity().sex;
        const [lo, hi] = heightRange(data, sex, st.mode);
        const mean = data.balance.gen.adult_height[sex].mean;
        return [slider('최종 키', st.height, { min: lo, max: hi, step: 0.5, def: mean, onset: (v) => (st.height = v), fmt: (v) => `${v}cm` })];
      },
      home() {
        const E = st.env;
        const set = (k) => (v) => {
          if (v === undefined) delete E[k];
          else E[k] = v;
          if (k === 'income_decile' && v !== 10) delete E.income_tier;
          if (k === 'type' && v && v !== '양부모') delete E.dual_income;
        };
        const prov = opts.provinces.find((p) => p.cities.some((c) => c.id === E.city))?.id ?? E.province;
        const cities = opts.provinces.find((p) => p.id === prov)?.cities ?? [];
        const named = (list) => list.map((o) => ({ value: o.id, label: o.name, cost: o.cost, free_only: o.free_only }));
        const sibs = [];
        for (let o = 0; o <= opts.siblingsMax; o++) for (let y = 0; o + y <= opts.siblingsMax; y++) sibs.push({ value: `${o}-${y}`, label: o + y === 0 ? '외동' : [o ? `손위 ${o}명` : null, y ? `손아래 ${y}명` : null].filter(Boolean).join(' + ') });
        const yesNo = [{ value: true, label: '예' }, { value: false, label: '아니오' }];
        const rows = [
          h('p', { class: 'hint' }, T.home_random),
          selectRow('지역(시·도)', prov, opts.provinces.map((p) => ({ value: p.id, label: p.name })), (v) => { set('province')(v); delete E.city; }),
          selectRow('지역(시·군·구)', E.city, cities.map((c) => ({ value: c.id, label: `${c.name} · 학군 ${'★'.repeat(c.school)}`, cost: c.cost })), set('city'), { disabled: !prov }),
          selectRow('집안 소득', E.income_decile, opts.deciles.map((d) => ({ value: d.decile, label: `${d.label} · 월 ${roughWon(d.monthly[0]).replace(' 원', '')}${d.monthly[1] ? `~${roughWon(d.monthly[1]).replace(' 원', '')}` : ' 이상'}`, cost: d.cost })), set('income_decile'), { hint: '가구 월 소득(대략)' }),
        ];
        if (E.income_decile === 10) rows.push(selectRow('상위 구간', E.income_tier, opts.tiers.map((t) => ({ value: t.id, label: `${t.name} · 월 ${roughWon(t.monthly[0]).replace(' 원', '')} 이상`, cost: t.cost, free_only: t.free_only })), set('income_tier')));
        rows.push(
          selectRow('자산', E.assets, named(opts.assets), set('assets')),
          selectRow('집', E.housing, named(opts.housing), set('housing')),
          selectRow('가족 형태', E.type, named(opts.types), set('type')),
          selectRow('형제', E.siblings ? `${E.siblings.older}-${E.siblings.younger}` : undefined, sibs, (v) => {
            if (v === undefined) delete E.siblings;
            else {
              const [older, younger] = v.split('-').map(Number);
              E.siblings = { older, younger };
            }
          }),
          selectRow('맞벌이', E.dual_income, yesNo, set('dual_income'), { disabled: E.type != null && E.type !== '양부모' }),
          selectRow('양육 방식', E.parenting, named(opts.parenting), set('parenting')),
          selectRow('집 분위기', E.mood, named(opts.mood), set('mood')),
          selectRow('어릴 때 돌봄', E.care, named(opts.care), set('care')),
          selectRow('조부모와 함께 살기', E.grandparents_live_with, yesNo, set('grandparents_live_with')),
          selectRow('체질', E.constitution, named(opts.constitution), set('constitution')),
          selectRow('반려동물', E.pet === undefined ? undefined : E.pet ?? 'none', opts.pets.map((p) => ({ value: p.id ?? 'none', label: p.name })), (v) => (v === undefined ? delete E.pet : (E.pet = v === 'none' ? null : v))),
        );
        if (st.mode === 'free') {
          rows.push(selectRow('계층', E.family_class, named(opts.classes), set('family_class')));
          // 자유 모드: 순자산 직접 지정 → 구성요소(집·부동산·금융자산·대출)로 나눠 만든다
          rows.push(selectRow('순자산 직접 지정', E.net_assets, opts.netAssets.map((v) => ({ value: v, label: roughWon(v) })), set('net_assets'), { hint: '자산 수준 대신 이 금액에 맞춰 구성요소를 만든다' }));
        }
        return rows;
      },
      confirm() {
        const r = check();
        if (!r.ok) return [h('div', { class: 'cr-errors' }, ...r.errors.map((e) => h('div', {}, e)))];
        const g = createGame({ data });
        g.newGame({ seed: st.seed, preset: preset() });
        const name = g.select('profile.name');
        const top = g.select('stats.summary').flatMap((x) => x.stats).sort((a, b) => b.talent - a.talent).slice(0, 3);
        const kv = (k, v) => [h('span', {}, k), h('b', {}, v)];
        return [
          card(
            { title: `${name} · ${data['defs/body'].sex[g.select('profile.sex')]}`, cls: 'cr-summary' },
            h(
              'div',
              { class: 'kv' },
              ...kv('재능', top.map((s) => `${s.name} ${Math.round(s.talent)}`).join(' · ')),
              ...kv('성격', personalityLine(data, g.select('personality.big5'))),
              ...kv('최종 키', `${g.select('body.adultHeight')}cm`),
              ...familyLines(g).flatMap((l) => kv(l.k, l.v)),
            ),
          ),
          h('button', { class: 'btn', 'data-cr': 'reroll', onclick: () => { st.seed = randomSeed(); if (!st.sex) st.height = null; render(); } }, `🎲 ${T.reroll}`),
        ];
      },
    };

    function setMode(mode) {
      st.mode = mode;
      if (mode === 'points') {
        // 자유 모드 전용 값·범위 밖 값은 지운다
        for (const [k, v] of Object.entries(st.env)) if (isFreeOnly(data, k, v)) delete st.env[k];
        delete st.env.family_class;
        const C = data.balance.custom.talent;
        for (const [k, v] of Object.entries(st.talents)) if (v != null && (v < C.min || v > C.max)) delete st.talents[k];
        st.height = null;
      }
    }

    // 남은 포인트·초과 이유는 위(제목 아래)와 아래('다음' 바로 위) 두 곳에(P1-03). 슬라이더를 끄는 동안에도 실시간
    let headEl;
    let footInfo;
    let nextBtn;
    function status() {
      const id = STEPS[st.step];
      const r = check();
      const pool = id === 'talent' ? ['재능 포인트', r.talent] : id === 'home' ? ['환경 포인트', r.env] : null;
      const over = st.mode !== 'free' && !!pool && pool[1].used > pool[1].budget;
      return { id, r, pool, over };
    }
    function refreshHead() {
      const { id, r, pool, over } = status();
      headEl.replaceChildren(...(pool ? [meter(pool[0], pool[1].used, pool[1].budget)] : []));
      const last = id === 'confirm';
      // 아래 줄: 남은 포인트 / 초과면 이유
      const lines = [];
      if (pool && st.mode !== 'free') {
        lines.push(
          over
            ? h('span', { class: 'cr-over' }, fillT(T.over ?? '{label} {n} 초과 — 줄여야 다음으로 갈 수 있어요', { label: pool[0], n: pool[1].used - pool[1].budget }))
            : h('span', {}, `${pool[0]} `, h('b', {}, `${pool[1].budget - pool[1].used}`), ` / ${pool[1].budget} 남음`),
        );
      } else if (last && !r.ok) lines.push(h('span', { class: 'cr-over' }, r.errors[0]));
      footInfo.replaceChildren(...lines);
      nextBtn.disabled = over || (last && !r.ok);
    }
    const fillT = (t, v) => t.replace(/\{(\w+)\}/g, (_, k) => v[k] ?? '');

    let shownStep = -1;
    /**
     * 다시 그리기. 같은 단계 안의 갱신(값 바꿈·주사위·모드)이면 스크롤·포커스(data-cr)·입력값을 지킨다(P1-03).
     * 단계가 바뀌면 맨 위에서, 본문 첫 칸에 포커스는 주지 않는다(화면 읽기는 제목부터).
     */
    function render() {
      const id = STEPS[st.step];
      const info = T.steps.find((s) => s.id === id);
      const same = shownStep === st.step;
      const scroll = hold ?? lastScroll;
      const active = document.activeElement;
      const key = same && root.contains(active) ? active.getAttribute('data-cr') : null;
      const caret = key && active.selectionStart != null && active.type === 'text' ? [active.selectionStart, active.selectionEnd] : null;
      headEl = h('div', { class: 'cr-head' });
      footInfo = h('div', { class: 'cr-foot-info', 'aria-live': 'polite' });
      const last = id === 'confirm';
      nextBtn = h('button', {
        class: 'btn primary cr-next',
        'data-cr': 'next',
        onclick: () => {
          if (!last) {
            st.step++;
            render();
            return;
          }
          close();
          resolve({ seed: st.seed, preset: preset() });
        },
      }, last ? T.start : '다음');
      root.replaceChildren(
        h(
          'div',
          { class: 'cr-inner' },
          h(
            'div',
            { class: 'cr-top' },
            h('div', { class: 'cr-kick' },
              h('div', { class: 'fs-kicker' }, `${st.step + 1} / ${STEPS.length}${st.mode === 'free' ? ` · ${T.free_toggle}` : ''}`),
              last ? null : h('button', { class: 'btn sm cr-all-random', 'data-cr': 'all-random', onclick: () => { st.name = null; st.sex = null; st.talents = {}; st.big5 = {}; st.height = null; st.env = {}; st.step = STEPS.length - 1; render(); } }, `🎲 ${T.all_random}`)),
            h('div', { class: 'cr-title' }, info.title),
            h('div', { class: 'hint' }, info.text),
            headEl,
          ),
          h('div', { class: 'cr-body' }, ...steps[id]()),
        ),
        // 하단 고정 바: 모든 단계에서 같은 자리(이전·다음) + 그 위 한 줄(남은 포인트·초과 이유)
        h(
          'div',
          { class: 'cr-foot' },
          footInfo,
          h('div', { class: 'btn-row' },
            st.step > 0 ? h('button', { class: 'btn', 'data-cr': 'prev', onclick: () => { st.step--; render(); } }, '이전')
              : canCancel ? h('button', { class: 'btn', 'data-cr': 'cancel', onclick: cancel }, '취소') : h('span', { class: 'cr-foot-gap' }),
            nextBtn,
          ),
        ),
      );
      refreshHead();
      shownStep = st.step;
      if (same) {
        root.scrollTop = scroll;
        const back = key && root.querySelector(`[data-cr="${CSS.escape(key)}"]`);
        // 터치 화면의 선택 상자는 포커스를 돌려주지 않는다(iOS가 preventScroll을 무시하고 그 칸으로 스크롤한다)
        if (back && !back.disabled && !(coarse && back.tagName === 'SELECT')) {
          back.focus({ preventScroll: true });
          if (caret) back.setSelectionRange(...caret);
        }
        root.scrollTop = scroll;
      } else root.scrollTop = 0;
      lastScroll = root.scrollTop;
      if (!same) return void (hold = null);
      const token = (hold = scroll);
      const settle = () => { if (hold === token && root.isConnected && Math.abs(root.scrollTop - token) > 1) root.scrollTop = token; };
      (typeof requestAnimationFrame === 'function' ? requestAnimationFrame : (f) => setTimeout(f, 16))(settle);
      setTimeout(settle, 120);
      setTimeout(() => { settle(); if (hold === token) hold = null; }, 400);
    }
    render();
  });
}
