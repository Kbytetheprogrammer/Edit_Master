// What is on the screen and in the speakers at a given moment. The monitor and the export
// use exactly these functions, so what is seen is what comes out.
import { EFFECTS, FILTERS, HSL_BANDS, LOOK_PARAMS, effectNumber, neutral } from './catalog.js';
import { isOwn } from './own.js';
import { clamp, durationOf, ease, endOf, finite, hasCurve, keyValue, sourceAt, speedAt, speedOf } from './time.js';
import { VISUAL, clipAt, paramAt, previousNeighbour } from './project.js';

const FILTER = new Map(FILTERS.map(([id, , values]) => [id, values]));

/** Colour settings already combined with the chosen filter. */
export function lookOf(clip, clock) {
  const look = {};
  const preset = clip.filter ? FILTER.get(clip.filter.id) : null;
  const strength = finite(clip.filter?.amount, 100) / 100;
  for (const name of LOOK_PARAMS) look[name] = paramAt(clip, name, clock) + (preset?.[name] || 0) * strength;
  for (const name of ['sharpen', 'blur', 'vignette', 'grain']) look[name] = paramAt(clip, name, clock);
  look.hsl = clip.hsl && HSL_BANDS.some((_, band) => clip.hsl[band]?.some(Boolean)) ? HSL_BANDS.map((_, band) => clip.hsl[band] || [0, 0, 0]) : null;
  look.wheels = clip.wheels || null;
  look.curves = clip.curves || null;
  look.lut = clip.lut || null;
  look.chroma = clip.chroma?.on ? clip.chroma : null;
  look.cutout = Boolean(clip.cutout);
  look.effects = (clip.fx || []).filter(item => (effectNumber(item.id) >= 0 || isOwn(item.id)) && item.amount > 0).map(item => ({ id: item.id, amount: item.amount / 100, heavy: Boolean(EFFECTS[effectNumber(item.id)]?.[2]) }));
  return look;
}

/** Entrance and exit: `k` goes from 0 (not there yet) to 1 (in place). */
function animate(state, id, k, leaving) {
  const e = ease('out', k);
  const left = 1 - e;
  const side = leaving ? -1 : 1;
  switch (id) {
    case 'fade': state.opacity *= k; break;
    case 'left': state.x -= 100 * left * side; state.opacity *= Math.min(1, k * 3); break;
    case 'right': state.x += 100 * left * side; state.opacity *= Math.min(1, k * 3); break;
    case 'up': state.y += 100 * left * side; state.opacity *= Math.min(1, k * 3); break;
    case 'down': state.y -= 100 * left * side; state.opacity *= Math.min(1, k * 3); break;
    case 'zoom': state.scale *= Math.max(0.001, e); state.opacity *= Math.min(1, k * 2); break;
    case 'shrink': state.scale *= 1 + 1.5 * left; state.opacity *= Math.min(1, k * 2); break;
    case 'pop': { const s = 1.70158 * 1.4; const t = k - 1; state.scale *= Math.max(0.001, 1 + (s + 1) * t ** 3 + s * t * t); state.opacity *= Math.min(1, k * 4); break; }
    case 'spin': state.rotation -= 180 * left * side; state.scale *= Math.max(0.001, e); break;
    case 'swing': state.rotation += Math.sin(k * Math.PI * 3) * 22 * left; state.opacity *= Math.min(1, k * 3); break;
    case 'blur': state.blur += 80 * left; state.opacity *= Math.min(1, k * 2); break;
    case 'bounce': { const b = Math.abs(Math.cos(k * Math.PI * 2.5)) * (1 - k) ** 1.4; state.y -= 60 * b; state.opacity *= Math.min(1, k * 4); break; }
    case 'turn3d': state.yaw += 100 * left * side; state.opacity *= Math.min(1, k * 4); break;
    case 'tilt3d': state.pitch += 85 * left; state.opacity *= Math.min(1, k * 4); break;
    default: break;
  }
}

