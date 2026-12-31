// State of the open project and everything that can be done to it.
import { useRef, useState, useSyncExternalStore } from 'react';
import { lab, openDialog, saveDialog } from '../lab.js';
import { command, desktop, engine, errorText, isCancelled, longJob } from '../api.js';
import { safeStorageGet, safeStorageSet } from '../storage.js';
import * as P from '../core/project.js';
import { chosenCard, graphicsName, recommend, strongEnough } from '../core/machine.js';
import { receive } from '../core/own.js';
import { durationOf, endOf, finite, localAt, sourceAt, clamp } from '../core/time.js';
import { process as runSteps, stepsOf } from '../engine/processing.js';
import { animationOf } from '../engine/stills.js';
import { getSettings, setSettings } from './settings.js';
import { t } from './text.js';

const fresh = () => ({ project: P.createProject(), media: [], filePath: '', selection: [], transition: null, range: null, past: [], future: [], savedAs: null, homeStep: 'start', nest: [] });

let state = {
  screen: 'home', ...fresh(), tasks: [], toasts: [], dialog: null, menu: null, pick: null, drag: null,
  panel: 'media', step: 'media', zoom: 60, playing: false, recovery: null, recents: [], showcase: null, developer: false, tools: {}, models: null, sounds: null, pictures: null, lessons: null, components: null, installing: {}, places: null, graphics: null, machine: null, claude: null, assistants: null, recorderKeys: null, update: { stage: 'idle', info: null, share: 0, shown: false }, own: 0, ownFonts: [], testing: false,
};
const listeners = new Set();
export const getState = () => state;
export function setState(change) {
  state = { ...state, ...(typeof change === 'function' ? change(state) : change) };
  listeners.forEach(listener => listener());
}
const subscribe = listener => { listeners.add(listener); return () => listeners.delete(listener); };
const same = (a, b) => Object.is(a, b) || (a && b && typeof a === 'object' && typeof b === 'object' && Object.keys(a).length === Object.keys(b).length && Object.keys(a).every(key => Object.is(a[key], b[key])));
/** Part of the state, as a hook. The component redraws only when that part changes. */
export function useStore(select) {
  const last = useRef();
  return useSyncExternalStore(subscribe, () => { const next = select(state); if (!same(last.current, next)) last.current = next; return last.current; });
}

// The monitor registers itself here. Its clock runs outside React, at every frame.
let player = null;
export const getPlayer = () => player;
export const setPlayer = value => { player = value; };
export const now = () => player?.time ?? 0;
const clock = new Set();
export const onClock = listener => { clock.add(listener); return () => clock.delete(listener); };
export const tick = time => clock.forEach(listener => listener(time));

// --- Messages and long tasks -------------------------------------------------------------

let lastKey = null; let lastAt = 0; let counter = 0;
export function notify(text, kind = 'info', action = null) {
  counter += 1;
  const id = counter;
  setState(s => ({ toasts: [...s.toasts.filter(item => item.text !== text).slice(-2), { id, text, kind, action }] }));
  setTimeout(() => dismiss(id), kind === 'error' ? 12_000 : 5_000);
}
export const dismiss = id => setState(s => ({ toasts: s.toasts.filter(item => item.id !== id) }));
export const fail = (text, error) => { if (isCancelled(error)) notify(t('Cancelado.')); else notify(`${text} ${t(errorText(error))}`, 'error'); };

/** Show a long task in the status bar. `work(report, watch)` returns the result. */
export async function runTask(label, work) {
  counter += 1;
  const id = counter;
  const watch = {};
  const controller = new AbortController();
  watch.signal = controller.signal;
  const cancel = () => { controller.abort(); watch.cancel?.(); };
  setState(s => ({ tasks: [...s.tasks, { id, label, share: 0, cancel }] }));
  const report = share => setState(s => ({ tasks: s.tasks.map(task => (task.id === id ? { ...task, share: finite(share) } : task)) }));
  try { return await work(report, watch); }
  finally { setState(s => ({ tasks: s.tasks.filter(task => task.id !== id) })); }
}

export const ask = (dialog, props = {}) => new Promise(resolve => setState({ dialog: { name: dialog, props, resolve } }));
/** Go to a part of the editor, in the mode in use. `part` is the name in the index on the left of the panel. */
const STEP_OF = { captions: 'text', elements: 'effects', transitions: 'effects', filters: 'effects' };
export const goTo = (panel, part) => setState({ dialog: null, panel, step: STEP_OF[panel] || panel, wanted: { panel, part } });
export function usePart(panel, initial) {
  const wanted = useStore(s => s.wanted);
  const asked = wanted?.panel === panel ? wanted : null;
  const [state, setLocal] = useState(() => ({ part: asked?.part ?? (typeof initial === 'function' ? initial() : initial), seen: asked }));
  const current = asked && asked !== state.seen ? { part: asked.part ?? state.part, seen: asked } : state;
  return [current.part, part => setLocal({ part, seen: asked })];
}
export const openPanel = (name, props = {}) => setState({ dialog: { name, props } });
export function closeDialog(answer) { const { dialog } = state; setState({ dialog: null }); dialog?.resolve?.(answer); }

