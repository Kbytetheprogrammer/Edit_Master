// Where the animations written in code run: a small JavaScript of its own (QuickJS, in
// WebAssembly), without the page, files, network or clock. It receives a pencil that looks like
// the canvas one and only takes notes; the notes are what this program then draws.
import { newQuickJSWASMModuleFromVariant, newVariant } from 'quickjs-emscripten-core';
import variant from '@jitl/quickjs-ng-wasmfile-release-sync';

const MEMORY = 96 * 1024 * 1024;
const STACK = 512 * 1024;
/** Numbers in the notes of one frame. A busy drawing uses some tens of thousands. */
const NOTES = 2 ** 21;
const LAYERS = 8;

const METHODS = ['save', 'restore', 'translate', 'rotate', 'scale', 'transform', 'setTransform', 'resetTransform', 'beginPath', 'closePath', 'moveTo', 'lineTo', 'quadraticCurveTo', 'bezierCurveTo', 'arc', 'arcTo', 'ellipse', 'rect', 'roundRect', 'fillRect', 'strokeRect', 'clearRect', 'setLineDash',
  'fill', 'stroke', 'clip', 'fillText', 'strokeText', 'drawImage', 'gradient', 'stop', 'path', 'addPath', 'use'];
const CODE = Object.fromEntries(METHODS.map((name, index) => [name, index]));
const PLAIN = METHODS.slice(0, CODE.setLineDash);
const NUMBERS = { lineWidth: 1, miterLimit: 10, globalAlpha: 1, shadowBlur: 0, shadowOffsetX: 0, shadowOffsetY: 0, lineDashOffset: 0 };
const WORDS = { font: '10px sans-serif', shadowColor: 'rgba(0, 0, 0, 0)', globalCompositeOperation: 'source-over', lineCap: 'butt', lineJoin: 'miter', textAlign: 'start', textBaseline: 'alphabetic', direction: 'ltr', filter: 'none', letterSpacing: '0px', wordSpacing: '0px' };
const PAINTS = { fillStyle: '#000000', strokeStyle: '#000000' };
const SETTINGS = [...Object.keys(NUMBERS), ...Object.keys(WORDS), ...Object.keys(PAINTS)];
const SET = 100;
/** Only these change the picture itself; `url()` would look for something outside. */
const FILTER = /^(none|(\s*(blur|brightness|contrast|drop-shadow|grayscale|hue-rotate|invert|opacity|saturate|sepia)\((?:[^()]|\([^()]*\))*\)\s*)+)$/;

