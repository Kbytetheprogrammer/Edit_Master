// Animations written in code: what a clip keeps of them. Only data lives here; the code itself
// runs apart from the program (engine/codeWorld.js), where it can draw and nothing else.
import { clamp } from './time.js';

export const CODE_CLIP_LIMIT = 60_000;
const MOST = 24;
const KINDS = ['number', 'color', 'text', 'toggle', 'choice'];
const words = (value, size) => [...String(value ?? '')].filter(char => char >= ' ' && char !== '\x7f').join('').trim().slice(0, size);
const real = (value, fallback) => (typeof value === 'number' && Number.isFinite(value) ? clamp(value, -1e6, 1e6) : fallback);
/** `#rgb` and `#rrggbb` become `#rrggbb`; anything else is not a colour. */
const colour = value => { const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(String(value ?? ''))?.[1]; return hex && `#${hex.length === 3 ? [...hex].map(digit => digit + digit).join('') : hex}`.toLowerCase(); };

/** A value that fits the setting, or its usual one. */
export function fitValue(param, value) {
  if (param.type === 'number') return clamp(real(value, param.value), param.min, param.max);
  if (param.type === 'color') return colour(value) || param.value;
  if (param.type === 'toggle') return typeof value === 'boolean' ? value : param.value;
  if (param.type === 'choice') return param.options.some(option => option[0] === value) ? value : param.value;
  return typeof value === 'string' ? value.slice(0, 500) : param.value;
}

/** The settings that the code declares in PARAMS: `{ size: { label, type, value, min, max } }`. */
export function cleanParams(raw) {
  const list = Array.isArray(raw) ? raw.map(item => [item?.id, item]) : Object.entries(raw && typeof raw === 'object' ? raw : {});
  const seen = new Set(); const result = [];
  for (const [id, given] of list.slice(0, MOST)) {
    // The name becomes part of the name of a keyframe track, so it stays simple.
    if (!/^[A-Za-z_][A-Za-z0-9_]{0,39}$/.test(id) || seen.has(id) || ['__proto__', 'constructor', 'prototype'].includes(id)) continue;
    const plain = given && typeof given === 'object' ? given : { value: given };
    const guess = typeof plain.value === 'boolean' ? 'toggle' : typeof plain.value === 'number' ? 'number' : colour(plain.value) ? 'color' : 'text';
    const type = Array.isArray(plain.options) ? 'choice' : KINDS.includes(plain.type) ? plain.type : guess;
    const param = { id, label: words(plain.label, 40) || id, type };
    if (type === 'number') {
      const value = real(plain.value, 0);
      const low = real(plain.min, Math.min(0, value)); const high = real(plain.max, Math.max(low + 1, value * 2, 100));
      Object.assign(param, { min: Math.min(low, high), max: Math.max(low, high) });
      if (param.min === param.max) param.max += 1;
      param.step = clamp(real(plain.step, (param.max - param.min) / 200), 1e-4, param.max - param.min); param.value = clamp(value, param.min, param.max);
    } else if (type === 'color') param.value = colour(plain.value) || '#ffffff';
    else if (type === 'toggle') param.value = Boolean(plain.value);
    else if (type === 'choice') {
      param.options = plain.options.slice(0, 20).map(option => (Array.isArray(option) ? [words(option[0], 40), words(option[1] ?? option[0], 40)] : [words(option, 40), words(option, 40)])).filter(option => option[0]);
      if (!param.options.length) continue;
      param.value = param.options.some(option => option[0] === plain.value) ? plain.value : param.options[0][0];
    } else param.value = typeof plain.value === 'string' ? plain.value.slice(0, 500) : '';
    seen.add(id); result.push(param);
  }
  return result;
}
/** Every setting with a value: the ones that were chosen, if they still fit, and the usual ones. */
export const cleanValues = (params, values = {}) => Object.fromEntries(params.map(param => [param.id, fitValue(param, values?.[param.id])]));

/** The part `code` of a clip, checked, or null. */
export function cleanCode(raw) {
  if (typeof raw?.src !== 'string' || !raw.src.trim() || raw.src.length > CODE_CLIP_LIMIT) return null;
  const params = cleanParams(raw.params);
  // Only the first part of an animation that was cut has a length of its own: the one it had before.
  const length = real(raw.length, 0);
  return { src: raw.src, params, values: cleanValues(params, raw.values), ...(length > 0 && { length }) };
}
/** Clips of a project that came from a file: a piece of code that cannot be used does not come in. */
export const checkCode = clips => clips.map(clip => (clip.type !== 'code' ? clip.inner ? { ...clip, inner: { ...clip.inner, clips: checkCode(clip.inner.clips) } } : clip : { ...clip, code: cleanCode(clip.code) })).filter(clip => clip.type !== 'code' || clip.code);

/** The space where the code draws, whatever the size of the video: the shorter side always has 1080. */
export const drawingSpace = (width, height) => { const unit = 1080 / Math.min(width, height); return [Math.round(width * unit), Math.round(height * unit)]; };
