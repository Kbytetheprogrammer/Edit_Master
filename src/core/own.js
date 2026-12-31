// Transitions, effects and texts brought by the person. They are only data: numbers, colours,
// names and drawing code that runs inside the graphics card, with no way to reach files,
// network or the program. Everything that arrives from a file goes through `clean`.
import { cleanCode } from './codeClip.js';
import { EFFECTS, FILTERS, LOOK_PARAMS, TRANSITIONS } from './catalog.js';

const library = new Map();
export const ownItem = id => library.get(id);
export const ownItems = kind => [...library.values()].filter(item => item.kind === kind && !item.visiting);
export const isOwn = id => library.has(id);
export const forgetOwn = id => library.delete(id);

export const KINDS = ['transition', 'effect', 'look', 'text', 'animation'];
export const CODE_LIMIT = 60_000;

const number = (value, low, high) => (typeof value === 'number' && Number.isFinite(value) ? Math.min(high, Math.max(low, value)) : undefined);
const colour = value => (/^#[0-9a-f]{6}$/i.test(value) ? value : undefined);
const word = (value, size = 60) => (typeof value === 'string' ? [...value].filter(char => char >= ' ' && char !== '\x7f').join('').trim().slice(0, size) || undefined : undefined);
const flag = value => (typeof value === 'boolean' ? value : undefined);
const oneOf = (...options) => value => (options.includes(value) ? value : undefined);
const shape = fields => value => { if (!value || typeof value !== 'object') return undefined; const result = {}; for (const [name, check] of Object.entries(fields)) { const checked = check(value[name]); if (checked !== undefined) result[name] = checked; } return result; };
const between = (low, high) => value => number(value, low, high);
const row = (length, check) => value => (Array.isArray(value) && value.length === length && value.every(item => check(item) !== undefined) ? value.map(check) : undefined);
const rows = (most, check) => value => (Array.isArray(value) && value.length <= most && value.every(item => check(item) !== undefined) ? value.map(check) : undefined);

const animation = value => { const result = shape({ id: item => word(item, 20), d: between(0.05, 10) })(value); return result?.id ? { d: 0.5, ...result } : undefined; };
const TEXT = shape({
  font: word, size: between(1, 40), color: colour, bold: flag, italic: flag, upper: flag, align: oneOf('left', 'center', 'right'), line: between(70, 250), spacing: between(-10, 80), width: between(10, 100), secondColor: colour,
  stroke: shape({ color: colour, width: between(0, 40) }), shadow: shape({ color: colour, blur: between(0, 100), x: between(-60, 60), y: between(-60, 60), opacity: between(0, 100) }),
  box: shape({ color: colour, opacity: between(0, 100), pad: between(0, 120), radius: between(0, 100) }), mark: shape({ mode: oneOf('color', 'box', 'reveal'), color: colour }),
});
const points = rows(32, row(2, between(-1, 2)));
const LOOK = shape({
  p: value => { const result = {}; for (const name of [...LOOK_PARAMS, 'sharpen', 'blur', 'vignette', 'grain']) { const checked = number(value?.[name], -200, 200); if (checked !== undefined) result[name] = checked; } return result; },
  filter: value => (FILTERS.some(item => item[0] === value?.id) ? { id: value.id, amount: number(value.amount, 0, 100) ?? 100 } : undefined),
  hsl: rows(12, row(3, between(-100, 100))),
  wheels: shape({ lift: row(3, between(-2, 2)), gamma: row(3, between(-2, 2)), gain: row(3, between(-2, 2)) }),
  curves: shape({ all: points, rgb: points, m: points, r: points, g: points, b: points }),
});

/** A trusted copy of one item, or null when it is not one. */
export function clean(raw) {
  const kind = KINDS.includes(raw?.kind) ? raw.kind : null;
  const name = word(raw?.name) || 'Sem nome';
  if (!kind) return null;
  const base = { kind, name, author: word(raw.author, 80), license: word(raw.license, 80) };
  if (kind === 'transition' || kind === 'effect') {
    if (typeof raw.code !== 'string' || !raw.code.trim() || raw.code.length > CODE_LIMIT) return null;
    base.code = raw.code;
  } else if (kind === 'animation') {
    base.animation = cleanCode(raw.animation); if (!base.animation) return null;
    base.seconds = number(raw.seconds, 0.1, 600) ?? 5;
  } else if (kind === 'text') {
    base.text = TEXT(raw.text); if (!base.text) return null;
    base.animIn = animation(raw.animIn); base.animOut = animation(raw.animOut); base.loop = word(raw.loop, 20);
  } else {
    Object.assign(base, LOOK(raw));
    base.fx = (Array.isArray(raw.fx) ? raw.fx : []).slice(0, 12).filter(item => EFFECTS.some(effect => effect[0] === item?.id)).map(item => ({ id: item.id, amount: number(item.amount, 0, 100) ?? 60 }));
    if (!base.fx.length && !base.filter && !base.hsl && !base.wheels && !base.curves && !Object.keys(base.p || {}).length) return null;
  }
  const item = JSON.parse(JSON.stringify(base));
  // The same content has the same name everywhere, so importing twice does not repeat it.
  const text = JSON.stringify([kind, item.code || item.animation || [item.text, item.animIn, item.animOut, item.loop, item.p, item.filter, item.fx, item.hsl, item.wheels, item.curves]]);
  let [a, b] = [0x811c9dc5, 0x1b873593];
  for (let at = 0; at < text.length; at += 1) { a = Math.imul(a ^ text.charCodeAt(at), 0x01000193) >>> 0; b = Math.imul(b + text.charCodeAt(at), 0x85ebca6b) >>> 0; }
  return { id: `meu-${a.toString(36)}${b.toString(36)}`, ...item };
}

/** Add to what the program knows. `visiting` came inside a project and is not in the library. */
export function registerOwn(raw, { visiting = false } = {}) {
  const item = clean(raw);
  if (!item) return null;
  if (visiting && library.has(item.id)) return library.get(item.id);
  library.set(item.id, visiting ? { ...item, visiting } : item);
  return library.get(item.id);
}

/** The project carries the code it uses, so it opens complete on another computer. */
export function carry(project, id) {
  const item = library.get(id);
  if (!item?.code || project.own?.[id]) return project;
  const { visiting, ...plain } = item;
  return { ...project, own: { ...project.own, [id]: plain } };
}
export const receive = project => { for (const item of Object.values(project?.own || {})) registerOwn(item, { visiting: true }); };

export const effectName = id => EFFECTS.find(item => item[0] === id)?.[1] || library.get(id)?.name || id;
export const transitionNameOf = id => TRANSITIONS.find(item => item[0] === id)?.[1] || library.get(id)?.name || '';
export const transitionOptions = () => [...TRANSITIONS.map(([id, name]) => [id, name]), ...[...library.values()].filter(item => item.kind === 'transition').map(item => [item.id, item.name])];
