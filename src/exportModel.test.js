import test from 'node:test';
import assert from 'node:assert/strict';
import { createExportRequest } from './exportModel.js';
import { splitTimelineClip } from './timeline.js';

const media = [
  { id: 'v1', name: 'clip.mp4', type: 'video', sourcePath: 'C:/media/clip.mp4' },
  { id: 'a1', name: 'music.wav', type: 'audio', sourcePath: 'C:/media/music.wav' },
];
const clips = [
  { clipId: 'c1', mediaId: 'v1', name: 'clip.mp4', type: 'video', duration: 12, start: 0, end: 10 },
];

test('builds a Full HD 60 FPS MP4 request by default', () => {
  const result = createExportRequest(media, clips, 'C:/ffmpeg/bin/ffmpeg.exe', 'C:/out/video.mp4');
  assert.equal(result.ok, true);
  assert.equal(result.request.width, 1920);
  assert.equal(result.request.height, 1080);
  assert.equal(result.request.fps, 60);
  assert.equal(result.request.crf, 20);
});

test('rejects missing FFmpeg path', () => {
  const result = createExportRequest(media, clips, '', 'C:/out/video.mp4');
  assert.equal(result.ok, false);
  assert.match(result.reason, /ffmpeg/i);
});

test('rejects non-MP4 output path', () => {
  const result = createExportRequest(media, clips, 'ffmpeg.exe', 'C:/out/video.mov');
  assert.equal(result.ok, false);
  assert.match(result.reason, /mp4/i);
});

test('rejects an empty timeline', () => {
  const result = createExportRequest(media, [], 'ffmpeg.exe', 'video.mp4');
  assert.equal(result.ok, false);
  assert.match(result.reason, /vazia/i);
});

test('rejects clips without a permanent source path', () => {
  const result = createExportRequest([{ id: 'v1', name: 'clip.mp4', type: 'video' }], clips, 'ffmpeg.exe', 'video.mp4');
  assert.equal(result.ok, false);
  assert.match(result.reason, /caminho permanente/i);
});

test('rejects unsupported media types even when a valid visual clip exists', () => {
  const expandedMedia = [...media, { id: 'd1', name: 'file.bin', type: 'document', sourcePath: 'C:/media/file.bin' }];
  const mixedClips = [...clips, { clipId: 'c2', mediaId: 'd1', name: 'file.bin', type: 'document', duration: 5, start: 0, end: 5 }];
  const result = createExportRequest(expandedMedia, mixedClips, 'ffmpeg.exe', 'video.mp4');
  assert.equal(result.ok, false);
  assert.match(result.reason, /ainda não pode ser exportado/i);
});

test('rejects invalid clip ranges', () => {
  const badClips = [{ ...clips[0], start: 9, end: 9 }];
  const result = createExportRequest(media, badClips, 'ffmpeg.exe', 'video.mp4');
  assert.equal(result.ok, false);
  assert.match(result.reason, /duração inválida/i);
});

test('clamps custom export dimensions and frame rate at the native boundary', () => {
  const result = createExportRequest(media, clips, 'ffmpeg.exe', 'video.mp4', { width: 1280, height: 720, fps: 30 });
  assert.equal(result.ok, true);
  assert.equal(result.request.width, 1280);
  assert.equal(result.request.height, 720);
  assert.equal(result.request.fps, 30);
});

test('forwards subtitle and title cues to the native MP4 renderer', () => {
  const cues = [
    { id: 's1', mediaId: 'v1', start: 1, end: 3, text: 'Olá', kind: 'title' },
    { id: 's2', mediaId: 'v1', start: 4, end: 6, text: 'Tudo bem?', kind: 'subtitle' },
  ];
  const result = createExportRequest(media, clips, 'ffmpeg.exe', 'video.mp4', {}, cues);
  assert.equal(result.ok, true);
  assert.deepEqual(result.request.subtitles, cues);
});

test('rejects subtitle cues with invalid time ranges or empty text', () => {
  for (const cue of [
    { id: 'bad-time', mediaId: 'v1', start: 3, end: 2, text: 'Texto' },
    { id: 'empty-text', mediaId: 'v1', start: 1, end: 2, text: '  ' },
  ]) {
    const result = createExportRequest(media, clips, 'ffmpeg.exe', 'video.mp4', {}, [cue]);
    assert.equal(result.ok, false);
    assert.match(result.reason, /legendas ou títulos/i);
  }
});

test('accepts static overlay transforms and forwards them to the native renderer', () => {
  const transformed = [{ ...clips[0], overlayX: 70, overlayY: 30, overlayScale: 125, overlayOpacity: 80, overlayRotation: 12 }];
  const result = createExportRequest(media, transformed, 'ffmpeg.exe', 'video.mp4');
  assert.equal(result.ok, true);
  assert.equal(result.request.clips[0].overlayX, 70);
  assert.equal(result.request.clips[0].overlayY, 30);
  assert.equal(result.request.clips[0].overlayScale, 125);
  assert.equal(result.request.clips[0].overlayOpacity, 80);
  assert.equal(result.request.clips[0].overlayRotation, 12);
});

