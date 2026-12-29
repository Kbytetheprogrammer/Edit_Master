// Copies of a clip with treatments that cannot be done live: reverse, stabilisation,
// fluid slow motion, noise reduction, normalisation and voice effects.
import { longJob } from '../api.js';
import { uid } from '../core/project.js';
import { finite } from '../core/time.js';

export const NO_STEPS = { reverse: false, stabilize: 0, smooth: 0, clean: 0, denoise: false, normalize: false, voice: '' };
export const stepsOf = clip => ({ ...NO_STEPS, ...clip.original?.steps });
export const hasSteps = steps => Object.entries(NO_STEPS).some(([name, base]) => (steps[name] ?? base) !== base);

const mapKeys = (kf, move, flip) => kf && Object.fromEntries(Object.entries(kf).map(([name, frames]) => {
  const list = frames.map((frame, index) => ({ ...frame, t: move(frame.t), e: flip ? frames[index - 1]?.e || frame.e : frame.e }));
  return [name, flip ? list.reverse() : list];
}));

/** The same clip pointing again to the untreated file, with the present cut. */
export function untreated(clip) {
  if (!clip.original) return clip;
  const { mediaId, in: from, out: to, steps } = clip.original;
  const flip = steps.reverse;
  const move = time => (flip ? to - time : from + time);
  return {
    ...clip, mediaId, in: move(flip ? clip.out : clip.in), out: move(flip ? clip.in : clip.out), kf: mapKeys(clip.kf, move, flip),
    curve: flip && clip.curve ? clip.curve.map(point => ({ p: 1 - point.p, v: point.v })).reverse() : clip.curve, original: undefined,
  };
}

/** Pure part: how the clip looks once its copy is ready. */
export function treated(clip, mediaId, steps, length) {
  const base = untreated(clip);
  const flip = steps.reverse;
  const move = time => (flip ? base.out - time : time - base.in);
  return {
    ...base, mediaId, in: 0, out: Math.min(base.out - base.in, finite(length, base.out - base.in)), kf: mapKeys(base.kf, move, flip),
    curve: flip && base.curve ? base.curve.map(point => ({ p: 1 - point.p, v: point.v })).reverse() : base.curve,
    original: { mediaId: base.mediaId, in: base.in, out: base.out, steps },
  };
}

/** Run the treatments. Returns { media, change } to store in the project. */
export async function process(clip, media, steps, onProgress, watch) {
  if (!hasSteps(steps)) return { media: null, change: untreated };
  const base = untreated(clip);
  const source = media.find(item => item.id === base.mediaId);
  const file = await longJob('bake', {
    path: source.path, start: base.in, duration: base.out - base.in, video: source.type === 'video', audio: Boolean(source.hasAudio), steps,
  }, onProgress, watch);
  const id = uid();
  return {
    media: { id, name: source.name, type: source.type, path: file.path, size: file.bytes, duration: file.duration, width: file.width, height: file.height, fps: file.fps, hasAudio: file.hasAudio, derived: true },
    change: current => treated(current, id, steps, file.duration),
  };
}
