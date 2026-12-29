import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { MESSAGES, WORDS } from './words.js';
import { setLanguage, t } from './text.js';

const root = path.resolve(import.meta.dirname, '..');
const files = fs.readdirSync(root, { recursive: true }).filter(name => /\.jsx?$/.test(name) && !/\.test\.|words\.js|^diagnostics[\\/](?!Diagnostics\.jsx)/.test(name));
const places = text => (text.match(/\{\w+\}/g) || []).sort().join();

test('every text of the interface exists in English and Spanish', () => {
  const known = new Set(WORDS.map(row => row[0])); const missing = [];
  for (const name of files) {
    const code = fs.readFileSync(path.join(root, name), 'utf8');
    for (const [, , text] of code.matchAll(/\bt\(\s*(['"`])((?:\\.|(?!\1).)*)\1/g)) if (!text.includes('${') && /\p{L}{2}/u.test(text) && !known.has(text.replace(/\\'/g, "'"))) missing.push(`${name}: ${text}`);
  }
  assert.deepEqual(missing.filter(item => !/: (AI Hub|Media Hub|YouTube)$/.test(item)), []);
});

test('translations keep the places of the values and are never empty', () => {
  for (const [text, ...others] of [...WORDS, ...MESSAGES]) {
    assert.equal(others.length, 2, text);
    for (const other of others) { assert.ok(other.trim(), text); assert.equal(places(other), places(text), text); }
  }
  assert.equal(new Set(WORDS.map(row => row[0])).size, WORDS.length);
});

test('messages of the engine are translated around their details', () => {
  setLanguage('en');
  assert.equal(t('O arquivo “C:\\vídeo (1).mp4” não foi encontrado.'), 'The file “C:\\vídeo (1).mp4” was not found.');
  assert.equal(t('Não foi possível copiar \'a.mp4\': disco cheio'), 'Could not copy \'a.mp4\': disco cheio');
  assert.equal(t('Baixa {n} na primeira vez.', { n: '26 MB' }), 'Downloads 26 MB the first time.');
  assert.equal(t('algo desconhecido'), 'algo desconhecido');
  setLanguage('pt-BR');
});
