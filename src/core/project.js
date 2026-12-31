// The project and every edit that can be made to it. All functions are pure: they receive a
// project and return another one, which is what makes undo simple.
import { neutral, settingOf, TEXT_STYLES } from './catalog.js';
import { checkCode } from './codeClip.js';
import { MIN_CLIP, clamp, durationOf, endOf, finite, hasCurve, keyValue, localAt, putKey, sliceCurve, sourceAt } from './time.js';

export const uid = () => (globalThis.crypto?.randomUUID?.() || `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`);
export const EPS = 0.001;
export const VISUAL = new Set(['video', 'image', 'text', 'sticker', 'shape', 'code', 'adjust', 'compound']);
export const PICTURE = new Set(['video', 'image', 'compound']);
export const TIMED = new Set(['video', 'audio', 'compound']);
export const DEFAULT_STILL = 5;

const track = (kind, extra = {}) => ({ id: uid(), kind, locked: false, hidden: false, muted: false, ...extra });

export function createProject(name = 'Projeto sem título', canvas = {}) {
  return {
    format: 2, name, canvas: { ratio: '16:9', height: 1080, fps: 30, background: '#000000', blurBackground: false, ...canvas },
    magnet: true, tracks: [track('visual', { main: true }), track('audio')], clips: [], markers: [], luts: {}, words: {},
  };
}

/** Size of the frame for an aspect ratio, where `height` is the shorter side in pixels (1080 → Full HD). */
export function frameSize(canvas, shorter = canvas.height) {
  const [w, h] = canvas.ratio.split(':').map(Number);
  // Multiples of four: what every encoder accepts and what the export packs at once.
  const even = value => Math.round(value / 4) * 4;
  return w >= h ? { width: even(shorter * w / h), height: even(shorter) } : { width: even(shorter), height: even(shorter * h / w) };
}

export const mainTrack = project => project.tracks.find(item => item.main) || project.tracks[0];
export const trackOf = (project, clip) => project.tracks.find(item => item.id === clip?.track);
export const clipById = (project, id) => project.clips.find(clip => clip.id === id);
export const clipsOn = (project, trackId) => project.clips.filter(clip => clip.track === trackId).sort((a, b) => a.start - b.start);
export const projectEnd = project => project.clips.reduce((end, clip) => Math.max(end, endOf(clip)), 0);
export const contentEnd = project => project.clips.filter(clip => VISUAL.has(clip.type) && clip.type !== 'adjust').reduce((end, clip) => Math.max(end, endOf(clip)), 0) || projectEnd(project);
const isLocked = (project, clip) => Boolean(trackOf(project, clip)?.locked);
const kindOf = clip => (clip.type === 'audio' ? 'audio' : 'visual');

/** Current value of a numeric setting at a position of the clip's own clock (source time). */
export const paramAt = (clip, name, clock) => keyValue(clip.kf?.[name], clock, finite(stored(clip, name), neutral(name)));

// A name with a dot is a setting inside a part of the clip: `text.size`, `mask.x`, `fx.glitch`.
const inside = name => name.includes('.');
/** `code.values.<name>`: a number that the code of an animation declares. */
const codeParam = (clip, name) => { const id = name.slice('code.values.'.length); return clip.code?.params.find(param => param.id === id && param.type === 'number'); };
/** [usual, lowest, highest, step] of a setting in this clip. */
export function limitsOf(clip, name) {
  const param = name.startsWith('code.') && codeParam(clip, name);
  return param ? [param.value, param.min, param.max, param.step] : settingOf(name);
}
/** The fixed value of a setting, as saved in the clip. */
function stored(clip, name) {
  if (!inside(name)) return clip.p?.[name];
  const [part, ...rest] = name.split('.');
  return part === 'fx' ? clip.fx?.find(effect => effect.id === rest.join('.'))?.amount : rest.reduce((value, key) => value?.[key], clip[part]);
}
/** Does the clip have the part this setting belongs to? */
export function hasSetting(clip, name) {
  if (!inside(name)) return true;
  const [part, ...rest] = name.split('.');
  if (part === 'code') return Boolean(codeParam(clip, name));
  return part === 'fx' ? Boolean(clip.fx?.some(effect => effect.id === rest.join('.'))) : Boolean(rest.slice(0, -1).reduce((value, key) => value?.[key], clip[part]));
}
/** The same clip with the setting changed. */
function withSetting(clip, name, value) {
  if (!inside(name)) return { ...clip, p: { ...clip.p, [name]: value } };
  const [part, ...rest] = name.split('.');
  if (part === 'fx') return { ...clip, fx: clip.fx.map(effect => (effect.id === rest.join('.') ? { ...effect, amount: value } : effect)) };
  const change = (node, [key, ...more]) => ({ ...node, [key]: more.length ? change(node[key], more) : value });
  return { ...clip, [part]: change(clip[part], rest) };
}
const moments = new WeakMap();
/** The clip as it is at one moment: the keyframes inside its parts already became values. */
export function clipAt(clip, clock) {
  const names = clip.kf && Object.keys(clip.kf).filter(name => inside(name) && hasSetting(clip, name));
  if (!names?.length) return clip;
  const values = names.map(name => paramAt(clip, name, clock));
  // The same object while nothing moves, so a text is not drawn again on every frame.
  const last = moments.get(clip);
  if (last?.values.every((value, index) => value === values[index])) return last.clip;
  const now = names.reduce((next, name, index) => withSetting(next, name, values[index]), clip);
  moments.set(clip, { values, clip: now });
  return now;
}
/** Keyframes of a part that was taken out go with it. */
function withoutLost(clip) {
  if (!clip.kf || Object.keys(clip.kf).every(name => hasSetting(clip, name))) return clip;
  const kf = Object.fromEntries(Object.entries(clip.kf).filter(([name]) => hasSetting(clip, name)));
  return { ...clip, kf: Object.keys(kf).length ? kf : undefined };
}

