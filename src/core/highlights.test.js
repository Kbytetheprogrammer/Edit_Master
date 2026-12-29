import test from 'node:test';
import assert from 'node:assert/strict';
import * as P from './project.js';
import { sentences, spokenWords, suggestCuts } from './highlights.js';

/** Words at a steady pace, with a pause after each sentence. */
const speech = (lines, start = 0) => { let time = start; return lines.flatMap(line => { const words = line.split(' ').map(w => { const word = { w, s: time, e: time + 0.32 }; time += 0.38; return word; }); time += 0.5; return words; }); };
const FILL = 'hoje a gente vai continuar a falar um pouco sobre aquele assunto que ficou da semana passada.';

test('sentences end at the full stop and at a pause', () => {
  assert.equal(sentences(speech(['um dois três.', 'quatro cinco.'])).length, 2);
  assert.equal(sentences([{ w: 'oi', s: 0, e: 0.3 }, { w: 'gente', s: 2, e: 2.4 }]).length, 2);
});
test('a stretch that opens with a question comes first', () => {
  const words = speech([...Array(6).fill(FILL), 'Você sabia que o maior erro de todos é esse aqui?', ...Array(3).fill('Ninguém conta a verdade sobre isso e eu descobri do pior jeito.'), ...Array(6).fill(FILL)]);
  const list = suggestCuts(words, { range: [10, 30] });
  assert.match(list[0].title, /^Você sabia/); assert.ok(list[0].reasons.includes('question'));
  for (const item of list) assert.ok(item.to - item.from >= 10 && item.to - item.from <= 31, `${item.to - item.from}`);
  for (const [index, item] of list.entries()) for (const other of list.slice(index + 1)) assert.ok(Math.min(item.to, other.to) - Math.max(item.from, other.from) < 5.1);
});
test('nothing to suggest in silence or in a short speech', () => {
  assert.deepEqual(suggestCuts([]), []); assert.deepEqual(suggestCuts(speech(['oi tudo bem.'])), []);
});
test('words follow the clip on the timeline and a stretch becomes a project', () => {
  let project = P.addClips(P.createProject('x'), [{ ...P.newClip('video', { in: 2, out: 10, speed: 2 }), mediaId: 'm' }]);
  project = P.addClips({ ...project, words: { m: speech(['um dois três quatro cinco seis sete oito nove dez.'], 2) } }, [{ ...P.textClip('oi'), out: 1 }], { time: 0 });
  const words = spokenWords(project); assert.equal(words.length, 10); assert.ok(Math.abs(words[1].s - 0.19) < 1e-6);
  const part = P.excerpt(project, 1, 3); const [clip] = part.clips.filter(item => item.mediaId);
  assert.ok(Math.abs(clip.in - 4) < 1e-6 && Math.abs(clip.out - 8) < 1e-6 && clip.start === 0); assert.equal(part.clips.length, 1);
});
