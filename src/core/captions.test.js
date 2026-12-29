import test from 'node:test';
import assert from 'node:assert/strict';
import * as C from './captions.js';
import * as P from './project.js';

const say = (text, from = 0) => text.split(' ').map((w, index) => ({ w, s: from + index * 0.4, e: from + index * 0.4 + 0.35 }));
const texts = project => C.captionsOf(project).map(clip => clip.text.content);
const both = (a, b) => [a, b].reduce((project, clip) => P.addClips(project, [clip], { trackId: 'new' }), P.createProject());
const voice = P.newClip('audio', { mediaId: 'voice', in: 0, out: 10 });
const song = P.newClip('audio', { mediaId: 'song', in: 0, out: 30 });

test('a song without speech keeps the captions of the voice, in any order', () => {
  const words = say('Olá pessoal hoje vamos cortar');
  for (const found of [{ voice: words, song: [] }, { song: [], voice: words }]) {
    const made = C.captionFiles(both(voice, song), found, {});
    assert.equal(made.count, 1);
    assert.deepEqual(texts(made.project), ['Olá pessoal hoje vamos cortar']);
  }
});

test('captions of two files never cover each other', () => {
  const made = C.captionFiles(both(voice, song), { song: [...say('la la la la la la'), ...say('fim da música', 20)], voice: say('Olá pessoal hoje vamos cortar') }, {});
  assert.deepEqual(texts(made.project), ['Olá pessoal hoje vamos cortar', 'fim da música']);
  assert.equal(new Set(C.captionsOf(made.project).map(clip => clip.track)).size, 1);
});

test('a second transcription replaces the first, and an empty one erases nothing', () => {
  const first = C.captionFiles(both(voice, song), { voice: say('primeira vez') }, {}).project;
  assert.deepEqual(texts(C.captionFiles(first, { voice: say('segunda vez'), song: [] }, {}).project), ['segunda vez']);
  const nothing = C.captionFiles(first, { voice: [], song: [] }, {});
  assert.equal(nothing.count, 0);
  assert.deepEqual(texts(nothing.project), ['primeira vez']);
});

test('what Whisper writes for sounds is not speech', () => {
  const left = text => C.onlySpeech(say(text)).map(word => word.w).join(' ');
  assert.equal(left('(upbeat music) Olá [Music] pessoal ♪ [MÚSICA TOCANDO].'), 'Olá pessoal');
  assert.equal(left('Olá (nunca fecha'), 'Olá (nunca fecha');
  assert.equal(left('a (b c d e f g h i j k l'), 'a (b c d e f g h i j k l');
});