// --- Inside a compound clip ---------------------------------------------------------------
// While a compound clip is open, `project` is what is inside it, and `nest` keeps what is outside,
// from the timeline of the film down. Saving and exporting always work with the whole.

/** The project with every open compound clip put back in its place. */
export const wholeProject = (s = state) => s.nest.reduceRight((inside, level) => (inside === level.opened ? level.project : P.foldInner(level.project, level.id, inside)), s.project);
export function openCompound(id) {
  const clip = P.clipById(state.project, id);
  if (clip?.type !== 'compound') return;
  const time = now(); player?.pause();
  const opened = P.innerProject(state.project, id);
  const at = time >= clip.start && time < endOf(clip) ? sourceAt(clip, time - clip.start) : clip.in;
  lastKey = null;
  setState(s => ({ nest: [...s.nest, { id, name: clip.name || t('Clipe composto'), project: s.project, opened, time, past: s.past, future: s.future, range: s.range }], project: opened, past: [], future: [], selection: [], transition: null, range: null }));
  player?.setProject(opened, state.media); player?.seek(at);
}
/** Back to `depth` levels from the film. What was edited counts as one step of undo outside. */
export function closeCompound(depth = state.nest.length - 1) {
  while (state.nest.length > Math.max(0, depth)) {
    const level = state.nest.at(-1);
    const changed = state.project !== level.opened;
    const project = changed ? P.foldInner(level.project, level.id, state.project) : level.project;
    lastKey = null;
    setState(s => ({ nest: s.nest.slice(0, -1), project, past: changed ? [...level.past, level.project].slice(-getSettings().power.undo) : level.past, future: changed ? [] : level.future, range: level.range, transition: null, selection: P.clipById(project, level.id) ? [level.id] : [] }));
    player?.pause(); player?.setProject(project, state.media); player?.seek(level.time);
  }
}

// --- Editing and undo --------------------------------------------------------------------

/**
 * Change the project. Changes with the same `key` made in a row count as one step of undo;
 * `from` recalculates a gesture from the project it started with.
 */
export function edit(change, { key = null, from = null, select } = {}) {
  const base = from || state.project;
  const next = change(base);
  if (!next || next === state.project) return;
  const moment = Date.now();
  const joined = key && key === lastKey && moment - lastAt < 1200;
  lastKey = key; lastAt = moment;
  const past = joined ? state.past : [...state.past, state.project].slice(-getSettings().power.undo);
  const alive = new Set(next.clips.map(clip => clip.id));
  const selection = (select || state.selection).filter(id => alive.has(id));
  setState({ project: next, past, future: [], selection, transition: state.transition && alive.has(state.transition) ? state.transition : null });
}
const step = (from, to) => () => {
  if (!state[from].length) return;
  const project = state[from].at(-1);
  lastKey = null;
  const alive = new Set(project.clips.map(clip => clip.id));
  setState({ project, [from]: state[from].slice(0, -1), [to]: [...state[to], state.project], selection: state.selection.filter(id => alive.has(id)) });
};
export const undo = step('past', 'future');
export const redo = step('future', 'past');

export const select = (ids, { add = false } = {}) => {
  const wanted = P.withGroups(state.project, Array.isArray(ids) ? ids : [ids]);
  const selection = add ? (wanted.every(id => state.selection.includes(id)) ? state.selection.filter(id => !wanted.includes(id)) : [...new Set([...state.selection, ...wanted])]) : wanted;
  setState({ selection, transition: null });
};
export const mediaOf = id => state.media.find(item => item.id === id);
export const selectedClips = () => state.selection.map(id => P.clipById(state.project, id)).filter(Boolean);
export const update = (change, options) => edit(project => P.updateClips(project, state.selection, change), options);
export const setParams = (values, key = Object.keys(values).join()) => edit(project => P.setParams(project, state.selection, values, now()), { key: `p:${key}:${state.selection.join()}` });
export const updateProject = (values, key) => edit(project => ({ ...project, ...values }), { key });
export const updateTrack = (id, values) => edit(project => ({ ...project, tracks: project.tracks.map(track => (track.id === id ? { ...track, ...values } : track)) }));

/** Size of the picture of a clip, in pixels of its file. */
export const pictureSize = clip => { const media = mediaOf(clip.mediaId); return media?.width ? { width: media.width, height: media.height } : P.frameSize(state.project.canvas); };

export function split() {
  const time = now();
  const chosen = state.selection.filter(id => { const clip = P.clipById(state.project, id); return clip && time > clip.start && time < endOf(clip); });
  edit(project => P.splitAt(project, time, chosen.length ? chosen : null));
}
export const trimTo = edge => {
  const time = now();
  const target = selectedClips().find(clip => time > clip.start && time < endOf(clip)) || state.project.clips.find(clip => P.trackOf(state.project, clip)?.main && time > clip.start && time < endOf(clip));
  if (!target) return;
  edit(project => P.trimClip(project, target.id, edge, time, P.sourceLimit(target, mediaOf(target.mediaId))));
  if (edge === 'start') player?.seek(P.clipById(state.project, target.id)?.start ?? time);
};
export const remove = (ripple = false) => {
  if (state.transition) { edit(project => P.updateClips(project, [state.transition], { transition: undefined })); setState({ transition: null }); return; }
  edit(project => P.removeClips(project, state.selection, { ripple }), { select: [] });
};

