// Small pictures of the files, for the library and the timeline.
import { fileUrl } from '../api.js';

const HEIGHT = 48;
const strips = new Map(); // path → { times: Map(second → bitmap), listeners }
const queue = [];
let video = null; let busy = false;

const slot = path => { if (!strips.has(path)) strips.set(path, { times: new Map(), listeners: new Set() }); return strips.get(path); };

async function grab({ media, time }) {
  const url = fileUrl(media.proxyPath || media.path);
  if (media.type === 'image') {
    const blob = await (await fetch(url)).blob();
    const full = await createImageBitmap(blob, { resizeHeight: HEIGHT * 2, resizeQuality: 'medium' });
    return full;
  }
  if (!video) { video = document.createElement('video'); video.crossOrigin = 'anonymous'; video.muted = true; video.preload = 'auto'; }
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => done(reject), 6000);
    const done = finish => { clearTimeout(timer); video.onseeked = null; video.onerror = null; video.onloadeddata = null; finish(); };
    video.onerror = () => done(reject);
    video.onseeked = () => done(resolve);
    if (video.src !== url) { video.src = url; video.onloadeddata = () => { video.currentTime = Math.min(time + 0.01, Math.max(0, video.duration - 0.05)); }; }
    else video.currentTime = Math.min(time + 0.01, Math.max(0, video.duration - 0.05));
  });
  return createImageBitmap(video, { resizeHeight: HEIGHT * 2, resizeWidth: Math.round(HEIGHT * 2 * video.videoWidth / video.videoHeight), resizeQuality: 'medium' });
}

async function work() {
  if (busy) return;
  busy = true;
  while (queue.length) {
    const job = queue.pop();
    const strip = slot(job.media.path);
    try { strip.times.set(job.time, await grab(job)); } catch { strip.times.set(job.time, null); }
    strip.listeners.forEach(listener => listener());
    // Leaves room for the interface between one picture and the next.
    await new Promise(resolve => setTimeout(resolve, 4));
  }
  busy = false;
}

/** Picture nearest to `time`; asks for it when missing. Pauses while something plays. */
export function thumbnail(media, time, step = 2) {
  if (!media || media.missing || media.type === 'audio') return null;
  const second = media.type === 'image' ? 0 : Math.max(0, Math.round(time / step) * step);
  const strip = slot(media.path);
  if (strip.times.has(second)) return strip.times.get(second);
  if (!queue.some(job => job.media.path === media.path && job.time === second)) { queue.push({ media, time: second }); if (queue.length > 80) queue.shift(); void work(); }
  let near = null;
  for (const [at, picture] of strip.times) if (picture && (near === null || Math.abs(at - second) < Math.abs(near - second))) near = at;
  return near === null ? null : strip.times.get(near);
}
export function onThumbnail(path, listener) { const { listeners } = slot(path); listeners.add(listener); return () => listeners.delete(listener); }
