// Texts, stickers, shapes and animations in code, drawn on ordinary canvases.
import { clamp } from '../core/time.js';
import { fontState } from './fonts.js';
import { CodeSheet, codeOpen, codeReady } from './codeClips.js';

const FALLBACK = 'Inter, "Segoe UI", system-ui, sans-serif';
export const alpha = (hex, opacity) => `${String(hex).slice(0, 7)}${Math.round(clamp(opacity, 0, 100) * 2.55).toString(16).padStart(2, '0')}`;

function surface(width, height) {
  const [w, h] = [Math.max(1, Math.ceil(width)), Math.max(1, Math.ceil(height))];
  const canvas = typeof OffscreenCanvas === 'undefined' ? Object.assign(document.createElement('canvas'), { width: w, height: h }) : new OffscreenCanvas(w, h);
  return [canvas, canvas.getContext('2d')];
}

/** Times of each word, in the clip's clock. Estimated by length when there is no transcription. */
export function wordTimes(text, duration) {
  const words = (text.content || '').split(/\s+/).filter(Boolean);
  if (text.words?.length === words.length) return text.words.map(word => [word.s, word.e]);
  const total = words.reduce((sum, word) => sum + word.length + 1, 0) || 1;
  let passed = 0;
  return words.map(word => { const from = passed; passed += word.length + 1; return [from / total * duration, passed / total * duration]; });
}

/** Which word is being said, and how many words or letters are already on the screen. */
export function textState(text, clock, duration, reveal) {
  const state = { active: -1, letters: Infinity, words: Infinity };
  if (text.mark) {
    const times = wordTimes(text, duration);
    state.active = times.findIndex(([from, to], index) => clock >= from && (clock < to || clock < (times[index + 1]?.[0] ?? Infinity)));
    if (text.mark.mode === 'reveal') state.words = state.active + 1;
  }
  if (reveal?.mode === 'type') state.letters = Math.floor(reveal.share * [...(text.content || '').replace(/\s+/g, '')].length + 1e-6);
  if (reveal?.mode === 'words') state.words = Math.min(state.words, Math.ceil(reveal.share * (text.content || '').split(/\s+/).length));
  return state;
}

export function drawText(text, frame, scale, state) {
  const px = Math.max(4, text.size / 100 * frame.height * scale);
  const spacing = px * (text.spacing || 0) / 100;
  const [, probe] = surface(1, 1);
  const styleOf = size => `${text.italic ? 'italic ' : ''}${text.bold ? 700 : 400} ${size}px ${text.font ? `"${text.font.replace(/"/g, '')}", ` : ''}${FALLBACK}`;
  const limit = (text.width || 88) / 100 * frame.width * scale;
  const layout = (content, size, first = 0) => {
    probe.font = styleOf(size); probe.letterSpacing = `${spacing * size / px}px`;
    const space = probe.measureText(' ').width;
    let number = first;
    const lines = [];
    for (const paragraph of (text.upper ? content.toLocaleUpperCase() : content).split('\n')) {
      let line = { words: [], width: 0, size };
      for (const word of paragraph.split(/\s+/).filter(Boolean)) {
        const width = probe.measureText(word).width;
        if (line.words.length && line.width + space + width > limit) { lines.push(line); line = { words: [], width: 0, size }; }
        const x = line.words.length ? line.width + space : 0;
        line.words.push({ word, x, width, number }); line.width = x + width; number += 1;
      }
      lines.push(line);
    }
    return lines;
  };
  const lines = layout(text.content || ' ', px);
  if (text.second) lines.push(...layout(text.second, px * 0.72, 1e6).map(line => ({ ...line, second: true })));
  const step = line => line.size * (text.line || 120) / 100;
  // A text with a place of its own keeps the width, so what is aligned to a side does not walk with the words.
  const width = Math.max(text.block ? limit : 1, ...lines.map(line => line.width));
  const height = lines.reduce((sum, line) => sum + step(line), 0);
  const stroke = text.stroke?.width ? text.stroke.width / 100 * px : 0;
  const { shadow } = text;
  const reach = shadow ? Math.max(Math.abs(shadow.x), Math.abs(shadow.y)) / 100 * px + shadow.blur / 100 * px * 1.6 : 0;
  const boxPad = text.box ? text.box.pad / 100 * px : 0;
  const markPad = text.mark?.mode === 'box' ? px * 0.16 : 0;
  const pad = Math.ceil(Math.max(boxPad, stroke + reach, markPad) + px * 0.12 + 2);
  const [canvas, context] = surface(width + pad * 2, height + pad * 2);
  context.textBaseline = 'alphabetic'; context.lineJoin = 'round'; context.miterLimit = 2;
  if (text.box) {
    context.fillStyle = alpha(text.box.color, text.box.opacity);
    const boxHeight = height + boxPad * 1.2;
    context.beginPath();
    context.roundRect(pad - boxPad, pad - boxPad * 0.6, width + boxPad * 2, boxHeight, text.box.radius / 100 * boxHeight / 2);
    context.fill();
  }
  const visible = [];
  let top = pad;
  let letters = 0;
  for (const line of lines) {
    const left = pad + (text.align === 'left' ? 0 : text.align === 'right' ? width - line.width : (width - line.width) / 2);
    const base = top + step(line) / 2 + line.size * 0.35;
    for (const item of line.words) {
      const count = [...item.word].length;
      const allowed = line.second ? count : clamp(state.letters - letters, 0, count);
      if (!line.second) letters += count;
      if (allowed <= 0 || (!line.second && item.number >= state.words)) continue;
      visible.push({ text: [...item.word].slice(0, allowed).join(''), x: left + item.x, y: base, size: line.size, width: item.width, active: item.number === state.active, second: line.second });
    }
    top += step(line);
  }
  const prepare = item => { context.font = styleOf(item.size); context.letterSpacing = `${spacing * item.size / px}px`; };
  if (markPad) for (const item of visible.filter(word => word.active)) {
    context.fillStyle = text.mark.color;
    context.beginPath(); context.roundRect(item.x - markPad, item.y - item.size * 0.86, item.width + markPad * 2, item.size * 1.12, item.size * 0.16); context.fill();
  }
  if (shadow) { context.shadowColor = alpha(shadow.color, shadow.opacity); context.shadowBlur = shadow.blur / 100 * px * 1.6; context.shadowOffsetX = shadow.x / 100 * px; context.shadowOffsetY = shadow.y / 100 * px; }
  if (stroke) { context.strokeStyle = text.stroke.color; context.lineWidth = stroke * 2; for (const item of visible) { prepare(item); context.strokeText(item.text, item.x, item.y); } context.shadowColor = 'transparent'; }
  for (const item of visible) {
    prepare(item);
    context.fillStyle = item.active && text.mark?.mode === 'color' ? text.mark.color : item.second ? text.secondColor || text.color : text.color;
    context.fillText(item.text, item.x, item.y);
  }
  return { canvas, width: canvas.width, height: canvas.height, natural: [canvas.width / scale, canvas.height / scale] };
}

