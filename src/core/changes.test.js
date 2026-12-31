import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { CHANGES, changesOf } from './changes.js';

const { version } = JSON.parse(fs.readFileSync(path.resolve(import.meta.dirname, '../../package.json'), 'utf8'));

test('the version being built says what changed in the three languages', () => {
  assert.equal(CHANGES[0].version, version, 'write the entry of this version in changes.js');
  for (const item of CHANGES) { assert.ok(item.items.length); for (const texts of item.items) { assert.equal(texts.length, 3); for (const text of texts) assert.ok(text.trim()); } }
  assert.ok(fs.existsSync(path.resolve(import.meta.dirname, `../../docs/notas/${version}.md`)), 'the notes of the release are missing');
});
test('the installed version comes first and newer ones are not shown', () => {
  assert.equal(changesOf(version, 'es')[0][1][0], CHANGES[0].items[0][2]);
  assert.equal(changesOf('1.0.1', 'pt-BR')[0][0], '1.0.1');
});