let clipboard = [];
export const copy = () => { const clips = selectedClips(); if (clips.length) { clipboard = structuredClone(clips); if (!lab.on) navigator.clipboard?.writeText(clips.map(clip => clip.name).join('\n')).catch(() => {}); } return clips.length; };
export const cut = () => { if (copy()) remove(); };
export const hasCopied = () => clipboard.length > 0;
function put(clips, time) {
  let ids = [];
  edit(project => { const result = P.pasteClips(project, clips, time); ids = result.ids; return result.project; });
  select(ids);
}
export const paste = () => { if (clipboard.length) put(clipboard, now()); };
export const duplicate = () => { const clips = selectedClips(); if (clips.length) put(clips, Math.max(...clips.map(endOf))); };

const STYLE_FIELDS = ['filter', 'fx', 'hsl', 'wheels', 'curves', 'lut', 'chroma', 'mask', 'blend', 'animIn', 'animOut', 'loop', 'eq', 'fadeIn', 'fadeOut'];
export function pasteStyle() {
  const source = clipboard[0];
  if (!source) return;
  update(clip => {
    const change = { p: { ...clip.p, ...source.p } };
    for (const field of STYLE_FIELDS) change[field] = structuredClone(source[field]);
    if (clip.text && source.text) change.text = { ...structuredClone(source.text), content: clip.text.content, words: clip.text.words, second: clip.text.second };
    return change;
  });
}
export const group = () => { const id = P.uid(); update({ group: id }); };
export const ungroup = () => update({ group: undefined });
export function compound() {
  let id = null;
  edit(project => { const result = P.makeCompound(project, state.selection, t('Clipe composto')); id = result.id; return result.project; });
  if (id) select([id]);
}
export const breakApart = () => edit(project => state.selection.reduce((next, id) => P.breakCompound(next, id), project), { select: [] });

export function addMarker(time = now(), color = '#ffd60a') {
  edit(project => {
    const near = project.markers.find(marker => Math.abs(marker.time - time) < 0.05);
    return { ...project, markers: near ? project.markers.filter(marker => marker !== near) : [...project.markers, { id: P.uid(), time, color, name: '' }].sort((a, b) => a.time - b.time) };
  });
}

/** Put new clips in the montage at the playhead, or where they were dropped. */
export function insert(clips, { time = now(), trackId = null } = {}) {
  edit(project => P.addClips(project, clips, { time, trackId }));
  select(clips.map(clip => clip.id));
}
const endOfPicture = () => state.project.clips.reduce((end, clip) => (clip.type === 'audio' ? end : Math.max(end, endOf(clip))), 0);
/** `fit`: background music that would pass the end of the video stops with it. */
export const insertMedia = (items, place, fit) => {
  const room = fit ? endOfPicture() - (place?.time ?? now()) : 0;
  const clips = items.filter(item => !item.missing).map(item => { const clip = P.clipFromMedia(item); return item.type === 'image' && !(item.duration > 0) ? { ...clip, out: getSettings().editor.stillSeconds } : room > 1 && item.duration > room ? { ...clip, out: room, fadeOut: Math.min(1.5, room / 4) } : clip; });
  insert(clips, place);
  if (room > 1 && items.some(item => item.duration > room)) notify(t('A música termina junto com o vídeo. Puxe a borda dela para aumentar.'));
};

/** A GIF goes over what is already there, smaller than the frame, and repeats for a few seconds. */
export function insertGif(media, { scale = 60, place = null } = {}) {
  const clip = P.clipFromMedia(media); const alone = !state.project.clips.some(item => P.PICTURE.has(item.type)) && scale > 50; const round = media.duration > 0 ? Math.max(1, Math.ceil(4 / media.duration)) * media.duration : 4;
  const full = { ...clip, out: Math.min(round, Math.max(6, media.duration || 0)), p: { ...clip.p, scale: alone ? 100 : scale } }; const time = place?.time ?? now(); const main = state.project.tracks.find(item => item.main)?.id;
  // Any track but the main one: the first with room there, or a new one.
  insert([full], { time, trackId: alone ? null : place?.trackId && place.trackId !== main ? place.trackId : 'over' });
}

export function freeze() {
  const time = now();
  const clip = selectedClips().find(item => item.type === 'video' && time >= item.start && time < endOf(item)) || state.project.clips.find(item => item.type === 'video' && P.trackOf(state.project, item)?.main && time >= item.start && time < endOf(item));
  if (!clip) { notify(t('Coloque o cursor sobre um vídeo para congelar o quadro.')); return; }
  const at = sourceAt(clip, time - clip.start);
  edit(project => {
    const cutting = P.splitClip(project, clip.id, time);
    const still = { ...structuredClone(clip), id: P.uid(), in: at, out: at + 2, speed: 1, curve: undefined, freeze: at, muted: true, animIn: undefined, animOut: undefined, transition: undefined, original: undefined, start: time - (project.magnet ? 1e-4 : 0) };
    const clips = cutting.clips.map(item => (item.track === clip.track && item.start >= time - 1e-6 && !project.magnet ? { ...item, start: item.start + 2 } : item));
    return P.tidy(project, { ...cutting, clips: [...clips, still] }, [still.id]);
  });
}

