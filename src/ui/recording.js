// The recorder: the desktop side takes the screen and the sound of the computer; the webcam and
// the microphone are taken here. A pause closes the files and the return opens others, so each
// stretch enters the timeline already lined up.
import { useSyncExternalStore } from 'react';
import { listen } from '@tauri-apps/api/event';
import { command, desktop, engine, errorText } from '../api.js';
import { lab } from '../lab.js';
import { FORMATS } from '../core/catalog.js';
import * as P from '../core/project.js';
import { endOf } from '../core/time.js';
import { lineUp, ratioOf, targetOf, zoomKeys } from '../core/recording.js';
import * as S from './store.js';
import { getSettings, onSettings } from './settings.js';
import { t } from './text.js';

const IDLE = { stage: 'idle', count: 0, seconds: 0, small: false, stream: null };
let state = IDLE; const listeners = new Set();
const tell = values => { state = { ...state, ...values }; listeners.forEach(listener => listener()); };
export const useRecording = () => useSyncExternalStore(listener => { listeners.add(listener); return () => listeners.delete(listener); }, () => state);
export const recordingBusy = () => state.stage !== 'idle';

const wait = ms => new Promise(done => { setTimeout(done, ms); });
let parts = []; let run = null; let clock = 0; let before = 0; let began = 0; let choice = null;