// Runs inside, before the code of the animation. Answers with two functions that only the program sees.
const INSIDE = `(measure, log) => {
'use strict';
const CODE = ${JSON.stringify(CODE)}, NUMBERS = ${JSON.stringify(NUMBERS)}, WORDS = ${JSON.stringify(WORDS)}, PAINTS = ${JSON.stringify(PAINTS)}, SETTINGS = ${JSON.stringify(SETTINGS)};
const { Float64Array, Map, Array, Error, TypeError, JSON, Object, String, Math, Number } = globalThis;
let notes = new Float64Array(8192), count = 0, epoch = 0, things = 0, layers = 0, names = new Map(), fresh = [], renew = true;
const put = value => { if (count === notes.length) { if (count >= ${NOTES}) throw new Error('Too much drawing in one frame'); const more = new Float64Array(count * 2); more.set(notes); notes = more; } notes[count++] = value; };
const word = value => { const text = String(value).slice(0, 4000); let at = names.get(text); if (at === undefined) { at = names.size; names.set(text, at); fresh.push(text); } return at; };
const note = (code, target, list) => { put(code); put(target); put(list.length); for (let at = 0; at < list.length; at += 1) put(+list[at]); };
class CanvasGradient {
  constructor(kind, list) { this.about = { kind, list: list.map(Number), stops: [], id: 0, epoch: -1 }; }
  addColorStop(place, color) { this.about.stops.push([Number(place), String(color)]); this.about.epoch = -1; }
}
const paint = value => { const about = value.about; if (about.epoch !== epoch) { about.epoch = epoch; about.id = things++; note(CODE.gradient, about.id, [about.kind, ...about.list]); for (const [place, color] of about.stops) note(CODE.stop, about.id, [place, word(color)]); } return about.id; };
class Path2D {
  constructor(from) { this.about = { svg: typeof from === 'string' ? from : '', steps: from instanceof Path2D ? [...from.about.steps] : [], id: 0, epoch: -1 }; if (from instanceof Path2D) this.about.svg = from.about.svg; }
  addPath(other) { this.about.steps.push([CODE.addPath, other]); this.about.epoch = -1; }
}
for (const name of ['closePath', 'moveTo', 'lineTo', 'quadraticCurveTo', 'bezierCurveTo', 'arc', 'arcTo', 'ellipse', 'rect', 'roundRect']) Path2D.prototype[name] = function (...list) { this.about.steps.push([CODE[name], list.flat()]); this.about.epoch = -1; };
const outline = value => { const about = value.about; if (about.epoch !== epoch) { const inner = about.steps.map(step => (step[0] === CODE.addPath ? outline(step[1]) : 0)); about.epoch = epoch; about.id = things++; note(CODE.path, about.id, [word(about.svg)]); about.steps.forEach((step, at) => (step[0] === CODE.addPath ? note(CODE.addPath, about.id, [inner[at]]) : note(step[0], about.id, step[1]))); } return about.id; };
const usual = () => ({ ...NUMBERS, ...WORDS, ...PAINTS, dash: [] });
class Pencil {
  constructor(sheet) { this.canvas = sheet; this.epoch = -1; this.id = 0; this.now = usual(); this.kept = []; }
}
const start = (pencil, id) => { pencil.epoch = epoch; pencil.id = id; pencil.now = usual(); pencil.kept = []; };
const ready = pencil => { if (pencil.epoch !== epoch) { if (layers >= ${LAYERS}) throw new Error('At most ${LAYERS} layers in one frame'); start(pencil, -2 - layers++); note(CODE.use, pencil.id, []); } return pencil.id; };
const at = Pencil.prototype;
for (const name of ${JSON.stringify(PLAIN)}) at[name] = function (...list) {
  const id = ready(this);
  if (name === 'save') this.kept.push({ ...this.now }); else if (name === 'restore') { if (!this.kept.length) return; this.now = this.kept.pop(); }
  if ((name === 'setTransform' || name === 'transform') && list[0] && typeof list[0] === 'object') list = ['a', 'b', 'c', 'd', 'e', 'f'].map(part => list[0][part]);
  note(CODE[name], id, name === 'roundRect' ? list.flat() : list);
};
at.setLineDash = function (list) { this.now.dash = Array.from(list, Number); note(CODE.setLineDash, ready(this), this.now.dash); };
at.getLineDash = function () { return [...this.now.dash]; };
for (const name of ['fill', 'stroke', 'clip']) at[name] = function (first, second) { const id = ready(this); const path = first instanceof Path2D ? outline(first) : -1; note(CODE[name], id, [path, (path < 0 ? first : second) === 'evenodd' ? 1 : 0]); };
for (const name of ['fillText', 'strokeText']) at[name] = function (text, x, y, most) { const id = ready(this); note(CODE[name], id, most === undefined ? [word(text), x, y] : [word(text), x, y, most]); };
at.drawImage = function (sheet, ...place) { if (!(sheet instanceof Layer)) throw new TypeError('drawImage only takes what createLayer() returns. Pictures and videos are clips of their own.'); const other = ready(sheet.ctx); note(CODE.drawImage, ready(this), [other, ...place]); };
at.createLinearGradient = (...list) => new CanvasGradient(0, list.slice(0, 4)); at.createRadialGradient = (...list) => new CanvasGradient(1, list.slice(0, 6)); at.createConicGradient = (...list) => new CanvasGradient(2, list.slice(0, 3));
const measured = new Map();
at.measureText = function (text) { const key = this.now.font + '|' + this.now.letterSpacing + '|' + text; let size = measured.get(key); if (!size) { size = JSON.parse(measure(this.now.font, this.now.letterSpacing, String(text).slice(0, 4000))); if (measured.size > 3000) measured.clear(); measured.set(key, size); } return { ...size }; };
SETTINGS.forEach((name, index) => Object.defineProperty(at, name, {
  get() { return this.now[name]; },
  set(value) {
    const id = ready(this);
    if (name in NUMBERS) { value = Number(value); if (!Number.isFinite(value) || this.now[name] === value) return; note(${SET} + index, id, [value]); }
    else if (value instanceof CanvasGradient) { if (!(name in PAINTS)) return; note(${SET} + index, id, [paint(value), 1]); }
    else { value = String(value); if (this.now[name] === value) return; note(${SET} + index, id, name in PAINTS ? [word(value), 0] : [word(value)]); }
    this.now[name] = value;
  } }));
let [W, H] = [1920, 1080];
class Layer { constructor() { this.ctx = new Pencil(this); } get width() { return W; } get height() { return H; } getContext() { return this.ctx; } }
const main = new Pencil({ get width() { return W; }, get height() { return H; } });

let seed = 1;
const next = () => { seed = (seed + 0x6D2B79F5) | 0; let value = Math.imul(seed ^ (seed >>> 15), 1 | seed); value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value; return ((value ^ (value >>> 14)) >>> 0) / 4294967296; };
const give = values => { for (const [name, value] of Object.entries(values)) Object.defineProperty(globalThis, name, { value, writable: true, configurable: true }); };
Math.random = next;
const clamp = (value, low = 0, high = 1) => Math.min(high, Math.max(low, value));
const bounce = x => (x < 1 / 2.75 ? 7.5625 * x * x : x < 2 / 2.75 ? 7.5625 * (x -= 1.5 / 2.75) * x + 0.75 : x < 2.5 / 2.75 ? 7.5625 * (x -= 2.25 / 2.75) * x + 0.9375 : 7.5625 * (x -= 2.625 / 2.75) * x + 0.984375);
const soft = shape => x => shape(clamp(x));
const ease = { linear: soft(x => x), in: soft(x => x ** 3), out: soft(x => 1 - (1 - x) ** 3), inOut: soft(x => (x < 0.5 ? 4 * x ** 3 : 1 - (2 - 2 * x) ** 3 / 2)), outBack: soft(x => 1 + 2.70158 * (x - 1) ** 3 + 1.70158 * (x - 1) ** 2), outElastic: soft(x => (x === 0 || x === 1 ? x : 2 ** (-10 * x) * Math.sin((x * 10 - 0.75) * 2 * Math.PI / 3) + 1)), outBounce: soft(bounce) };
const random = number => { let value = Math.imul(Math.floor(Number(number) * 1000) ^ 0x9E3779B9, 0x85EBCA6B); value = Math.imul(value ^ (value >>> 13), 0xC2B2AE35); return ((value ^ (value >>> 16)) >>> 0) / 4294967296; };
const lerp = (a, b, share) => a + (b - a) * share;
// Heights already drawn and a shuffled order: much faster here than mixing the bits of each corner.
const { Uint8Array, Math: { floor } } = globalThis;
const order = new Uint8Array(512); const heights = new Float64Array(256);
{ const list = Array.from({ length: 256 }, (_, at) => at); for (let at = 255; at > 0; at -= 1) { const other = Math.floor(random(at * 1.37) * (at + 1)); [list[at], list[other]] = [list[other], list[at]]; } for (let at = 0; at < 512; at += 1) order[at] = list[at & 255]; for (let at = 0; at < 256; at += 1) heights[at] = random(at + 0.5) * 2 - 1; }
const noise = (x, y = 0, z = 0) => {
  let i = floor(x), j = floor(y), k = floor(z); let u = x - i, v = y - j, w = z - k; i &= 255; j &= 255; k &= 255;
  u = u * u * (3 - 2 * u); v = v * v * (3 - 2 * v);
  const a = order[i] + j, b = order[i + 1] + j; const c = order[a & 255] + k, d = order[(a + 1) & 255] + k, e = order[b & 255] + k, f = order[(b + 1) & 255] + k;
  const g = heights[c & 255], h = heights[d & 255]; const l = g + (heights[e & 255] - g) * u; const near = l + (h + (heights[f & 255] - h) * u - l) * v;
  if (w === 0) return near;
  w = w * w * (3 - 2 * w); const m = heights[(c + 1) & 255], n = heights[(d + 1) & 255]; const o = m + (heights[(e + 1) & 255] - m) * u;
  return near + (o + (n + (heights[(f + 1) & 255] - n) * u - o) * v - near) * w;
};
const say = (...list) => log(list.map(item => { try { return typeof item === 'string' ? item : JSON.stringify(item) ?? String(item); } catch { return String(item); } }).join(' '));
const NoClock = class { constructor() { throw new Error('Date does not exist here: use time, so that the export equals the preview'); } static now() { return new NoClock(); } };
delete globalThis.performance;
give({ Path2D, Date: NoClock, clamp, lerp, ease, random, noise, remap: (value, a, b, c, d) => c + (d - c) * (b === a ? 0 : (value - a) / (b - a)), createLayer: () => new Layer(), console: { log: say, warn: say, error: say, info: say } });

const seedOf = time => { seed = 0x2F6E2B1 ^ Math.imul(Math.round(time * 1000) + 1, 0x9E3779B1); };
let values = {};
return {
  begin(width, height) { [W, H] = [width, height]; seed = 7; },
  frame(draw, width, height, time, duration, chosen) {
    [W, H] = [width, height]; if (chosen) values = JSON.parse(chosen);
    count = 0; fresh = []; renew = names.size > 4000 || epoch === 0; if (renew) names = new Map();
    epoch += 1; things = 0; layers = 0; start(main, -1); seedOf(time);
    draw(main, { width, height, time, duration, progress: duration > 0 ? clamp(time / duration) : 0, params: { ...values } });
    return JSON.stringify([count, renew, fresh]);
  },
  notes: () => notes.buffer,
};
}`;

