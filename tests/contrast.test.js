// P2-04: 작은 필수 글자 대비. 테마마다 --text-2·--text-3이 bg·bg-2·surface·surface-2에서, --text-on-hero가 hero-from에서 4.5:1 이상.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';

const css = readFileSync(new URL('../src/ui/tokens.css', import.meta.url), 'utf8');
const vars = (body) => Object.fromEntries([...body.matchAll(/--([\w-]+):\s*(#[0-9a-fA-F]{6})/g)].map((m) => [m[1], m[2]]));
const blocks = [...css.matchAll(/(:root|\[data-theme='(\w+)'\])\s*\{([^}]*)\}/g)];
const base = Object.assign({}, ...blocks.filter((b) => b[1] === ':root').map((b) => vars(b[3])));
const themes = Object.fromEntries(blocks.filter((b) => b[2]).map((b) => [b[2], { ...base, ...vars(b[3]) }]));
const lum = (hex) => {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((x) => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
};
const ratio = (a, b) => {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};

describe('글자 대비(테마별)', () => {
  it('테마가 5개 이상 읽힌다', () => expect(Object.keys(themes).length).toBeGreaterThanOrEqual(5));
  for (const [name, t] of Object.entries(themes)) {
    it(`${name}: 보조 글자 4.5:1 이상`, () => {
      for (const fg of ['text', 'text-2', 'text-3']) for (const bg of ['bg', 'bg-2', 'surface', 'surface-2']) expect(ratio(t[fg], t[bg]), `${fg}/${bg}`).toBeGreaterThanOrEqual(4.5);
      expect(ratio(t['text-on-hero'], t['hero-from']), 'text-on-hero/hero-from').toBeGreaterThanOrEqual(4.5);
    });
  }
});