export function detachAudio() {
  const clips = selectedClips().filter(clip => clip.type === 'video' && mediaOf(clip.mediaId)?.hasAudio && !clip.muted);
  if (!clips.length) return;
  edit(project => {
    let next = P.updateClips(project, clips.map(clip => clip.id), { muted: true });
    for (const clip of clips) {
      const { volume } = clip.p;
      const sound = { ...P.newClip('audio'), mediaId: clip.mediaId, name: clip.name, in: clip.in, out: clip.out, speed: clip.speed, curve: clip.curve, p: volume === undefined ? {} : { volume }, kf: clip.kf?.volume ? { volume: clip.kf.volume } : undefined, eq: clip.eq, fadeIn: clip.fadeIn, fadeOut: clip.fadeOut, original: clip.original };
      next = P.addClips(next, [sound], { time: clip.start });
    }
    return next;
  });
}

/** Processed copies: reverse, stabilise, noise, voice… */
export async function applySteps(clip, change) {
  const steps = { ...stepsOf(clip), ...change };
  try {
    const result = await runTask(t('Processando “{name}”', { name: clip.name || t('clipe') }), (report, watch) => runSteps(clip, state.media, steps, report, watch));
    if (result.media) setState(s => ({ media: [...s.media, result.media] }));
    edit(project => P.tidy(project, P.updateClips(project, [clip.id], current => result.change(current)), [clip.id]));
  } catch (error) { fail(t('Não foi possível processar o clipe.'), error); }
}

// --- Media -------------------------------------------------------------------------------

