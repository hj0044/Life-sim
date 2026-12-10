// 가계(세션 6.1, DESIGN 15): 대차대조표 정합성, 연간 결산 결정성, 가구·개인 분리·이전, 조건식·효과식, NPC 같은 규칙
import { describe, it, expect } from 'vitest';
import { createGame } from '../src/engine/game.js';
import { makeGame, data } from './helpers.js';
import { createRng, initRngState } from '../src/engine/core/rng.js';
import {
  generateSheet, sheetErrors, sheetTotals, assetPctFor, netForPct, rollFinances, householdInput,
} from '../src/engine/gen/balance-sheet.js';
import { settleHousehold, stepMarket } from '../src/engine/systems/economy.js';
import { generateFamily } from '../src/engine/gen/family.js';

const B = data['defs/family'].household.balance_sheet;
const MANWON = 10000;

/** 가구 바탕(만 원 → 원 변환은 monthly_income만) */
function hhOf({ monthly = 900, income_pct = 0.85, income_decile = 9, asset_pct = 0.5, tenure = 'own', housing = 'own_apt', city = 'seoul_nowon', head_age = 45, earners = [{ role: 'father', primary: true, employment: 'regular' }], cls = 'normal' } = {}) {
  return { city, housing, tenure, monthly_income: monthly * MANWON, income_pct, income_decile, asset_pct, class: cls, type: '양부모', dual_income: false, earners, head_age };
}