function loop(state, id, local) {
  if (id === 'pulse') state.scale *= 1 + 0.06 * Math.sin(local * Math.PI * 2);
  else if (id === 'float') state.y += 2 * Math.sin(local * Math.PI);
  else if (id === 'shake') { state.x += 0.5 * Math.sin(local * 57); state.y += 0.5 * Math.cos(local * 71); }
  else if (id === 'rotate') state.rotation += 5 * Math.sin(local * Math.PI * 1.4);
  else if (id === 'sway3d') { state.yaw += 24 * Math.sin(local * Math.PI * 0.9); state.pitch += 9 * Math.cos(local * Math.PI * 0.6); }
  else if (id === 'spin3d') state.yaw += (local * 120) % 360;
  else if (id === 'blink') state.opacity *= local % 1 < 0.6 ? 1 : 0.1;
}

/** How much of a text is visible, for the typing animations (0–1). */
function reveal(clip, local, duration) {
  const typed = [['animIn', local], ['animOut', duration - local]].map(([key, passed]) => {
    const animation = clip[key];
    return animation && (animation.id === 'type' || animation.id === 'words') ? { mode: animation.id, share: clamp(passed / animation.d, 0, 1) } : null;
  }).filter(Boolean).sort((a, b) => a.share - b.share)[0];
  return typed && typed.share < 1 ? typed : null;
}

export function itemAt(saved, time, limits, prefix = '') {
  let clip = saved;
  const duration = durationOf(clip);
  const local = time - clip.start;
  const inside = clamp(local, 0, duration);
  const raw = sourceAt(clip, local);
  const limit = finite(limits?.get(clip.mediaId), 0);
  const source = clip.freeze !== undefined ? clip.freeze : clamp(raw, 0, limit > 0 ? Math.max(0, limit - 0.001) : Infinity);
  const clock = clamp(raw, clip.in, clip.out);
  clip = clipAt(clip, clock);
  const state = { blur: 0 };
  for (const name of ['x', 'y', 'scale', 'rotation', 'pitch', 'yaw', 'opacity']) state[name] = paramAt(clip, name, clock);
  state.opacity /= 100;
  if (clip.animIn && inside < clip.animIn.d) animate(state, clip.animIn.id, inside / clip.animIn.d, false);
  if (clip.animOut && duration - inside < clip.animOut.d) animate(state, clip.animOut.id, (duration - inside) / clip.animOut.d, true);
  if (clip.loop) loop(state, clip.loop, inside);
  const look = lookOf(clip, clock);
  look.blur += state.blur;
  return {
    clip, id: clip.id, key: prefix + clip.id, type: clip.type, source, local: inside, look, reveal: clip.text ? reveal(clip, inside, duration) : null,
    x: state.x, y: state.y, scale: Math.max(0.001, state.scale / 100), rotation: state.rotation, pitch: state.pitch, yaw: state.yaw, opacity: clamp(state.opacity, 0, 1),
    crop: ['cropL', 'cropR', 'cropT', 'cropB'].map(name => paramAt(clip, name, clock) / 100), flipH: Boolean(clip.flipH), flipV: Boolean(clip.flipV),
    mask: clip.mask || null, blend: clip.blend || 'normal',
  };
}

/** Layers from the bottom to the top. `limits` gives the length of each media file. */
export function sceneAt(project, time, limits, prefix = '') {
  const layers = [];
  for (const track of project.tracks) {
    if (track.kind !== 'visual' || track.hidden) continue;
    const clips = project.clips.filter(clip => clip.track === track.id && VISUAL.has(clip.type));
    const joint = clips.find(clip => clip.transition && Math.abs(time - clip.start) < clip.transition.d / 2);
    const before = joint && previousNeighbour(project, joint);
    const build = clip => {
      const item = itemAt(clip, time, limits, prefix);
      if (clip.inner) item.inner = sceneAt(clip.inner, item.source, limits, `${item.key}/`);
      item.main = Boolean(track.main);
      return item;
    };
    if (before) {
      const { id, d } = joint.transition;
      // Speeds up in the middle, so the change does not look mechanical.
      const share = clamp((time - joint.start) / d + 0.5, 0, 1);
      layers.push({ transition: id, share, from: build(before), to: build(joint) });
      continue;
    }
    const clip = clips.find(item => time >= item.start - 1e-6 && time < endOf(item) - 1e-6);
    if (clip) layers.push(build(clip));
  }
  return layers;
}

