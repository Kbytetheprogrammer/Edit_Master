import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { GIFS, GIF_GROUPS } from './gifs.js';

const folder = new URL('../../src-tauri/figurinhas/', import.meta.url);

test('every animated sticker has its file, a group and three names', () => {
  assert.deepEqual(GIFS.map(([id]) => `${id}.webp`).sort(), readdirSync(folder).sort());
  const groups = new Set(GIF_GROUPS.map(([id]) => id));
  for (const [id, group, ...names] of GIFS) { assert.ok(group && groups.has(group), id); assert.equal(names.filter(Boolean).length, 3, id); }
});
test('every one really moves', () => {
  for (const [id] of GIFS) { const bytes = readFileSync(new URL(`${id}.webp`, folder)); assert.ok(bytes.toString('latin1').split('ANMF').length > 5, id); }
});
