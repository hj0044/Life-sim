import { describe, expect, it } from 'vitest';
import { createGame } from '../src/engine/game.js';
import { givenNames } from '../src/engine/gen/names.js';
import { creationIdentity } from '../src/engine/gen/custom.js';
import { withScope } from '../src/engine/core/scope.js';
import { data, makeGame } from './helpers.js';

function checkName(name, gender, birthYear, hasSurname = true) {
  const given = hasSurname ? name.slice(1) : name;
  expect(givenNames(data, gender, birthYear)).toContain(given);
}

describe('생성 화면과 실제 인생', () => {
  it('성별을 먼저 확정하고, 같은 이름·성별·지역·형편으로 시작한다', () => {
    const preview = createGame({ data });
    const started = createGame({ data });
    for (const province of ['seoul', undefined]) {
      const genderSeen = new Set();
      for (let seed = 1; seed <= 20; seed++) {
        const identity = creationIdentity(data, { seed });
        genderSeen.add(identity.sex);
        checkName(identity.name, identity.sex, data.balance.time.start_date.year, false);
        const options = { seed, preset: { profile: identity, family: { setup: { mode: 'points', env: province ? { province } : {} } } } };
        preview.newGame(options);
        started.newGame(options);
        expect(started.state).toEqual(preview.state);
        expect(started.select('profile.name')).toBe(identity.name);
        if (province) expect(started.select('family.city').province).toBe(province);
      }
      expect(genderSeen).toEqual(new Set(['M', 'F']));
    }
  });

  it('임의 이름은 주인공과 가족·배경 인물의 출생 연대와 성별에 맞는다', () => {
    const game = makeGame(17);
    for (let seed = 1; seed <= 30; seed++) {
      game.newGame({ seed });
      const birthYear = game.select('time.birth').year;
      checkName(game.select('profile.name'), game.select('profile.sex'), birthYear, false);
      const family = [...Object.values(game.state.family.members), ...game.state.family.pending.map((p) => p.member)];
      for (const member of family) checkName(member.name, member.gender, birthYear - member.age_at_birth);
      for (const person of Object.values(game.state.npc.people).filter((p) => p.definition)) {
        const def = person.definition;
        checkName(def.name, def.gender, birthYear - def.age_offset);
      }
    }
  });
});

describe('이성 연애', () => {
  it('이벤트의 직접 효과와 선택지 결과는 opposite인 경우에만 검증을 통과한다', () => {
    const effect = { relation: { romance: -2, attraction: 0.2 } };
    const template = { id: 'evt_gender_guard', title: '테스트', text: '안녕하세요', npc: {}, effect };
    for (const gender of [undefined, 'same', 'F', 'opposite']) {
      const event = { ...template, npc: { gender } };
      const alternate = { ...event, id: 'evt_choice_gender', effect: undefined, choices: [{ id: 'a', text: '시도', result: { effect } }] };
      const game = createGame({ data: { ...data, 'events/guard': { events: JSON.parse(JSON.stringify([event, alternate])) } } });
      expect(game.dataErrors.filter((message) => message.includes('npc.gender = "opposite"'))).toHaveLength(gender === 'opposite' ? 0 : 2);
    }
  });

  it('시드 1만 개에서 동성 끌림과 동성 연인이 생기지 않는다', () => {
    const config = {
      ...data,
      balance: {
        ...data.balance,
        npc: { ...data.balance.npc, cast: { peer: [6, 6], elder: [0, 0], junior: [0, 0] } },
        social_affinity: { ...data.balance.social_affinity, background: { ...data.balance.social_affinity.background, enabled: false } },
      },
      'defs/npc': {
        ...data['defs/npc'],
        life_events: [{ id: 'le_dating', kind: 'dating', name: '연애', once: true, chance: 1, when: {} }],
      },
    };
    const game = createGame({ data: config });
    let sameSexRelations = 0;
    let partners = 0;
    for (let seed = 1; seed <= 10000; seed++) {
      game.newGame({ seed });
      const sex = game.select('profile.sex');
      for (const id of Object.keys(game.state.npc.people)) game.dispatch('npc.meet', { id });
      const from = { ...game.select('time.date') };
      const to = { ...from, year: from.year + 25 };
      game.state.time.date = to;
      game.state.time.age = 25;
      game.ctx.emit('date_changed', { from, to, unit: 'adult' });
      for (const p of Object.values(game.state.npc.people)) {
        const { gender } = game.select('npc.brief', p.id);
        if (gender === sex) {
          sameSexRelations++;
          withScope(game.ctx, p.id, () => game.ctx.applyEffect({ relation: { attraction: 1, romance: 80, flags_add: ['dating'] } }));
          const r = game.select('relations.get', p.id);
          if (r.attraction !== 0 || r.romance !== 0 || r.flags.includes('dating')) throw new Error(`동성 관계: seed ${seed}, ${p.id}`);
        }
        const partner = p.life.partner;
        if (!partner) continue;
        partners++;
        if (partner.gender === gender || !givenNames(data, partner.gender, partner.birth_year).includes(partner.name.slice(1))) {
          throw new Error(`연인 정보 불일치: seed ${seed}, ${p.id}`);
        }
      }
    }
    expect(sameSexRelations).toBeGreaterThan(20000);
    expect(partners).toBeGreaterThan(40000);
  }, 120000);
});

