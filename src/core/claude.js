// What Claude may ask of the editor, without the interface: checking what arrives, describing the
// project and making the changes. The list of tools is in claudeTools.json, shared with the Rust side.
import { ANIMATIONS, BLENDS, EASINGS, EFFECTS, FILTERS, LOOPS, MASKS, TEXT_ANIMATIONS, neutral } from './catalog.js';
import { carry, ownItem } from './own.js';
import * as P from './project.js';
import { clamp, durationOf, endOf, hasCurve, localAt, sourceAt } from './time.js';

const round = value => Math.round(value * 1000) / 1000;
const kindOf = value => (value === null ? 'null' : Array.isArray(value) ? 'array' : typeof value);

/** What is wrong with the input of a tool, or an empty text. */
export function checkInput(schema, value, name = 'input') {
  const kinds = [schema.type].flat();
  const kind = kindOf(value);
  if (!kinds.includes(kind)) return `${name} must be ${kinds.join(' or ')}`;
  if (kind === 'number') {
    if (!Number.isFinite(value) || value < (schema.minimum ?? -Infinity) || value > (schema.maximum ?? Infinity)) return `${name} is out of range`;
  }
  if (kind === 'string' && value.length > (schema.maxLength ?? 5000)) return `${name} is too long`;
  if (schema.enum && !schema.enum.includes(value)) return `${name} must be one of: ${schema.enum.join(', ')}`;
  if (kind === 'array') {
    if (value.length > 500) return `${name} has too many items`;
    for (const [index, item] of value.entries()) { const wrong = checkInput(schema.items, item, `${name}[${index}]`); if (wrong) return wrong; }
  }
  if (kind === 'object') {
    for (const key of schema.required || []) if (value[key] === undefined) return `${name}.${key} is missing`;
    for (const [key, item] of Object.entries(value)) {
      const own = Object.hasOwn(schema.properties || {}, key) ? schema.properties[key] : schema.additionalProperties;
      if (!own) return `${name}.${key} is not known`;
      const wrong = checkInput(own, item, `${name}.${key}`); if (wrong) return wrong;
    }
  }
  return '';
}