export const MEDIA_EXTENSIONS = ['mp4', 'm4v', 'mkv', 'mov', 'avi', 'webm', 'wmv', 'mpeg', 'mpg', '3gp', 'flv', 'ts', 'mts', 'm2ts', 'mp3', 'wav', 'ogg', 'opus', 'm4a', 'aac', 'flac', 'wma', 'aiff', 'aif', 'png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'tif', 'tiff'];

async function describe(item) {
  try {
    const info = await engine('probe', { path: item.path });
    if (item.type === 'image' && /\.webp$/i.test(item.path) && !(info.duration > 0.15 && info.width)) Object.assign(info, await animationOf(item.path), { alpha: true });
    const animated = item.type === 'image' && /\.(gif|webp|png)$/i.test(item.path) && info.duration > 0.15;
    const type = item.type === 'video' && !info.hasVideo ? 'audio' : item.type;
    return { ...item, type, duration: type === 'image' && !animated ? 0 : info.duration, width: info.width, height: info.height, fps: info.fps, hasAudio: type !== 'image' && info.hasAudio, alpha: Boolean(info.alpha), codec: info.codec };
  } catch (error) { return { ...item, problem: errorText(error) }; }
}

export const patchMedia = (id, values) => setState(s => ({ media: s.media.map(item => (item.id === id ? { ...item, ...values } : item)) }));

/** Bring files into the library. Returns the new items. */
export async function importPaths(paths) {
  let list = paths.filter(path => !state.media.some(item => item.path === path && !item.derived));
  if (!list.length) return state.media.filter(item => paths.includes(item.path));
  const { mediaFolder } = getSettings().storage;
  let found = [];
  try {
    found = mediaFolder ? await command('copy_media_to_folder', { paths: list, folderPath: mediaFolder }) : await command('register_media_paths', { paths: list });
  } catch (error) { fail(t('Não foi possível importar.'), error); return []; }
  if (found.length < list.length) notify(t('{n} arquivo(s) não são de um formato aceito.', { n: list.length - found.length }), 'error');
  list = found.filter(item => !state.media.some(known => known.path === item.path));
  const items = list.map(item => ({ id: P.uid(), name: item.name, type: item.mediaType, path: item.path, size: item.sizeBytes, duration: 0, loading: true }));
  setState(s => ({ media: [...s.media, ...items] }));
  const ready = [];
  for (const item of items) {
    const full = { ...await describe(item), loading: undefined };
    setState(s => ({ media: s.media.map(old => (old.id === item.id ? full : old)) }));
    if (full.problem) notify(`${full.name}: ${t(full.problem)}`, 'error'); else { ready.push(full); lighten(full); }
  }
  return ready;
}
/** A file that the Media Hub has just downloaded, with its author and licence. */
export async function addDownloaded(item) {
  const [media] = await importPaths([item.path]);
  if (media) patchMedia(media.id, { sourceProvider: item.provider, sourcePageUrl: item.pageUrl, sourceAuthor: item.author, sourceLicense: item.license, sourceLicenseUrl: item.licenseUrl });
}
/** A sound of the library enters the project with its own name and, if it came with the program, its author. */
export async function importSound({ path, name, author, free }) {
  const [media] = await importPaths([path]);
  if (!media) return null;
  const more = { name, ...(free ? { sourceProvider: 'Edit Master', sourceAuthor: author, sourceLicense: 'CC0 1.0', sourceLicenseUrl: 'https://creativecommons.org/publicdomain/zero/1.0/' } : {}) };
  patchMedia(media.id, more);
  return { ...media, ...more };
}
export async function loadSounds() { try { setState({ sounds: await engine('sounds') }); } catch (error) { fail(t('Não foi possível abrir os sons.'), error); } }
/** Keep sounds for every project. */
export async function keepSounds(paths) {
  try { setState({ sounds: await engine('sounds_add', { paths }) }); notify(t('Guardado em Meus sons.'), 'ok'); } catch (error) { fail(t('Não foi possível guardar o som.'), error); }
}
export async function importFiles() {
  const chosen = await openDialog({ multiple: true, title: t('Importar mídia'), filters: [{ name: t('Vídeos, sons e imagens'), extensions: MEDIA_EXTENSIONS }] });
  return chosen ? importPaths([chosen].flat()) : [];
}

// Proxies, small copies for the monitor: one at a time, only for files it would struggle with.
const queue = []; let working = false;
export function lighten(media, forced = false) {
  const { proxies: mode, profile } = getSettings().power;
  const limit = mode === 'always' ? 0 : profile === 'light' ? 720 : 1080;
  if (media.type !== 'video' || media.proxyPath || media.missing || media.derived || queue.includes(media.id)) return;
  if (!forced && (mode === 'off' || Math.min(media.width, media.height) <= limit)) return;
  queue.push(media.id);
  void work();
}
async function work() {
  if (working) return;
  working = true;
  while (queue.length) {
    const media = mediaOf(queue[0]);
    if (media && !media.proxyPath) {
      try {
        const copyOf = await runTask(t('Proxy de “{name}”', { name: media.name }), (report, watch) => longJob('proxy', { path: media.path, start: 0, duration: media.duration }, report, watch));
        patchMedia(media.id, { proxyPath: copyOf.path, unplayable: false });
      } catch (error) { if (!isCancelled(error)) fail(t('Não foi possível criar o proxy.'), error); }
    }
    queue.shift();
  }
  working = false;
}
/** The monitor cannot play this file: a proxy solves it. */
export function unplayable(media) { if (media.type !== 'video' || media.proxyPath || media.unplayable) return; patchMedia(media.id, { unplayable: true }); lighten(media, true); }

/** An animation in code that stopped: said once, and written in its settings. */
export function codeStopped(clip, error) {
  const src = clip.code?.src; if (!src || state.codeProblem?.src === src) return;
  setState({ codeProblem: { src, text: error.message } });
  notify(t('A animação “{name}” parou e não aparece no vídeo.', { name: clip.name }), 'error', { label: t('Ver o problema'), run: () => select([clip.id]) });
}

export function removeMedia(ids) {
  const used = P.usedMedia(wholeProject());
  const busy = ids.filter(id => used.has(id));
  if (busy.length) { notify(t('Esta mídia está na linha do tempo. Remova os clipes antes.')); return; }
  setState(s => ({ media: s.media.filter(item => !ids.includes(item.id)) }));
}
export async function replaceMedia(id) {
  const old = mediaOf(id);
  const chosen = await openDialog({ multiple: false, title: t('Localizar “{name}”', { name: old.name }), filters: [{ name: t('Vídeos, sons e imagens'), extensions: MEDIA_EXTENSIONS }] });
  if (chosen) await relink(old, chosen);
}
async function relink(old, path) {
  const [found] = await command('register_media_paths', { paths: [path] });
  if (!found) return false;
  closeCompound(0);
  const full = await describe({ ...old, path: found.path, name: found.name, type: found.mediaType, missing: false, proxyPath: undefined, problem: undefined });
  if (full.problem || (full.type !== old.type && P.usedMedia(state.project).has(old.id))) { notify(t('Escolha um arquivo do mesmo tipo.'), 'error'); return false; }
  setState(s => ({ media: s.media.map(item => (item.id === old.id ? full : item)) }));
  // A shorter file cannot show more than it has.
  if (full.duration > 0) edit(project => P.tidy(project, { ...project, clips: project.clips.map(clip => (clip.mediaId === old.id && clip.out > full.duration && clip.type !== 'image' ? { ...clip, in: Math.min(clip.in, Math.max(0, full.duration - 0.1)), out: full.duration } : clip)) }));
  return true;
}
/** Look for every lost file inside one folder. */
export async function findMissing() {
  const folder = await openDialog({ directory: true, multiple: false, title: t('Pasta onde estão os arquivos') });
  if (!folder) return;
  const missing = state.media.filter(item => item.missing);
  try {
    const found = await runTask(t('Procurando arquivos'), () => engine('find_files', { folder, names: missing.map(item => item.path.split(/[\\/]/).pop()) }));
    let count = 0;
    for (const item of missing) { const path = found[item.path.split(/[\\/]/).pop()]; if (path && await relink(item, path)) count += 1; }
    notify(t('{n} de {total} arquivo(s) encontrados.', { n: count, total: missing.length }));
  } catch (error) { fail(t('Não foi possível procurar.'), error); }
}

// --- Opening and saving ------------------------------------------------------------------

/** Treated copies and proxies may have changed drive with the working folder. */
const wherever = async (path, lost = path) => { try { return await engine('place_find', { path }) || lost; } catch { return path; } };
/** Allow the interface to read the files of a project and mark the ones that are gone. */
export async function admit(media) {
  return Promise.all(media.map(async item => {
    try {
      const path = await wherever(item.path);
      const [found] = await command('register_media_paths', { paths: [path] });
      // A proxy that was erased would leave the monitor black: without it the original is shown and a new one is made.
      const proxyPath = item.proxyPath && await wherever(item.proxyPath, null);
      if (found) { const ok = { ...item, path: found.path, missing: false, proxyPath: proxyPath || undefined }; return item.width || item.hasAudio !== undefined ? ok : await describe(ok); }
    } catch { /* gone */ }
    return { ...item, missing: true };
  }));
}

/** The main menu on the question of the format. */
export const startNew = () => setState({ ...fresh(), screen: 'home', homeStep: 'format' });
export function newProject(canvas = {}, build = null) {
  const { editor } = getSettings();
  const project = P.createProject(t('Projeto sem título'), { ratio: editor.ratio, height: editor.height, fps: editor.fps, ...canvas });
  setState({ ...fresh(), project: build ? build(project) : project, screen: 'editor', step: 'media', panel: 'media' });
  state.savedAs = state.project;
  player?.seek(0);
}

const recentsKey = 'edit-master-recents';
export const loadRecents = () => { try { setState({ recents: JSON.parse(safeStorageGet(recentsKey, '[]')) }); } catch { setState({ recents: [] }); } };
/** A small picture of the monitor, to know the project by sight. */
function portrait() {
  try {
    const source = player?.renderer.canvas;
    if (!source?.width || !state.project.clips.length) return undefined;
    const canvas = document.createElement('canvas'); canvas.width = 288; canvas.height = 162;
    const fit = Math.min(canvas.width / source.width, canvas.height / source.height);
    const context = canvas.getContext('2d'); context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(source, (canvas.width - source.width * fit) / 2, (canvas.height - source.height * fit) / 2, source.width * fit, source.height * fit);
    return canvas.toDataURL('image/jpeg', 0.72);
  } catch { return undefined; }
}
function remember(path, name, art) {
  const recents = [{ path, name, at: Date.now(), art: art || state.recents.find(item => item.path === path)?.art }, ...state.recents.filter(item => item.path !== path)].slice(0, 12);
  safeStorageSet(recentsKey, JSON.stringify(recents));
  setState({ recents });
}
export const forget = path => { const recents = state.recents.filter(item => item.path !== path); safeStorageSet(recentsKey, JSON.stringify(recents)); setState({ recents }); };

export async function openProject(path = null) {
  const chosen = path || await openDialog({ multiple: false, title: t('Abrir projeto'), filters: [{ name: t('Projeto do Edit Master'), extensions: ['emproj'] }] });
  if (!chosen) return;
  try {
    const saved = await command('load_project_bundle', { filePath: chosen });
    const details = saved.timeline?.mediaInfo || {};
    const media = saved.media.map(item => ({ id: item.id, name: item.name, type: item.type, path: item.sourcePath, size: item.size, duration: item.duration, missing: item.missing, ...details[item.id],
      sourceProvider: item.sourceProvider, sourcePageUrl: item.sourcePageUrl, sourceAuthor: item.sourceAuthor, sourceLicense: item.sourceLicense, sourceLicenseUrl: item.sourceLicenseUrl }));
    const project = P.migrateProject(saved);
    delete project.mediaInfo;
    receive(project);
    setState({ ...fresh(), project, media, filePath: chosen, screen: 'editor' });
    state.savedAs = project;
    player?.seek(0);
    remember(chosen, project.name);
    const ready = await admit(media);
    setState({ media: ready });
    ready.forEach(item => lighten(item));
    const lost = ready.filter(item => item.missing && !item.derived).length;
    if (lost) notify(t('{n} arquivo(s) não foram encontrados.', { n: lost }), 'error', { label: t('Localizar'), run: findMissing });
  } catch (error) {
    if (path) forget(path);
    fail(t('Não foi possível abrir o projeto.'), error);
  }
}

const mediaInfo = media => Object.fromEntries(media.map(({ id, width, height, fps, hasAudio, alpha, duration, codec, derived }) => [id, { width, height, fps, hasAudio, alpha, duration, codec, derived }]));
let saving = null;
export async function saveProject({ as = false, quiet = false, path: chosen = '' } = {}) {
  if (saving) return saving;
  // The first time the project gets a name, which belongs to the whole.
  if (as || !state.filePath) closeCompound(0);
  let path = chosen || state.filePath;
  if (as || !path) {
    if (quiet) return false;
    const name = `${state.project.name.replace(/[\\/:*?"<>|]/g, '')}.emproj`; const { videos } = state.places || {};
    // Projects follow the folder of the videos only when the person chose one: otherwise Windows remembers the last place.
    path = await saveDialog({ title: t('Salvar projeto'), defaultPath: !path && videos?.chosen && !videos.away ? `${videos.folder.replace(/[\\/]$/, '')}${videos.folder.includes('\\') ? '\\' : '/'}${name}` : name, filters: [{ name: t('Projeto do Edit Master'), extensions: ['emproj'] }] });
    if (!path) return false;
    if (!/\.emproj$/i.test(path)) path += '.emproj';
  }
  saving = (async () => {
    const original = state.nest.length ? wholeProject() : state.project;
    const { project: inside } = state;
    const used = P.usedMedia(original);
    // Treated copies that no clip uses any more stay out of the file.
    const media = state.media.filter(item => !item.derived || used.has(item.id));
    let project = original;
    if (!state.filePath && project.name === t('Projeto sem título')) project = { ...project, name: path.split(/[\\/]/).pop().replace(/\.emproj$/i, '') };
    if (media.some(item => item.missing)) { if (!quiet) notify(t('Localize os arquivos que faltam antes de salvar.'), 'error', { label: t('Localizar'), run: findMissing }); return false; }
    try {
      const result = await command('save_project_bundle', { filePath: path, project: {
        name: project.name, timeline: { ...project, mediaInfo: mediaInfo(media) },
        media: media.map(item => ({ id: item.id, name: item.name, type: item.type, size: finite(item.size), duration: finite(item.duration), sourcePath: item.path, sourceProvider: item.sourceProvider, sourcePageUrl: item.sourcePageUrl, sourceAuthor: item.sourceAuthor, sourceLicense: item.sourceLicense, sourceLicenseUrl: item.sourceLicenseUrl })),
      } });
      const places = new Map((result.mediaPaths || []).map(item => [item.id, item.path]));
      setState(s => ({ filePath: path, media: s.media.map(item => (places.has(item.id) ? { ...item, path: places.get(item.id) } : item)) }));
      // What was edited while the file was being written stays marked as not saved.
      if (state.nest.length) { if (state.project === inside) settleNest(); } else setState(s => (s.project === inside ? { project, savedAs: project } : { savedAs: inside }));
      remember(path, project.name, portrait());
      await keepVersion(project.name);
      engine('store_delete', { bucket: 'recuperacao', name: 'sessao' }).catch(() => {});
      if (!quiet) notify(t('Projeto salvo.'), 'ok');
      return true;
    } catch (error) { fail(quiet ? t('O salvamento automático falhou.') : t('Não foi possível salvar.'), error); return false; }
  })();
  try { return await saving; } finally { saving = null; }
}
/** The levels outside receive what is inside now, so that the whole counts as saved. */
function settleNest() {
  let inside = state.project; const nest = [];
  for (const level of [...state.nest].reverse()) { const project = inside === level.opened ? level.project : P.foldInner(level.project, level.id, inside); nest.unshift({ ...level, project, opened: inside, past: project === level.project ? level.past : [...level.past, level.project] }); inside = project; }
  setState({ nest, savedAs: nest[0].project });
}
export const isChanged = s => (s.nest.length ? s.nest[0].project !== s.savedAs || s.nest.some((level, index) => (s.nest[index + 1]?.project || s.project) !== level.opened) : s.savedAs !== s.project);
export const isDirty = () => state.screen === 'editor' && isChanged(state) && (state.project.clips.length > 0 || state.media.length > 0);

const snapshot = () => JSON.stringify({ project: wholeProject(), media: state.media.map(item => ({ ...item, loading: undefined })), filePath: state.filePath, at: Date.now() });
const bucketOf = path => `versoes ${[...path].reduce((sum, char) => (Math.imul(sum, 31) + char.charCodeAt(0)) >>> 0, 7).toString(36)}`;
async function keepVersion(name) {
  const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
  await engine('store_write', { bucket: bucketOf(state.filePath), name: `${stamp} ${name}`.slice(0, 78), text: snapshot(), keep: getSettings().editor.versions }).catch(() => {});
}
export const listVersions = () => (state.filePath ? engine('store_list', { bucket: bucketOf(state.filePath) }) : Promise.resolve([]));
export async function openStored(bucket, name, { keepPath = true } = {}) {
  const text = await engine('store_read', { bucket, name });
  if (!text) { notify(t('Esta cópia não existe mais.'), 'error'); return; }
  const saved = JSON.parse(text);
  receive(saved.project);
  setState({ ...fresh(), project: P.migrateProject({ timeline: saved.project, name: saved.project.name }), media: saved.media, filePath: keepPath ? saved.filePath : '', screen: 'editor' });
  player?.seek(0);
  setState({ media: await admit(saved.media) });
}
export const openVersion = name => openStored(bucketOf(state.filePath), name);
export async function saveTemplate(name) {
  await engine('store_write', { bucket: 'modelos', name, text: snapshot(), keep: 0 });
  notify(t('Modelo salvo. Ele aparece na tela inicial.'), 'ok');
}

/** Recovery copy after a crash, and automatic saving. */
export function startKeeping() {
  let kept = null; let lastSave = Date.now();
  engine('store_read', { bucket: 'recuperacao', name: 'sessao' }).then(text => { if (text) { const { project, at } = JSON.parse(text); if (project?.clips?.length) setState({ recovery: { name: project.name, at } }); } }).catch(() => {});
  const timer = setInterval(async () => {
    if (!isDirty() || state.playing) return;
    if (kept !== state.project) { kept = state.project; engine('store_write', { bucket: 'recuperacao', name: 'sessao', text: snapshot(), keep: 1 }).catch(() => {}); }
    const minutes = getSettings().editor.autosaveMinutes;
    if (minutes && state.filePath && Date.now() - lastSave > minutes * 60_000) { lastSave = Date.now(); await saveProject({ quiet: true }); }
  }, 15_000);
  return () => clearInterval(timer);
}
export const discardRecovery = () => { setState({ recovery: null }); engine('store_delete', { bucket: 'recuperacao', name: 'sessao' }).catch(() => {}); };
export const recover = async () => { setState({ recovery: null }); await openStored('recuperacao', 'sessao'); };

/** Leaving the project: offer to save. Returns false when the person gives up. */
export async function leave() {
  if (isDirty() && getSettings().editor.confirmClose) {
    const answer = await ask('leave');
    if (!answer || (answer === 'save' && !(await saveProject()))) return false;
  }
  player?.pause();
  if (!lab.on) discardRecovery();
  return true;
}
/** The main menu with nothing open. */
export const emptyHome = () => ({ ...fresh(), screen: 'home', dialog: null });
export const goHome = async () => { if (await leave()) setState({ ...fresh(), screen: 'home' }); };

/** Models of captions and translation that are on this computer. */
export async function loadModels() { try { setState({ models: await engine('models') }); } catch { /* the list stays unknown */ } return state.models; }

/** Name of the card that draws, as the browser inside the program sees it. */
export function drawingCard() {
  const gl = new OffscreenCanvas(1, 1).getContext('webgl2');
  const info = gl?.getExtension('WEBGL_debug_renderer_info');
  const name = graphicsName(gl ? gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER) : 'software');
  gl?.getExtension('WEBGL_lose_context')?.loseContext();
  return name;
}
export async function loadGraphics() { try { setState({ graphics: await engine('graphics') }); } catch { /* the list stays unknown */ } return state.graphics; }
export async function chooseGraphics(choice) { try { setState({ graphics: await engine('graphics_choose', { choice }) }); looking = null; await lookAtMachine(); notify(t('A escolha vale na próxima vez que o programa abrir.')); } catch (error) { fail(t('Não foi possível trocar a placa.'), error); } }