describe('현재 소속과 관계 동질성', () => {
  it('학교 단계·학년이 달력과 일치하고 같은 기관 및 동질성 조건을 판정한다', () => {
    const city = 'seoul_gangnam';
    const original = data.npcs.npcs.find((npc) => npc.id === 'npc_001');
    const fixedPeer = { ...original, family: { ...original.family, city } };
    const fixture = {
      ...data,
      npcs: { npcs: [fixedPeer] },
      balance: {
        ...data.balance,
        social_affinity: { ...data.balance.social_affinity, background: { ...data.balance.social_affinity.background, enabled: false } },
      },
    };
    const game = createGame({ data: fixture });
    game.newGame({ seed: 6, preset: { family: { setup: { mode: 'free', env: { city } } } } });
    // 같은 도시·캠퍼스 추첨값으로 같은 학교에 배정되는 경우를 고정한다.
    game.state.affiliation.draws[fixedPeer.id].school = game.state.affiliation.draws.hero.school;
    const birth = game.select('time.birth');
    const firstYear = birth.year + data.calendar.school.entry_year_offset;
    game.runUntil((state) => state.time.date.year === firstYear && state.time.date.month >= 3);
    const current = game.select('affiliation.of');
    expect(current).toMatchObject({ type: 'elementary', grade: 1 });
    expect(game.select('affiliation.institution', current.institution_id).city).toBe(game.select('family.city').id);
    expect(game.check({ affiliation: { type: 'elementary', grade: 1 } })).toBe(true);
    const peers = game.select('npc.list', { generation: 'peer' });
    const sameCampus = peers.find((id) => game.select('affiliation.of', id).institution_id === current.institution_id);
    expect(sameCampus).toBeTruthy();
    const score = game.select('socialAffinity.between', sameCampus);
    expect(withScope(game.ctx, sameCampus, () => game.check({ same_institution: true, social_affinity: `>=${score}` }))).toBe(true);
    const copy = createGame({ data: fixture });
    copy.load(structuredClone(game.state));
    expect(copy.select('affiliation.of', sameCampus)).toEqual(game.select('affiliation.of', sameCampus));
    expect(copy.select('affiliation.of')).toEqual(current);
  });

  it('선택된 실명은 기관 ID와 학년을 유지하며 표시 이름만 바꾼다', () => {
    const school = data['defs/institutions'].institutions[0];
    const game = createGame({ data: { ...data, 'real/institutions': { names: { [school.id]: '실명 학교' } } } });
    expect(game.dataErrors).toEqual([]);
    expect(game.select('affiliation.institution', school.id)).toEqual({ ...school, name: '실명 학교' });
  });
});
