// Automation that runs on this computer: person cut-out, faces and object tracking.
import { engine } from '../api.js';
import { clamp } from '../core/time.js';

let toolkit = null;
/** The recognition library is big, so it is only loaded when one of these tools is used. */
function load() {
  toolkit ||= (async () => {
    const [vision, loader, binary] = await Promise.all([
      import('@mediapipe/tasks-vision'), import('@mediapipe/tasks-vision/vision_wasm_internal.js?url'), import('@mediapipe/tasks-vision/vision_wasm_internal.wasm?url'),
    ]);
    return { vision, files: { wasmLoaderPath: loader.default, wasmBinaryPath: binary.default } };
  })();
  toolkit.catch(() => { toolkit = null; });
  return toolkit;
}
const model = async url => new Uint8Array(await (await fetch(url)).arrayBuffer());

let segmenter = null;
async function openSegmenter() {
  segmenter ||= (async () => {
    const { vision, files } = await load();
    const { default: url } = await import('../assets/modelos/selfie_segmenter.tflite?url');
    return vision.ImageSegmenter.createFromOptions(files, { baseOptions: { modelAssetBuffer: await model(url), delegate: 'CPU' }, runningMode: 'IMAGE', outputConfidenceMasks: true, outputCategoryMask: false });
  })();
  segmenter.catch(() => { segmenter = null; });
  return segmenter;
}

const SIDE = 256;
let small = null;
function shrink(image) {
  small ||= new OffscreenCanvas(SIDE, SIDE).getContext('2d', { willReadFrequently: true });
  small.drawImage(image, 0, 0, SIDE, SIDE);
  return small.canvas;
}

function toMask(engine_, image, key, version, past) {
  const result = engine_.segment(shrink(image));
  const values = result.confidenceMasks.at(-1).getAsFloat32Array();
  const pixels = new Uint8Array(SIDE * SIDE * 4);
  for (let index = 0; index < values.length; index += 1) {
    // A little of the previous frame keeps the border from trembling.
    const now = values[index] * 255;
    pixels[index * 4] = past ? now * 0.7 + past.pixels[index * 4] * 0.3 : now;
    pixels[index * 4 + 3] = 255;
  }
  result.close?.();
  return { key: `m:${key}`, version, pixels, width: SIDE, height: SIDE, premultiplied: true };
}

/** For the monitor: the mask of the frame on screen, or the last one while a new one is prepared. */
export class LiveCutout {
  constructor(onReady, onError) { this.masks = new Map(); this.onReady = onReady; this.onError = onError; }
  mask(item, picture) {
    if (!picture) return null;
    if (!this.engine) {
      if (!this.opening) this.opening = openSegmenter().then(result => { this.engine = result; this.onReady(); }).catch(error => this.onError(error));
      return null;
    }
    const known = this.masks.get(item.key);
    if (known?.version === picture.version) return known;
    const mask = toMask(this.engine, picture.image, item.key, picture.version, null);
    this.masks.set(item.key, mask);
    if (this.masks.size > 12) this.masks.delete(this.masks.keys().next().value);
    return mask;
  }
}

/** I420 or RGBA bytes as something that can be drawn. */
function drawable(picture) {
  if (picture.image) return picture.image;
  const { width, height, planes, pixels } = picture;
  if (pixels) { const canvas = new OffscreenCanvas(width, height); canvas.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(pixels), width, height), 0, 0); return canvas; }
  return new VideoFrame(planes, { format: 'I420', codedWidth: width, codedHeight: height, timestamp: 0, colorSpace: { matrix: 'bt709', primaries: 'bt709', transfer: 'bt709', fullRange: false } });
}
/** For the export: waits for the mask of every frame. */
export async function exactCutout() {
  const engine_ = await openSegmenter();
  const last = new Map();
  return async (item, picture) => {
    const known = last.get(item.key);
    if (known?.version === picture.version) return known;
    const image = drawable(picture);
    const mask = toMask(engine_, image, item.key, picture.version, null);
    if (image instanceof VideoFrame) image.close();
    last.set(item.key, mask);
    return mask;
  };
}

