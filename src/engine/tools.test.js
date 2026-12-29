import test from 'node:test';
import assert from 'node:assert/strict';
import { duckKeys, findBeats, findSilences } from './analysis.js';
import { treated, untreated, NO_STEPS } from './processing.js';
import { curveAt, curveTable, parseCube } from './color.js';
import { cutPlan } from './exporter.js';
import { createProject, newClip, addClips, clipFromMedia } from '../core/project.js';

const levels = (seconds, level) => { const list = new Uint8Array(seconds * 100); for (let index = 0; index < seconds * 50; index += 1) { const value = level(index / 50); list[index * 2] = value * 255; list[index * 2 + 1] = Math.max(0, (20 * Math.log10(value + 1e-6) + 60) / 60 * 255); } return list; };

test('finds the silences and keeps a margin', () => {
  const sound = levels(10, time => (time > 3 && time < 5 ? 0.0005 : 0.3));
  const [range, ...rest] = findSilences(sound, 0, 10);
  assert.equal(rest.length, 0);
  assert.ok(Math.abs(range[0] - 3.13) < 0.05 && Math.abs(range[1] - 4.88) < 0.05, String(range));
});

test('finds the beats at 120 per minute', () => {
  const sound = levels(12, time => 0.1 + 0.8 * Math.exp(-12 * (time % 0.5)));
  const beats = findBeats(sound, 0, 12);
  assert.ok(beats.length >= 20 && beats.length <= 25, String(beats.length));
  beats.slice(2, -2).forEach(beat => assert.ok(Math.min(beat % 0.5, 0.5 - beat % 0.5) < 0.05, String(beat)));
});

test('music goes down while someone speaks', () => {
  let project = createProject();
  const [voice, song] = [{ id: 'v', type: 'video', duration: 10, name: 'v' }, { id: 's', type: 'audio', duration: 10, name: 's' }];
  project = addClips(addClips(project, [clipFromMedia(voice)]), [clipFromMedia(song)]);
  const music = project.clips.find(clip => clip.type === 'audio');
  const keys = duckKeys(project, music.id, [], new Map([['v', levels(10, time => (time > 4 && time < 6 ? 0.3 : 0.0001))]]));
  assert.deepEqual(keys.map(key => key.v), [100, 25, 25, 100]);
  assert.ok(Math.abs(keys[1].t - 4) < 0.1);
});

test('reversing and undoing it gives the same clip back, even after a cut', () => {
  const clip = newClip('video', { mediaId: 'a', in: 2, out: 8, kf: { x: [{ t: 3, v: 1, e: 'in' }, { t: 7, v: 5, e: 'out' }] } });
  const reversed = treated(clip, 'n', { ...NO_STEPS, reverse: true }, 6);
  assert.deepEqual([reversed.in, reversed.out, reversed.kf.x[0].t, reversed.kf.x[0].v], [0, 6, 1, 5]);
  const back = untreated({ ...reversed, in: 1 });
  assert.deepEqual([back.mediaId, back.in, back.out, back.kf.x[0].t], ['a', 2, 7, 3]);
});

test('curves pass through their points and LUT files are read', () => {
  const points = [[0, 0], [0.5, 0.8], [1, 1]];
  assert.ok(Math.abs(curveAt(points, 0.5) - 0.8) < 1e-9);
  assert.equal(curveTable({ all: points })[128 * 4 + 3], 255);
  const lut = parseCube(`TITLE "x"\nLUT_3D_SIZE 2\n${'0 0 0\n1 1 1\n'.repeat(4)}`);
  assert.equal(lut.size, 2); assert.equal(atob(lut.data).length, 24);
  assert.throws(() => parseCube('LUT_3D_SIZE 4\n0 0 0'));
});

test('exporting a stretch trims the sound at both ends', () => {
  const [part] = cutPlan([{ path: 'a', start: 1, duration: 8, speed: 2, at: 2, volume: [[0, 0], [4, 1]] }], 3, 5);
  assert.deepEqual([part.start, part.duration, part.at], [3, 4, 0]);
  assert.deepEqual(part.volume, [[0, 0.25], [2, 0.75]]);
});