export class Refused extends Error {}
const refuse = text => { throw new Refused(text); };
const pick = (list, id, kind) => (list.some(item => item[0] === id) ? id : refuse(`Unknown id "${id}". See list_options kind "${kind}".`));
const color = value => (/^#[0-9a-f]{6}([0-9a-f]{2})?$/i.test(value) ? value : refuse(`"${value}" is not a colour like #ff7a00.`));
export const clipOf = (project, id) => P.clipById(project, id) || refuse(`There is no clip "${id}". Call get_project for the current ids.`);
const free = (project, clip) => (P.trackOf(project, clip)?.locked ? refuse(`The clip "${clip.id}" is on a locked track.`) : clip);

/** One clip in few words: only what is different from a clip just added. */
export function describeClip(project, clip) {
  const params = Object.fromEntries(Object.entries(clip.p || {}).filter(([name, value]) => P.limitsOf(clip, name) && Math.abs(value - neutral(name)) > 1e-6).map(([name, value]) => [name, round(value)]));
  const keyframes = Object.fromEntries(Object.entries(clip.kf || {}).map(([name, frames]) => [name, frames.map(frame => ({ time: round(localAt(clip, frame.t)), value: round(frame.v), ease: Array.isArray(frame.e) ? 'custom' : frame.e }))]));
  const some = value => (value && Object.keys(value).length ? value : undefined);
  const anim = value => value && { id: value.id, seconds: round(value.d) };
  return {
    id: clip.id, type: clip.type, name: clip.text ? undefined : clip.name, track: clip.track, start: round(clip.start), end: round(endOf(clip)),
    media_id: clip.mediaId, ...(P.TIMED.has(clip.type) && { from: round(clip.in), to: round(clip.out) }), speed: hasCurve(clip) ? 'curve' : clip.speed === 1 ? undefined : clip.speed,
    text: clip.text?.content, text_size: clip.text?.size, color: clip.text?.color || clip.shape?.color, caption: clip.caption || undefined, shape: clip.shape?.kind, emoji: clip.symbol, code: clip.code && { settings: clip.code.params.length ? clip.code.values : undefined },
    params: some(params), keyframes: some(keyframes), filter: clip.filter, effects: clip.fx?.length ? clip.fx : undefined, transition: anim(clip.transition), animation_in: anim(clip.animIn), animation_out: anim(clip.animOut),
    loop: clip.loop || undefined, blend: clip.blend, mask: clip.mask?.type, muted: clip.muted || undefined, fade_in: clip.fadeIn, fade_out: clip.fadeOut, clips_inside: clip.inner?.clips.length,
  };
}

export function describeProject(project, media) {
  const { ratio, height, fps, background, blurBackground } = project.canvas;
  const size = P.frameSize(project.canvas);
  const captions = project.clips.filter(clip => clip.caption);
  // A long video has hundreds of captions: the first ones are enough to know them.
  const shown = project.clips.filter(clip => !clip.caption || captions.indexOf(clip) < 80);
  return {
    name: project.name, format: ratio, height, fps, frame: `${size.width}x${size.height}`, background, blur_background: Boolean(blurBackground), seconds: round(P.projectEnd(project)),
    tracks: project.tracks.map(track => ({ id: track.id, kind: track.kind, main: track.main || undefined, locked: track.locked || undefined, muted: track.muted || undefined, hidden: track.hidden || undefined })),
    clips: [...shown].sort((a, b) => a.start - b.start).map(clip => describeClip(project, clip)),
    captions_not_shown: captions.length > 80 ? captions.length - 80 : undefined,
    media: media.filter(item => !item.derived).map(item => ({ id: item.id, name: item.name, type: item.type, seconds: item.duration ? round(item.duration) : undefined, size: item.width ? `${item.width}x${item.height}` : undefined, sound: item.hasAudio || undefined, missing: item.missing || undefined })),
  };
}

function checkParams(clip, params) {
  for (const name of Object.keys(params)) {
    if (name.startsWith('code.') && !P.hasSetting(clip, name)) refuse(`The clip "${clip.id}" has no number called "${name}". read_code shows the settings that its code declares.`);
    if (!P.limitsOf(clip, name)) refuse(`Unknown setting "${name}". See list_options kind "params".`);
    if (!P.hasSetting(clip, name)) refuse(`The clip "${clip.id}" has no "${name.split('.')[0]}" to adjust. Add it first.`);
  }
}
const animation = (value, clip, kind) => (value === null ? undefined : { id: pick(clip.text ? [...ANIMATIONS, ...TEXT_ANIMATIONS] : ANIMATIONS, value.id, 'animations'), d: clamp(value.seconds ?? clip[kind]?.d ?? 0.6, 0.1, Math.max(0.1, durationOf(clip))) });

/** The tool `change_clips`. `time` is the playhead: a setting with keyframes gets one there. */
export function changeClips(project, input, time) {
  let next = project;
  const has = name => input[name] !== undefined;
  for (const id of input.ids) {
    const clip = free(next, clipOf(next, id));
    const change = {};
    const visual = clip.type !== 'audio';
    for (const name of ['filter', 'effects', 'animation_in', 'animation_out', 'loop', 'blend', 'mask', 'flip_horizontal', 'flip_vertical']) if (has(name) && !visual) refuse(`"${name}" does not apply to a sound.`);
    if (has('filter')) change.filter = input.filter && { id: pick(FILTERS, input.filter.id, 'filters'), amount: clamp(input.filter.amount ?? 100, 0, 100) };
    if (has('effects')) change.fx = input.effects.map(effect => ({ id: ownItem(effect.id)?.kind === 'effect' ? effect.id : pick(EFFECTS, effect.id, 'effects'), amount: clamp(effect.amount ?? 60, 0, 100) }));
    if (has('animation_in')) change.animIn = animation(input.animation_in, clip, 'animIn');
    if (has('animation_out')) change.animOut = animation(input.animation_out, clip, 'animOut');
    if (has('loop')) change.loop = input.loop ? pick(LOOPS, input.loop, 'loops') : undefined;
    if (has('blend')) change.blend = input.blend && input.blend !== 'normal' ? pick(BLENDS, input.blend, 'blends') : undefined;
    if (has('mask')) change.mask = input.mask ? { x: 0, y: 0, w: 60, h: 60, rotation: 0, feather: 8, ...clip.mask, type: pick(MASKS, input.mask.id, 'masks'), invert: input.mask.invert ?? clip.mask?.invert ?? false } : undefined;
    if (has('speed')) { if (!P.TIMED.has(clip.type)) refuse('Speed only applies to video and sound.'); change.speed = input.speed; change.curve = undefined; }
    for (const [name, field] of [['fade_in', 'fadeIn'], ['fade_out', 'fadeOut']]) if (has(name)) change[field] = clamp(input[name], 0, durationOf(clip)) || undefined;
    if (has('muted')) change.muted = input.muted || undefined;
    if (has('flip_horizontal')) change.flipH = input.flip_horizontal || undefined;
    if (has('flip_vertical')) change.flipV = input.flip_vertical || undefined;
    if (has('text') || has('font')) { if (!clip.text) refuse(`The clip "${id}" is not a text.`); }
    if (has('color') && !clip.text && !clip.shape) refuse(`The clip "${id}" has no colour of its own.`);
    if (clip.text && (has('text') || has('font') || has('color'))) {
      change.text = { ...clip.text, ...(has('text') && { content: input.text, words: undefined }), ...(has('font') && { font: input.font }), ...(has('color') && { color: color(input.color) }) };
      if (has('text')) change.name = input.text;
    } else if (has('color')) change.shape = { ...clip.shape, color: color(input.color) };
    for (const name of ['filter', 'blend']) if (change[name] === null) change[name] = undefined;
    next = P.updateClips((change.fx || []).reduce((project, effect) => carry(project, effect.id), next), [id], change);
    if (input.params) { checkParams(P.clipById(next, id), input.params); next = P.setParams(next, [id], input.params, time); }
  }
  return input.speed === undefined ? next : P.tidy(project, next, input.ids);
}

export function setKeyframes(project, { id, param, keys }) {
  const clip = free(project, clipOf(project, id));
  checkParams(clip, { [param]: 0 });
  if (!keys.length) return P.dropKeys(project, id, param);
  const [, low, high] = P.limitsOf(clip, param);
  const frames = new Map();
  for (const key of keys) {
    if (key.time > durationOf(clip) + 0.01) refuse(`The clip lasts ${round(durationOf(clip))} s; there is no moment ${key.time}.`);
    const t = clamp(sourceAt(clip, key.time), clip.in, clip.out);
    frames.set(round(t), { t, v: clamp(key.value, low, high), e: key.ease && EASINGS.some(item => item[0] === key.ease) ? key.ease : 'inout' });
  }
  return P.updateClips(project, [id], item => ({ kf: { ...item.kf, [param]: [...frames.values()].sort((a, b) => a.t - b.t) } }));
}

/** Text, shape, emoji or adjustment layer ready to enter the timeline. */
export function dress(clip, { seconds, params, color: ink }) {
  let next = seconds ? { ...clip, out: Math.max(0.1, seconds) } : clip;
  if (ink) next = next.text ? { ...next, text: { ...next.text, color: color(ink) } } : next.shape ? { ...next, shape: { ...next.shape, color: color(ink) } } : next;
  if (!params) return next;
  checkParams(next, params);
  return P.setParams({ clips: [next], tracks: [] }, [next.id], params).clips[0];
}

/** Only files of this computer: a network address could send the Windows sign-in to someone else. */
export function localFile(path) {
  const plain = path.trim().replace(/^"|"$/g, '');
  if (/^([\\/]{2})/.test(plain)) refuse('Files of the network cannot be imported this way. Copy the file to this computer first.');
  if (!/^([a-z]:[\\/]|\/)/i.test(plain)) refuse(`"${plain}" is not a full path.`);
  return plain;
}
