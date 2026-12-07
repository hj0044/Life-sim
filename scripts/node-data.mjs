// Node 스크립트용 데이터 번들(브라우저·Vitest는 src/data/bundle.js의 import.meta.glob).
import { readdirSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDataBundle } from '../src/engine/core/data.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', 'data');

function walk(dir, out = {}) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (e.name.endsWith('.json')) out[p] = JSON.parse(readFileSync(p, 'utf8'));
  }
  return out;
}

export const data = buildDataBundle(walk(root));
