// 캐릭터 커스텀 생성 + 가정환경·형편(DESIGN 11.4·11.5)
import { describe, it, expect } from 'vitest';
import { makeGame, data } from './helpers.js';
import { createGame } from '../src/engine/game.js';
import { checkSetup, talentCost, envCost, customOptions, decileLabel, roughWon } from '../src/engine/gen/custom.js';
import { householdDefaults } from '../src/engine/gen/household.js';
import { withScope } from '../src/engine/core/scope.js';

const STATS = data['defs/stats'].stats.map((s) => s.id);
const C = data.balance.custom;
const evenTalents = (v) => Object.fromEntries(STATS.map((id) => [id, v]));
function custom(setup, { seed = 7, sex = 'F', name = '하나' } = {}) {
  const g = createGame({ data });
  g.newGame({ seed, preset: { profile: { sex, name }, family: { setup } } });
  return g;
}
const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;

describe('커스텀 생성: overrides', () => {
  const setup = {
    mode: 'points',
    talents: { ...evenTalents(48), logic: 62 },
    personality: { big5: { extraversion: 80, neuroticism: 20 } },
    adult_height: 168,
    env: { city: 'bs_haeundae', income_decile: 6, housing: 'jeonse_apt', type: '양부모', siblings: { older: 1, younger: 1 }, parenting: 'strict', mood: 'harmonious', care: 'daycare', dual_income: true, constitution: 'healthy', pet: 'cat' },
  };

  it('고른 값은 그대로, 나머지만 생성', () => {
    expect(checkSetup(data, { ...setup, sex: 'F' }).errors).toEqual([]);
    const g = custom(setup);
    expect(g.select('profile.name')).toBe('하나');
    expect(g.select('profile.sex')).toBe('F');
    for (const id of STATS) expect(g.state.stats[id].talent).toBe(setup.talents[id]);
    expect(g.select('personality.big5').extraversion).toBe(80);
    expect(g.select('personality.big5').neuroticism).toBe(20);
    expect(g.state.body.adult_height).toBe(168);
    const f = g.select('family.info');
    for (const [k, v] of Object.entries(setup.env)) expect(f[k], k).toEqual(v);
    expect(f.region).toBe('지방 광역시');
    expect(f.income_tier).toBe('normal');
    expect(g.select('family.members').filter((m) => m.role === 'sibling')).toHaveLength(1); // 동생은 아직 안 태어남
    expect(g.select('family.setup').mode).toBe('points');
  });

  it('부분 선택: 고르지 않은 재능은 유전, 고르지 않은 환경은 랜덤', () => {
    const g = custom({ mode: 'points', talents: { looks: 70 }, env: { income_decile: 3 } });
    expect(g.state.stats.looks.talent).toBe(70);
    expect(g.select('family.info').income_decile).toBe(3);
    expect(g.select('family.info').city).toBeTruthy();
  });

  it('부모는 고른 값과 어울리게 역생성(재능·키), 직접 고른 값이 우선', () => {
    const hiP = [];
    const loP = [];
    for (let seed = 1; seed <= 30; seed++) {
      const hi = custom({ mode: 'free', talents: evenTalents(90) }, { seed });
      const lo = custom({ mode: 'free', talents: evenTalents(20) }, { seed });
      hiP.push(mean(hi.select('family.geneticParents').flatMap((p) => Object.values(p.talents))));
      loP.push(mean(lo.select('family.geneticParents').flatMap((p) => Object.values(p.talents))));
      expect(hi.state.stats.logic.talent).toBe(90);
    }
    expect(mean(hiP) - mean(loP)).toBeGreaterThan(25);
    const tall = custom({ mode: 'points', adult_height: 172 }, { sex: 'F' });
    const ps = tall.select('family.geneticParents');
    const mid = mean(ps.map((p) => p.adult_height));
    expect(Math.abs(mid - (172 - data.balance.family.inherit.height_sex_offset.F))).toBeLessThan(10);
  });
});