export function drawSticker(symbol, frame, scale) {
  const px = 0.24 * frame.height * scale;
  const [canvas, context] = surface(px * 1.4, px * 1.4);
  context.font = `${px}px "Segoe UI Emoji", "Noto Color Emoji", sans-serif`;
  context.textAlign = 'center'; context.textBaseline = 'middle';
  context.fillText(symbol, canvas.width / 2, canvas.height / 2 + px * 0.05);
  return { canvas, width: canvas.width, height: canvas.height, natural: [canvas.width / scale, canvas.height / scale] };
}

const polygon = (count, turn, radius = () => 1) => Array.from({ length: count }, (_, index) => { const angle = turn + index / count * Math.PI * 2; const r = radius(index); return [0.5 + Math.cos(angle) * r / 2, 0.5 + Math.sin(angle) * r / 2]; });
const POINTS = {
  triangle: [[0.5, 0], [1, 1], [0, 1]],
  star: polygon(10, -Math.PI / 2, index => (index % 2 ? 0.42 : 1)),
  hexagon: polygon(6, 0),
  arrow: [[0, 0.32], [0.6, 0.32], [0.6, 0], [1, 0.5], [0.6, 1], [0.6, 0.68], [0, 0.68]],
  arrow2: [[0, 0.5], [0.25, 0], [0.25, 0.32], [0.75, 0.32], [0.75, 0], [1, 0.5], [0.75, 1], [0.75, 0.68], [0.25, 0.68], [0.25, 1]],
};
export function shapePath(context, kind, x, y, w, h) {
  context.beginPath();
  if (POINTS[kind]) { POINTS[kind].forEach(([px, py], index) => context[index ? 'lineTo' : 'moveTo'](x + px * w, y + py * h)); context.closePath(); }
  else if (kind === 'circle') context.ellipse(x + w / 2, y + h / 2, w / 2, h / 2, 0, 0, Math.PI * 2);
  else if (kind === 'ring') { context.ellipse(x + w / 2, y + h / 2, w / 2, h / 2, 0, 0, Math.PI * 2); context.moveTo(x + w * 0.86, y + h / 2); context.ellipse(x + w / 2, y + h / 2, w * 0.36, h * 0.36, 0, 0, Math.PI * 2, true); }
  else if (kind === 'round') context.roundRect(x, y, w, h, Math.min(w, h) * 0.22);
  else if (kind === 'line') context.roundRect(x, y + h * 0.4, w, h * 0.2, h * 0.1);
  else if (kind === 'heart') { context.moveTo(x + w / 2, y + h); context.bezierCurveTo(x - w * 0.32, y + h * 0.5, x + w * 0.08, y - h * 0.22, x + w / 2, y + h * 0.24); context.bezierCurveTo(x + w * 0.92, y - h * 0.22, x + w * 1.32, y + h * 0.5, x + w / 2, y + h); context.closePath(); }
  else if (kind === 'bubble') { const r = Math.min(w, h) * 0.2; const b = h * 0.8; context.roundRect(x, y, w, b, r); context.moveTo(x + w * 0.22, y + b - 1); context.lineTo(x + w * 0.18, y + h); context.lineTo(x + w * 0.42, y + b - 1); context.closePath(); }
  else context.rect(x, y, w, h);
}
export function drawShape(shape, frame, scale) {
  const [w, h] = [shape.w / 100 * frame.height * scale, shape.h / 100 * frame.height * scale];
  const stroke = (shape.stroke?.width || 0) / 100 * frame.height * 0.1 * scale;
  const pad = stroke + 2;
  const [canvas, context] = surface(w + pad * 2, h + pad * 2);
  shapePath(context, shape.kind, pad, pad, w, h);
  if (!shape.hollow) { context.fillStyle = shape.color; context.fill(); }
  if (stroke || shape.hollow) { context.lineJoin = 'round'; context.strokeStyle = shape.stroke?.color || shape.color; context.lineWidth = Math.max(stroke, 2 * scale); context.stroke(); }
  return { canvas, width: canvas.width, height: canvas.height, natural: [canvas.width / scale, canvas.height / scale] };
}