export function newClip(type, fields = {}) {
  return { id: uid(), type, start: 0, in: 0, out: DEFAULT_STILL, speed: 1, p: {}, ...fields };
}
export function clipFromMedia(item) {
  const still = item.type === 'image' && !(item.duration > 0);
  return newClip(item.type, { mediaId: item.id, name: item.name, out: still ? DEFAULT_STILL : Math.max(MIN_CLIP, finite(item.duration, DEFAULT_STILL)) });
}
export function textClip(content, style = TEXT_STYLES[0], fields = {}) {
  return newClip('text', { name: content, out: 3, p: { ...style[3] }, text: { content, font: '', align: 'center', line: 120, spacing: 0, ...style[2] }, ...fields });
}

// --- Tracks ------------------------------------------------------------------------------

const overlaps = (clip, start, end) => clip.start < end - EPS && endOf(clip) > start + EPS;

function isFree(project, trackId, clip, ignore = new Set()) {
  return !project.clips.some(other => other.track === trackId && other.id !== clip.id && !ignore.has(other.id) && overlaps(other, clip.start, endOf(clip)));
}

/** Put a clip on a track, or on the nearest one of its kind where it fits, or on a new one. */
function settleClip(project, clip, preferred, { avoidMain = true } = {}) {
  const kind = kindOf(clip);
  const usable = project.tracks.filter(item => item.kind === kind && !item.locked && !(avoidMain && item.main));
  const wanted = usable.find(item => item.id === preferred);
  const from = wanted ? usable.indexOf(wanted) : 0;
  const target = preferred !== 'new' && [...usable.slice(from), ...usable.slice(0, from).reverse()].find(item => isFree(project, item.id, clip));
  const others = project.clips.filter(item => item.id !== clip.id);
  if (target) return { ...project, clips: [...others, { ...clip, track: target.id }] };
  const created = track(kind);
  const tracks = [...project.tracks];
  // Pictures pile up over the others; sounds go to the bottom.
  const lastVisual = tracks.reduce((last, item, index) => (item.kind === 'visual' ? index : last), -1);
  if (kind === 'visual') tracks.splice(lastVisual + 1, 0, created); else tracks.push(created);
  return { ...project, tracks, clips: [...others, { ...clip, track: created.id }] };
}

/** With the magnet on, the main track never has holes. */
function pack(project) {
  if (!project.magnet) return project;
  const main = mainTrack(project);
  let cursor = 0;
  const starts = new Map();
  for (const clip of clipsOn(project, main.id)) { starts.set(clip.id, cursor); cursor += durationOf(clip); }
  return { ...project, clips: project.clips.map(clip => (starts.has(clip.id) && Math.abs(starts.get(clip.id) - clip.start) > 1e-9 ? { ...clip, start: starts.get(clip.id) } : clip)) };
}

/**
 * Tidy up after an edit: close holes in the main track, carry what was above a moved clip
 * along with it, separate clips that ended up on top of each other and drop what lost meaning.
 */