const KINDS = [['video/mp4;codecs=avc1.42E01F,mp4a.40.2', 'mp4'], ['video/webm;codecs=h264,opus', 'mp4'], ['video/webm;codecs=vp8,opus', 'webm'], ['video/webm', 'webm']];
/** Webcam and microphone together, so the voice never leaves the lips. */
export function openCamera({ camera, cameraId, voice }) {
  const { microphone } = getSettings().video;
  return navigator.mediaDevices.getUserMedia({
    video: camera && { deviceId: cameraId ? { exact: cameraId } : undefined, width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } },
    audio: voice && { deviceId: microphone ? { exact: microphone } : undefined, echoCancellation: false, noiseSuppression: true, autoGainControl: true },
  });
}
/** Record a stream straight to the disk, a few seconds at a time. */
function keepStream(stream) {
  const film = stream.getVideoTracks().length > 0;
  const [type, extension] = film ? KINDS.find(([kind]) => MediaRecorder.isTypeSupported(kind)) : ['audio/webm;codecs=opus', 'ogg'];
  const recorder = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: film ? 5_000_000 : undefined, audioBitsPerSecond: 160_000 });
  const name = `fala-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
  let line = Promise.resolve(); let problem = null;
  recorder.ondataavailable = ({ data }) => { if (data.size) line = line.then(async () => engine('recorder_piece', { name }, new Uint8Array(await data.arrayBuffer()))).catch(error => { problem ||= error; }); };
  const ready = new Promise(done => { recorder.onstart = () => done(Date.now()); });
  recorder.start(2000);
  return {
    ready,
    /** Closes the file. `title`: its name in the folder. */
    stop: async (title, keep) => {
      const end = new Promise(done => { recorder.onstop = done; });
      if (recorder.state !== 'inactive') { recorder.stop(); await end; }
      await line;
      if (problem && keep) throw problem;
      return engine('recorder_close', { name, title, extension, keep });
    },
  };
}

const wantsStream = options => (options.camera || options.kind === 'camera') || options.voice;
async function beginPart() {
  const part = { film: Boolean(state.stream?.getVideoTracks().length) };
  if (state.stream) { part.live = keepStream(state.stream); part.liveBegan = await part.live.ready; }
  if (choice.kind !== 'camera') {
    try { part.screen = await engine('recorder_start', choice.request); }
    catch (error) { await part.live?.stop('', false).catch(() => {}); throw error; }
  }
  run = part; began = Date.now();
  tell({ stage: 'recording' });
}
async function endPart(keep = true) {
  const part = run; run = null; before += Date.now() - began;
  if (!part) return;
  const title = `${choice.title}${parts.length ? ` (${t('parte {n}', { n: parts.length + 1 })})` : ''}`;
  // The two close together: neither waits for the other to finish writing.
  const [screen, live] = await Promise.allSettled([part.screen ? engine('recorder_stop', { name: title, keep }) : null, part.live?.stop(part.screen ? `${title} (${part.film ? t('webcam') : t('voz')})` : title, keep)]);
  if (!keep) return;
  const problem = [screen, live].find(item => item.status === 'rejected');
  if (screen.value || live.value) parts.push({ screen: screen.value, live: live.value && { ...live.value, began: part.liveBegan, film: part.film } });
  if (problem) throw problem.reason;
}

function follow() {
  clearInterval(clock);
  clock = setInterval(async () => {
    if (state.stage === 'recording') tell({ seconds: (before + Date.now() - began) / 1000 });
    if (choice.kind === 'camera') return;
    const now = await engine('recorder_state').catch(() => null);
    if (!now || !['recording', 'paused'].includes(state.stage)) return;
    if (state.stage === 'recording' && !now.recording) finish(); else if (now.asked) pressed(now.asked === 'pause' ? 'pause' : 'toggle');
  }, 300);
}

/** `options`: the settings of the recorder; `target`: what to record, as `recorder_sources` tells. */
export async function record(options, target) {
  if (recordingBusy() || lab.on) return;
  const now = new Date();
  parts = []; before = 0;
  choice = { ...options, title: `${options.kind === 'camera' ? t('Webcam') : t('Gravação')} ${now.toLocaleDateString('sv')} ${now.toLocaleTimeString('sv').slice(0, 5).replace(':', 'h')}`, request: target && { ...target, fps: options.fps, height: options.height, cursor: options.cursor, sound: options.sound, device: getSettings().video.device } };
  S.getPlayer()?.pause();
  const small = options.small && options.kind !== 'camera';
  try {
    const stream = wantsStream(options) ? await openCamera({ ...options, camera: options.camera || options.kind === 'camera' }).catch(error => { throw new Error(`${t('Não foi possível usar a webcam ou o microfone.')} ${errorText(error)}`); }) : null;
    S.setState({ dialog: null });
    tell({ stage: 'counting', count: options.countdown, seconds: 0, small, stream, prompter: options.prompter && options.script.trim() ? options.script : '' });
    if (small) await command('recorder_window', { small: true, width: state.prompter ? 760 : 460, height: state.prompter ? 260 : 84, top: Boolean(state.prompter), mode: getSettings().look.window }).catch(() => tell({ small: false }));
    for (let count = options.countdown; count > 0; count -= 1) { tell({ count }); await wait(1000); if (state.stage !== 'counting') return; }
    await beginPart(); follow();
  } catch (error) { await close(); S.fail(t('Não foi possível gravar.'), error); }
}

// --- The keys that work with any program in front ------------------------------------------
// Windows tells about them (hotkeys.rs) and, in a recording, the thread that follows the pointer
// does too, because another program may own the combination. The same press can arrive twice.

const heard = { toggle: 0, pause: 0 };
function pressed(which) {
  if (Date.now() - heard[which] < 900) return;
  heard[which] = Date.now();
  if (which === 'pause') { pause(); return; }
  if (recordingBusy()) finish(); else startAsBefore();
}
/** Record what the window of the recorder was set to the last time, without opening it. */
export async function startAsBefore() {
  if (recordingBusy() || lab.on || S.getState().testing) return;
  const options = getSettings().recorder;
  try {
    const parts = await engine('components');
    if (!['gravador', 'ffmpeg'].every(id => parts.find(part => part.id === id)?.installed !== false)) { S.openPanel('recorder'); return; }
    const { target } = targetOf(options, options.kind === 'camera' ? {} : await engine('recorder_sources'));
    if (!target && options.kind !== 'camera') { S.openPanel('recorder'); S.notify(options.kind === 'area' ? t('Marque a área uma vez. Depois o atalho grava sempre a mesma.') : t('Escolha o que gravar.')); return; }
    await record(options, target);
  } catch (error) { S.fail(t('Não foi possível gravar.'), error); }
}
/** Ask for the chosen keys. Outside a recording only the one that starts, and only if the person wants. */
async function askKeys() {
  const { keyToggle: toggle, keyPause, anywhere } = getSettings().recorder;
  const wanted = (S.getState().components || []).find(part => part.id === 'gravador')?.installed !== false;
  const busy = recordingBusy();
  try { S.setState({ recorderKeys: await engine('recorder_keys', { toggle, pause: keyPause, anywhere: busy || (anywhere && wanted), anywherePause: busy }) }); } catch { /* the keys of a recording go on through the other way */ }
}
export function startKeys() {
  let last = ''; let line = Promise.resolve();
  const look = () => {
    if (lab.on) return;
    const { keyToggle, keyPause, anywhere } = getSettings().recorder;
    const now = [keyToggle, keyPause, anywhere, recordingBusy(), (S.getState().components || []).find(part => part.id === 'gravador')?.installed].join();
    if (now !== last) { last = now; line = line.then(askKeys); }
  };
  look(); listeners.add(look);
  const stops = [onSettings(look), () => listeners.delete(look)];
  if (desktop) { const heardFrom = listen('atalho-do-gravador', ({ payload }) => { if (!lab.on) pressed(payload); }); stops.push(() => heardFrom.then(stop => stop()).catch(() => {})); }
  return () => stops.forEach(stop => stop());
}

async function close() {
  clearInterval(clock);
  state.stream?.getTracks().forEach(track => track.stop());
  const { small } = state;
  tell(IDLE);
  if (small) await command('recorder_window', { small: false, width: 0, height: 0, top: false, mode: getSettings().look.window }).catch(() => {});
}

export async function pause() {
  if (state.stage === 'recording') {
    tell({ stage: 'pausing' });
    try { await endPart(); tell({ stage: 'paused' }); } catch (error) { await finish(); S.fail(t('A gravação parou.'), error); }
  } else if (state.stage === 'paused') {
    tell({ stage: 'starting' });
    try { await beginPart(); } catch (error) { await finish(); S.fail(t('A gravação parou.'), error); }
  }
}
export async function giveUp() {
  if (state.stage === 'saving') return;
  if (state.stage === 'recording') { tell({ stage: 'saving' }); await endPart(false).catch(() => {}); }
  await close();
  if (parts.length) S.notify(t('O que foi gravado antes da pausa ficou na pasta Vídeos, em Edit Master.'));
}
export async function finish() {
  if (['idle', 'saving'].includes(state.stage)) return;
  if (state.stage === 'counting') { await close(); return; }
  tell({ stage: 'saving' });
  let problem = null;
  try { await endPart(); } catch (error) { problem = error; }
  await close();
  if (parts.length) await place(parts, choice).catch(error => { problem ||= error; });
  if (problem) S.fail(t('Uma parte da gravação não foi guardada.'), problem);
}

// --- In the timeline ----------------------------------------------------------------------

const CORNERS = { br: [1, 1], bl: [-1, 1], tr: [1, -1], tl: [-1, -1] };
/** The webcam as a small window in a corner. */
export function cornered(clip, media, canvas, { shape, corner }) {
  const frame = P.frameSize(canvas); const size = 30;
  const fit = Math.min(frame.width / media.width, frame.height / media.height);
  const round = shape === 'circle'; const crop = round ? Math.min(1, media.height / media.width) : 1;
  const [w, h] = [media.width * fit * crop / frame.width * size, media.height * fit / frame.height * size];
  const [x, y] = CORNERS[corner] || CORNERS.br;
  return { ...clip, p: { ...clip.p, scale: size, x: x * (50 - w / 2 - 2.5), y: y * (50 - h / 2 - 4) }, ...(round && { mask: { type: 'circle', x: 0, y: 0, w: 96 * crop, h: 96, rotation: 0, feather: 1, invert: false } }) };
}

/** Bring the files and put each stretch after the other, with everything lined up and together. */
export async function place(list, options) {
  const wanted = list.flatMap(part => [part.screen?.path, part.screen?.sound?.path, part.live?.path]).filter(Boolean);
  const first = list[0];
  if (S.getState().screen !== 'editor') {
    const [w, h] = first.screen?.size || [16, 9];
    S.newProject({ ratio: ratioOf(w, h, FORMATS.map(item => item[0])) });
  }
  const media = await S.importPaths(wanted);
  const at = path => media.find(item => item.path === path || item.path.split(/[\\/]/).pop() === path?.split(/[\\/]/).pop());
  let ids = [];
  S.edit(project => {
    let next = project; let layer = 'new'; let time = P.projectEnd(project);
    for (const part of list) {
      const streams = [part.screen && { item: at(part.screen.path), began: part.screen.began, role: 'screen' }, part.live && { item: at(part.live.path), began: part.live.began, role: 'live' }, part.screen?.sound && { item: at(part.screen.sound.path), began: part.screen.sound.began, role: 'sound' }].filter(stream => stream?.item);
      if (!streams.length) continue;
      const cuts = lineUp(streams.map(stream => ({ began: stream.began, duration: stream.item.duration || 0 })));
      const group = streams.length > 1 ? P.uid() : undefined;
      streams.forEach(({ item, role }, index) => {
        let clip = { ...P.clipFromMedia(item), ...cuts[index], group };
        if (role === 'screen' && options.zoom && part.screen.pointer?.clicks.length) { const kf = zoomKeys(part.screen.pointer.clicks, { from: clip.in, to: clip.out, media: item, canvas: next.canvas }); if (kf) clip = { ...clip, kf }; }
        const over = role === 'live' && item.type === 'video' && Boolean(part.screen);
        if (over) clip = cornered(clip, item, next.canvas, options);
        next = P.addClips(next, [clip], { time, trackId: over ? layer : index === 0 && item.type === 'video' ? P.mainTrack(next).id : null });
        if (over) layer = P.clipById(next, clip.id).track;
        ids.push(clip.id);
      });
      time = Math.max(...next.clips.filter(clip => ids.includes(clip.id)).map(endOf));
    }
    return next;
  });
  S.select(ids.filter(id => P.clipById(S.getState().project, id)).slice(0, 1));
  const start = P.clipById(S.getState().project, ids[0])?.start;
  if (start !== undefined) S.getPlayer()?.seek(start);
  S.notify(t('Gravação pronta. Os arquivos ficam na pasta Vídeos, em Edit Master.'), 'ok');
}

/** Zoom in on the clicks of a recording made here. */
export async function zoomOnClicks(strength = 1.8) {
  const { project } = S.getState();
  const clips = (S.getState().selection.length ? S.selectedClips() : project.clips).filter(clip => clip.type === 'video' && !clip.original);
  let count = 0; const changes = new Map();
  for (const clip of clips) {
    const media = S.mediaOf(clip.mediaId);
    const pointer = media && await engine('recorder_pointer', { path: media.path }).catch(() => null);
    if (!pointer) continue;
    count += 1;
    const kf = zoomKeys(pointer.clicks, { from: clip.in, to: clip.out, media, canvas: project.canvas, scale: clip.p?.scale ?? 100, strength });
    if (kf) changes.set(clip.id, { ...clip.kf, ...kf });
  }
  if (!count) { S.notify(t('O zoom automático usa os cliques anotados pelo gravador do Edit Master. Este vídeo não tem essas anotações.')); return; }
  if (!changes.size) { S.notify(t('Nenhum clique foi anotado neste trecho.')); return; }
  S.edit(current => ({ ...current, clips: current.clips.map(clip => (changes.has(clip.id) ? { ...clip, kf: changes.get(clip.id) } : clip)) }));
  S.notify(t('Zoom colocado nos cliques. Dá para ajustar cada um pelos quadros-chave.'), 'ok');
}