describe('커스텀 생성: 포인트 예산·자유 모드', () => {
  it('재능 비용: base에서 올리면 구간별 비용, 내리면 환불', () => {
    const T = C.talent;
    expect(talentCost(data, { logic: T.base })).toBe(0);
    expect(talentCost(data, { logic: T.base + 1 })).toBe(T.brackets[0].cost);
    expect(talentCost(data, { logic: T.base - 4 })).toBe(-4 * T.refund);
    expect(talentCost(data, { logic: 90 })).toBeGreaterThan(90 - T.base); // 높을수록 비싸다
  });

  it('두 포인트 예산은 각자 초과 불가(서로 전환 안 됨)', () => {
    const over = checkSetup(data, { mode: 'points', talents: evenTalents(70) });
    expect(over.ok).toBe(false);
    expect(over.errors.join()).toMatch(/재능 포인트 초과/);
    // 환경을 아껴도 재능 예산은 늘지 않는다
    const cheapEnv = checkSetup(data, { mode: 'points', talents: evenTalents(70), env: { income_decile: 1, mood: 'discord' } });
    expect(cheapEnv.errors.join()).toMatch(/재능 포인트 초과/);
    const envOver = checkSetup(data, { mode: 'points', env: { income_decile: 10, income_tier: 'top1', city: 'seoul_gangnam', mood: 'harmonious' } });
    expect(envOver.errors.join()).toMatch(/환경 포인트 초과/);
    // 재능을 안 써도 환경 예산은 늘지 않는다
    expect(checkSetup(data, { mode: 'points', talents: evenTalents(30), env: { income_decile: 10, income_tier: 'top1', city: 'seoul_gangnam', mood: 'harmonious' } }).errors.join()).toMatch(/환경 포인트 초과/);
    expect(() => custom({ mode: 'points', talents: evenTalents(70) })).toThrow(/재능 포인트 초과/);
  });

  it('환경 비용: 상위 분위·좋은 학군일수록 비싸고, 환불은 max_refund까지', () => {
    expect(envCost(data, { income_decile: 9 })).toBeGreaterThan(envCost(data, { income_decile: 5 }));
    expect(envCost(data, { city: 'seoul_gangnam' })).toBeGreaterThan(envCost(data, { city: 'gw_etc' }));
    expect(envCost(data, { income_decile: 1, mood: 'discord', constitution: 'sickly', parenting: 'neglect', housing: 'monthly_rent' })).toBe(-C.env.max_refund);
  });

  it('상위 0.1%·지역 유지·재벌급은 자유 모드 전용, 자유 모드는 세이브에 표시', () => {
    for (const env of [{ income_decile: 10, income_tier: 'top01' }, { family_class: 'local_elite' }, { family_class: 'chaebol' }]) {
      expect(checkSetup(data, { mode: 'points', env }).errors.join()).toMatch(/자유 모드 전용/);
      expect(checkSetup(data, { mode: 'free', env }).ok).toBe(true);
    }
    const g = custom({ mode: 'free', talents: evenTalents(100), env: { family_class: 'chaebol', city: 'seoul_seocho' } });
    expect(g.select('family.setup').mode).toBe('free');
    const f = g.select('family.info');
    expect(f.class).toBe('chaebol');
    expect(f.income_tier).toBe('top01');
    expect(f.wealth).toBe(5);
    expect(f.net_assets).toBeGreaterThanOrEqual(1e11);
    const opts = customOptions(data);
    expect(opts.tiers.find((t) => t.id === 'top01').free_only).toBe(true);
    expect(opts.classes.filter((c) => c.free_only).map((c) => c.id).sort()).toEqual(['chaebol', 'local_elite']);
  });

  it('잘못된 값·조합은 오류', () => {
    expect(checkSetup(data, { mode: 'free', env: { city: 'nowhere' } }).ok).toBe(false);
    expect(checkSetup(data, { mode: 'free', env: { income_decile: 5, income_tier: 'top1' } }).ok).toBe(false);
    expect(checkSetup(data, { mode: 'free', env: { type: '한부모', dual_income: true } }).ok).toBe(false);
    expect(checkSetup(data, { mode: 'points', sex: 'M', adult_height: 205 }).ok).toBe(false);
    expect(checkSetup(data, { mode: 'free', sex: 'M', adult_height: 205 }).ok).toBe(true);
  });

  it('UI 표시 도우미: 분위 이름·대략 금액', () => {
    expect(decileLabel(1)).toBe('하위 10%');
    expect(decileLabel(10)).toBe('상위 10%');
    expect(roughWon(45000)).toBe('4억 5천만 원');
    expect(roughWon(530)).toBe('530만 원');
    expect(roughWon(-3200)).toBe('-3,200만 원');
    expect(roughWon(0)).toBe('0원'); // 세션 8-1: '전세대출 0만 원' → '0원'
  });
});

