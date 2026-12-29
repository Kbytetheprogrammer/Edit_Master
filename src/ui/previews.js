// Small pictures of effects, filters and transitions, made with the real shaders.
import { Renderer } from '../engine/renderer.js';
import { DrawingCache, drawText } from '../engine/drawing.js';
import * as P from '../core/project.js';
import { ownItem } from '../core/own.js';
import { sceneAt } from '../core/scene.js';
import * as S from './store.js';

const [W, H] = [160, 90];
let renderer = null;
const drawings = new DrawingCache();
const pictures = {};

/** A landscape, for when there is nothing on the monitor yet. */
function landscape(top, bottom, hill, sun) {
  const canvas = new OffscreenCanvas(W * 2, H * 2); const c = canvas.getContext('2d'); const [w, h] = [W * 2, H * 2];
  const sky = c.createLinearGradient(0, 0, 0, h); sky.addColorStop(0, top); sky.addColorStop(1, bottom); c.fillStyle = sky; c.fillRect(0, 0, w, h);
  c.fillStyle = sun; c.beginPath(); c.arc(w * 0.7, h * 0.32, h * 0.12, 0, 7); c.fill();
  hill.forEach((color, index) => { c.fillStyle = color; c.beginPath(); c.moveTo(0, h); for (let x = 0; x <= w; x += 8) c.lineTo(x, h * (0.62 + index * 0.13) + Math.sin(x / (34 - index * 7) + index * 2) * h * 0.07); c.lineTo(w, h); c.fill(); });
  return canvas;
}
const picture = (key, image, version = 1) => ({ key, version, image, width: image.width, height: image.height });

/** Take what the monitor shows now as the example picture. */
export function refreshSample() {
  const source = S.getPlayer()?.renderer.canvas;
  pictures.a ||= picture('a', landscape('#3f78c8', '#f0c49a', ['#4c8a55', '#33663f', '#204a2c'], '#fff0c4'));
  pictures.b ||= picture('b', landscape('#1d1a44', '#c75a86', ['#4b3f78', '#372c5c', '#231b40'], '#ffc37a'));
  if (!source?.width || !S.getState().project.clips.length) return;
  const canvas = new OffscreenCanvas(W * 2, H * 2); const context = canvas.getContext('2d');
  const cover = Math.max(canvas.width / source.width, canvas.height / source.height);
  context.drawImage(source, (canvas.width - source.width * cover) / 2, (canvas.height - source.height * cover) / 2, source.width * cover, source.height * cover);
  // A black monitor would hide every effect.
  const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
  let light = 0; for (let index = 0; index < data.length; index += 400) light += data[index] + data[index + 1] + data[index + 2];
  if (light / (data.length / 400) > 40) pictures.a = picture('a', canvas, (pictures.a.version || 0) + 1);
}

const resources = { picture: item => (item.clip.mediaId ? pictures[item.clip.mediaId] : drawings.picture(item, W, H)), luts: {}, background: '#000000' };
const base = P.createProject();
const track = base.tracks[0].id;

export function paint(target, kind, id, moment = 0.45) {
  if (!pictures.a) refreshSample();
  renderer ||= new Renderer(new OffscreenCanvas(W, H));
  if (renderer.lost) return;
  let project; let time;
  if (kind === 'transition') {
    project = { ...base, clips: [P.newClip('video', { id: 'pa', mediaId: 'a', track, out: 4 }), P.newClip('video', { id: 'pb', mediaId: 'b', track, start: 4, out: 4, transition: { id, d: 1 } })] };
    time = 3.5 + moment * 0.999;
  } else {
    const mine = ownItem(id);
    const change = mine?.kind === 'look' ? { p: mine.p, filter: mine.filter, fx: mine.fx, hsl: mine.hsl, wheels: mine.wheels, curves: mine.curves } : kind === 'effect' ? { fx: [{ id, amount: 75 }] } : { filter: { id, amount: 100 } };
    project = { ...base, clips: [P.newClip('video', { id: 'pa', mediaId: 'a', track, out: 60, ...change })] };
    time = moment * 2;
  }
  renderer.show(sceneAt(project, time, new Map()), W, H, resources);
  target.width = W; target.height = H;
  target.getContext('2d').drawImage(renderer.canvas, 0, 0);
}

export function paintText(target, style, sample) {
  const ratio = 2; const [w, h] = [150 * ratio, 64 * ratio];
  target.width = w; target.height = h;
  const drawn = drawText({ align: 'center', line: 120, spacing: 0, ...style, content: sample, width: 100 }, { width: w, height: h * 3.4 }, 1, { active: 1, words: Infinity, letters: Infinity });
  const fit = Math.min(1, (w - 12) / drawn.width, (h - 8) / drawn.height);
  target.getContext('2d').drawImage(drawn.canvas, (w - drawn.width * fit) / 2, (h - drawn.height * fit) / 2, drawn.width * fit, drawn.height * fit);
}
