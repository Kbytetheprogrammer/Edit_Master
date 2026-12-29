// Hiding a face or a plate: an adjustment layer over the video whose mask walks with it. Pure functions.
import { frameSize, newClip, paramAt, tidy, uid } from './project.js';
import { planeOf, toFrame } from './plane.js';
import { clamp, durationOf, localAt } from './time.js';

export const COVERS = [['blur', 'Desfocar'], ['pixel', 'Pixelizar']];
const LOOKS = { blur: amount => ({ p: { blur: amount } }), pixel: amount => ({ fx: [{ id: 'pixel', amount }] }) };

/** Where a box of the picture { x, y (centre), w, h } falls on the frame, all in shares. `clock` is the time of the file. */
export function onFrame(clip, media, frame, clock, box) {
  const fit = Math.min(frame.width / media.width, frame.height / media.height) * paramAt(clip, 'scale', clock) / 100;
  const [w, h] = [media.width * fit, media.height * fit];
  const [rotation, pitch, yaw] = ['rotation', 'pitch', 'yaw'].map(name => paramAt(clip, name, clock));
  const plane = planeOf({ cx: (0.5 + paramAt(clip, 'x', clock) / 100) * frame.width, cy: (0.5 + paramAt(clip, 'y', clock) / 100) * frame.height, w, h, rotation, pitch, yaw });
  const [u, v] = [(box.x * 2 - 1) * (clip.flipH ? -1 : 1), (box.y * 2 - 1) * (clip.flipV ? -1 : 1)];
  const between = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  const [x, y] = toFrame(plane, u, v);
  return {
    x: x / frame.width, y: y / frame.height, angle: rotation,
    w: between(toFrame(plane, u - box.w, v), toFrame(plane, u + box.w, v)) / frame.width, h: between(toFrame(plane, u, v - box.h), toFrame(plane, u, v + box.h)) / frame.height,
  };
}

/** The keyframes that matter: the ones a straight line between the others would miss. */
export function thin(keys, miss) {
  if (keys.length < 3) return keys;
  const keep = new Set([0, keys.length - 1]); const parts = [[0, keys.length - 1]];
  while (parts.length) {
    const [from, to] = parts.pop(); let worst = miss; let place = -1;
    for (let index = from + 1; index < to; index += 1) { const share = (keys[index].t - keys[from].t) / (keys[to].t - keys[from].t || 1); const gap = Math.abs(keys[from].v + (keys[to].v - keys[from].v) * share - keys[index].v); if (gap > worst) { worst = gap; place = index; } }
    if (place > 0) { keep.add(place); parts.push([from, place], [place, to]); }
  }
  return keys.filter((_, index) => keep.has(index));
}

/** One layer for each thing followed. `found`: [{ points: [{ time (of the file), x, y, w, h }] }]. */
export function coverClips(project, clip, media, found, { look = 'blur', amount = 70, shape = 'circle', room = [1, 1], name = '' } = {}) {
  const frame = frameSize(project.canvas); const length = durationOf(clip);
  return found.flatMap(({ points }) => {
    const spots = points.map(point => ({ at: clamp(localAt(clip, point.time), 0, length), ...onFrame(clip, media, frame, point.time, point) })).sort((a, b) => a.at - b.at);
    if (!spots.length || spots.at(-1).at - spots[0].at < 0.05) return [];
    const start = spots[0].at; const big = side => Math.max(...spots.map(spot => spot[side]));
    const [w, h] = [big('w'), big('h')];
    const keys = (value, miss) => thin(spots.map(spot => ({ t: spot.at - start, v: value(spot), e: 'linear' })), miss);
    return [{
      ...newClip('adjust', { name, out: spots.at(-1).at - start }), start: clip.start + start, cover: true,
      p: {}, ...LOOKS[look](amount),
      mask: { type: shape, x: 0, y: 0, w: w * room[0] * 100, h: h * room[1] * 100, rotation: Math.round(spots[0].angle), feather: shape === 'circle' ? 14 : 6, invert: false },
      kf: { x: keys(spot => (spot.x - 0.5) * 100, 0.35), y: keys(spot => (spot.y - 0.5) * 100, 0.35), scale: keys(spot => Math.max(spot.w / w, spot.h / h) * 100, 3) },
    }];
  });
}

/** Lay the covers right above the video, under texts and captions. */
export function addCovers(project, clipId, covers) {
  const base = project.clips.find(clip => clip.id === clipId);
  if (!base || !covers.length) return project;
  const rows = [];
  const placed = [...covers].sort((a, b) => a.start - b.start).map(cover => {
    let row = rows.find(item => item.end <= cover.start + 1e-6);
    if (!row) { row = { id: uid() }; rows.push(row); }
    row.end = cover.start + durationOf(cover);
    return { ...cover, track: row.id };
  });
  const tracks = [...project.tracks];
  tracks.splice(tracks.findIndex(track => track.id === base.track) + 1, 0, ...rows.map(({ id }) => ({ id, kind: 'visual', locked: false, hidden: false, muted: false })));
  return tidy(null, { ...project, tracks, clips: [...project.clips, ...placed] });
}
