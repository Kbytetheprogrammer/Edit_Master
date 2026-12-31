// What the library puts in the montage, by click or by dragging.
import * as P from '../core/project.js';
import { CAPTION_STYLES, LAYOUTS, SHAPES, TEXT_STYLES } from '../core/catalog.js';
import { clamp, durationOf, endOf } from '../core/time.js';
import { carry, ownItem, transitionNameOf } from '../core/own.js';
import * as S from './store.js';
import { applyLook } from './own.js';
import { newAnimation } from './codeLab.js';
import { getSettings } from './settings.js';
import { stickerFile } from './templates.js';
import { t } from './text.js';

/** Clips that can receive a transition: the ones glued to a previous picture. */
export const joints = project => project.clips.filter(clip => P.PICTURE.has(clip.type) && P.PICTURE.has(P.previousNeighbour(project, clip)?.type));

export const longest = (project, clip) => { const before = P.previousNeighbour(project, clip); return before ? Math.max(0.1, Math.min(durationOf(before), durationOf(clip)) * 1.6) : 0.1; };

export function applyTransition(id, { all = false, seconds = null, at = null } = {}) {
  const { project, transition } = S.getState();
  const places = joints(project);
  if (!places.length) { S.notify(t('Coloque dois clipes encostados na mesma faixa para usar uma transição.')); return null; }
  const time = at ?? S.now();
  const near = places.find(clip => clip.id === transition) || [...places].sort((a, b) => Math.abs(a.start - time) - Math.abs(b.start - time))[0];
  const targets = all ? places : [near];
  const chosen = id ?? near.transition?.id ?? 'fade';
  S.edit(current => targets.reduce((next, clip) => P.updateClips(next, [clip.id], { transition: { id: id ?? clip.transition?.id ?? near.transition?.id ?? 'fade', d: clamp(seconds ?? clip.transition?.d ?? near.transition?.d ?? getSettings().editor.transitionSeconds, 0.1, longest(next, clip)) } }), carry(current, chosen)), { key: seconds === null ? null : `tr:${near.id}` });
  S.setState({ transition: near.id, selection: [] });
  return near;
}

/** Play the area around a cut, to see the transition. */
export function playAround(clip) {
  const player = S.getPlayer();
  const reach = (clip.transition?.d || 1) / 2 + 0.4;
  player.seek(Math.max(0, clip.start - reach)); player.play(clip.start + reach);
}

const underPlayhead = (project, time, trackId = null) => [...project.clips].filter(clip => P.PICTURE.has(clip.type) && time >= clip.start && time < endOf(clip) && (!trackId || clip.track === trackId));
function targetsOf(place) {
  const { project } = S.getState();
  if (place) return underPlayhead(project, place.time, place.trackId).slice(-1);
  const chosen = S.selectedClips().filter(clip => clip.type !== 'audio');
  return chosen.length ? chosen : underPlayhead(project, S.now()).slice(-1);
}
export const adjustment = fields => P.newClip('adjust', { name: t('Camada de ajuste'), out: 5, ...fields });

export function applyFilter(id, place = null) {
  const targets = targetsOf(place);
  if (!targets.length) { S.notify(t('Selecione um clipe para aplicar.')); return; }
  S.edit(project => P.updateClips(project, targets.map(clip => clip.id), clip => ({ filter: id ? { id, amount: clip.filter?.amount ?? 100 } : undefined })));
}
export function toggleEffect(id, place = null) {
  const targets = targetsOf(place);
  if (!targets.length) { S.notify(t('Selecione um clipe para aplicar.')); return; }
  if (ownItem(id)?.kind === 'look') { applyLook(id, targets); return; }
  const on = !place && targets.every(clip => clip.fx?.some(effect => effect.id === id));
  S.edit(project => P.updateClips(carry(project, id), targets.map(clip => clip.id), clip => ({ fx: on ? clip.fx.filter(effect => effect.id !== id) : [...(clip.fx || []).filter(effect => effect.id !== id), { id, amount: 60 }] })));
  S.select(targets.map(clip => clip.id));
}

/** Scale, position and crop so a picture fills one part of the frame. */
export function fillCell(clip, size, frame, [x, y, w, h]) {
  const fit = Math.min(frame.width / size.width, frame.height / size.height);
  const [nw, nh] = [size.width * fit, size.height * fit];
  const [cw, ch] = [w * frame.width, h * frame.height];
  const scale = Math.max(cw / nw, ch / nh);
  const cutX = (1 - cw / (nw * scale)) / 2 * 100;
  const cutY = (1 - ch / (nh * scale)) / 2 * 100;
  return { ...clip.p, x: ((x + w / 2) - 0.5) * 100, y: ((y + h / 2) - 0.5) * 100, scale: scale * 100, cropL: cutX, cropR: cutX, cropT: cutY, cropB: cutY, rotation: 0 };
}
export function applyLayout(id) {
  const cells = LAYOUTS.find(layout => layout[0] === id)[2];
  const { project } = S.getState();
  let clips = S.selectedClips().filter(clip => P.PICTURE.has(clip.type));
  if (clips.length < 2) clips = underPlayhead(project, S.now());
  if (clips.length < 2) { S.notify(t('Selecione os clipes que vão dividir a tela (de {n}).', { n: cells.length })); return; }
  clips = clips.slice(0, cells.length);
  const frame = P.frameSize(project.canvas);
  const start = Math.min(...clips.map(clip => clip.start));
  S.edit(before => {
    let next = before;
    clips.forEach((clip, index) => {
      next = P.updateClips(next, [clip.id], { p: fillCell(clip, S.pictureSize(clip), frame, cells[index]), kf: undefined });
      // Everyone shows at the same time, one track over the other.
      if (index && clips.some((other, position) => position < index && other.track === clip.track)) next = P.moveToNewTrack(next, clip.id, start);
      else if (index) next = P.moveClips(next, [clip.id], start - P.clipById(next, clip.id).start);
    });
    return next;
  });
}