/** What went wrong inside, with the line of the animation. */
export class CodeProblem extends Error {}
function explain(dumped, source = '') {
  const [, line, column] = /animation\.js:(\d+)(?::(\d+))?/.exec(dumped?.stack || '') || [];
  const near = line && (source.split('\n')[line - 1] || '').slice(Math.max(0, (column || 1) - 30)).trim().slice(0, 70);
  const said = dumped?.message !== undefined ? `${dumped.name && dumped.name !== 'Error' ? `${dumped.name}: ` : ''}${dumped.message}` : String(dumped);
  return `${said}${line ? ` (linha ${line}${near ? `: ${near}` : ''})` : ''}`;
}

/** Open the little JavaScript. `bytes` is its WebAssembly file. */
export const openWorlds = bytes => newQuickJSWASMModuleFromVariant(newVariant(variant, { wasmBinary: bytes }));

/** One animation, loaded and ready to be asked for any moment. */
export class World {
  constructor(module, source, { width = 1920, height = 1080, measure = () => ({ width: 0 }), limit = 1500 } = {}) {
    this.runtime = module.newRuntime(); this.runtime.setMemoryLimit(MEMORY); this.runtime.setMaxStackSize(STACK);
    this.runtime.setInterruptHandler(() => performance.now() > this.deadline);
    this.source = source; this.vm = this.runtime.newContext(); this.logs = []; this.names = []; this.handles = [];
    try {
      const { vm } = this;
      const ask = vm.newFunction('measure', (...list) => vm.newString(JSON.stringify(measure(...list.map(item => String(vm.dump(item)))))));
      const log = vm.newFunction('log', text => { if (this.logs.length < 20) this.logs.push(String(vm.dump(text)).slice(0, 300)); });
      this.handles.push(ask, log);
      const make = this.keep(this.run(() => vm.evalCode(`(${INSIDE})`, 'pencil.js'), limit));
      this.tools = this.keep(this.run(() => vm.callFunction(make, vm.undefined, ask, log), limit));
      for (const name of ['begin', 'frame', 'notes']) this[`${name}_`] = this.keep(vm.getProp(this.tools, name));
      this.run(() => vm.callFunction(this.begin_, vm.undefined, vm.newNumber(width), vm.newNumber(height)), limit).dispose();
      // Files written as modules work too.
      this.run(() => vm.evalCode(source.replace(/(^|;)([ \t]*)export\s+(?:default\s+)?(?=(?:async\s+)?(?:function|const|let|var|class)\b)/gm, '$1$2'), 'animation.js'), limit).dispose();
      this.draw = this.keep(this.run(() => vm.evalCode('typeof draw === "function" ? draw : null', 'end.js'), limit));
      if (vm.typeof(this.draw) !== 'function') throw new CodeProblem('O código precisa ter uma função chamada draw(ctx, { time, duration, progress, width, height, params }).');
      const told = this.run(() => vm.evalCode('typeof PARAMS === "object" && PARAMS ? JSON.stringify(PARAMS) : "{}"', 'end.js'), limit);
      this.declared = JSON.parse(vm.getString(told)); told.dispose();
    } catch (error) { this.close(); throw error; }
  }