export function tidy(before, after, touched = []) {
  let project = pack(after);
  const main = mainTrack(project);
  if (project.magnet && before) {
    const previous = clipsOn(before, mainTrack(before).id);
    const now = new Map(clipsOn(project, main.id).map(clip => [clip.id, clip.start]));
    const skip = new Set(touched);
    project = { ...project, clips: project.clips.map(clip => {
      if (clip.track === main.id || skip.has(clip.id)) return clip;
      const base = previous.find(item => clip.start >= item.start - EPS && clip.start < endOf(item) - EPS);
      const moved = base && now.has(base.id) ? now.get(base.id) - base.start : 0;
      return Math.abs(moved) > 1e-9 ? { ...clip, start: Math.max(0, clip.start + moved) } : clip;
    }) };
  }
  for (const item of project.tracks) {
    if (project.magnet && item.main) continue;
    let end = -1;
    for (const clip of clipsOn(project, item.id)) {
      if (clip.start < end - EPS) project = settleClip(project, clip, item.id, { avoidMain: !item.main });
      else end = endOf(clip);
    }
  }
  const used = new Set(project.clips.map(clip => clip.track));
  const firstAudio = project.tracks.find(item => item.kind === 'audio')?.id;
  const tracks = project.tracks.filter(item => used.has(item.id) || item.main || item.id === firstAudio);
  const clips = project.clips.map(clip => (clip.transition && !previousNeighbour(project, clip) ? { ...clip, transition: undefined } : clip));
  return { ...project, tracks, clips };
}

/** The clip that ends exactly where this one starts, on the same track. */
export const previousNeighbour = (project, clip) => project.clips.find(other => other.track === clip.track && other.id !== clip.id && Math.abs(endOf(other) - clip.start) < 0.02);
export const nextNeighbour = (project, clip) => project.clips.find(other => other.track === clip.track && other.id !== clip.id && Math.abs(other.start - endOf(clip)) < 0.02);

// --- Edits -------------------------------------------------------------------------------

export function addClips(project, clips, { time = 0, trackId = null } = {}) {
  let next = project;
  const main = mainTrack(project);
  let cursor = time;
  for (const source of clips) {
    let clip = { ...source, start: Math.max(0, cursor) };
    const toMain = PICTURE.has(clip.type) && !main.locked && (trackId ? trackId === main.id : true);
    if (toMain && project.magnet) {
      // Enters at the border closest to the chosen moment.
      const row = clipsOn(next, main.id);
      const after = row.filter(item => item.start + durationOf(item) / 2 <= clip.start).at(-1);
      clip = { ...clip, track: main.id, start: after ? endOf(after) - EPS / 2 : -EPS };
      next = tidy(next, { ...next, clips: [...next.clips, clip] }, [clip.id]);
    } else if (toMain && isFree(next, main.id, clip)) {
      next = { ...next, clips: [...next.clips, { ...clip, track: main.id }] };
    } else {
      next = settleClip(next, clip, trackId);
      if (trackId === 'new') trackId = clipById(next, clip.id).track;
    }
    cursor = endOf(clipById(next, clip.id));
  }
  return tidy(null, next);
}

export function updateClips(project, ids, change) {
  const wanted = new Set(ids);
  const clips = project.clips.map(clip => (wanted.has(clip.id) && !isLocked(project, clip) ? withoutLost({ ...clip, ...(typeof change === 'function' ? change(clip) : change) }) : clip));
  return { ...project, clips };
}

/** Change numeric settings. Where there are keyframes, the value is stored at `time`. */
export function setParams(project, ids, values, time = null) {
  return updateClips(project, ids, clip => {
    const clock = time === null ? null : clamp(sourceAt(clip, time - clip.start), clip.in, clip.out);
    let changed = clip;
    let kf = clip.kf;
    for (const [name, value] of Object.entries(values)) {
      if (!hasSetting(clip, name)) continue;
      const limits = limitsOf(clip, name);
      const next = limits ? clamp(finite(value, limits[0]), limits[1], limits[2]) : value;
      if (kf?.[name]?.length && clock !== null) kf = { ...kf, [name]: putKey(kf[name], clock, next) };
      else changed = withSetting(changed, name, next);
    }
    return { ...changed, kf };
  });
}

