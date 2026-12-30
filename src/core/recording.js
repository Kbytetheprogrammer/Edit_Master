// What to do with a recording: line up its files and zoom in on the clicks. Pure functions.
import { frameSize } from './project.js';
import { clamp } from './time.js';

const wholeScreen = screen => ({ kind: 'screen', id: screen.id, place: { x: screen.x, y: screen.y, w: screen.w, h: screen.h }, inside: { x: 0, y: 0, w: screen.w, h: screen.h } });
const windowOf = item => ({ kind: 'window', id: item.id, place: { x: item.x, y: item.y, w: item.w, h: item.h }, inside: { x: 0, y: 0, w: item.w, h: item.h } });
const partOf = (screen, area) => ({ kind: 'area', id: screen.id, place: { x: screen.x + area.x, y: screen.y + area.y, w: area.w, h: area.h }, inside: area });
export const readArea = text => { const [x, y, w, h] = String(text).split(',').map(Number); return w >= 32 && h >= 32 && x >= 0 && y >= 0 ? { x, y, w, h } : null; };
/** What to record, from what the desktop side sees now. `whole` is the screen shown while the area is drawn. */
export function targetOf({ kind, screen: wanted, area: saved }, { screens = [], windows = [] }, { windowId = null } = {}) {
  const screen = screens.find(item => String(item.id) === String(wanted) && wanted !== '') || screens.find(item => item.main) || screens[0];
  const chosen = windows.find(item => item.id === windowId) || windows[0]; // the first is the one in front
  let area = readArea(saved);
  if (area && screen && (area.x + area.w > screen.w || area.y + area.h > screen.h)) area = null; // another screen, or another resolution
  const whole = screen ? wholeScreen(screen) : null;
  const target = kind === 'window' ? (chosen ? windowOf(chosen) : null) : kind === 'area' ? (screen && area ? partOf(screen, area) : null) : kind === 'screen' ? whole : null;
  return { screen, chosen, area, whole, target };
}

/** Files that began at different moments, all cut to the same stretch.
    `streams`: [{ began (ms), duration (s) }]. The first one is the picture that gives the length. */
export function lineUp(streams) {
  const from = Math.max(...streams.map(item => item.began));
  const starts = streams.map(item => Math.max(0, (from - item.began) / 1000));
  const length = Math.max(0.1, streams[0].duration - starts[0]);
  return streams.map((item, index) => ({ in: starts[index], out: Math.min(item.duration, starts[index] + length) }));
}

/** Clicks close in time are one visit: the picture goes in once and walks from one to the other. */
export function visits(clicks, { apart = 2.4, before = 0.5, after = 1.5 } = {}) {
  const list = [];
  for (const [at, x, y] of clicks) {
    const last = list.at(-1);
    if (last && at - last.points.at(-1)[0] <= apart) last.points.push([at, x, y]); else list.push({ points: [[at, x, y]] });
  }
  const found = list.map(({ points }) => ({ points, from: Math.max(0, points[0][0] - before), to: points.at(-1)[0] + after }));
  // Two visits almost touching would go out and in again at once.
  return found.reduce((all, visit) => { const last = all.at(-1); if (last && visit.from - last.to < 0.9) { last.points.push(...visit.points); last.to = visit.to; } else all.push(visit); return all; }, []);
}

/** Keyframes of size and position for a clip that shows the recording. Times are of the file. */
export function zoomKeys(clicks, { from, to, media, canvas, scale = 100, strength = 1.8, glide = 0.55 }) {
  const frame = frameSize(canvas);
  const fit = Math.min(frame.width / media.width, frame.height / media.height) * scale / 100;
  const [w, h] = [media.width * fit / frame.width, media.height * fit / frame.height];
  const keys = { scale: [], x: [], y: [] };
  const put = (time, zoom, x = 0.5, y = 0.5) => {
    const [wide, high] = [w * zoom, h * zoom];
    const place = (share, size) => clamp((0.5 - share) * size, -Math.max(0, (size - 1) / 2), Math.max(0, (size - 1) / 2)) * 100;
    for (const [name, v] of [['scale', scale * zoom], ['x', place(x, wide)], ['y', place(y, high)]]) keys[name].push({ t: +clamp(time, from, to).toFixed(3), v: +v.toFixed(3), e: 'inout' });
  };
  for (const visit of visits(clicks.filter(([at]) => at >= from && at < to - 0.3))) {
    const [first] = visit.points; let focus = first;
    put(visit.from, 1); put(visit.from + glide, strength, first[1], first[2]);
    for (const point of visit.points.slice(1)) {
      // A click near the last one does not need the picture to move.
      if (Math.hypot(point[1] - focus[1], point[2] - focus[2]) < 0.3 / strength) continue;
      const start = Math.max(keys.scale.at(-1).t + 0.05, point[0] - glide);
      put(start, strength, focus[1], focus[2]); put(Math.max(start + 0.2, point[0]), strength, point[1], point[2]); focus = point;
    }
    put(Math.max(keys.scale.at(-1).t + 0.05, visit.to), strength, focus[1], focus[2]); put(Math.max(keys.scale.at(-1).t + 0.1, visit.to + glide), 1);
  }
  // Two marks in the same instant (the end of the clip) leave only the last.
  for (const name of Object.keys(keys)) keys[name] = keys[name].filter((key, index, all) => all[index + 1]?.t !== key.t);
  return keys.scale.length > 1 ? keys : null;
}

/** The shape of video that is closest to what was recorded. */
export const ratioOf = (width, height, ratios) => ratios.reduce((best, ratio) => { const distance = item => { const [w, h] = item.split(':').map(Number); return Math.abs(Math.log(w / h / (width / height))); }; return distance(ratio) < distance(best) ? ratio : best; });