/** Read a stretch of a file as small frames. `visit(bytes, index, time)` may be asynchronous. */
async function readFrames(media, from, to, fps, longest, visit, signal) {
  const share = longest / Math.max(media.width, media.height);
  const [width, height] = [media.width, media.height].map(value => Math.max(2, Math.round(value * share / 2) * 2));
  const id = await engine('decoder_open', { path: media.path, width, height, start: from, fps, alpha: false });
  try {
    const count = Math.max(1, Math.ceil((to - from) * fps));
    for (let index = 0; index < count; index += 1) {
      if (signal?.aborted) throw new Error('CANCELADO');
      const bytes = new Uint8Array(await engine('decoder_frame', { id, index }));
      if (!bytes.length) break;
      await visit(bytes, index, from + index / fps, width, height);
    }
  } finally { engine('decoder_close', { id }).catch(() => {}); }
}

/** Best place of a template in a frame, by normalised correlation. */
function match(frame, width, height, template, tw, th, cx, cy, reach, stride) {
  let mean = 0;
  for (const value of template) mean += value;
  mean /= template.length;
  let energy = 0;
  for (const value of template) energy += (value - mean) ** 2;
  let best = { score: -1, x: cx, y: cy };
  const pick = tw * th > 1600 ? 2 : 1;
  for (let dy = -reach; dy <= reach; dy += stride) for (let dx = -reach; dx <= reach; dx += stride) {
    const [x, y] = [cx + dx, cy + dy];
    if (x < 0 || y < 0 || x + tw > width || y + th > height) continue;
    let sum = 0; let squares = 0; let cross = 0; let count = 0;
    for (let row = 0; row < th; row += pick) {
      const [line, base] = [(y + row) * width + x, row * tw];
      for (let column = 0; column < tw; column += pick) { const value = frame[line + column]; sum += value; squares += value * value; cross += value * (template[base + column] - mean); count += 1; }
    }
    const spread = Math.sqrt(Math.max(1e-6, (squares - sum * sum / count) * energy / (pick * pick)));
    const score = cross / spread;
    if (score > best.score) best = { score, x, y };
  }
  return best;
}

/**
 * Follow what is inside `box` { x, y, w, h } (0–1 of the picture) from `from` to `to`.
 * Returns [{ time, x, y }] with the centre, and `lost` when it could not go on.
 */
export async function track(media, box, from, to, onProgress, signal) {
  const points = [];
  let template; let place; let tw; let th; let lost = false;
  await readFrames(media, from, to, 15, 320, (bytes, index, time, width, height) => {
    if (lost) return;
    const frame = bytes.subarray(0, width * height);
    const cut = (x, y) => { const part = new Float32Array(tw * th); for (let row = 0; row < th; row += 1) for (let column = 0; column < tw; column += 1) part[row * tw + column] = frame[(y + row) * width + x + column]; return part; };
    if (!index) {
      tw = clamp(Math.round(box.w * width), 8, 96); th = clamp(Math.round(box.h * height), 8, 96);
      place = { x: clamp(Math.round((box.x + box.w / 2) * width - tw / 2), 0, width - tw), y: clamp(Math.round((box.y + box.h / 2) * height - th / 2), 0, height - th) };
      template = cut(place.x, place.y);
    } else {
      const rough = match(frame, width, height, template, tw, th, place.x, place.y, 24, 3);
      const fine = match(frame, width, height, template, tw, th, rough.x, rough.y, 2, 1);
      if (fine.score < 0.35) { lost = true; return; }
      place = fine;
      // The object changes slowly with light and angle; only good matches update it.
      if (fine.score > 0.8) { const fresh = cut(place.x, place.y); for (let index_ = 0; index_ < template.length; index_ += 1) template[index_] = template[index_] * 0.92 + fresh[index_] * 0.08; }
    }
    points.push({ time, x: (place.x + tw / 2) / width, y: (place.y + th / 2) / height });
    onProgress?.((time - from) / (to - from));
  }, signal);
  return { points: smooth(points, 1), lost };
}

