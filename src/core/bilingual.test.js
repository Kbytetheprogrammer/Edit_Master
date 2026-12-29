import assert from 'node:assert/strict';
import test from 'node:test';
import { cutMarked, markUp, sentences, translateCues } from './bilingual.js';

const cue = (text, start, end) => ({ text, start, end });

test('a sentence spread over captions is translated as one', () => {
  const cues = [cue('Hoje eu vou mostrar', 0, 1), cue('como editar um vídeo.', 1, 2), cue('Vamos lá', 2.1, 3), cue('de novo', 6, 7), cue('', 7, 8)];
  assert.deepEqual(sentences(cues), [[0, 1], [2], [3]]);
});

test('the answer is cut where the marks moved to, in order', () => {
  const answer = '<i id="0">The first thing we need</i> <i id="1">is</i> <i id="0">to</i> <i id="1">import the files</i> <i id="2">that are on the computer &amp; cut.</i>';
  const pieces = cutMarked(answer, 3);
  assert.equal(pieces.join(' '), 'The first thing we need is to import the files that are on the computer & cut.');
  assert.equal(pieces[2], 'that are on the computer & cut.');
  assert.ok(pieces[1].endsWith('import the files'));
  assert.deepEqual(cutMarked('<i id="0">Oi</i>', 2), ['Oi', '']);
  assert.deepEqual(cutMarked('Olá, mundo', 1), ['Olá, mundo']);
});

test('special signs survive and every caption gets its text', async () => {
  assert.equal(markUp(['a < b & c']), '<i id="0">a &lt; b &amp; c</i>');
  const cues = [cue('um dois', 0, 1), cue('três.', 1, 2), cue('quatro.', 2, 3)]; const seen = [];
  assert.deepEqual(await translateCues(cues, async html => html.toUpperCase().replaceAll('<I ID', '<i id').replaceAll('</I>', '</i>'), share => seen.push(share)), ['UM DOIS', 'TRÊS.', 'QUATRO.']);
  assert.equal(seen.at(-1), 1);
});