  keep(handle) { this.handles.push(handle); return handle; }

  run(work, limit) {
    this.deadline = performance.now() + limit;
    const answer = work();
    if (!answer.error) return answer.value;
    const dumped = this.vm.dump(answer.error); answer.error.dispose();
    throw new CodeProblem(/interrupted/.test(dumped?.message || '') ? 'O código desta animação demora demais para desenhar um quadro.' : explain(dumped, this.source));
  }

  /** The notes of one moment: `numbers` is a view that is only good until the next call. */
  frame({ width, height, time, duration, values }, limit = 1500) {
    const { vm } = this; const list = [this.draw];
    for (const value of [width, height, time, duration]) list.push(vm.newNumber(value));
    // The settings cross only when they change.
    const fresh = values !== this.values;
    list.push(fresh ? vm.newString(JSON.stringify(values || {})) : vm.undefined);
    const told = this.run(() => vm.callFunction(this.frame_, vm.undefined, ...list), limit);
    this.values = values;
    const [count, renew, names] = JSON.parse(vm.getString(told)); told.dispose(); list.slice(1).forEach(item => item !== vm.undefined && item.dispose());
    if (renew) this.names = []; this.names.push(...names);
    const buffer = this.run(() => vm.callFunction(this.notes_, vm.undefined), limit);
    const life = vm.getArrayBuffer(buffer); const bytes = life.value;
    const numbers = new Float64Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + Math.min(bytes.byteLength, count * 8)));
    life.dispose(); buffer.dispose();
    return { numbers, names: this.names };
  }

  close() { for (const handle of this.handles.splice(0)) if (handle.alive) handle.dispose(); try { this.vm.dispose(); this.runtime.dispose(); } catch { /* memory that stays is given back with the module */ } }
}