export function smooth(points, radius) {
  return points.map((point, index) => {
    // The same distance to both sides, or the ends would lag behind.
    const reach = Math.min(radius, index, points.length - 1 - index);
    const near = points.slice(index - reach, index + reach + 1);
    return { ...point, x: near.reduce((sum, item) => sum + item.x, 0) / near.length, y: near.reduce((sum, item) => sum + item.y, 0) / near.length };
  });
}

/**
 * The model only sees faces that take a good part of the picture. Look at the whole frame, then
 * at square pieces of it, starting where the face was. The smallest pieces only now and then.
 */
function findFace(detector, sheet_, width, height, near, deep) {
  const look = (x, y, side) => {
    piece ||= new OffscreenCanvas(256, 256).getContext('2d', { willReadFrequently: true });
    piece.drawImage(sheet_, x, y, side, side, 0, 0, 256, 256);
    const best = detector.detect(piece.canvas).detections.map(item => item.boundingBox).sort((a, b) => b.width * b.height - a.width * a.height)[0];
    return best && { x: (x + (best.originX + best.width / 2) / 256 * side) / width, y: (y + (best.originY + best.height / 2) / 256 * side) / height, size: best.width / 256 * side };
  };
  const inside = (value, room) => Math.max(0, Math.min(room, value));
  if (near) { const side = Math.min(width, height, Math.max(48, near.size * 3)); const found = look(inside(near.x * width - side / 2, width - side), inside(near.y * height - side / 2, height - side), side); if (found) return found; }
  const [short, long] = [Math.min(width, height), Math.max(width, height)]; const candidates = [];
  for (const share of deep ? [1, 0.55] : [1]) {
    const side = short * share; const step = side * 0.55;
    for (let y = 0; ; y += step) { for (let x = 0; ; x += step) { candidates.push([inside(x, width - side), inside(y, height - side), side]); if (x >= width - side) break; } if (y >= height - side) break; }
    const found = candidates.splice(0).map(area => look(...area)).filter(Boolean).sort((a, b) => b.size - a.size)[0];
    if (found) return found;
  }
  return long === short ? null : look(0, 0, long);
}
let piece = null;

/** Where the interest of each moment is: faces, or movement when there are none. */
export async function followSubject(media, from, to, onProgress, signal) {
  const { vision, files } = await load();
  const { default: url } = await import('../assets/modelos/blaze_face_short_range.tflite?url');
  const detector = await vision.FaceDetector.createFromOptions(files, { baseOptions: { modelAssetBuffer: await model(url), delegate: 'CPU' }, runningMode: 'IMAGE', minDetectionConfidence: 0.45 });
  const points = [];
  let previous = null; let last = { x: 0.5, y: 0.5 }; let faces = 0; let face = null;
  try {
    await readFrames(media, from, to, 5, 480, (bytes, index, time, width, height) => {
      const image = drawable({ width, height, planes: bytes });
      const found = findFace(detector, draw(image, width, height), width, height, face, index % 5 === 0);
      image.close?.();
      face = found;
      let next = null;
      if (found) { faces += 1; next = found; }
      else if (previous) {
        let [sum, x, y] = [0, 0, 0];
        for (let row = 0; row < height; row += 4) for (let column = 0; column < width; column += 4) { const change = Math.abs(bytes[row * width + column] - previous[row * width + column]); if (change > 18) { sum += change; x += change * column; y += change * row; } }
        if (sum > 400) next = { x: x / sum / width, y: y / sum / height };
      }
      previous = bytes;
      const calm = found ? 0.6 : 0.2;
      last = next ? { x: last.x + (next.x - last.x) * (index ? calm : 1), y: last.y + (next.y - last.y) * (index ? calm : 1) } : last;
      points.push({ time, ...last });
      onProgress?.((time - from) / (to - from));
    }, signal);
  } finally { detector.close(); }
  return { points: smooth(points, 4), faces: faces > points.length * 0.2 };
}
let sheet = null;
function draw(image, width, height) {
  if (!sheet || sheet.canvas.width !== width || sheet.canvas.height !== height) sheet = new OffscreenCanvas(width, height).getContext('2d', { willReadFrequently: true });
  sheet.drawImage(image, 0, 0, width, height);
  return sheet.canvas;
}
