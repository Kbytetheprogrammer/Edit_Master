// Several recordings of the same moment. The clip on the main track shows one camera and carries
// the list of all of them: { id, sound, angles: [{ mediaId, name, offset, duration }] }, where
// `offset` is where the shared moment zero falls inside each file. Changing camera only changes
// which file the clip reads, so the monitor and the export need nothing new.
import * as P from './project.js';
import { MIN_CLIP, durationOf, endOf, sourceAt } from './time.js';

const RATE = 50;

/** How the loudness rises and falls: the same clap or word looks alike in every recording. */
function rhythm(levels) {
  const count = Math.floor(levels.length / 2);
  const values = new Float32Array(count);
  for (let index = 1; index < count; index += 1) values[index] = Math.max(0, levels[index * 2] - levels[index * 2 - 2]) / 255 + Math.max(0, levels[index * 2 + 1] - levels[index * 2 - 1]) / 255;
  const mean = values.reduce((sum, value) => sum + value, 0) / Math.max(1, count);
  return values.map(value => value - mean);
}

/**
 * Find how many seconds of `other` pass before the first moment of `base` (may be negative).
 * Both are the readings of `levelsOf`. `trust` is how much the best place stands out from the rest.
 */
export function alignSound(base, other, { overlap = 2 } = {}) {
  const [a, b] = [rhythm(base), rhythm(other)];
  const least = Math.min(overlap * RATE, a.length / 2, b.length / 2);
  // Long recordings are compared roughly first, and in detail only around the best places.
  const rough = Math.max(1, Math.ceil(Math.max(a.length, b.length) / 12_000));
  const thin = values => (rough === 1 ? values : Float32Array.from({ length: Math.floor(values.length / rough) }, (_, index) => { let sum = 0; for (let step = 0; step < rough; step += 1) sum += values[index * rough + step]; return sum; }));
  const compare = (x, y, shift, second) => {
    const [from, to] = [Math.max(0, -shift), Math.min(x.length, y.length - shift)];
    let [sum, left, right] = [0, 1e-9, 1e-9];
    for (let index = from; index < to; index += 1) { const [p, q] = [x[index], y[index + shift]]; sum += p * q; left += p * p; right += q * q; }
    // A short overlap can match by luck, so it counts less.
    return sum / Math.sqrt(left * right) * Math.min(1, Math.max(0, to - from) / (8 * second)) ** 0.25;
  };
  const [ta, tb] = [thin(a), thin(b)];
  const scores = []; const edge = Math.ceil(least / rough);
  for (let shift = -(ta.length - edge); shift <= tb.length - edge; shift += 1) scores.push([compare(ta, tb, shift, RATE / rough), shift]);
  const mean = scores.reduce((sum, [value]) => sum + value, 0) / scores.length;
  const spread = Math.sqrt(scores.reduce((sum, [value]) => sum + (value - mean) ** 2, 0) / scores.length) || 1;
  const best = [...scores].sort((x, y) => y[0] - x[0]).slice(0, rough === 1 ? 1 : 6);
  let found = { shift: 0, score: -Infinity };
  for (const [, place] of best) for (let shift = place * rough - (rough - 1) * 2; shift <= place * rough + (rough - 1) * 2; shift += 1) { const score = compare(a, b, shift, RATE); if (score > found.score) found = { shift, score }; }
  return { offset: found.shift / RATE, trust: (best[0][0] - mean) / spread };
}

/** Join synchronised clips in one, with the sound of a single recording on its own track. */
export function makeMulticam(project, ids, angles, sound) {
  const chosen = project.clips.filter(clip => ids.includes(clip.id));
  const start = Math.min(...chosen.map(clip => clip.start));
  // The first camera leads: its cut decides how long the clip is.
  const first = angles[0];
  const lead = chosen.find(clip => clip.mediaId === first.mediaId);
  const [from, to] = [lead.in - first.offset, lead.out - first.offset];
  const id = P.uid();
  const multi = { id, sound, angles };
  const picture = P.newClip('video', { mediaId: first.mediaId, name: first.name, in: from + first.offset, out: to + first.offset, muted: true, multi, angle: 0, start });
  const voice = P.newClip('audio', { mediaId: angles[sound].mediaId, name: angles[sound].name, in: Math.max(0, from + angles[sound].offset), out: Math.min(angles[sound].duration, to + angles[sound].offset), multiSound: id });
  const late = Math.max(0, -(from + angles[sound].offset));
  let next = P.tidy(project, { ...project, clips: project.clips.filter(clip => !chosen.includes(clip)) });
  next = P.addClips(next, [picture], { time: start });
  const placed = P.clipById(next, picture.id);
  next = P.addClips(next, [voice], { time: placed.start + late });
  return { project: next, id: picture.id };
}

