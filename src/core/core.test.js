import test from 'node:test';
import assert from 'node:assert/strict';
import { durationOf, endOf, localAt, sourceAt, putKey, keyValue } from './time.js';
import * as P from './project.js';
import { sceneAt, audioPlan } from './scene.js';
import { textClip } from './project.js';

const media = [{ id: 'a', name: 'a', type: 'video', duration: 10, hasAudio: true, path: '/a' }, { id: 'b', name: 'b', type: 'video', duration: 4, path: '/b' }, { id: 'm', name: 'm', type: 'audio', duration: 20, hasAudio: true, path: '/m' }];
const close = (a, b, e = 1e-6) => assert.ok(Math.abs(a - b) < e, `${a} ≠ ${b}`);
const start = () => P.addClips(P.addClips(P.createProject(), [P.clipFromMedia(media[0])]), [P.clipFromMedia(media[1])], { time: 99 });

test('speed curve: position and time are inverses and survive a split', () => {
  const clip = P.newClip('video', { in: 2, out: 8, curve: [{ p: 0, v: 1 }, { p: 0.5, v: 4 }, { p: 1, v: 0.5 }] });
  for (const local of [0, 0.4, 1, durationOf(clip)]) close(localAt(clip, sourceAt(clip, local)), local);
  let project = { ...P.createProject(), magnet: false };
  project = { ...project, clips: [{ ...clip, track: project.tracks[0].id }] };
  const cut = P.splitClip(project, clip.id, 1.1);
  close(cut.clips.reduce((sum, item) => sum + durationOf(item), 0), durationOf(clip));
  close(sourceAt(cut.clips[1], 0.3), sourceAt(clip, 1.4), 1e-4);
});

test('the main track stays without holes', () => {
  let project = start();
  const [a, b] = P.clipsOn(project, P.mainTrack(project).id);
  assert.deepEqual([a.start, b.start], [0, 10]);
  project = P.trimClip(project, a.id, 'end', 6, 10);
  close(P.clipById(project, b.id).start, 6);
  project = P.trimClip(project, a.id, 'start', 2, 10);
  close(P.clipById(project, a.id).in, 2);
  close(P.clipById(project, b.id).start, 4);
  project = P.moveClips(project, [b.id], -4);
  assert.deepEqual(P.clipsOn(project, P.mainTrack(project).id).map(clip => clip.id), [b.id, a.id]);
  close(P.clipById(project, a.id).start, 4);
  project = P.removeClips(project, [b.id]);
  close(P.clipById(project, a.id).start, 0);
});

test('what is above follows the clip under it', () => {
  let project = start();
  const [a, b] = P.clipsOn(project, P.mainTrack(project).id);
  project = P.addClips(project, [textClip('oi')], { time: 11 });
  const text = project.clips.find(clip => clip.type === 'text');
  project = P.trimClip(project, a.id, 'end', 5, 10);
  close(P.clipById(project, text.id).start, 6);
  assert.notEqual(P.clipById(project, text.id).track, P.clipById(project, b.id).track);
});

test('clips never overlap on one track', () => {
  let project = start();
  for (let index = 0; index < 4; index += 1) project = P.addClips(project, [textClip(`t${index}`)], { time: index });
  for (const track of project.tracks) {
    const row = P.clipsOn(project, track.id);
    row.slice(1).forEach((clip, index) => assert.ok(clip.start >= endOf(row[index]) - 0.002));
  }
});

test('a transition mixes two clips around the cut and dies with its neighbour', () => {
  let project = start();
  const [a, b] = P.clipsOn(project, P.mainTrack(project).id);
  project = P.updateClips(project, [b.id], { transition: { id: 'fade', d: 1 } });
  const limits = new Map(media.map(item => [item.id, item.duration]));
  const [layer] = sceneAt(project, 10, limits);
  close(layer.share, 0.5);
  assert.equal(layer.from.id, a.id);
  assert.ok(layer.from.source < 10);
  assert.equal(sceneAt(project, 9.4, limits)[0].id, a.id);
  assert.equal(P.clipById(P.removeClips(project, [a.id]), b.id).transition, undefined);
});

