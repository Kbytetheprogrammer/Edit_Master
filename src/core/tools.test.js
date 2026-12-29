import assert from 'node:assert/strict';
import test from 'node:test';
import * as P from './project.js';
import { alignSound, makeMulticam, switchAngle } from './multicam.js';
import { HANDLES, durationOf, ease, endOf, keyValue } from './time.js';
import { sceneAt } from './scene.js';

const video = (id, start, length, track, fields = {}) => P.newClip('video', { id, mediaId: `m-${id}`, start, out: length, track, ...fields });
const near = (a, b, reach = 1e-3) => assert.ok(Math.abs(a - b) <= reach, `${a} ≠ ${b}`);

test('hand-made curves start and end in place, match the ready ones and may pass the target', () => {
  for (const [name, handles] of Object.entries(HANDLES)) for (let x = 0; x <= 1; x += 0.1) near(ease(handles, x), ease(name, x), 0.03);
  assert.equal(ease([0.3, 1.8, 0.6, 1.2], 0), 0); assert.equal(ease([0.3, 1.8, 0.6, 1.2], 1), 1);
  assert.ok(ease([0.3, 1.8, 0.6, 1.2], 0.6) > 1.05);
  near(keyValue([{ t: 0, v: 0, e: HANDLES.linear }, { t: 2, v: 100 }], 1, 0), 50, 0.1);
});

test('keyframes move between their neighbours and slipping keeps the cut', () => {
  let project = P.createProject(); const main = P.mainTrack(project).id;
  project = P.tidy(null, { ...project, clips: [video('a', 0, 4, main, { in: 2, out: 6, kf: { x: [{ t: 2, v: 0, e: 'linear' }, { t: 4, v: 10, e: 'linear' }, { t: 5, v: 0, e: 'linear' }] } }), video('b', 4, 3, main)] });
  const moved = P.clipById(P.moveKey(project, 'a', 'x', 1, { t: 9, v: 9999 }), 'a').kf.x;
  near(moved[1].t, 4.98); assert.ok(moved[1].v < 9999);
  assert.deepEqual(P.clipById(P.easeKey(project, 'a', 'x', 0, [0, 0, 1, 1]), 'a').kf.x[0].e, [0, 0, 1, 1]);
  const slipped = P.slipClip(project, 'a', 3, 8);
  const clip = P.clipById(slipped, 'a');
  assert.deepEqual([clip.in, clip.out, clip.start, clip.kf.x[0].t], [4, 8, 0, 4]);
  assert.equal(P.clipById(slipped, 'b').start, 4);
  assert.equal(P.clipById(P.slipClip(project, 'a', -9, 8), 'a').in, 0);
});

test('the inside of a compound clip is edited apart and put back', () => {
  let project = P.createProject(); const main = P.mainTrack(project).id;
  project = P.tidy(null, { ...project, clips: [video('a', 0, 4, main), video('b', 4, 3, main), video('c', 7, 2, main)] });
  const made = P.makeCompound(project, ['a', 'b'], 'Composto');
  let inside = P.innerProject(made.project, made.id);
  assert.equal(inside.clips.length, 2); assert.ok(P.mainTrack(inside).main);
  inside = P.addClips(P.removeClips(inside, ['b']), [video('d', 4, 5)], { time: 4 });
  const back = P.foldInner(made.project, made.id, inside);
  near(durationOf(P.clipById(back, made.id)), 9); near(P.clipById(back, 'c').start, 9);
  assert.equal(sceneAt(back, 5, new Map())[0].inner[0].id, inside.clips.find(clip => clip.mediaId === 'm-d').id);
  assert.equal(P.foldInner(made.project, made.id, { ...inside, clips: [] }).clips.length, 1);
  const cut = P.trimClip(made.project, made.id, 'end', 2, 7);
  near(durationOf(P.clipById(P.foldInner(cut, made.id, inside), made.id)), 2);
});