describe('대차대조표: 구성요소를 먼저 만들고 합산', () => {
  it('합계 = 자산 구성요소 − 부채 구성요소', () => {
    const s = generateSheet(data, createRng(initRngState(1)), hhOf(), {});
    const assets = B.components.filter((c) => c.side === 'asset').reduce((a, c) => a + s.comp[c.id], 0);
    const debts = B.components.filter((c) => c.side === 'debt').reduce((a, c) => a + s.comp[c.id], 0);
    const t = sheetTotals(data, s.comp);
    expect(t.assets).toBe(assets);
    expect(t.debts).toBe(debts);
    expect(t.net).toBe(assets - debts);
  });

  it('건물주(asset_type realty): 투자 부동산·임대소득 필수, 연령 보정 자산 백분위 ≥ 0.8 (자산 성향이 낮게 뽑혀도)', () => {
    const rule = B.rules.find((r) => r.id === 'landlord');
    for (let i = 0; i < 200; i++) {
      const rng = createRng(initRngState(1000 + i));
      const hh = hhOf({ asset_pct: rng.float(0.01, 0.99), tenure: i % 3 ? 'own' : 'jeonse', housing: i % 3 ? 'own_apt' : 'jeonse_apt', head_age: rng.float(35, 65), earners: [{ role: 'father', primary: true, employment: 'self', job_asset_type: 'realty' }] });
      const s = generateSheet(data, rng, hh, {});
      expect(s.required).toEqual(['landlord']);
      expect(s.comp.realty).toBeGreaterThan(0);
      expect(s.rent).toBeGreaterThan(0);
      expect(assetPctFor(data, sheetTotals(data, s.comp).net, hh.head_age)).toBeGreaterThanOrEqual(rule.min_asset_pct);
      expect(sheetErrors(data, hh, { ...s, head_age: hh.head_age })).toEqual([]);
    }
  });

  it('지역 유지(class realty)도 같은 규칙, 재벌급은 사업체 지분', () => {
    const rng = createRng(initRngState(5));
    const elite = generateSheet(data, rng, hhOf({ cls: 'local_elite', asset_pct: 0.97 }), {});
    expect(elite.required).toContain('landlord');
    expect(elite.comp.realty).toBeGreaterThan(0);
    const chaebol = generateSheet(data, rng, hhOf({ cls: 'chaebol', asset_pct: 0.999, monthly: 30000 }), {});
    expect(chaebol.comp.business).toBeGreaterThan(sheetTotals(data, chaebol.comp).assets * 0.3);
  });

  it('자가 주택은 사는 도시 시세(주거 수준) 범위, 비싼 도시일수록 비싸다', () => {
    const avg = (city) => {
      let s = 0;
      for (let i = 0; i < 300; i++) s += generateSheet(data, createRng(initRngState(i)), hhOf({ city }), {}).comp.home;
      return s / 300;
    };
    const seocho = avg('seoul_seocho');
    const cheap = data['defs/regions'].cities?.find?.((c) => c.housing === 1)?.id;
    if (cheap) expect(seocho).toBeGreaterThan(avg(cheap) * 2);
    for (let i = 0; i < 300; i++) {
      const hh = hhOf({ city: 'seoul_seocho' });
      const s = generateSheet(data, createRng(initRngState(i)), hh, {});
      expect(sheetErrors(data, hh, { ...s, head_age: hh.head_age })).toEqual([]);
    }
  });

  it('부채 ≤ 상환 능력(연 소득 × debt_cap_years, 투자 부동산 대출 제외)', () => {
    for (let i = 0; i < 300; i++) {
      const rng = createRng(initRngState(7000 + i));
      const hh = hhOf({ monthly: rng.float(150, 600), income_pct: 0.2, income_decile: 2, asset_pct: rng.float(0.05, 0.6), tenure: 'jeonse', housing: 'jeonse_apt', head_age: 32 });
      const s = generateSheet(data, rng, hh, {});
      const c = s.comp;
      const interest = c.mortgage + c.jeonse_loan + c.business_loan + c.credit - c.realty_loan;
      expect(interest).toBeLessThanOrEqual((hh.monthly_income / MANWON) * 12 * B.debt_cap_years * 1.01 + 1);
    }
  });

  it('목표 순자산 역분배(자유 모드·자산 수준): 구성요소 합이 목표와 같다', () => {
    for (const target of [-10000, 0, 5000, 30000, 300000]) {
      const hh = hhOf();
      const s = generateSheet(data, createRng(initRngState(target + 77)), hh, { target_net: target });
      expect(Math.abs(sheetTotals(data, s.comp).net - target)).toBeLessThanOrEqual(Math.max(5, Math.abs(target) * 0.01));
    }
    // 백분위 ↔ 순자산은 서로 역함수(연령 보정)
    for (const age of [30, 45, 70]) for (const p of [0.2, 0.5, 0.9]) expect(assetPctFor(data, netForPct(data, p, age), age)).toBeCloseTo(p, 2);
  });

  it('재현: 소득 상위 20%·건물주 가구는 투자 부동산·임대소득이 있고 순자산이 연령 보정 상위 20% 이상', () => {
    // 가족 생성 → 대차대조표(게임과 같은 경로). 아버지·어머니 중 건물주가 나올 때까지 시드를 돈다
    let found = 0;
    for (let seed = 1; seed < 40000 && found < 5; seed++) {
      const rng = createRng(initRngState(seed));
      const ctx = { data, rng, has: (p) => p === 'profile.sex', select: () => 'M' };
      const fam = generateFamily(ctx, null);
      const landlord = Object.values(fam.members).some((m) => (m.role === 'father' || m.role === 'mother') && m.job === '건물주');
      if (!landlord) continue;
      found++;
      const r = rollFinances(data, rng, fam, { heroAge: 0 });
      expect(r.sheet.comp.realty, `시드 ${seed}`).toBeGreaterThan(0);
      expect(r.sheet.rent).toBeGreaterThan(0);
      expect(r.summary.asset_pct).toBeGreaterThanOrEqual(0.8);
      expect(r.summary.asset_type).toBe('realty');
      expect(sheetErrors(data, r.hh, { ...r.sheet, head_age: r.hh.head_age })).toEqual([]);
    }
    expect(found).toBe(5);
  });
});

