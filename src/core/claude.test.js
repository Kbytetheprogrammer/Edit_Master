import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { changeClips, checkInput, describeProject, dress, localFile, setKeyframes } from './claude.js';
import * as P from './project.js';

const TOOLS = JSON.parse(readFileSync(new URL('./claudeTools.json', import.meta.url), 'utf8'));
const schema = name => TOOLS.find(tool => tool.name === name).inputSchema;
const start = () => { const clip = P.newClip('video', { mediaId: 'm1', name: 'a.mp4', in: 2, out: 8 }); return [P.addClips(P.createProject('Teste'), [clip], { time: 0 }), clip.id]; };

test('what arrives is checked against the tool', () => {
  assert.equal(checkInput(schema('add_media'), { media_id: 'a', at: 2 }), '');
  assert.match(checkInput(schema('add_media'), {}), /media_id is missing/);
  assert.match(checkInput(schema('add_media'), { media_id: 'a', at: -1 }), /out of range/);
  assert.match(checkInput(schema('add_media'), { media_id: 'a', other: 1 }), /not known/);
  assert.match(checkInput(schema('add_media'), { media_id: 'a', at: '1' }), /must be number/);
  assert.match(checkInput(schema('change_clips'), { ids: ['a'], params: { x: Number.NaN } }), /params\.x/);
  assert.match(checkInput(schema('change_clips'), JSON.parse('{"ids":["a"],"constructor":1}')), /not known/);
});

test('every tool has names in the three languages and a closed input', () => {
  for (const tool of TOOLS) { assert.equal(tool.title.length, 3); assert.ok(tool.description); assert.equal(tool.inputSchema.type, 'object'); }
});

test('changes a clip and refuses what does not exist', () => {
  const [project, id] = start();
  const next = changeClips(project, { ids: [id], params: { yaw: 30, opacity: 50 }, speed: 2, filter: null, animation_in: { id: 'turn3d', seconds: 0.5 } }, 0);
  const clip = P.clipById(next, id);
  assert.deepEqual([clip.p.yaw, clip.p.opacity, clip.speed, clip.animIn.id, clip.filter], [30, 50, 2, 'turn3d', undefined]);
  assert.throws(() => changeClips(project, { ids: ['nada'] }, 0), /There is no clip/);
  assert.throws(() => changeClips(project, { ids: [id], params: { nada: 1 } }, 0), /Unknown setting/);
  assert.throws(() => changeClips(project, { ids: [id], params: { 'text.size': 9 } }, 0), /has no "text"/);
  assert.throws(() => changeClips(project, { ids: [id], animation_in: { id: 'nada' } }, 0), /Unknown id/);
  assert.throws(() => changeClips(project, { ids: [id], text: 'x' }, 0), /not a text/);
});

test('keyframes use the time inside the clip and come back the same', () => {
  const [project, id] = start();
  const next = setKeyframes(project, { id, param: 'scale', keys: [{ time: 4, value: 150 }, { time: 0, value: 100, ease: 'linear' }] });
  assert.deepEqual(P.clipById(next, id).kf.scale.map(frame => [frame.t, frame.v]), [[2, 100], [6, 150]]);
  const told = describeProject(next, []).clips[0];
  assert.deepEqual(told.keyframes.scale.map(key => [key.time, key.value]), [[0, 100], [4, 150]]);
  assert.throws(() => setKeyframes(project, { id, param: 'scale', keys: [{ time: 40, value: 1 }] }), /lasts 6 s/);
  assert.equal(P.clipById(setKeyframes(next, { id, param: 'scale', keys: [] }), id).kf?.scale, undefined);
});

test('a locked track stays as it is', () => {
  const [project, id] = start();
  const locked = { ...project, tracks: project.tracks.map(track => ({ ...track, locked: true })) };
  assert.throws(() => changeClips(locked, { ids: [id], muted: true }, 0), /locked/);
});

test('texts enter dressed', () => {
  const clip = dress(P.textClip('Oi'), { seconds: 3, color: '#ff0000', params: { y: 30, 'text.size': 12 } });
  assert.deepEqual([clip.out, clip.text.color, clip.p.y, clip.text.size], [3, '#ff0000', 30, 12]);
  assert.throws(() => dress(P.textClip('Oi'), { color: 'red' }), /not a colour/);
});

test('only full paths of this computer', () => {
  assert.equal(localFile('"C:\\Users\\João\\a.mp4"'), 'C:\\Users\\João\\a.mp4');
  for (const path of ['\\\\servidor\\a.mp4', '//servidor/a.mp4', '\\/servidor/a.mp4', 'a.mp4', 'https://x/a.mp4', '\\\\?\\C:\\a.mp4']) assert.throws(() => localFile(path));
});