test('two recordings of the same moment line up by sound', () => {
  let seed = 7; const random = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const scene = Float32Array.from({ length: 50 * 40 }, () => (random() < 0.06 ? 0.4 + random() * 0.6 : random() * 0.08));
  for (let index = 1; index < scene.length; index += 1) scene[index] = Math.max(scene[index], scene[index - 1] * 0.8);
  const record = (from, to, gain) => { const levels = new Uint8Array((to - from) * 2); for (let index = from; index < to; index += 1) { const value = Math.min(255, scene[index] * gain * 255 + random() * 12); levels[(index - from) * 2] = value; levels[(index - from) * 2 + 1] = value * 0.7; } return levels; };
  const { offset, trust } = alignSound(record(300, 1500, 0.9), record(100, 1400, 0.4));
  near(offset, 4, 0.05); assert.ok(trust > 6, `${trust}`);
  near(alignSound(record(100, 1400, 0.4), record(300, 1500, 0.9)).offset, -4, 0.05);
  // Twenty minutes of recording take the rough path first.
  const long = new Uint8Array(50 * 1200 * 2); long.set(record(100, 1400, 0.6), 50 * 700 * 2);
  near(alignSound(record(300, 1500, 0.9), long).offset, 704, 0.05);
  assert.ok(alignSound(record(0, 600, 1), record(1000, 1600, 1)).trust < trust);
});

test('changing camera cuts at the cursor, keeps the moment and joins what is the same again', () => {
  const project = P.createProject(); const main = P.mainTrack(project).id;
  const start = P.tidy(null, { ...project, clips: [video('a', 0, 20, main), video('b', 20, 12, main)] });
  const angles = [{ mediaId: 'm-a', name: 'a', offset: 0, duration: 20 }, { mediaId: 'm-b', name: 'b', offset: -3, duration: 12 }];
  const { project: joined, id } = makeMulticam(start, ['a', 'b'], angles, 0);
  assert.equal(joined.clips.length, 2);
  assert.equal(switchAngle(joined, id, 1, 1), joined, 'the second camera had not started');
  const cut = switchAngle(joined, id, 5, 1);
  const row = P.clipsOn(cut, P.mainTrack(cut).id);
  // The second camera filmed from 3 to 15 seconds of the first one.
  assert.deepEqual(row.map(clip => [clip.mediaId, +clip.start.toFixed(2), +clip.in.toFixed(2), +endOf(clip).toFixed(2)]), [['m-a', 0, 0, 5], ['m-b', 5, 2, 15], ['m-a', 15, 15, 20]]);
  const undone = switchAngle(cut, row[1].id, 5, 0);
  assert.equal(P.clipsOn(undone, P.mainTrack(undone).id).length, 1);
  near(endOf(P.clipsOn(undone, P.mainTrack(undone).id)[0]), 20);
});

test('finds hesitations without taking real words', async () => {
  const { findFillers } = await import('./fillers.js');
  const read = (text, language) => { const words = text.split(' ').map((w, index) => ({ w, s: index * 0.5, e: index * 0.5 + 0.4 })); return findFillers(words, language).map(index => words[index].w).join(' '); };
  assert.equal(read('Hum, eu eu acho que é... o vídeo ficou ééé bom', 'pt'), 'Hum, eu é... ééé');
  assert.equal(read('A Ana e o Hugo têm um amigo em Hanói, é bom, não não', 'pt'), '');
  assert.equal(read('Um, so uh I I think an umbrella', 'en'), 'Um, uh I');
});

test('the problem report hides folders and fits an address', async () => {
  const { makeReport, reportAddress, withoutPrivate } = await import('./report.js');
  assert.equal(withoutPrivate('Falhou em C:\\Users\\Fulano de Tal\\Vídeos\\meu video.mp4: erro'), 'Falhou em …/meu video.mp4: erro');
  assert.equal(withoutPrivate('/home/fulano/a/b.mp4 eu@site.com'), '…/b.mp4 (e-mail)');
  const body = makeReport('Travou', { version: '0.9.7', errors: ['D:\\Projetos\\x.emproj', 'a'.repeat(4000)] });
  assert.ok(!body.includes('Projetos'));
  const { address, whole } = reportAddress('Travou', body);
  assert.ok(address.length <= 1900 && !whole); assert.ok(reportAddress('a', 'b').whole);
});

test('matching colours moves one picture towards the other', async () => {
  const { colorOf, matchWheels } = await import('../engine/scopes.js');
  const flat = (r, g, b) => { const data = new Uint8ClampedArray(400); for (let i = 0; i < 400; i += 4) { const shade = 0.5 + i / 400; data[i] = r * shade; data[i + 1] = g * shade; data[i + 2] = b * shade; data[i + 3] = 255; } return data; };
  const wheels = matchWheels(colorOf(flat(90, 90, 90)), colorOf(flat(140, 90, 60)));
  assert.ok(wheels.wheels.lift.concat(wheels.wheels.gain).every(Number.isFinite)); assert.ok(wheels.wheels.gain[0] > 0);
});
