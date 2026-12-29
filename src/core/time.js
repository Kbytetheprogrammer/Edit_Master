// Positions in time. A clip shows the range [in, out] of its source, in seconds, starting at
// `start` in the montage. `speed` is constant; `curve` replaces it with a line of points
// { p, v }: share of the range (0–1) and speed at that point.

export const MIN_CLIP = 0.04;
export const MIN_SPEED = 0.1;
export const MAX_SPEED = 10;

export const clamp = (value, low, high) => Math.min(high, Math.max(low, value));
export const finite = (value, fallback = 0) => (Number.isFinite(Number(value)) && value !== null && value !== '' ? Number(value) : fallback);

/** Speed at the borders of each stretch: [source start, source end, speed start, speed end]. */
function stretches(clip) {
  const span = clip.out - clip.in;
  const points = [...clip.curve].sort((a, b) => a.p - b.p);
  if (points[0].p > 0) points.unshift({ p: 0, v: points[0].v });
  if (points.at(-1).p < 1) points.push({ p: 1, v: points.at(-1).v });
  return points.slice(1).map((point, index) => [clip.in + points[index].p * span, clip.in + point.p * span, points[index].v, point.v]).filter(part => part[1] > part[0]);
}

const stretchTime = ([from, to, v0, v1]) => (Math.abs(v1 - v0) < 1e-6 ? (to - from) / v0 : (to - from) * Math.log(v1 / v0) / (v1 - v0));

export const hasCurve = clip => Array.isArray(clip.curve) && clip.curve.length > 1;
export const speedOf = clip => clamp(finite(clip.speed, 1), MIN_SPEED, MAX_SPEED);

export function durationOf(clip) {
  return hasCurve(clip) ? stretches(clip).reduce((sum, part) => sum + stretchTime(part), 0) : (clip.out - clip.in) / speedOf(clip);
}

export const endOf = clip => clip.start + durationOf(clip);

/** Position in the source shown `local` seconds after the clip starts. Before the start and
    after the end it keeps going at the same pace, which is what a transition needs. */
export function sourceAt(clip, local) {
  if (!hasCurve(clip)) return clip.in + local * speedOf(clip);
  const parts = stretches(clip);
  if (local <= 0) return clip.in + local * parts[0][2];
  let left = local;
  for (const part of parts) {
    const length = stretchTime(part);
    if (left <= length) {
      const [from, to, v0, v1] = part;
      const slope = (v1 - v0) / (to - from);
      return Math.abs(slope) < 1e-9 ? from + v0 * left : from + v0 * (Math.exp(slope * left) - 1) / slope;
    }
    left -= length;
  }
  return clip.out + left * parts.at(-1)[3];
}

/** Inverse of `sourceAt` inside the clip. */
export function localAt(clip, source) {
  if (!hasCurve(clip)) return (source - clip.in) / speedOf(clip);
  let local = 0;
  for (const [from, to, v0, v1] of stretches(clip)) {
    if (source >= to) { local += stretchTime([from, to, v0, v1]); continue; }
    if (source > from) local += stretchTime([from, source, v0, v0 + (v1 - v0) * (source - from) / (to - from)]);
    break;
  }
  return local;
}

export function speedAt(clip, local) {
  if (!hasCurve(clip)) return speedOf(clip);
  const source = sourceAt(clip, clamp(local, 0, durationOf(clip)));
  const part = stretches(clip).find(([, to]) => source <= to + 1e-6) || stretches(clip).at(-1);
  return part[2] + (part[3] - part[2]) * clamp((source - part[0]) / (part[1] - part[0]), 0, 1);
}

/** The part of a speed curve between two source positions, as a curve of its own. */
export function sliceCurve(clip, from, to) {
  if (!hasCurve(clip)) return clip.curve;
  const span = clip.out - clip.in;
  const valueAt = source => speedAt(clip, localAt(clip, source));
  const inside = clip.curve.map(point => ({ s: clip.in + point.p * span, v: point.v })).filter(point => point.s > from + 1e-6 && point.s < to - 1e-6);
  return [{ s: from, v: valueAt(from) }, ...inside, { s: to, v: valueAt(to) }].map(point => ({ p: (point.s - from) / (to - from), v: point.v }));
}

const EASE = {
  linear: x => x,
  in: x => x * x * x,
  out: x => 1 - (1 - x) ** 3,
  inout: x => (x < 0.5 ? 4 * x ** 3 : 1 - (-2 * x + 2) ** 3 / 2),
  hold: () => 0,
};
/** The ready ways as curves with two handles [x1, y1, x2, y2], where the graph starts from. */
export const HANDLES = { linear: [1 / 3, 1 / 3, 2 / 3, 2 / 3], in: [0.32, 0, 0.67, 0], out: [0.33, 1, 0.68, 1], inout: [0.65, 0, 0.35, 1] };
const bezier = (a, b, u) => 3 * (1 - u) ** 2 * u * a + 3 * (1 - u) * u * u * b + u ** 3;
/** Height of a hand-made curve at `x`. The first number of each handle is a time, so it stays in 0–1. */
function curveEase([x1, y1, x2, y2], x) {
  let [low, high] = [0, 1];
  for (let round = 0; round < 24; round += 1) { const middle = (low + high) / 2; if (bezier(x1, x2, middle) < x) low = middle; else high = middle; }
  return bezier(y1, y2, (low + high) / 2);
}
export const ease = (way, x) => { const share = clamp(x, 0, 1); return Array.isArray(way) ? (share === 0 || share === 1 ? share : curveEase(way, share)) : (EASE[way] || EASE.linear)(share); };

/** Value of a list of keyframes { t, v, e } at `time`. `e` shapes the way to the next one. */
export function keyValue(frames, time, fallback) {
  if (!frames?.length) return fallback;
  if (time <= frames[0].t) return frames[0].v;
  for (let index = 1; index < frames.length; index += 1) {
    const [left, right] = [frames[index - 1], frames[index]];
    if (time < right.t) return left.v + (right.v - left.v) * ease(left.e, (time - left.t) / Math.max(1e-6, right.t - left.t));
  }
  return frames.at(-1).v;
}

export function putKey(frames, time, value, easing) {
  const near = (frames || []).find(frame => Math.abs(frame.t - time) < 0.02);
  const rest = (frames || []).filter(frame => frame !== near);
  return [...rest, { t: near?.t ?? time, v: value, e: easing || near?.e || 'inout' }].sort((a, b) => a.t - b.t);
}

export function formatTime(seconds, fps = 0) {
  const total = Math.max(0, finite(seconds));
  const whole = Math.floor(total + 1e-6);
  const pad = value => String(value).padStart(2, '0');
  const base = `${whole >= 3600 ? `${pad(Math.floor(whole / 3600))}:` : ''}${pad(Math.floor(whole / 60) % 60)}:${pad(whole % 60)}`;
  return fps ? `${base}:${pad(Math.min(Math.ceil(fps) - 1, Math.floor((total - whole + 1e-6) * fps)))}` : base;
}