/** Processor, memory and graphics cards, to recommend a profile. Asked once, answered on this computer. */
let looking = null;
export const lookAtMachine = () => (looking ||= (async () => {
  try {
    const drawing = drawingCard();
    const graphics = await loadGraphics();
    const machine = { ...await engine('machine'), ...chosenCard(graphics, drawing), drawing };
    setState({ machine: { ...machine, profile: recommend(machine), strong: strongEnough(machine) } });
  } catch { looking = null; }
  return state.machine;
})());
export const describeMachine = ({ threads, memory, graphics }) => [graphics, memory > 0 && t('{n} GB de memória', { n: Math.round(memory) }), threads > 0 && t('{n} threads', { n: threads })].filter(Boolean).join(' · ');

/** The interface is drawing: the graphics card chosen for this start works. Then, once, how fast it is. */
export async function tryGraphics() {
  if (!desktop) return;
  await new Promise(resolve => { let left = 30; const step = () => { left -= 1; if (left) requestAnimationFrame(step); else resolve(); }; requestAnimationFrame(step); });
  try {
    const known = await engine('graphics_measured', { name: '' });
    if (known.cards.length < 2 || (known.forced ? known.strong : known.usual)) { setState({ graphics: known }); return; }
    await new Promise(resolve => { setTimeout(resolve, 4000); });
    if (state.playing || state.testing || document.hidden) return;
    const { measureCard } = await import('../engine/measure.js');
    const ms = await measureCard();
    if (ms) setState({ graphics: await engine('graphics_measured', { name: drawingCard(), ms }) });
  } catch { /* the usual card goes on */ }
}