export function toggleKey(project, id, names, time) {
  return updateClips(project, [id], clip => {
    const clock = clamp(sourceAt(clip, time - clip.start), clip.in, clip.out);
    const kf = { ...clip.kf };
    let changed = clip;
    const exists = names.some(name => kf[name]?.some(frame => Math.abs(frame.t - clock) < 0.03));
    for (const name of names) {
      const value = paramAt(clip, name, clock);
      if (!exists) { kf[name] = putKey(kf[name], clock, value); continue; }
      kf[name] = (kf[name] || []).filter(frame => Math.abs(frame.t - clock) >= 0.03);
      if (!kf[name].length) { delete kf[name]; changed = withSetting(changed, name, value); }
    }
    return { ...changed, kf: Object.keys(kf).length ? kf : undefined };
  });
}

/** Take the animation out of a setting: it stays with the value of the first keyframe. */
export function dropKeys(project, id, name) {
  return updateClips(project, [id], clip => {
    if (!clip.kf?.[name]) return {};
    const { [name]: gone, ...kf } = clip.kf;
    return { ...withSetting(clip, name, gone[0].v), kf: Object.keys(kf).length ? kf : undefined };
  });
}

/** Move one keyframe in the graph. It stays between its neighbours and inside the limits of the setting. */
export function moveKey(project, id, name, index, { t, v }) {
  return updateClips(project, [id], clip => {
    const frames = clip.kf?.[name];
    if (!frames?.[index]) return {};
    const limits = limitsOf(clip, name);
    const [before, after] = [frames[index - 1]?.t ?? -Infinity, frames[index + 1]?.t ?? Infinity];
    const moved = { ...frames[index], t: clamp(finite(t, frames[index].t), before + 0.02, after - 0.02), v: limits ? clamp(finite(v, frames[index].v), limits[1], limits[2]) : v };
    return { kf: { ...clip.kf, [name]: frames.map((frame, place) => (place === index ? moved : frame)) } };
  });
}
/** The way from one keyframe to the next: a ready one or two handles [x1, y1, x2, y2]. */
export const easeKey = (project, id, name, index, way) => updateClips(project, [id], clip => (clip.kf?.[name]?.[index] ? { kf: { ...clip.kf, [name]: clip.kf[name].map((frame, place) => (place === index ? { ...frame, e: way } : frame)) } } : {}));

/** Show another part of the file without moving the cuts. `delta` in seconds of the file. */
export function slipClip(project, id, delta, limit = Infinity) {
  return updateClips(project, [id], clip => {
    if (!TIMED.has(clip.type) || clip.freeze !== undefined) return {};
    const move = clamp(delta, -clip.in, Math.max(0, limit - clip.out));
    // The keyframes belong to the cut, not to the file, so they go along.
    return { in: clip.in + move, out: clip.out + move, kf: clip.kf && Object.fromEntries(Object.entries(clip.kf).map(([name, frames]) => [name, frames.map(frame => ({ ...frame, t: frame.t + move }))])) };
  });
}

export function removeClips(project, ids, { ripple = false } = {}) {
  const gone = new Set(ids.filter(id => !isLocked(project, clipById(project, id))));
  let clips = project.clips.filter(clip => !gone.has(clip.id));
  if (ripple) {
    for (const removed of project.clips.filter(clip => gone.has(clip.id)).sort((a, b) => b.start - a.start)) {
      if (project.magnet && trackOf(project, removed)?.main) continue;
      clips = clips.map(clip => (clip.track === removed.track && clip.start >= endOf(removed) - EPS ? { ...clip, start: clip.start - durationOf(removed) } : clip));
    }
  }
  return tidy(project, { ...project, clips });
}

/** The part of a clip between two positions of its source. */
function slice(clip, from, to) {
  return { ...clip, in: from, out: to, curve: hasCurve(clip) ? sliceCurve(clip, from, to) : clip.curve };
}

/** Only what plays between two moments, starting from zero. */
export function excerpt(project, from, to) {
  const clips = project.clips.flatMap(clip => {
    const [start, end] = [Math.max(from, clip.start), Math.min(to, endOf(clip))];
    if (end - start < MIN_CLIP) return [];
    const whole = start === clip.start && end === endOf(clip);
    const part = whole ? clip : slice(clip, sourceAt(clip, start - clip.start), sourceAt(clip, end - clip.start));
    return [{ ...part, start: start - from, ...(start > clip.start && { transition: undefined, animIn: undefined }), ...(end < endOf(clip) && { animOut: undefined }) }];
  });
  return tidy(null, { ...project, clips, markers: (project.markers || []).filter(marker => marker.time >= from && marker.time <= to).map(marker => ({ ...marker, time: marker.time - from })) });
}

