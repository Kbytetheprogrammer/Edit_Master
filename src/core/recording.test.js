import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lineUp, ratioOf, visits, zoomKeys } from './recording.js';

test('files that began at different moments start together', () => {
  assert.deepEqual(lineUp([{ began: 1000, duration: 10 }, { began: 1400, duration: 9 }, { began: 900, duration: 30 }]), [{ in: 0.4, out: 10 }, { in: 0, out: 9 }, { in: 0.5, out: 10.1 }]);
});
test('clicks close in time are one visit', () => {
  const found = visits([[1, 0.2, 0.2], [2, 0.8, 0.2], [9, 0.5, 0.5]]);
  assert.equal(found.length, 2); assert.equal(found[0].points.length, 2); assert.equal(found[1].from, 8.5);
});
test('the zoom goes in, follows the clicks inside the picture and comes back', () => {
  const kf = zoomKeys([[2, 0.05, 0.5], [3.5, 0.95, 0.5]], { from: 0, to: 10, media: { width: 1920, height: 1080 }, canvas: { ratio: '16:9', height: 1080 }, strength: 2 });
  assert.equal(kf.scale[0].v, 100); assert.equal(kf.scale.at(-1).v, 100); assert.ok(kf.scale.some(key => key.v === 200));
  // Never shows what is outside the recording.
  assert.equal(Math.max(...kf.x.map(key => key.v)), 50); assert.equal(Math.min(...kf.x.map(key => key.v)), -50);
  for (const name of ['scale', 'x', 'y']) assert.ok(kf[name].every((key, index, all) => !index || key.t > all[index - 1].t), name);
  assert.equal(zoomKeys([], { from: 0, to: 1, media: { width: 16, height: 9 }, canvas: { ratio: '16:9', height: 1080 } }), null);
});
test('a recording near the end of the clip keeps the times in order', () => {
  const kf = zoomKeys([[9.5, 0.5, 0.5]], { from: 0, to: 10, media: { width: 1920, height: 1080 }, canvas: { ratio: '16:9', height: 1080 } });
  assert.ok(kf.scale.every((key, index, all) => key.t <= 10 && (!index || key.t > all[index - 1].t)));
  assert.equal(ratioOf(1080, 1920, ['16:9', '9:16', '1:1']), '9:16');
});
