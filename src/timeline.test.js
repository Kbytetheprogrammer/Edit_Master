import test from 'node:test';
import assert from 'node:assert/strict';
import { getClipSpeed, getRenderedDuration, getRulerTicks, getTimelineDuration, resolvePendingClips, splitTimelineClip } from './timeline.js';

const clip = { clipId: 'c1', mediaId: 'v1', type: 'video', duration: 20, start: 0, end: 20 };

test('splitting keeps both halves inside the original source range', () => {
  let id = 0;
  const { ok, left, right } = splitTimelineClip(clip, 12, () => `n${++id}`);
  assert.equal(ok, true);
  assert.deepEqual([left.start, left.end, left.duration], [0, 12, 12]);
  assert.deepEqual([right.start, right.end, right.duration], [12, 20, 8]);
});

test('speed changes how long a clip takes on the timeline, except for images', () => {
  assert.equal(getRenderedDuration({ ...clip, playbackSpeed: 2 }), 10);
  assert.equal(getRenderedDuration({ ...clip, playbackSpeed: 0.5 }), 40);
  assert.equal(getClipSpeed({ ...clip, type: 'image', playbackSpeed: 2 }), 1);
});

test('parallel audio does not add to the length of the montage', () => {
  const audio = { clipId: 'a', mediaId: 'a1', type: 'audio', duration: 50, start: 0, end: 50 };
  assert.equal(getTimelineDuration([clip, audio]), 20);
  assert.equal(getTimelineDuration([audio]), 50);
  assert.equal(getTimelineDuration([]), 0);
});

test('pending clips receive the real media duration and resolved ones are untouched', () => {
  const pending = { ...clip, duration: 5, end: 5, durationPending: true };
  const [resolved, same] = resolvePendingClips([pending, clip], new Map([['v1', 33]]));
  assert.deepEqual([resolved.duration, resolved.end, resolved.durationPending], [33, 33, false]);
  assert.equal(same, clip);
  assert.equal(resolvePendingClips([pending], new Map())[0], pending);
});

test('ruler marks follow the pixel scale and stay limited on long timelines', () => {
  assert.deepEqual(getRulerTicks(30, 18), [0, 5, 10, 15, 20, 25, 30]);
  assert.deepEqual(getRulerTicks(5, 72), [0, 1, 2, 3, 4, 5]);
  assert.ok(getRulerTicks(6 * 3600, 18).length <= 401);
});