/** Drawn pictures of a scene, kept until something about them changes. */
export class DrawingCache {
  /** `onReady` is called when something that was missing arrives; `onProblem` when a piece of code stops. */
  constructor({ onReady = null, onProblem = null } = {}) { this.items = new Map(); this.onReady = onReady; this.onProblem = onProblem; }

  /** The picture of an animation in code. With `strict`, as in the export, a problem is an error. */
  code(item, width, height, strict = false) {
    const { clip } = item;
    if (!codeOpen()) { if (strict) throw new Error('A parte que desenha as animações em código não abriu.'); codeReady().then(() => this.onReady?.(), error => this.onProblem?.(clip, error)); return null; }
    let known = this.items.get(item.key);
    if (!known?.sheet) { known = { sheet: new CodeSheet(), count: 0 }; this.items.set(item.key, known); if (this.items.size > 200) this.items.delete(this.items.keys().next().value); }
    // Sharper as it grows, up to the double.
    const scale = clamp(2 ** (Math.ceil(Math.log2(Math.max(0.05, item.scale)) * 2) / 2), 0.25, 2);
    const time = Math.round(item.source * 1e4) / 1e4;
    const [wide, high] = [Math.max(1, Math.round(width * scale)), Math.max(1, Math.round(height * scale))];
    const { last } = known;
    if (last && last.code === clip.code && last.time === time && last.out === clip.out && last.wide === wide && last.high === high && last.fonts === fontState.loaded) return known.picture;
    known.last = { code: clip.code, time, out: clip.out, wide, high, fonts: fontState.loaded }; known.count += 1;
    try {
      const canvas = known.sheet.draw(clip.code, wide, high, time, clip.code.length || clip.out);
      known.picture = { key: `d:${item.key}`, version: `c${known.count}`, image: canvas, width: wide, height: high, natural: [width, height] };
    } catch (error) { if (strict) throw new Error(`A animação “${clip.name}” parou: ${error.message}`); known.picture = null; this.onProblem?.(clip, error); }
    return known.picture;
  }

  picture(item, width, height, strict = false) {
    if (item.clip.code) return this.code(item, width, height, strict);
    const frame = { width, height };
    // Redrawn sharper as it grows, in few steps so an animation does not redraw every frame.
    const scale = clamp(2 ** (Math.ceil(Math.log2(Math.max(0.05, item.scale)) * 2) / 2), 0.25, 4);
    const { clip } = item;
    const state = clip.text ? textState(clip.text, item.local, clip.out - clip.in, item.reveal) : null;
    const known = this.items.get(item.key);
    const data = clip.text || clip.shape || clip.symbol;
    const version = `${width}x${height}@${scale}:${state ? `${state.active},${state.letters},${state.words}` : ''}:${fontState.loaded}`;
    if (known && known.data === data && known.version.startsWith(`${version}#`)) return known;
    const drawn = clip.text ? drawText(clip.text, frame, scale, state) : clip.shape ? drawShape(clip.shape, frame, scale) : drawSticker(clip.symbol, frame, scale);
    this.count = (this.count || 0) + 1;
    const picture = { key: `d:${item.key}`, version: `${version}#${this.count}`, image: drawn.canvas, width: drawn.width, height: drawn.height, natural: drawn.natural, data };
    this.items.set(item.key, picture);
    if (this.items.size > 200) this.items.delete(this.items.keys().next().value);
    return picture;
  }
}
