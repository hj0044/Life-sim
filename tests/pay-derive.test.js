// 연구 자료(data/real) → 런타임 정의(defs/pay derived, defs/employers 실명)가 최신인지(세션 7④).
// 자료를 바꾸고 `npm run derive`를 안 돌리면 여기서 실패한다. 엔진·번들은 data/real/*을 읽지 않는다.
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { derivePay, deriveEmployers } from '../scripts/derive-pay.mjs';
import { data } from '../src/data/bundle.js';
import { RESEARCH_ONLY } from '../src/engine/core/data.js';

const read = (p) => JSON.parse(readFileSync(new URL(`../data/${p}`, import.meta.url), 'utf8'));

describe('연구 자료 도출', () => {
  it('defs/pay derived = derivePay(real/income)', () => {
    expect(data['defs/pay'].derived).toEqual(JSON.parse(JSON.stringify(derivePay(read('real/income.json')))));
  });
  it('defs/employers 실명·게임 속 이름·등급 = real/employers', () => {
    const want = deriveEmployers(read('real/employers.json'), data['defs/employers']);
    expect(data['defs/employers'].list).toEqual(want.list);
    const real = new Map(read('real/employers.json').list.map((e) => [e.id, e]));
    for (const e of data['defs/employers'].list) {
      const r = real.get(e.id);
      if (!r) continue;
      expect(e.real_name ?? null).toBe(r.real_name ?? null);
      expect(e.tier).toBe(r.tier);
    }
  });
  it('런타임 번들에 연구 원본이 없다', () => {
    for (const k of RESEARCH_ONLY) expect(data[k]).toBeUndefined();
  });
});
