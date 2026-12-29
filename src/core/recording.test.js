import { test } from 'node:test';
import assert from 'node:assert/strict';
import { targetOf, lineUp, ratioOf, visits, zoomKeys } from './recording.js';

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

test('the shortcut records the same thing the window of the recorder would', () => {
  const screens = [{ id: 0, x: 0, y: 0, w: 1366, h: 768, main: true }, { id: 1, x: 1366, y: 0, w: 1920, h: 1080 }];
  const windows = [{ id: 7, x: 10, y: 10, w: 800, h: 600 }, { id: 8, x: 0, y: 0, w: 500, h: 400 }];
  const of = options => targetOf({ screen: '', area: '', ...options }, { screens, windows }).target;
  assert.equal(of({ kind: 'screen' }).id, 0);
  assert.equal(of({ kind: 'screen', screen: '1' }).place.x, 1366);
  assert.equal(of({ kind: 'window' }).id, 7); // the one in front
  assert.deepEqual(of({ kind: 'area', screen: '1', area: '100,50,640,360' }).place, { x: 1466, y: 50, w: 640, h: 360 });
  assert.equal(of({ kind: 'area' }), null);
  assert.equal(of({ kind: 'area', area: '1000,0,800,600' }), null); // does not fit in this screen any more
  assert.equal(of({ kind: 'camera' }), null);
});
