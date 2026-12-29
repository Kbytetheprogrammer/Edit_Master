// Reading the sound of a file: silences, beats and automatic music volume.
import { engine } from '../api.js';
import { clipById, trackOf } from '../core/project.js';
import { clamp, durationOf, finite, localAt, sourceAt } from '../core/time.js';

export const READINGS = 50; // per second; each one has two bytes: peak and average level
const cache = new Map();

/** Sound levels of a file. Computed once per file. */
export function levelsOf(path) {
  if (!cache.has(path)) {
    const request = engine('peaks', { path }).then(bytes => new Uint8Array(bytes));
    request.catch(() => cache.delete(path));
    cache.set(path, request);
    if (cache.size > 60) cache.delete(cache.keys().next().value);
  }
  return cache.get(path);
}

export const decibelsAt = (levels, time) => (levels[Math.floor(time * READINGS) * 2 + 1] ?? 0) / 255 * 60 - 60;

/** Quiet stretches [from, to] of the source between two positions. */
export function findSilences(levels, from, to, { threshold = -38, minimum = 0.5, margin = 0.12 } = {}) {
  const ranges = [];
  let begin = null;
  const last = Math.min(to, levels.length / 2 / READINGS);
  for (let time = from; time <= last + 1e-6; time += 1 / READINGS) {
    const quiet = time < last && decibelsAt(levels, time + 0.001) < threshold;
    if (quiet && begin === null) begin = time;
    if (!quiet && begin !== null) {
      const head = begin <= from + 0.03 ? begin : begin + margin;
      const tail = time >= last - 0.03 ? time : time - margin;
      if (time - begin >= minimum && tail - head > 0.05) ranges.push([head, tail]);
      begin = null;
    }
  }
  return ranges;
}

/** Times of the beats of a song, following its tempo (dynamic programming, Ellis 2007). */
export function findBeats(levels, from, to) {
  const first = Math.floor(from * READINGS);
  const count = Math.min(Math.floor(to * READINGS), levels.length / 2) - first;
  if (count < READINGS) return [];
  const loud = index => levels[(first + index) * 2] / 255;
  const rise = Float32Array.from({ length: count }, (_, index) => (index ? Math.max(0, loud(index) - loud(index - 1)) : 0));
  const mean = rise.reduce((sum, value) => sum + value, 0) / count;
  const spread = Math.sqrt(rise.reduce((sum, value) => sum + (value - mean) ** 2, 0) / count);
  if (spread < 1e-4) return [];
  const flux = rise.map(value => (value - mean) / spread);
  let period = 25; let best = -Infinity;
  for (let lag = 15; lag <= 60; lag += 1) {
    let sum = 0;
    for (let index = lag; index < count; index += 1) sum += flux[index] * flux[index - lag];
    // People tap close to 120 beats a minute.
    const weight = Math.exp(-0.5 * (Math.log2(lag / 25) / 0.9) ** 2);
    if (sum * weight > best) { best = sum * weight; period = lag; }
  }
  const score = new Float32Array(count);
  const back = new Int32Array(count).fill(-1);
  for (let index = 0; index < count; index += 1) {
    let top = 0;
    for (let past = index - Math.round(period * 2); past <= index - Math.round(period / 2); past += 1) {
      if (past < 0) continue;
      const value = score[past] - 60 * Math.log((index - past) / period) ** 2;
      if (value > top) { top = value; back[index] = past; }
    }
    score[index] = flux[index] + top;
  }
  let position = count - 1;
  for (let index = Math.max(0, count - period * 2); index < count; index += 1) if (score[index] > score[position]) position = index;
  const beats = [];
  while (position >= 0) { beats.unshift((first + position) / READINGS); position = back[position]; }
  return beats;
}

/**
 * Keyframes that lower the music while someone speaks. `levels` maps media id → readings.
 * Returns the new `kf.volume` of the music clip.
 */
export function duckKeys(project, musicId, media, levels, { low = 25, threshold = -36, fade = 0.3, hold = 0.6 } = {}) {
  const music = clipById(project, musicId);
  const normal = finite(music.p?.volume, 100);
  const voices = project.clips.filter(clip => clip.id !== musicId && clip.mediaId && levels.has(clip.mediaId) && !clip.muted && !trackOf(project, clip)?.muted && !clip.music);
  const length = durationOf(music);
  const speaking = time => voices.some(clip => { const local = time - clip.start; return local >= 0 && local < durationOf(clip) && decibelsAt(levels.get(clip.mediaId), sourceAt(clip, local)) > threshold; });
  const ranges = [];
  for (let local = 0; local < length; local += 0.05) {
    if (!speaking(music.start + local)) continue;
    const last = ranges.at(-1);
    if (last && local - last[1] < hold + fade * 2) last[1] = local; else ranges.push([local, local]);
  }
  const keys = [];
  const put = (local, value) => { if (local >= 0 && local <= length) keys.push({ t: sourceAt(music, local), v: value, e: 'linear' }); };
  for (const [from, to] of ranges) {
    if (from - fade > 0) put(from - fade, normal);
    put(Math.max(0, from), normal * low / 100);
    put(Math.min(length, to + 0.1), normal * low / 100);
    if (to + 0.1 + fade < length) put(to + 0.1 + fade, normal);
  }
  return keys.length ? keys : undefined;
}

/** Biggest reading of each pixel column between two source positions, for the waveform. */
export function waveColumns(levels, clip, columns) {
  const result = new Uint8Array(columns);
  const length = durationOf(clip);
  let previous = sourceAt(clip, 0);
  for (let column = 0; column < columns; column += 1) {
    const next = sourceAt(clip, (column + 1) / columns * length);
    let peak = 0;
    for (let index = Math.floor(previous * READINGS); index <= Math.max(Math.floor(previous * READINGS), Math.floor(next * READINGS) - 1); index += 1) peak = Math.max(peak, levels[index * 2] || 0);
    result[column] = peak; previous = next;
  }
  return result;
}

export { clamp, localAt };