test('compound clip keeps the picture and can be undone', () => {
  let project = P.addClips(start(), [textClip('oi')], { time: 2 });
  const total = P.projectEnd(project);
  const made = P.makeCompound(project, project.clips.map(clip => clip.id), 'grupo');
  assert.equal(made.project.clips.length, 1);
  close(P.projectEnd(made.project), total);
  assert.equal(sceneAt(made.project, 3, new Map())[0].inner.length, 2);
  const back = P.breakCompound(made.project, made.id);
  assert.equal(back.clips.length, 3);
  close(P.projectEnd(back), total);
});

test('removing stretches of speech closes the holes', () => {
  let project = start();
  const [a] = P.clipsOn(project, P.mainTrack(project).id);
  project = P.removeSourceRanges(project, a.id, [[2, 3], [5, 7]]);
  close(P.projectEnd(project), 11);
  assert.equal(P.clipsOn(project, P.mainTrack(project).id).length, 4);
});

test('keyframes are put, read and moved', () => {
  let frames = putKey(putKey([], 0, 0, 'linear'), 2, 10);
  close(keyValue(frames, 1, 0), 5);
  let project = start();
  const a = project.clips[0];
  project = P.toggleKey(project, a.id, ['x'], 0);
  project = P.setParams(project, [a.id], { x: 40 }, 2);
  assert.equal(P.clipById(project, a.id).kf.x.length, 2);
  project = P.toggleKey(P.toggleKey(project, a.id, ['x'], 0), a.id, ['x'], 2);
  assert.equal(P.clipById(project, a.id).kf, undefined);
  assert.equal(P.clipById(project, a.id).p.x, 40);
});

test('the sound plan follows speed, fades and mute', () => {
  let project = start();
  const a = project.clips[0];
  project = P.updateClips(project, [a.id], { speed: 2, fadeIn: 1 });
  let [segment] = audioPlan(project, media);
  assert.equal(segment.speed, 2);
  assert.deepEqual(segment.volume, [[0, 0], [1, 1], [5, 1]]);
  project = P.updateClips(project, [a.id], { muted: true });
  assert.equal(audioPlan(project, media).length, 0);
});

test('projects from 0.9.1 open with the same order, look and captions', () => {
  const project = P.migrateProject({ name: 'Velho', clips: [
    { clipId: '1', mediaId: 'a', type: 'video', name: 'a', start: 1, end: 5, duration: 4, playbackSpeed: 2, colorContrast: 120, audioGain: 0.5, overlayX: 75, keyframes: [{ time: 1, scale: 100 }, { time: 3, scale: 150 }] },
    { clipId: '2', mediaId: 'b', type: 'video', name: 'b', start: 0, end: 4, duration: 4 },
    { clipId: '3', mediaId: 'm', type: 'audio', name: 'm', start: 0, end: 20, duration: 20 }],
    subtitles: [{ mediaId: 'a', start: 2, end: 4, text: 'olá', kind: 'subtitle' }] });
  const clip = P.clipById(project, '1');
  close(durationOf(clip), 2);
  close(P.clipById(project, '2').start, 2);
  assert.equal(clip.p.contrast, 20); assert.equal(clip.p.volume, 50); assert.equal(clip.p.x, 30);
  assert.equal(clip.kf.scale.length, 2);
  const cue = project.clips.find(item => item.caption);
  close(cue.start, 0.5); close(durationOf(cue), 1);
  assert.equal(P.clipById(project, '3').start, 0);
});

test('locked tracks do not change', () => {
  let project = start();
  project = { ...project, tracks: project.tracks.map(track => ({ ...track, locked: true })) };
  assert.equal(P.removeClips(project, [project.clips[0].id]).clips.length, 2);
  assert.equal(P.moveClips(project, [project.clips[0].id], 5), project);
});
