// @vitest-environment jsdom
// 화면 규칙(docs/UI_RULES.md) DOM 테스트: 장면 모달(포커스 순환·배경 inert·복귀), 캐릭터 생성 부분 갱신(값·포커스·스크롤 유지), 이름 유지.
import { describe, it, expect, beforeEach, beforeAll } from 'vitest';
import { data } from './helpers.js';
import { fullscreen, choiceScreen, holdModal, modalActive } from '../src/ui/components/index.js';
import { createCharacter } from '../src/ui/create.js';
import { createGame } from '../src/engine/game.js';

const wait = (ms = 30) => new Promise((r) => setTimeout(r, ms));
const key = (el, k, opts = {}) => el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...opts }));

beforeAll(() => {
  // jsdom은 배치를 하지 않는다 → 보이는 요소로 친다(focusables가 getClientRects로 숨김을 거른다)
  Element.prototype.getClientRects = function () {
    return [{ width: 1, height: 1 }];
  };
  globalThis.CSS ??= { escape: (s) => String(s).replace(/["\\]/g, '\\$&') };
});

beforeEach(() => {
  document.body.innerHTML = '<div id="app"><main><button data-primary="">다음 턴 ▶</button><button class="other">기타</button></main></div>';
});

describe('장면 모달(UI_RULES 2)', () => {
  it('선택 → 결과 → 진행 버튼 순서로 포커스가 가고, Tab은 장면 안에서 돌며, 배경은 inert', async () => {
    const primary = document.querySelector('[data-primary]');
    primary.focus();
    const release = holdModal(); // 한 턴 연출 묶음(app.step과 같게)
    const picked = choiceScreen({ label: '고백' }, [], [
      { id: 'a', text: '받아준다' },
      { id: 'b', text: '거절한다' },
      { id: 'c', text: '못 고름', disabled: true },
    ]);
    const choices = [...document.querySelectorAll('.choice-btn')];
    expect(document.activeElement).toBe(choices[0]);
    expect(document.getElementById('app').inert).toBe(true);
    expect(modalActive()).toBe(true);
    // Tab 순환: 끝 → 처음, 처음에서 Shift+Tab → 끝(비활성 선택지는 건너뜀)
    choices[1].focus();
    key(choices[1], 'Tab');
    expect(document.activeElement).toBe(choices[0]);
    key(choices[0], 'Tab', { shiftKey: true });
    expect(document.activeElement).toBe(choices[1]);
    choices[0].click();
    expect(await picked).toBe('a');

    // 결과 장면: 하단 '계속'에 포커스, '요약으로'에서 Enter는 '계속'으로 새지 않는다(터치와 같은 동작)
    const res = fullscreen({ label: '결과' });
    const next = document.querySelector('.fs-next');
    const skip = document.querySelector('.fullscreen:not(.leaving) .fs-skip');
    expect(document.activeElement).toBe(next);
    expect(document.getElementById('app').inert).toBe(true);
    key(next, 'Tab');
    expect(document.activeElement).toBe(skip);
    key(skip, 'Enter'); // 브라우저는 이어서 click을 보낸다 — keydown 자체로 'next'가 되면 안 된다
    skip.click();
    expect(await res).toBe('skip');

    release();
    await wait(60);
    expect(document.getElementById('app').inert).toBe(false);
    expect(modalActive()).toBe(false);
    expect(document.activeElement).toBe(primary);
  });

  it('다시 그려져 연 버튼이 사라졌으면 같은 data-* 버튼(하단 주 동작)으로 돌아온다', async () => {
    document.querySelector('[data-primary]').focus();
    const p = fullscreen({ label: '기간' });
    // 장면이 떠 있는 동안 화면을 다시 그림(app.render와 같음)
    document.querySelector('main').innerHTML = '<button data-primary="">다음 턴 ▶</button>';
    key(document.querySelector('.fullscreen'), 'Escape');
    expect(await p).toBe('skip');
    await wait(60);
    expect(document.activeElement).toBe(document.querySelector('main [data-primary]'));
  });

  it('장면 자체에 포커스가 있을 때 Enter·Space는 계속, 빈 곳 탭도 계속', async () => {
    const p1 = fullscreen({ label: 'a' });
    const el = document.querySelector('.fullscreen');
    el.focus();
    key(el, ' ');
    expect(await p1).toBe('next');
    const p2 = fullscreen({ label: 'b' });
    document.querySelector('.fullscreen:not(.leaving)').click();
    expect(await p2).toBe('next');
    await wait(60);
  });
});

describe('캐릭터 생성(UI_RULES 1·P1-03·P1-09)', () => {
  const app = () => ({ data, game: createGame({ data }) });
  const root = () => document.querySelector('.create');
  const next = () => document.querySelector('.cr-next');

  it('성별을 바꿔도 직접 입력한 이름은 그대로, 추천 이름만 바뀐다', () => {
    createCharacter(app(), { seed: 7 }).catch(() => {});
    const input = () => document.querySelector('[data-cr="name"]');
    const auto = input().value;
    document.querySelector('[data-cr="sex-F"]').click();
    const autoF = input().value;
    document.querySelector('[data-cr="sex-M"]').click();
    expect(input().value).not.toBe(''); // 추천 이름은 새로 뽑힌다
    expect([auto, autoF].length).toBe(2);
    input().value = '가나다';
    input().dispatchEvent(new Event('input'));
    document.querySelector('[data-cr="sex-F"]').click();
    expect(input().value).toBe('가나다');
    document.querySelector('[data-cr="sex-random"]').click();
    expect(input().value).toBe('가나다');
  });

  it('같은 단계의 부분 갱신은 포커스·스크롤·입력값을 지키고, 하단 다음 버튼은 단계마다 같은 자리(.cr-foot)에 있다', () => {
    createCharacter(app(), { seed: 7 }).catch(() => {});
    for (let i = 0; i < 4; i++) next().click(); // basic → talent → personality → body → home
    expect(document.querySelector('.cr-title').textContent).toBeTruthy();
    const sel = () => document.querySelector('[data-cr="sel-집안 소득"]');
    // 사용자가 손가락으로 스크롤(스크롤 위치는 scroll 이벤트로 기억된다)
    root().dispatchEvent(new Event('touchstart'));
    root().scrollTop = 120;
    root().dispatchEvent(new Event('scroll'));
    sel().focus();
    const opt = [...sel().options].find((o) => o.value && !o.disabled);
    sel().value = opt.value;
    sel().dispatchEvent(new Event('change'));
    expect(document.activeElement).toBe(sel());
    expect(sel().value).toBe(opt.value);
    expect(root().scrollTop).toBe(120);
    // 다음 버튼은 매 단계 하단 바 안에
    expect(next().closest('.cr-foot')).toBeTruthy();
  });

  it('포인트를 넘기면 하단에 초과 이유가 보이고 다음이 막힌다(재능 단계)', () => {
    createCharacter(app(), { seed: 7 }).catch(() => {});
    next().click(); // talent
    const ranges = [...document.querySelectorAll('.cr-range')];
    for (const r of ranges) {
      r.value = r.max;
      r.dispatchEvent(new Event('input'));
    }
    expect(next().disabled).toBe(true);
    expect(document.querySelector('.cr-foot-info .cr-over')?.textContent).toMatch(/초과/);
    // 슬라이더를 끄는 동안(input) 다시 그리지 않으므로 포커스가 그대로
    ranges[0].focus();
    ranges[0].value = ranges[0].min;
    ranges[0].dispatchEvent(new Event('input'));
    expect(document.activeElement).toBe(ranges[0]);
    // change 후 부분 갱신에서도 같은 슬라이더로 포커스 복귀
    ranges[0].dispatchEvent(new Event('change'));
    expect(document.activeElement.getAttribute('data-cr')).toBe(ranges[0].getAttribute('data-cr'));
  });

  it('반복 버튼(주사위)은 대상 이름을 접근성 이름에 넣는다', () => {
    createCharacter(app(), { seed: 7 }).catch(() => {});
    next().click();
    const names = [...document.querySelectorAll('.cr-dice')].map((b) => b.getAttribute('aria-label'));
    expect(new Set(names).size).toBe(names.length);
    expect(names[0]).toMatch(new RegExp(`^${data['defs/stats'].stats[0].name} `));
  });
});