/** Hear another recording. The pieces of sound keep their place in the film. */
export function changeSound(project, id, index) {
  const { angles, sound } = project.clips.find(clip => clip.multi?.id === id).multi;
  const move = angles[index].offset - angles[sound].offset;
  const clips = project.clips.map(clip => {
    if (clip.multi?.id === id) return { ...clip, multi: { ...clip.multi, sound: index } };
    if (clip.multiSound !== id) return clip;
    const [from, to] = [Math.max(0, clip.in + move), Math.min(angles[index].duration, clip.out + move)];
    if (to - from < MIN_CLIP) return clip;
    return { ...clip, mediaId: angles[index].mediaId, name: angles[index].name, in: from, out: to, start: clip.start + (from - clip.in - move) / (clip.speed || 1), original: undefined };
  });
  return P.tidy(project, { ...project, clips });
}

const momentOf = (clip, source) => source - clip.multi.angles[clip.angle].offset;
export const coversAngle = (clip, index, source) => { const angle = clip.multi.angles[index]; const at = momentOf(clip, source) + angle.offset; return at >= -0.02 && at <= angle.duration - MIN_CLIP; };

function turnTo(clip, index) {
  const [old, angle] = [clip.multi.angles[clip.angle], clip.multi.angles[index]];
  const move = angle.offset - old.offset;
  return { ...clip, mediaId: angle.mediaId, name: angle.name, angle: index, in: Math.max(0, clip.in + move), out: clip.out + move, kf: clip.kf && Object.fromEntries(Object.entries(clip.kf).map(([name, frames]) => [name, frames.map(frame => ({ ...frame, t: frame.t + move }))])) };
}

/** From `time` on, show another camera, until the next cut or until that camera stopped filming. */
export function switchAngle(project, id, time, index) {
  const clip = P.clipById(project, id);
  if (!clip?.multi || clip.angle === index || time < clip.start - 0.001 || time >= endOf(clip) || !coversAngle(clip, index, sourceAt(clip, time - clip.start))) return project;
  let next = project; let target = id;
  if (time > clip.start + MIN_CLIP * 2) { next = P.splitClip(next, id, time); target = next.clips.find(item => item.start >= time - 1e-6 && item.multi?.id === clip.multi.id && Math.abs(item.start - time) < 1e-3 && item.id !== id)?.id; }
  if (!target) return project;
  const piece = P.clipById(next, target);
  const angle = clip.multi.angles[index];
  const last = momentOf(piece, piece.out) + angle.offset;
  if (last > angle.duration + 0.01) { const stop = piece.start + durationOf(piece) * (angle.duration - (momentOf(piece, piece.in) + angle.offset)) / (piece.out - piece.in); next = P.splitClip(next, target, stop); }
  next = { ...next, clips: next.clips.map(item => (item.id === target ? turnTo(item, index) : item)) };
  return joinSame(next, target);
}

/** Two neighbours with the same camera, one going on from the other, become one clip again. */
function joinSame(project, id) {
  let next = project;
  for (const side of [P.previousNeighbour, P.nextNeighbour]) {
    const clip = P.clipById(next, id); const other = side(next, clip);
    if (!other || other.multi?.id !== clip.multi.id || other.angle !== clip.angle || other.speed !== clip.speed || other.curve || clip.curve) continue;
    const [left, right] = other.start < clip.start ? [other, clip] : [clip, other];
    if (Math.abs(left.out - right.in) > 0.02 || right.transition) continue;
    next = { ...next, clips: next.clips.filter(item => item !== other).map(item => (item === clip ? { ...clip, start: left.start, in: left.in, out: right.out, transition: left.transition, animIn: left.animIn, animOut: right.animOut } : item)) };
  }
  return next;
}