describe('게임: 가구·개인 분리, 결산', () => {
  it('새 게임: 주인공은 부모 가구 소속, 개인 돈은 따로, family 요약 = 가구 대차대조표', () => {
    const g = makeGame(11);
    const p = g.select('economy.person');
    expect(p.household).toBe('hero');
    expect(p.cash).toBe(0);
    const h = g.select('economy.household');
    const f = g.select('family.info');
    expect(Math.round(h.totals.net) * MANWON).toBe(f.net_assets);
    expect(Math.round(h.totals.debts) * MANWON).toBe(f.debt);
    expect(g.check({ household_net_worth: `>=${Math.round(h.totals.net) - 1}` })).toBe(true);
    expect(g.check({ household_net_worth: `>${Math.round(h.totals.net) + 1}` })).toBe(false);
  });

  it('결산 결정성: 같은 시드 → 같은 가계 상태·결산 로그, 순수 결산 함수도 같은 입력이면 같은 결과', () => {
    const run = () => {
      const g = makeGame(2024);
      g.runUntil((s) => s.time.age >= 12, { maxTurns: 100000 });
      return { econ: g.state.economy, fam: g.select('family.info') };
    };
    expect(run()).toEqual(run());
    const g = makeGame(5);
    const h = structuredClone(g.state.economy.households.hero);
    const m = structuredClone(g.state.economy.market);
    const a = structuredClone(h);
    const b = structuredClone(h);
    const ra = settleHousehold(data, a, m, createRng(a.rng));
    const rb = settleHousehold(data, b, m, createRng(b.rng));
    expect(ra).toEqual(rb);
    expect(a).toEqual(b);
  });

  it('매년 1월 결산: 소득분위·wealth를 다시 계산하고 결산 로그를 남긴다', () => {
    const g = makeGame(31);
    const logs = [];
    g.on('log_added', (e) => e.type === 'economy_settlement' && logs.push(e));
    g.runUntil((s) => s.time.age >= 10, { maxTurns: 100000 });
    expect(logs.length).toBeGreaterThanOrEqual(9);
    const years = logs.map((e) => e.year);
    expect(new Set(years).size).toBe(years.length);
    const last = g.select('economy.last');
    expect(last.year).toBe(years.at(-1));
    expect(g.select('family.info').income_decile).toBe(last.decile_to);
    // 용돈·세뱃돈: 가구 → 개인 이전 기록, 개인 돈이 쌓인다
    expect(g.select('economy.transfers').some((t) => t.kind === 'new_year_money')).toBe(true);
    expect(g.select('economy.person').cash).toBeGreaterThan(0);
    expect(g.check({ personal_money: '>0' })).toBe(true);
  });

  it('시장: 경기 상태에 따라 집값·주가 지수가 움직인다(같은 rng면 같은 경로)', () => {
    const run = () => {
      let m = { year: 2027, cycle: 'normal', house: 1, stock: 1 };
      const rng = createRng({ a: 99 });
      const out = [];
      for (let i = 0; i < 30; i++) {
        m = stepMarket(data, m, rng);
        out.push([m.cycle, m.house, m.stock]);
      }
      return out;
    };
    const a = run();
    expect(a).toEqual(run());
    expect(new Set(a.map((x) => x[0])).size).toBeGreaterThan(1);
  });

  it('이전(transfer 효과): 가구 금융자산 → 개인 돈, 반대 방향, 기록', () => {
    const g = makeGame(8);
    const before = g.select('economy.household').comp.financial;
    g.ctx.applyEffect({ transfer: { kind: 'gift', amount: 50 } });
    expect(g.select('economy.person').cash).toBe(50);
    const after = g.select('economy.household').comp;
    expect(after.financial + after.credit).toBeGreaterThanOrEqual(before - 50 - 1);
    expect(g.select('economy.transfers').at(-1)).toMatchObject({ kind: 'gift', to: 'hero', amount: 50 });
    g.ctx.applyEffect({ transfer: { kind: 'other', amount: 20, to: 'household' } });
    expect(g.select('economy.person').cash).toBe(30);
    expect(g.check({ personal_money: 30 })).toBe(true);
  });

  it('조건식 asset_component · economy_cycle, 독립 훅(household_split)', () => {
    const g = makeGame(3);
    const comp = g.select('economy.household').comp;
    const has = Object.keys(comp).find((k) => k !== 'realty_loan' && comp[k] > 0);
    const none = B.components.map((c) => c.id).find((k) => !(comp[k] > 0));
    expect(g.check({ asset_component: has })).toBe(true);
    if (none) {
      expect(g.check({ asset_component: none })).toBe(false);
      expect(g.check({ asset_component: { [has]: true, [none]: false } })).toBe(true);
    }
    expect(g.check({ economy_cycle: g.select('economy.market').cycle })).toBe(true);
    const split = [];
    g.on('household_split', (e) => split.push(e));
    g.ctx.applyEffect({ transfer: { kind: 'gift', amount: 100 } });
    g.dispatch('economy.independence', { kind: 'move_out' });
    expect(split).toEqual([{ kind: 'move_out', household: 'hero_own' }]);
    expect(g.select('economy.person').household).toBe('hero_own');
    expect(g.select('economy.household', 'hero_own').comp.financial).toBe(100);
    // 세션 7③: 개인 가구는 본인 현금을 그대로 들고 나간다(money 시스템이 관리)
    expect(g.select('economy.person').cash).toBe(100);
  });

  it('가정 변화(family_change): 실직은 가구 소득을, 자산 변화는 대차대조표를 바꾼다', () => {
    const g = makeGame(14);
    const inc0 = g.select('economy.household').income.total;
    const net0 = g.select('economy.household').totals.net;
    g.ctx.applyEffect({ family_change: { income_mult: 0.5 } });
    expect(g.select('economy.household').income.total).toBeLessThan(inc0);
    g.ctx.applyEffect({ family_change: { assets_add: 1000 } });
    expect(g.select('economy.household').totals.net).toBeCloseTo(net0 + 1000, -1);
  });
});