test('keeps export available for clips with default preview transforms and forwards warmth', () => {
  const defaults = [{ ...clips[0], overlayX: 50, overlayY: 50, overlayScale: 100, overlayOpacity: 100, overlayRotation: 0, colorWarmth: 0, keyframes: [] }];
  const result = createExportRequest(media, defaults, 'ffmpeg.exe', 'video.mp4');
  assert.equal(result.ok, true);
  assert.equal(result.request.clips[0].colorWarmth, 0);
});

test('forwards static color warmth to the native renderer', () => {
  const warmed = [{ ...clips[0], colorWarmth: 65 }];
  const result = createExportRequest(media, warmed, 'ffmpeg.exe', 'video.mp4');
  assert.equal(result.ok, true);
  assert.equal(result.request.clips[0].colorWarmth, 65);
});

test('rejects source ranges that start before zero or extend past media duration', () => {
  for (const range of [{ start: -0.1, end: 5 }, { start: 0, end: 12.1 }]) {
    const result = createExportRequest(media, [{ ...clips[0], ...range }], 'ffmpeg.exe', 'video.mp4');
    assert.equal(result.ok, false);
    assert.match(result.reason, /duração inválida/i);
  }
});

test('accepts a valid trimmed source range at the media boundaries', () => {
  const result = createExportRequest(media, [{ ...clips[0], start: 0, end: 12 }], 'ffmpeg.exe', 'video.mp4');
  assert.equal(result.ok, true);
});

test('includes static position, scale, opacity and rotation transforms in the native render request', () => {
  const transformed = [{
    ...clips[0],
    overlayX: 68,
    overlayY: 35,
    overlayScale: 125,
    overlayOpacity: 72,
    overlayRotation: 18,
  }];
  const result = createExportRequest(media, transformed, 'ffmpeg.exe', 'video.mp4');
  assert.equal(result.ok, true);
  assert.equal(result.request.clips[0].overlayX, 68);
  assert.equal(result.request.clips[0].overlayY, 35);
  assert.equal(result.request.clips[0].overlayScale, 125);
  assert.equal(result.request.clips[0].overlayOpacity, 72);
  assert.equal(result.request.clips[0].overlayRotation, 18);
});

test('sends animated keyframes to the renderer', () => {
  const keyframes = [{ time: 0, x: 50 }, { time: 2, x: 80 }];
  const result = createExportRequest(media, [{ ...clips[0], keyframes }], 'ffmpeg.exe', 'video.mp4');
  assert.equal(result.ok, true);
  assert.deepEqual(result.request.clips[0].keyframes, keyframes);
});

test('exports both halves of a clip that was split', () => {
  let id = 0;
  const { left, right } = splitTimelineClip({ ...clips[0], end: 12 }, 7, () => `s${++id}`);
  const result = createExportRequest([{ ...media[0], duration: 12 }], [left, right], 'ffmpeg.exe', 'video.mp4');
  assert.equal(result.ok, true, result.reason);
  assert.deepEqual(result.request.clips.map(clip => [clip.start, clip.end]), [[0, 7], [7, 12]]);
});

test('rejects a segment that ends after the real media duration', () => {
  const result = createExportRequest([{ ...media[0], duration: 12 }], [{ ...clips[0], start: 8, end: 14, duration: 6 }], 'ffmpeg.exe', 'video.mp4');
  assert.equal(result.ok, false);
  assert.match(result.reason, /duração inválida/i);
});

test('does not export five seconds of a video whose duration is still unknown', () => {
  const result = createExportRequest(media, [{ ...clips[0], duration: 5, end: 5, durationPending: true }], 'ffmpeg.exe', 'video.mp4');
  assert.equal(result.ok, false);
  assert.match(result.reason, /ainda não foi identificada/i);
});

test('leaves out captions that fall outside the exported segments', () => {
  const cue = { id: 's1', mediaId: 'v1', start: 11, end: 12, text: 'fora do corte', kind: 'subtitle' };
  const result = createExportRequest(media, clips, 'ffmpeg.exe', 'video.mp4', {}, [cue]);
  assert.equal(result.ok, true);
  assert.deepEqual(result.request.subtitles, []);
});

test('refuses to export media that is offline', () => {
  const result = createExportRequest([{ ...media[0], missing: true }], clips, 'ffmpeg.exe', 'video.mp4');
  assert.equal(result.ok, false);
  assert.match(result.reason, /não foi encontrado/i);
});
