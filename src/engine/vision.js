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

/** How much a stretch of the frame looks like the template, taken `scale` times bigger. */
function likeness(frame, width, height, template, tw, th, cx, cy, scale) {
  let [sum, squares, cross, mean, energy] = [0, 0, 0, 0, 0]; const count = tw * th;
  for (const value of template) mean += value;
  mean /= count;
  for (let row = 0; row < th; row += 1) for (let column = 0; column < tw; column += 1) {
    const x = clamp(Math.round(cx + (column + 0.5 - tw / 2) * scale - 0.5), 0, width - 1); const y = clamp(Math.round(cy + (row + 0.5 - th / 2) * scale - 0.5), 0, height - 1);
    const value = frame[y * width + x]; const known = template[row * tw + column] - mean;
    sum += value; squares += value * value; cross += value * known; energy += known * known;
  }
  return cross / Math.sqrt(Math.max(1e-6, (squares - sum * sum / count) * energy));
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

/** The same picture at half the size. Letters and thin lines only guide a coarse search after being softened. */
function half(frame, width, height) {
  const [w, h] = [width >> 1, height >> 1]; const small_ = new Float32Array(w * h);
  for (let row = 0; row < h; row += 1) for (let column = 0; column < w; column += 1) { const at = row * 2 * width + column * 2; small_[row * w + column] = (frame[at] + frame[at + 1] + frame[at + width] + frame[at + width + 1]) / 4; }
  return small_;
}

/**
 * Follow what is inside `box` { x, y, w, h } (0–1 of the picture, from its corner), seen at the moment `at`, both ways.
 * Returns [{ time, x, y, w, h }] with the centre and the size, and `lost` when it could not go on to the end.
 */
export async function trackBox(media, box, at, from, to, onProgress, signal) {
  // The way back needs the frames in the opposite order, so they wait in memory: small and grey.
  const start = Math.max(from, at - 90); const [before, after] = [[], []]; let size;
  const follow = () => {
    let place = null; let pace = { x: 0, y: 0 }; let [w, h] = [0, 0]; let template; let [tw, th] = [0, 0]; let lost = false;
    const cut = (frame, cx, cy) => { const part = new Float32Array(tw * th); const [left, top] = [clamp(Math.round(cx - tw / 2), 0, size[0] - tw), clamp(Math.round(cy - th / 2), 0, size[1] - th)]; for (let row = 0; row < th; row += 1) for (let column = 0; column < tw; column += 1) part[row * tw + column] = frame[(top + row) * size[0] + left + column]; return part; };
    const measure = () => { tw = clamp(Math.round(w), 6, Math.min(110, size[0] - 2)); th = clamp(Math.round(h), 6, Math.min(110, size[1] - 2)); };
    return frame => {
      if (lost) return null;
      if (!place) { [w, h] = [box.w * size[0], box.h * size[1]]; measure(); place = { x: Math.round(box.x * size[0]) + tw / 2, y: Math.round(box.y * size[1]) + th / 2 }; template = cut(frame, place.x, place.y); } else {
        const small_ = half(frame, size[0], size[1]); const near = half(template, tw, th); const [hw, hh] = [size[0] >> 1, size[1] >> 1]; const [sw, sh] = [tw >> 1, th >> 1];
        // Where it should be if it kept walking the same way.
        const [left, top] = [clamp(Math.round((place.x + pace.x - tw / 2) / 2), 0, hw - sw), clamp(Math.round((place.y + pace.y - th / 2) / 2), 0, hh - sh)];
        const rough = match(small_, hw, hh, near, sw, sh, left, top, 14, 1); const fine = match(frame, size[0], size[1], template, tw, th, clamp(rough.x * 2, 0, size[0] - tw), clamp(rough.y * 2, 0, size[1] - th), 3, 1);
        if (fine.score < 0.4) { lost = true; return null; }
        const next = { x: fine.x + tw / 2, y: fine.y + th / 2 };
        pace = { x: (pace.x + next.x - place.x) / 2, y: (pace.y + next.y - place.y) / 2 }; place = next;
        let grown = 1; let best = likeness(frame, size[0], size[1], template, tw, th, place.x, place.y, 1) + 0.012;
        for (const scale of [0.95, 1.05]) { const score = likeness(frame, size[0], size[1], template, tw, th, place.x, place.y, scale); if (score > best) { best = score; grown = scale; } }
        if (grown !== 1) { w *= grown; h *= grown; measure(); template = cut(frame, place.x, place.y); }
        // It changes slowly with light and angle; only good matches update it.
        else if (fine.score > 0.8) { const fresh = cut(frame, place.x, place.y); for (let index = 0; index < template.length; index += 1) template[index] = template[index] * 0.92 + fresh[index] * 0.08; }
      }
      // Leaving the frame: the centre reached the border.
      if (place.x < tw * 0.2 || place.y < th * 0.2 || place.x > size[0] - tw * 0.2 || place.y > size[1] - th * 0.2) lost = true;
      return { x: place.x / size[0], y: place.y / size[1], w: w / size[0], h: h / size[1] };
    };
  };
  const forward = follow(); let gone = false;
  if (at - start > 0.05) await readFrames(media, start, at, 15, 400, (bytes, index, time, width, height) => { size = [width, height]; before.push({ time, frame: bytes.slice(0, width * height) }); onProgress?.(0.4 * (time - start) / (at - start)); }, signal);
  const first = { frame: null };
  await readFrames(media, at, to, 15, 400, (bytes, index, time, width, height) => {
    size = [width, height]; const frame = bytes.subarray(0, width * height); if (!index) first.frame = frame.slice();
    if (gone) return;
    const spot = forward(frame); if (spot) after.push({ time, ...spot }); else gone = true;
    onProgress?.(0.4 + 0.5 * (time - at) / Math.max(0.1, to - at));
  }, signal);
  const back = follow(); const past = [];
  if (first.frame) back(first.frame);
  for (const { time, frame } of before.reverse()) { const spot = back(frame); if (!spot) break; past.push({ time, ...spot }); }
  return { points: smooth([...past.reverse(), ...after], 1), lost: gone };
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

/** Every face in a frame, in shares. The picture is read in pieces, so small faces are seen too. */
function allFaces(detector, sheet_, width, height, known, shares) {
  const found = [];
  const look = (x, y, side) => {
    piece ||= new OffscreenCanvas(256, 256).getContext('2d', { willReadFrequently: true });
    piece.drawImage(sheet_, x, y, side, side, 0, 0, 256, 256);
    for (const { boundingBox: box, categories } of detector.detect(piece.canvas).detections) {
      const face = { x: (x + (box.originX + box.width / 2) / 256 * side) / width, y: (y + (box.originY + box.height / 2) / 256 * side) / height, w: box.width / 256 * side / width, h: box.height / 256 * side / height, score: categories[0]?.score ?? 0.5 };
      // The same face seen in two pieces is one face: the surer one stays.
      const twin = found.findIndex(item => Math.abs(item.x - face.x) < (item.w + face.w) / 3 && Math.abs(item.y - face.y) < (item.h + face.h) / 3);
      if (twin < 0) found.push(face); else if (face.score > found[twin].score) found[twin] = face;
    }
  };
  const inside = (value, room) => Math.max(0, Math.min(room, value));
  for (const face of known) { const side = Math.min(width, height, Math.max(48, face.w * width * 3)); look(inside(face.x * width - side / 2, width - side), inside(face.y * height - side / 2, height - side), side); }
  for (const share of shares) {
    const side = Math.min(width, height) * share; const step = side * 0.6;
    for (let y = 0; ; y += step) { for (let x = 0; ; x += step) { look(inside(x, width - side), inside(y, height - side), side); if (x >= width - side) break; } if (y >= height - side) break; }
  }
  return found;
}

/** Each face of a stretch as its own path: [{ points: [{ time, x, y, w, h }] }]. */
export async function followFaces(media, from, to, onProgress, signal) {
  const { vision, files } = await load();
  const { default: url } = await import('../assets/modelos/blaze_face_short_range.tflite?url');
  const detector = await vision.FaceDetector.createFromOptions(files, { baseOptions: { modelAssetBuffer: await model(url), delegate: 'CPU' }, runningMode: 'IMAGE', minDetectionConfidence: 0.5 });
  const RATE = 10; const PATIENCE = 12; const paths = [];
  try {
    await readFrames(media, from, to, RATE, 640, (bytes, index, time, width, height) => {
      const image = drawable({ width, height, planes: bytes }); const live = paths.filter(path => !path.over);
      const found = allFaces(detector, draw(image, width, height), width, height, live.map(path => path.points.at(-1)), index % 12 === 0 ? [1, 0.55, 0.34] : index % 4 === 0 ? [1, 0.55] : []);
      image.close?.();
      for (const path of live) {
        const last = path.points.at(-1);
        const near = found.map(face => ({ face, far: Math.hypot((face.x - last.x) * width, (face.y - last.y) * height) })).filter(item => item.far < last.w * width * 1.1 && item.face.w > last.w * 0.45 && item.face.w < last.w * 2.2).sort((a, b) => a.far - b.far)[0];
        if (near) { found.splice(found.indexOf(near.face), 1); path.points.push({ time, x: near.face.x, y: near.face.y, w: last.w * 0.6 + near.face.w * 0.4, h: last.h * 0.6 + near.face.h * 0.4 }); path.seen = path.points.length; path.count += 1; path.sure += near.face.score; }
        // Turned away or behind something for an instant: the cover waits where it was.
        else { path.points.push({ ...last, time }); if (path.points.length - path.seen > PATIENCE) path.over = true; }
      }
      for (const face of found) paths.push({ points: [{ time, x: face.x, y: face.y, w: face.w, h: face.h }], seen: 1, count: 1, sure: face.score });
      onProgress?.((time - from) / (to - from));
    }, signal);
  } finally { detector.close(); }
  // Folds of clothes and patterns are doubtful in every frame; a face is sure in most of them.
  return paths.filter(path => path.count > 2 && path.sure / path.count > 0.7).map(({ points, seen }) => {
    // A little before and after: better to hide too much than too little.
    const kept = smooth(points.slice(0, seen + 4), 1); const first = kept[0];
    return { points: [{ ...first, time: Math.max(from, first.time - 0.4) }, ...kept, { ...kept.at(-1), time: Math.min(to, kept.at(-1).time + 1 / RATE) }] };
  });
}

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
