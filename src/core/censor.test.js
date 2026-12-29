import test from 'node:test';
import assert from 'node:assert/strict';
import * as P from './project.js';
import { addCovers, coverClips, onFrame, thin } from './censor.js';
import { endOf } from './time.js';

const media = { id: 'm', type: 'video', width: 1920, height: 1080, duration: 10 };
const start = () => { const project = P.addClips(P.createProject('x'), [{ ...P.newClip('video', { name: 'v', in: 2, out: 8, speed: 2 }), mediaId: 'm' }]); return [P.addClips(project, [P.textClip('oi')], { time: 0 }), project.clips[0].id]; };

test('a spot of the picture lands where the clip shows it', () => {
  const clip = { ...P.newClip('video', { in: 0, out: 5 }), p: { x: 10, scale: 200 } };
  const spot = onFrame(clip, media, { width: 1920, height: 1080 }, 1, { x: 0.75, y: 0.5, w: 0.1, h: 0.2 });
  assert.ok(Math.abs(spot.x - 1.1) < 1e-9 && Math.abs(spot.y - 0.5) < 1e-9 && Math.abs(spot.w - 0.2) < 1e-9);
  assert.ok(Math.abs(onFrame({ ...clip, p: { rotation: 90 } }, media, { width: 1920, height: 1080 }, 1, { x: 1, y: 0.5, w: 0.1, h: 0.1 }).y - (0.5 + 960 / 1080)) < 1e-9);
  assert.ok(Math.abs(onFrame({ ...clip, p: {}, flipH: true }, media, { width: 1920, height: 1080 }, 1, { x: 0.2, y: 0.5, w: 0.1, h: 0.1 }).x - 0.8) < 1e-9);
});
test('covers follow the clip in its own speed and stay under the texts', () => {
  const [project, id] = start(); const clip = P.clipById(project, id);
  const points = [[4, 0.2], [5, 0.4], [6, 0.6]].map(([time, x]) => ({ time, x, y: 0.5, w: 0.1, h: 0.2 }));
  const covers = coverClips(project, clip, media, [{ points }, { points: points.map(point => ({ ...point, x: 0.9 })) }], { look: 'pixel', amount: 80 });
  assert.equal(covers.length, 2); assert.ok(Math.abs(covers[0].start - 1) < 1e-9 && Math.abs(endOf(covers[0]) - 2) < 1e-9);
  assert.deepEqual(covers[0].kf.x.map(key => [key.t, Math.round(key.v)]), [[0, -30], [1, 10]]);
  const next = addCovers(project, id, covers); const order = next.tracks.filter(track => track.kind === 'visual').map(track => next.clips.find(item => item.track === track.id)?.type);
  assert.deepEqual(order, ['video', 'adjust', 'adjust', 'text']);
});
test('straight walks need only two marks', () => {
  assert.equal(thin(Array.from({ length: 50 }, (_, t) => ({ t, v: t * 2 })), 0.3).length, 2);
  assert.equal(thin([[0, 0], [1, 5], [2, 0]].map(([t, v]) => ({ t, v })), 0.3).length, 3);
});