describe('가정환경: 기본값·조건식·변화', () => {
  it('새 필드 없는 가족 기록(옛 세이브)은 wealth·region·type에서 기본값을 채운다', () => {
    const g = makeGame(3);
    const old = structuredClone(g.state);
    const { surname, wealth, region, type, members } = old.family;
    old.family = { surname, wealth, region, type, members };
    const g2 = createGame({ data });
    g2.load(old);
    const f = g2.select('family.info');
    const d = householdDefaults(data, { wealth, region, type });
    expect(f.income_decile).toBe(d.income_decile);
    expect(f.city).toBe(d.city);
    expect(f.parenting).toBe(data['defs/family'].household.defaults.parenting);
    expect(g2.select('family.parents').length).toBeGreaterThan(0);
    g2.nextTurn({ auto: true });
  });

  it('NPC 가족: 새 필드가 없으면 기본값, 잘못된 새 필드 값은 스키마 오류', () => {
    const g = makeGame(3);
    const n = data.npcs.npcs[0];
    const nf = g.select('family.npcFamily', n.id);
    expect(nf.wealth).toBe(n.family.wealth);
    expect(nf.income_decile).toBe(data['defs/family'].household.defaults.income_decile_by_wealth[String(n.family.wealth)]);
    const bad = structuredClone(data.npcs);
    bad.npcs[0].family = { ...bad.npcs[0].family, city: 'nowhere', housing: 'castle', income_decile: 11 };
    const errs = createGame({ data: { ...data, npcs: bad } }).dataErrors.join('\n');
    expect(errs).toMatch(/nowhere/);
    expect(errs).toMatch(/castle/);
    expect(errs).toMatch(/income_decile/);
  });

  it('NPC 가족 개연성: 지역·분위·계층 규칙과 인원 한도(npc_rules)', () => {
    const errsOf = (mut) => {
      const d = structuredClone(data.npcs);
      mut(d.npcs);
      return createGame({ data: { ...data, npcs: d } }).dataErrors.filter((e) => e.includes('npcs')).join('\n');
    };
    // 지금 데이터(새 필드 없음)는 통과
    expect(errsOf(() => {})).toBe('');
    // 맞는 채움은 통과
    expect(errsOf((l) => { Object.assign(l[0].family, { city: 'seoul_gangnam', income_decile: 8, housing: 'own_apt', class: 'local_elite' }); })).toBe('');
    const first = l => l.find((x) => x.family.region === '서울 강남권');
    expect(errsOf((l) => { first(l).family.city = 'bs_haeundae'; })).toMatch(/region/);
    expect(errsOf((l) => { const f = first(l).family; f.wealth = 2; f.income_decile = 9; })).toMatch(/income_decile/);
    expect(errsOf((l) => { const f = first(l).family; f.wealth = 3; f.income_decile = 5; f.income_tier = 'top1'; })).toMatch(/income_tier/);
    expect(errsOf((l) => { const f = first(l).family; f.wealth = 3; f.class = 'chaebol'; })).toMatch(/chaebol/);
    expect(errsOf((l) => { for (const x of l.slice(0, 3)) x.family.wealth = 5, x.family.class = 'local_elite'; })).toMatch(/2명까지/);
    expect(errsOf((l) => { for (const x of l.slice(0, 2)) x.family.wealth = 5, x.family.class = 'chaebol'; })).toMatch(/1명까지/);
  });

  it('조건식 12종(+ family_type·lives_together·opportunity)', () => {
    const g = custom({
      mode: 'free',
      env: { city: 'seoul_gangnam', income_decile: 10, income_tier: 'top1', housing: 'own_apt', type: '양부모', siblings: { older: 0, younger: 0 }, parenting: 'autonomous', mood: 'normal', care: 'grandparents', dual_income: true, constitution: 'sickly', pet: 'dog', family_class: 'normal', grandparents_live_with: false },
    });
    const ok = (c) => expect(g.check(c), JSON.stringify(c)).toBe(true);
    const no = (c) => expect(g.check(c), JSON.stringify(c)).toBe(false);
    ok({ city: 'seoul_gangnam' });
    ok({ city: { school: '>=5', region: '서울 강남권', province: 'seoul' } });
    no({ city: { school: '<3' } });
    ok({ housing: 'own_apt' });
    ok({ housing: { apt: true, tenure: 'own' } });
    ok({ parenting: ['autonomous', 'strict'] });
    no({ parenting: 'neglect' });
    ok({ family_mood: 'normal' });
    ok({ siblings: 0 });
    no({ siblings: { older: '>=1' } });
    ok({ income_decile: '>=9' });
    ok({ income_tier: ['top1', 'top01'] });
    ok({ family_class: 'normal' });
    ok({ dual_income: true });
    ok({ care: 'grandparents' });
    ok({ constitution: 'sickly' });
    ok({ pet: true });
    ok({ pet: 'dog' });
    no({ pet: false });
    ok({ family_type: '양부모' });
    ok({ grandparents_live_with: false });
    expect(withScope(g.ctx, 'fam_mother', () => g.check({ lives_together: true }))).toBe(true);
    expect(g.select('family.opportunity')).toBeGreaterThan(1);
    ok({ opportunity: 1 }); // 1 × 배수(>1) → 항상
    expect(g.select('family.members').some((m) => m.role === 'grandparent')).toBe(true); // 조부모가 키우면 가족 인물
  });

  it('family_change: 실직(소득·분위↓), 이사(같은 권역), 이혼(한부모·따로 사는 부모), 동생 출생', () => {
    const g = custom({ mode: 'free', env: { city: 'dj_seogu', income_decile: 7, type: '양부모', dual_income: false, siblings: { older: 0, younger: 0 } } });
    const f0 = { ...g.select('family.info') };
    g.ctx.applyEffect({ family_change: { kind: 'job_loss' } });
    let f = g.select('family.info');
    expect(f.monthly_income).toBeLessThan(f0.monthly_income);
    expect(f.income_decile).toBeLessThan(f0.income_decile);
    expect(f.parents_employment[f.primary_earner]).toBe('none');
    g.ctx.applyEffect({ family_change: { kind: 'move' } });
    f = g.select('family.info');
    expect(f.city).not.toBe('dj_seogu');
    expect(f.region).toBe('지방 광역시');
    g.ctx.applyEffect({ family_change: { kind: 'divorce' } });
    f = g.select('family.info');
    expect(f.type).toBe('한부모');
    const apart = g.select('family.parents').filter((p) => p.apart);
    expect(apart).toHaveLength(1);
    expect(withScope(g.ctx, apart[0].id, () => g.check({ lives_together: false }))).toBe(true);
    g.ctx.applyEffect({ family_change: { kind: 'sibling_birth' } });
    const sib = g.select('family.members').find((m) => m.role === 'sibling');
    expect(sib).toBeTruthy();
    expect(g.select('relations.get', sib.id)).not.toBeNull();
    expect(g.select('family.info').siblings.younger).toBe(1);
    expect(g.state.log.filter((e) => e.type === 'family').map((e) => e.id)).toEqual(['job_loss', 'move', 'divorce', 'sibling_born']);
    expect(createGame({ data }).dataErrors).toEqual([]);
  });

  it('손아래 형제는 그 나이가 되면 태어나 가족 인물·관계가 생긴다', () => {
    const g = custom({ mode: 'points', env: { siblings: { older: 0, younger: 1 } } });
    const at = g.state.family.pending[0].at;
    expect(g.select('family.members').some((m) => m.role === 'sibling')).toBe(false);
    g.runUntil((s) => s.time.age >= at + 1);
    const sib = g.select('family.members').find((m) => m.role === 'sibling');
    expect(sib.title).toMatch(/동생/);
    expect(g.select('relations.get', sib.id)).not.toBeNull();
  });

  it('가정 분위기: 화목하면 불화보다 어릴 때 행복이 높다(같은 시드)', () => {
    const h = custom({ mode: 'points', env: { mood: 'harmonious' } }, { seed: 11 });
    const d = custom({ mode: 'points', env: { mood: 'discord' } }, { seed: 11 });
    for (const g of [h, d]) g.runUntil((s) => s.time.age >= 10);
    expect(h.state.status.happiness).toBeGreaterThan(d.state.status.happiness + 3);
  });

  it('형편·학군 성장 보너스: 같은 배분이면 보너스 규칙이 있을 때 더 큰다(재능 상한은 그대로)', () => {
    const run = (growth) => {
      const d = { ...data, balance: { ...data.balance, family: { ...data.balance.family, env: { ...data.balance.family.env, growth } } } };
      const g = createGame({ data: d });
      g.newGame({ seed: 4, preset: { family: { setup: { mode: 'free', env: { city: 'seoul_gangnam', income_decile: 10, income_tier: 'top10' } } } } });
      g.runUntil((s) => s.time.age >= 14);
      return g.state.stats.logic;
    };
    const on = run(data.balance.family.env.growth);
    const off = run([]);
    expect(on.value).toBeGreaterThan(off.value);
    expect(on.talent).toBe(off.talent);
  });
});

describe('스모크: 커스텀 생성 0→80세', () => {
  it('포인트 배분 모드', () => {
    const g = custom({
      mode: 'points',
      talents: { ...evenTalents(46), logic: 60, empathy: 58 },
      personality: { big5: { openness: 70 } },
      env: { city: 'cn_cheonan', income_decile: 4, siblings: { older: 1, younger: 1 }, care: 'grandparents' },
    }, { seed: 2027 });
    expect(checkSetup(data, g.select('family.setup')).ok).toBe(true);
    g.runUntil((s) => s.time.age >= 80, { maxTurns: 20000 });
    expect(g.state.time.age).toBe(80);
  }, 30000);

  it('자유 모드(재벌급)', () => {
    const g = custom({ mode: 'free', talents: evenTalents(95), adult_height: 190, env: { family_class: 'chaebol', siblings: { older: 0, younger: 3 } } }, { seed: 2028, sex: 'M' });
    g.runUntil((s) => s.time.age >= 80, { maxTurns: 20000 });
    expect(g.state.time.age).toBe(80);
    expect(g.select('family.members').filter((m) => m.role === 'sibling')).toHaveLength(3);
  }, 30000);
});