describe('NPC: 같은 구조·같은 규칙', () => {
  it('만난 인물의 부모 가구도 같은 생성 함수로 대차대조표를 갖고, 결산 후 npc.home이 결산 값을 쓴다', () => {
    const g = makeGame(77);
    g.runUntil((s) => s.time.age >= 9, { maxTurns: 100000 });
    const ids = Object.keys(g.state.economy.households).filter((id) => id.startsWith('npc_'));
    expect(ids.length).toBeGreaterThan(5);
    for (const id of ids) {
      const h = g.state.economy.households[id];
      const t = sheetTotals(data, h.comp);
      expect(Number.isFinite(t.net)).toBe(true);
      if (h.settled) {
        const home = g.select('npc.home', id);
        expect(home.income_decile).toBe(h.summary.income_decile);
        expect(home.asset_pct).toBe(h.summary.asset_pct);
      }
    }
  });

  it('NPC 가구 생성 = 주인공과 같은 generateSheet + 규칙(지역 유지 → 투자 부동산)', () => {
    const fam = { city: 'bs_haeundae', housing: 'own_apt', tenure: 'own', monthly_income: 3000 * MANWON, income_pct: 0.99, income_decile: 10, asset_pct: 0.97, class: 'local_elite', type: '양부모', dual_income: false };
    const hh = householdInput(data, fam, { head_age: 45, earners: [{ role: 'father', primary: true, employment: 'self' }] });
    const s = generateSheet(data, createRng(initRngState(3)), hh, {});
    expect(s.required).toContain('landlord');
    expect(sheetErrors(data, hh, { ...s, head_age: 45 })).toEqual([]);
  });
});

describe('자유 모드: 순자산 직접 지정', () => {
  it('지정한 순자산에 맞게 구성요소를 역분배', () => {
    for (const net of [-10000, 50000, 1000000]) {
      const g = createGame({ data });
      g.newGame({ seed: 9, preset: { profile: { sex: 'F', name: '하나' }, family: { setup: { mode: 'free', env: { net_assets: net } } } } });
      const h = g.select('economy.household');
      expect(Math.abs(h.totals.net - net), `${net}`).toBeLessThanOrEqual(Math.max(5, Math.abs(net) * 0.01));
      expect(g.select('family.info').net_assets).toBe(Math.round(h.totals.net) * MANWON);
    }
  });
});