/**
 * Draw the notes. `sheet(id)` gives the drawing context of a layer, clean; -1 is the main one.
 * `unit` is how many real pixels one unit of the animation has.
 */
export function replay({ numbers, names }, main, unit, sheet, makePath = svg => new Path2D(svg)) {
  const sheets = new Map([[-1, main]]); const gradients = new Map(); const paths = new Map();
  const begin = context => { context.setTransform(unit, 0, 0, unit, 0, 0); };
  begin(main);
  const text = index => names[index] ?? '';
  let at = 0; let deep = 0;
  while (at + 3 <= numbers.length) {
    const code = numbers[at]; const target = numbers[at + 1]; const length = numbers[at + 2];
    if (!(length >= 0 && at + 3 + length <= numbers.length)) break;
    const list = Array.from(numbers.subarray(at + 3, at + 3 + length)); at += 3 + length;
    if (code === CODE.gradient) { try { gradients.set(target, [main.createLinearGradient, main.createRadialGradient, main.createConicGradient][list[0]].apply(main, list.slice(1))); } catch { gradients.delete(target); } continue; }
    if (code === CODE.stop) { try { gradients.get(target)?.addColorStop(list[0], text(list[1])); } catch { /* a colour that does not exist */ } continue; }
    if (code === CODE.path) { paths.set(target, makePath(text(list[0]))); continue; }
    if (code === CODE.addPath) { const other = paths.get(list[0]); if (other) paths.get(target)?.addPath(other); continue; }
    if (code === CODE.use) { const context = sheet(target); begin(context); sheets.set(target, context); continue; }
    if (target >= 0) { const path = paths.get(target); const name = METHODS[code]; if (path && name) try { if (name === 'roundRect') path.roundRect(...list.slice(0, 4), list.slice(4)); else path[name]?.(...list); } catch { /* a circle smaller than nothing */ } continue; }
    const context = sheets.get(target); if (!context) continue;
    if (code >= SET) {
      const name = SETTINGS[code - SET]; if (!name) continue;
      if (name in NUMBERS) {
        // Shadows are measured in real pixels by the canvas, unlike everything else.
        context[name] = /^shadow/.test(name) ? list[0] * unit : list[0];
      } else if (name in PAINTS) { const value = list[1] ? gradients.get(list[0]) : text(list[0]); if (value) context[name] = value; } else if (name === 'filter') { const value = text(list[0]); context.filter = FILTER.test(value) ? value.replace(/(-?[\d.]+)px/g, (all, size) => `${size * unit}px`) : 'none'; } else context[name] = text(list[0]);
      continue;
    }
    const name = METHODS[code]; if (!name) continue;
    try {
      if (name === 'save') { deep += 1; if (deep < 4000) context.save(); } else if (name === 'setTransform') context.setTransform(...matrix(unit, list)); else if (name === 'resetTransform') begin(context);
      else if (name === 'roundRect') context.roundRect(...list.slice(0, 4), list.slice(4)); else if (name === 'setLineDash') context.setLineDash(list);
      else if (name === 'fill' || name === 'stroke' || name === 'clip') { const path = paths.get(list[0]); const rule = name === 'stroke' ? [] : [list[1] ? 'evenodd' : 'nonzero']; if (path) context[name](path, ...rule); else context[name](...rule); } else if (name === 'fillText' || name === 'strokeText') context[name](text(list[0]), ...list.slice(1));
      else if (name === 'drawImage') { const other = sheets.get(list[0])?.canvas; if (other && other !== context.canvas) drawLayer(context, other, unit, list.slice(1)); } else context[name](...list);
    } catch { /* what the canvas refuses, such as a circle with a negative radius, is only not drawn */ }
  }
}
const matrix = (unit, [a = 1, b = 0, c = 0, d = 1, e = 0, f = 0]) => [a * unit, b * unit, c * unit, d * unit, e * unit, f * unit];
function drawLayer(context, picture, unit, list) {
  const [width, height] = [picture.width / unit, picture.height / unit];
  if (list.length >= 8) { const [x, y, w, h, ...place] = list; context.drawImage(picture, x * unit, y * unit, w * unit, h * unit, ...place); } else { const [x = 0, y = 0, w = width, h = height] = list; context.drawImage(picture, x, y, w, h); }
}