export function splitClip(project, id, time) {
  const clip = clipById(project, id);
  if (!clip || isLocked(project, clip) || time <= clip.start + MIN_CLIP || time >= endOf(clip) - MIN_CLIP) return project;
  const cut = sourceAt(clip, time - clip.start);
  // An animation in code keeps its pace: the first part still knows how long the whole was.
  const left = { ...slice(clip, clip.in, cut), animOut: undefined, ...(clip.code && { code: { ...clip.code, length: clip.code.length || clip.out } }) };
  const right = { ...slice(clip, cut, clip.out), id: uid(), start: time, animIn: undefined, transition: undefined };
  return { ...project, clips: project.clips.flatMap(item => (item.id === id ? [left, right] : [item])) };
}

export function splitAt(project, time, ids = null) {
  const targets = project.clips.filter(clip => (ids?.length ? ids.includes(clip.id) : trackOf(project, clip)?.main) && time > clip.start && time < endOf(clip));
  return targets.reduce((next, clip) => splitClip(next, clip.id, time), project);
}

/** Longest source range a clip can show. Stills and texts have no limit. */
export function sourceLimit(clip, media) {
  if (clip.type === 'compound') return Math.max(MIN_CLIP, projectEnd(clip.inner));
  if (!TIMED.has(clip.type) || clip.freeze !== undefined) return Infinity;
  return finite(media?.duration) > 0 ? finite(media.duration) : clip.out;
}

export function trimClip(project, id, edge, time, limit = Infinity) {
  const clip = clipById(project, id);
  if (!clip || isLocked(project, clip)) return project;
  const row = clipsOn(project, clip.track).filter(item => item.id !== id);
  const magnetic = project.magnet && trackOf(project, clip)?.main;
  const speed = hasCurve(clip) ? null : clip.speed || 1;
  const toSource = local => (speed ? clip.in + local * speed : sourceAt(clip, local));
  let next;
  if (edge === 'end') {
    const wall = magnetic ? Infinity : row.filter(item => item.start >= endOf(clip) - EPS).reduce((near, item) => Math.min(near, item.start), Infinity);
    const local = Math.max(MIN_CLIP, Math.min(time, wall) - clip.start);
    const out = clamp(toSource(local), clip.in + MIN_CLIP, limit);
    next = hasCurve(clip) ? slice(clip, clip.in, Math.min(out, clip.out)) : { ...clip, out };
  } else {
    const wall = magnetic ? -Infinity : row.filter(item => endOf(item) <= clip.start + EPS).reduce((near, item) => Math.max(near, endOf(item)), 0);
    const local = Math.min(durationOf(clip) - MIN_CLIP, Math.max(time, wall) - clip.start);
    const bounded = Number.isFinite(limit) || TIMED.has(clip.type) ? 0 : -Infinity;
    const from = clamp(toSource(local), hasCurve(clip) ? clip.in : bounded, clip.out - MIN_CLIP);
    next = slice(clip, from, clip.out);
    next.start = magnetic ? clip.start : Math.max(0, clip.start + localAt(clip, from));
  }
  return tidy(project, { ...project, clips: project.clips.map(item => (item.id === id ? next : item)) }, [id]);
}

/** Move a selection in time and, for one clip, to another track. */
export function moveClips(project, ids, delta, targetTrack = null) {
  const moving = project.clips.filter(clip => ids.includes(clip.id) && !isLocked(project, clip));
  if (!moving.length) return project;
  const main = mainTrack(project);
  const shift = Math.max(delta, -Math.min(...moving.map(clip => clip.start)));
  const moved = new Set(moving.map(clip => clip.id));
  let next = { ...project, clips: project.clips.filter(clip => !moved.has(clip.id)) };
  for (const original of moving) {
    const destination = project.tracks.find(item => item.id === (targetTrack || original.track));
    const compatible = destination && !destination.locked && destination.kind === kindOf(original);
    const clip = { ...original, start: original.start + shift, track: compatible ? destination.id : original.track };
    if (project.magnet && clip.track === main.id) {
      if (!PICTURE.has(clip.type)) { next = settleClip(next, clip, null); continue; }
      const middle = clip.start + durationOf(clip) / 2;
      // Half-way positions decide the new order; `pack` then fits everything together.
      const row = clipsOn(next, main.id);
      let cursor = 0;
      let order = 0;
      for (const item of row) { if (middle > cursor + durationOf(item) / 2) order += 1; cursor += durationOf(item); }
      const ordered = [...row.slice(0, order), clip, ...row.slice(order)];
      const place = new Map(ordered.map((item, index) => [item.id, index * 1e-6]));
      next = { ...next, clips: [...next.clips, clip].map(item => (place.has(item.id) ? { ...item, start: place.get(item.id) } : item)) };
    } else {
      const free = isFree(next, clip.track, clip);
      next = free ? { ...next, clips: [...next.clips, clip] } : settleClip(next, clip, clip.track, { avoidMain: clip.track !== main.id });
    }
  }
  return tidy(project, next, ids);
}