export async function loadTools() { try { setState({ tools: await engine('tools') || {} }); } catch { /* not installed */ } return state.tools; }

// --- FFmpeg, Whisper and the lessons, installed or removed at any time ---------------------

export async function loadComponents() { try { setState({ components: await engine('components') }); } catch { /* the list stays unknown */ } return state.components; }
export async function loadLessons() { try { setState({ lessons: await engine('lessons') }); } catch { /* the list stays unknown */ } return state.lessons; }
const stops = {};
export const stopInstalling = id => stops[id]?.cancel?.();
export const refresh = async () => { await Promise.all([loadTools(), loadComponents(), loadLessons()]); };
export async function installComponent(id) {
  if (state.installing[id] !== undefined) return false;
  const mark = share => setState(s => ({ installing: { ...s.installing, [id]: finite(share) } }));
  mark(0); stops[id] = {};
  try { await longJob('component_install', { name: id }, mark, stops[id]); await refresh(); notify(t('Instalado e pronto para usar.'), 'ok'); return true; } catch (error) { fail(t('Não foi possível instalar.'), error); return false; } finally { setState(s => { const { [id]: gone, ...installing } = s.installing; return { installing }; }); delete stops[id]; }
}
export async function removeComponent(id) { try { await engine('component_remove', { name: id }); } catch (error) { fail(t('Não foi possível remover.'), error); } await refresh(); }
/** Without FFmpeg nothing opens: offer it as soon as the program starts. */
export async function offerFfmpeg() {
  const { ffmpegPath } = await loadTools();
  if (desktop && !ffmpegPath && !state.testing) notify(t('Falta o FFmpeg, que abre e exporta os vídeos.'), 'error', { label: t('Instalar'), run: () => { openPanel('settings', { page: 'components' }); installComponent('ffmpeg'); } });
}

export { clamp, desktop, durationOf, endOf, localAt, sourceAt, setSettings };