/** Every picture of a scene, also inside transitions and compound clips. */
export function* itemsOf(layers) {
  for (const layer of layers) {
    for (const item of layer.transition ? [layer.from, layer.to] : [layer]) {
      if (item.inner) yield* itemsOf(item.inner); else yield item;
    }
  }
}

/** Clips with media, also inside compound clips, with their place in the montage. */
export function leaves(project, offset = 0, window = [0, Infinity], context = {}) {
  const list = [];
  for (const track of project.tracks) {
    for (const clip of project.clips.filter(item => item.track === track.id)) {
      const hidden = context.hidden || (track.kind === 'visual' && track.hidden);
      const muted = context.muted || track.muted || Boolean(clip.muted);
      const start = clip.start + offset;
      const from = Math.max(start, window[0]);
      const to = Math.min(start + durationOf(clip), window[1]);
      if (to <= from) continue;
      if (clip.inner) {
        const volume = finite(clip.p?.volume, 100) / 100 * (context.volume ?? 1);
        list.push(...leaves(clip.inner, start - clip.in, [from, to], { hidden, muted, volume, prefix: `${context.prefix || ''}${clip.id}/` }));
      } else if (clip.mediaId) list.push({ clip, key: (context.prefix || '') + clip.id, start, from, to, hidden, muted, volume: context.volume ?? 1 });
    }
  }
  return list;
}

/** Volume (1 = original) of a clip `local` seconds after it starts. */
export function gainAt(clip, local, duration = durationOf(clip)) {
  const clock = clamp(sourceAt(clip, local), clip.in, clip.out);
  let gain = keyValue(clip.kf?.volume, clock, finite(clip.p?.volume, 100)) / 100;
  if (clip.fadeIn) gain *= clamp(local / clip.fadeIn, 0, 1);
  if (clip.fadeOut) gain *= clamp((duration - local) / clip.fadeOut, 0, 1);
  return gain;
}

/** Sound of the montage as pieces with constant speed, ready for the mixer. */
export function audioPlan(project, media) {
  const byId = new Map(media.map(item => [item.id, item]));
  const segments = [];
  for (const leaf of leaves(project)) {
    const { clip, start } = leaf;
    const item = byId.get(clip.mediaId);
    if (!item?.hasAudio || leaf.muted || clip.freeze !== undefined || item.missing) continue;
    const duration = durationOf(clip);
    const step = hasCurve(clip) ? 0.2 : Infinity;
    const eq = clip.eq || {};
    for (let from = leaf.from - start; from < leaf.to - start - 1e-4; from += step) {
      const to = Math.min(from + step, leaf.to - start);
      const [sourceFrom, sourceTo] = [sourceAt(clip, from), sourceAt(clip, to)];
      const speed = hasCurve(clip) ? (sourceTo - sourceFrom) / (to - from) : speedOf(clip);
      const moments = new Set([from, to]);
      for (const point of [clip.fadeIn, clip.fadeOut && duration - clip.fadeOut]) if (point > from && point < to) moments.add(point);
      if (clip.kf?.volume?.length > 1) for (let at = from; at < to; at += 0.05) moments.add(at);
      const volume = [...moments].sort((a, b) => a - b).map(at => [at - from, gainAt(clip, at, duration) * leaf.volume]);
      if (volume.every(point => point[1] <= 0.0001)) continue;
      segments.push({ path: item.path, start: Math.max(0, sourceFrom), duration: sourceTo - sourceFrom, speed, at: start + from, volume, low: finite(eq.low), mid: finite(eq.mid), high: finite(eq.high) });
    }
  }
  return segments;
}

export { speedAt, neutral };