/** Create a track above (pictures) or below (sounds) and move the clip there. */
export function moveToNewTrack(project, id, start) {
  const clip = clipById(project, id);
  if (!clip || isLocked(project, clip)) return project;
  const created = track(kindOf(clip));
  const tracks = [...project.tracks];
  const lastVisual = tracks.reduce((last, item, index) => (item.kind === 'visual' ? index : last), -1);
  if (created.kind === 'visual') tracks.splice(lastVisual + 1, 0, created); else tracks.push(created);
  return tidy(project, { ...project, tracks, clips: project.clips.map(item => (item.id === id ? { ...item, track: created.id, start: Math.max(0, start) } : item)) }, [id]);
}

const freshIds = clips => {
  const groups = new Map();
  return clips.map(clip => {
    if (clip.group && !groups.has(clip.group)) groups.set(clip.group, uid());
    return { ...structuredClone(clip), id: uid(), group: clip.group ? groups.get(clip.group) : undefined, transition: undefined };
  });
};

export function pasteClips(project, copied, time) {
  if (!copied.length) return { project, ids: [] };
  const first = Math.min(...copied.map(clip => clip.start));
  const clips = freshIds(copied);
  let next = project;
  for (const clip of clips) {
    const known = project.tracks.some(item => item.id === clip.track);
    next = addClips(next, [clip], { time: time + clip.start - first, trackId: known ? clip.track : null });
  }
  return { project: next, ids: clips.map(clip => clip.id) };
}

/** Every clip of the groups touched by a selection. */
export function withGroups(project, ids) {
  const groups = new Set(project.clips.filter(clip => ids.includes(clip.id) && clip.group).map(clip => clip.group));
  return groups.size ? project.clips.filter(clip => ids.includes(clip.id) || groups.has(clip.group)).map(clip => clip.id) : ids;
}

// --- Compound clips ----------------------------------------------------------------------

export function makeCompound(project, ids, name) {
  const chosen = project.clips.filter(clip => ids.includes(clip.id) && !isLocked(project, clip));
  if (!chosen.length || !chosen.some(clip => VISUAL.has(clip.type))) return { project, id: null };
  const start = Math.min(...chosen.map(clip => clip.start));
  const tracks = project.tracks.filter(item => chosen.some(clip => clip.track === item.id)).map(item => ({ ...item, main: false }));
  const inner = { tracks, clips: chosen.map(clip => ({ ...clip, start: clip.start - start })), magnet: false };
  const onMain = chosen.some(clip => clip.track === mainTrack(project).id);
  const lowest = tracks.find(item => item.kind === 'visual').id;
  const compound = newClip('compound', { name, inner, start, out: projectEnd(inner), track: onMain ? mainTrack(project).id : lowest });
  const rest = project.clips.filter(clip => !chosen.includes(clip));
  return { project: tidy(project, { ...project, clips: [...rest, compound] }, [compound.id]), id: compound.id };
}

/** What is inside a compound clip, as a project that can be edited on its own. */
export function innerProject(project, id) {
  const { inner, name } = clipById(project, id);
  const main = inner.tracks.find(item => item.kind === 'visual')?.id;
  return { ...project, name: name || project.name, magnet: false, markers: inner.markers || [], clips: inner.clips, tracks: inner.tracks.map(item => ({ ...item, main: item.id === main })) };
}
/** Put the edited inside back. The clip follows the new length when it showed everything. */
export function foldInner(project, id, edited) {
  const clip = clipById(project, id);
  if (!clip?.inner) return project;
  const shared = { ...project, luts: edited.luts, words: edited.words, canvas: edited.canvas };
  if (!edited.clips.length) return tidy(project, { ...shared, clips: project.clips.filter(item => item !== clip) });
  const inner = { tracks: edited.tracks.map(item => ({ ...item, main: false })), clips: edited.clips, magnet: false, markers: edited.markers };
  const [before, after] = [projectEnd(clip.inner), projectEnd(inner)];
  const whole = clip.out >= before - 0.02;
  const out = Math.max(MIN_CLIP, whole ? after : Math.min(clip.out, after));
  const next = { ...clip, inner, in: Math.min(clip.in, Math.max(0, out - MIN_CLIP)), out };
  return tidy(project, { ...shared, clips: project.clips.map(item => (item === clip ? next : item)) }, [id]);
}