export const newText = style => { const mine = ownItem(style); if (mine) return { ...P.textClip(t('Seu texto'), ['', '', { size: 9, color: '#ffffff', ...mine.text }]), animIn: mine.animIn, animOut: mine.animOut, loop: mine.loop, out: 4 }; const preset = TEXT_STYLES.find(item => item[0] === style) || TEXT_STYLES[0]; return { ...P.textClip(t('Seu texto'), preset), out: 4 }; };
export const newShape = kind => P.newClip('shape', { name: t(SHAPES.find(item => item[0] === kind)[1]), shape: { kind, color: '#ffd60a', stroke: { color: '#111111', width: 0 }, w: kind === 'line' || kind.startsWith('arrow') ? 50 : 36, h: kind === 'line' ? 6 : kind.startsWith('arrow') ? 22 : 36 } });
/** A line that fills up as the film goes by. It is as long as the montage is now. */
export function newProgressBar() {
  const { project } = S.getState(); const { width, height } = P.frameSize(project.canvas, 1080);
  const out = Math.max(1, P.projectEnd(project)); const thick = 1.6 * Math.max(1, height / width);
  return P.newClip('shape', { name: t('Barra de progresso'), out, shape: { kind: 'rect', color: '#ff7a00', stroke: { color: '#111111', width: 0 }, w: width / height * 100, h: thick }, p: { x: -100, y: 50 - thick / 2 }, kf: { x: [{ t: 0, v: -100, e: 'linear' }, { t: out, v: 0, e: 'linear' }] } });
}
export const newSticker = symbol => P.newClip('sticker', { name: symbol, symbol, out: 4 });

async function insertSticker({ id, name }, place) {
  const [media] = await S.importPaths([stickerFile(S.getState().sounds.folder, id)]); if (!media) return;
  S.patchMedia(media.id, { name, sourceProvider: 'Google', sourceAuthor: 'Noto Animated Emoji, Google', sourceLicense: 'CC BY 4.0', sourceLicenseUrl: 'https://creativecommons.org/licenses/by/4.0/', sourcePageUrl: 'https://googlefonts.github.io/noto-emoji-animation/' });
  S.insertGif({ ...media, name }, { scale: 38, place });
}

async function insertAnimation({ id, own }, place) {
  try { S.insert([newAnimation(own ? ownItem(id) : await (await import('./CodeClips.jsx')).builtIn(id))], place); } catch (error) { S.fail(t('Não foi possível colocar a animação.'), error); }
}

/** Something from the library arrives at the timeline. Without `place`, goes to the playhead. */
export function insertPayload(payload, place) {
  const spot = place && { time: place.time, trackId: place.trackId };
  if (payload.kind === 'media') S.insertMedia(payload.ids.map(S.mediaOf).filter(Boolean), spot);
  else if (payload.kind === 'sound') S.importSound(payload.sound).then(item => { if (item) S.insertMedia([item], spot, payload.sound.music); });
  else if (payload.kind === 'text') S.insert([newText(payload.style)], spot);
  else if (payload.kind === 'shape') S.insert([newShape(payload.id)], spot);
  else if (payload.kind === 'animation') insertAnimation(payload, spot);
  else if (payload.kind === 'sticker') S.insert([newSticker(payload.symbol)], spot);
  else if (payload.kind === 'gif') insertSticker(payload, spot);
  else if (payload.kind === 'adjust') S.insert([adjustment()], spot);
  else if (payload.kind === 'transition') applyTransition(payload.id, { at: place?.time });
  else if (payload.kind === 'filter') { if (targetsOf(place).length) applyFilter(payload.id, place); else S.insert([adjustment({ filter: { id: payload.id, amount: 100 } })], spot); }
  else if (payload.kind === 'effect') { if (targetsOf(place).length) toggleEffect(payload.id, place); else if (ownItem(payload.id)?.kind === 'look') { const { p, filter, fx, hsl, wheels, curves } = ownItem(payload.id); S.insert([adjustment({ p, filter, fx, hsl, wheels, curves })], spot); } else { S.edit(project => carry(project, payload.id)); S.insert([adjustment({ fx: [{ id: payload.id, amount: 60 }] })], spot); } }
}

export const captionStyle = id => CAPTION_STYLES.find(style => style[0] === id)[2];
export const transitionName = transitionNameOf;