export function breakCompound(project, id) {
  const compound = clipById(project, id);
  if (compound?.type !== 'compound') return project;
  const tracks = [...project.tracks];
  const map = new Map();
  let place = tracks.findIndex(item => item.id === compound.track);
  for (const item of compound.inner.tracks) {
    if (tracks.some(existing => existing.id === item.id && existing.id !== mainTrack(project).id)) { map.set(item.id, item.id); continue; }
    if (item.kind === 'visual' && ![...map.values()].includes(compound.track)) { map.set(item.id, compound.track); continue; }
    const created = track(item.kind);
    map.set(item.id, created.id);
    if (item.kind === 'visual') { place += 1; tracks.splice(place, 0, created); } else tracks.push(created);
  }
  // What was trimmed off the compound clip stays off.
  let inner = { ...compound.inner, magnet: false };
  inner = { ...inner, clips: inner.clips.filter(clip => clip.start < compound.out - MIN_CLIP && endOf(clip) > compound.in + MIN_CLIP) };
  for (const clip of inner.clips) {
    if (clip.start < compound.in) inner = trimClip(inner, clip.id, 'start', compound.in);
    if (endOf(clip) > compound.out) inner = trimClip(inner, clip.id, 'end', compound.out);
  }
  // A copy of the same compound clip may already have been opened: its clips need other names.
  const taken = new Set(project.clips.map(clip => clip.id));
  const inside = inner.clips.map(clip => ({ ...clip, id: taken.has(clip.id) ? uid() : clip.id, start: Math.max(0, compound.start + clip.start - compound.in), track: map.get(clip.track) }));
  return tidy(null, { ...project, tracks, clips: [...project.clips.filter(clip => clip.id !== id), ...inside] });
}

// --- Cutting by what is heard or seen ----------------------------------------------------

/** Remove stretches of the source from a clip and close the holes. Everything after moves along. */
export function removeSourceRanges(project, id, ranges) {
  const clip = clipById(project, id);
  if (!clip || isLocked(project, clip)) return project;
  const cuts = ranges.map(([from, to]) => [clamp(from, clip.in, clip.out), clamp(to, clip.in, clip.out)]).filter(([from, to]) => to - from > 0.02).sort((a, b) => a[0] - b[0]);
  if (!cuts.length) return project;
  const kept = [];
  let cursor = clip.in;
  for (const [from, to] of cuts) { if (from - cursor > MIN_CLIP) kept.push([cursor, from]); cursor = Math.max(cursor, to); }
  if (clip.out - cursor > MIN_CLIP) kept.push([cursor, clip.out]);
  const gone = cuts.map(([from, to]) => [clip.start + localAt(clip, from), clip.start + localAt(clip, to)]);
  const removedBefore = time => gone.reduce((sum, [from, to]) => sum + clamp(time - from, 0, to - from), 0);
  let start = clip.start;
  const pieces = kept.map(([from, to], index) => {
    const piece = { ...slice(clip, from, to), id: index ? uid() : clip.id, start, transition: index ? undefined : clip.transition, animIn: index ? undefined : clip.animIn, animOut: index === kept.length - 1 ? clip.animOut : undefined };
    start += durationOf(piece);
    return piece;
  });
  const others = project.clips.filter(item => item.id !== id)
    // Captions of the removed speech go away with it.
    .filter(item => !(item.caption && gone.some(([from, to]) => item.start + durationOf(item) / 2 > from && item.start + durationOf(item) / 2 < to)))
    .map(item => (trackOf(project, item)?.locked ? item : { ...item, start: item.start - removedBefore(item.start) }));
  return tidy(null, { ...project, clips: [...others, ...pieces] });
}

// --- Snapping ----------------------------------------------------------------------------

export function snapPoints(project, ignore = [], playhead = null) {
  const skip = new Set(ignore);
  const points = [0, ...project.markers.map(marker => marker.time), ...project.clips.filter(clip => !skip.has(clip.id)).flatMap(clip => [clip.start, endOf(clip)])];
  if (playhead !== null) points.push(playhead);
  return points;
}
export function snap(value, points, reach) {
  let best = null;
  for (const point of points) if (Math.abs(point - value) <= reach && (best === null || Math.abs(point - value) < Math.abs(best - value))) best = point;
  return best;
}

// --- Projects saved before 0.9.5 ---------------------------------------------------------

const LEGACY_KEYS = { x: value => (value - 50) * 1.2, y: value => (value - 50) * 1.2, scale: value => value, rotation: value => value, opacity: value => value };

function legacyClip(old) {
  const p = {};
  const store = (name, value, base) => { if (value !== undefined && value !== null && Number(value) !== base) p[name] = value; };
  store('x', old.overlayX == null ? undefined : LEGACY_KEYS.x(old.overlayX), 0);
  store('y', old.overlayY == null ? undefined : LEGACY_KEYS.y(old.overlayY), 0);
  store('scale', old.overlayScale, 100);
  store('rotation', old.overlayRotation, 0);
  store('opacity', old.overlayOpacity, 100);
  store('brightness', old.colorBrightness == null ? undefined : old.colorBrightness - 100, 0);
  store('contrast', old.colorContrast == null ? undefined : old.colorContrast - 100, 0);
  store('saturation', old.colorSaturation == null ? undefined : old.colorSaturation - 100, 0);
  store('volume', old.audioGain == null ? undefined : old.audioGain * 100, 100);
  const kf = {};
  for (const name of Object.keys(LEGACY_KEYS)) {
    const frames = (old.keyframes || []).filter(frame => Number.isFinite(frame[name])).map(frame => ({ t: frame.time, v: LEGACY_KEYS[name](frame[name]), e: 'linear' })).sort((a, b) => a.t - b.t);
    if (frames.length) kf[name] = frames;
  }
  return newClip(old.type, {
    id: old.clipId || uid(), mediaId: old.mediaId, name: old.name, in: finite(old.start), out: Math.max(finite(old.start) + MIN_CLIP, finite(old.end, finite(old.start) + finite(old.duration, DEFAULT_STILL))),
    speed: old.type === 'image' ? 1 : finite(old.playbackSpeed, 1), p, kf: Object.keys(kf).length ? kf : undefined,
    fadeIn: finite(old.audioFadeIn) || undefined, fadeOut: finite(old.audioFadeOut) || undefined, muted: Boolean(old.audioMuted) || undefined,
    fx: old.colorWarmth > 0 ? [{ id: 'sepia', amount: old.colorWarmth * 0.45 }] : undefined,
  });
}

export function migrateProject(saved) {
  if (saved?.timeline?.format === 2) { const { timeline } = saved; return { ...createProject(), ...timeline, clips: checkCode(timeline.clips || []), name: saved.name || timeline.name }; }
  const project = createProject(saved?.name, { fps: 60 });
  const [main, audio] = project.tracks;
  const captions = track('visual');
  const cursor = { visual: 0, audio: 0 };
  let hasCaptions = false;
  for (const old of saved?.clips || []) {
    const clip = legacyClip(old);
    const kind = kindOf(clip);
    clip.track = kind === 'audio' ? audio.id : main.id;
    clip.start = cursor[kind];
    cursor[kind] = endOf(clip);
    project.clips.push(clip);
    if (kind === 'audio') continue;
    for (const cue of (saved.subtitles || []).filter(item => item.mediaId === clip.mediaId && item.start < clip.out && item.end > clip.in)) {
      const from = clip.start + localAt(clip, Math.max(cue.start, clip.in));
      const to = clip.start + localAt(clip, Math.min(cue.end, clip.out));
      const title = cue.kind === 'title';
      const box = { color: '#000000', opacity: title ? 33 : 60, pad: 24, radius: 8 };
      project.clips.push(textClip(cue.text, TEXT_STYLES[0], { track: captions.id, start: from, out: to - from, caption: !title || undefined, p: { y: title ? -34 : 39 }, text: { ...textClip('').text, content: cue.text, size: title ? 8.7 : 5.7, box } }));
      hasCaptions = true;
    }
  }
  if (hasCaptions) project.tracks.splice(1, 0, captions);
  return tidy(null, project);
}

/** Media used by a project, also inside compound clips and by the untreated originals. */
export function usedMedia(project, found = new Set()) {
  for (const clip of project.clips) {
    if (clip.mediaId) found.add(clip.mediaId);
    if (clip.original) found.add(clip.original.mediaId);
    if (clip.inner) usedMedia(clip.inner, found);
  }
  return found;
}
