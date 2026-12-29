// Longer tools: transcription, silences, beats, scenes, tracking, reframing, voice.
import { lab, openDialog, saveDialog } from '../lab.js';
import { command, engine, errorText, longJob } from '../api.js';
import { parseSrt } from '../editing.js';
import * as P from '../core/project.js';
import * as C from '../core/captions.js';
import { addCovers, coverClips } from '../core/censor.js';
import { translateCues } from '../core/bilingual.js';
import { CAPTION_STYLES } from '../core/catalog.js';
import { clamp, durationOf, endOf, localAt, sourceAt } from '../core/time.js';
import { duckKeys, findBeats, findSilences, levelsOf } from '../engine/analysis.js';
import * as S from './store.js';
import { getSettings } from './settings.js';
import { t } from './text.js';

const soundOf = clip => { const media = S.mediaOf(clip.mediaId); return media && (media.hasAudio || media.type === 'audio') && !media.missing ? media : null; };
const chosenSound = () => S.selectedClips().find(soundOf) || P.clipsOn(S.getState().project, P.mainTrack(S.getState().project).id).find(soundOf);

// --- Captions ----------------------------------------------------------------------------

export const captionLook = () => { const { project } = S.getState(); return project.captionLook || { ...CAPTION_STYLES[1][2] }; };
const captionPlace = () => ({ y: 36, ...S.getState().project.captionPlace });

/** Change the look of every caption at once. */
export function setCaptionLook(values, place = null) {
  S.edit(project => {
    const look = { ...captionLook(), ...values };
    const spot = { ...captionPlace(), ...place };
    const next = P.updateClips(project, C.captionsOf(project).map(clip => clip.id), clip => ({ text: { ...clip.text, ...values }, p: place ? { ...clip.p, ...place } : clip.p }));
    return { ...next, captionLook: look, captionPlace: spot };
  }, { key: `legenda:${Object.keys({ ...values, ...place }).join()}` });
}

/** Sizes of Whisper, from the fastest to the most careful. The first one comes with the setup. */
export const WHISPER = [['tiny', 'Rápida'], ['base', 'Boa'], ['small', 'Muito boa'], ['medium', 'Máxima']];
export const whisperPaths = () => {
  const { tools, models } = S.getState(); const { quality } = getSettings().captions;
  const chosen = models?.whisper.find(model => model.id === quality)?.path;
  return { whisper: tools.whisperExecutable || '', model: chosen || tools.whisperModelPath || '' };
};
const megabytes = bytes => Math.round(bytes / 1e6);

/** Download a Whisper size once. */
export async function fetchWhisper(id) {
  const known = (S.getState().models || await S.loadModels())?.whisper.find(model => model.id === id);
  if (!known || known.path) return;
  await S.runTask(t('Baixando o modelo de legendas ({n} MB)', { n: megabytes(known.size) }), (report, watch) => longJob('model_fetch', { kind: 'whisper', name: id }, report, watch));
  await S.loadModels();
}
export async function removeModel(kind, name) { try { await engine('model_remove', { kind, name }); } catch (error) { S.fail(t('Não foi possível remover o modelo.'), error); } await S.loadModels(); }

/** Transcribe on this computer, with the time of each word. Returns the words by file. */
async function transcribe(targets, language, prompt = '') {
  await fetchWhisper(getSettings().captions.quality);
  const { whisper, model } = whisperPaths();
  if (!whisper || !model) throw new Error('O Whisper não está instalado. Instale em Configurações, Componentes.');
  const found = {};
  for (const { media, from, to } of targets) {
    const srt = await S.runTask(t('Transcrevendo “{name}”', { name: media.name }), (report, watch) => longJob('words', { path: media.path, start: from, duration: to - from, whisper, model, language, prompt }, report, watch));
    const words = C.onlySpeech(C.wordsFromSrt(parseSrt(srt, media.id))).map(word => ({ w: word.w, s: +(word.s + from).toFixed(3), e: +(word.e + from).toFixed(3) }));
    found[media.id] = [...(S.getState().project.words[media.id] || []).filter(word => word.e <= from || word.s >= to), ...words].sort((a, b) => a.s - b.s);
  }
  return found;
}

export async function autoCaptions(language = 'auto', { onlyWords = false, prompt = '' } = {}) {
  const { project, selection } = S.getState();
  const all = project.clips.filter(clip => (clip.type === 'video' || clip.type === 'audio') && soundOf(clip) && !clip.muted && !P.trackOf(project, clip)?.muted && !clip.original?.steps.reverse);
  const chosen = all.filter(clip => selection.includes(clip.id));
  const speaking = chosen.length ? chosen : all.filter(clip => clip.type === 'video').length ? all.filter(clip => clip.type === 'video') : all;
  if (!speaking.length) { S.notify(t('Coloque na linha do tempo um vídeo ou áudio com fala.')); return false; }
  const ranges = new Map();
  for (const clip of speaking) {
    const id = clip.original?.mediaId || clip.mediaId;
    const clock = C.originalClock(clip, id);
    const [from, to] = [clock.to(clip.in), clock.to(clip.out)];
    const known = ranges.get(id);
    ranges.set(id, { media: S.mediaOf(id), from: Math.min(from, known?.from ?? from), to: Math.max(to, known?.to ?? to) });
  }
  try {
    const found = await transcribe([...ranges.values()], language, prompt);
    if (!Object.values(found).some(words => words.length)) { S.notify(t('Nenhuma fala foi encontrada.')); return false; }
    let count = 0;
    S.edit(current => {
      const next = { ...current, words: { ...current.words, ...found } };
      if (onlyWords) return next;
      const made = C.captionFiles(next, found, captionLook(), captionPlace());
      count = made.count;
      return made.project;
    });
    if (!onlyWords && !count) { S.notify(t('Nenhuma fala foi encontrada.')); return false; }
    if (!prompt) S.notify(t('Transcrição pronta. Confira os nomes próprios.'), 'ok');
    return true;
  } catch (error) { S.fail(t('A transcrição não terminou.'), error); return false; }
}

/** Captions that came from the AI Hub, in the time of the file. */
export const applySourceCues = (mediaId, cues) => S.edit(project => C.replaceCaptions(project, C.placeCues(project, mediaId, cues, captionLook(), captionPlace()), mediaId));

/** Languages with a translation that runs on this computer. */
export const TRANSLATED = [['pt', 'Português'], ['en', 'Inglês'], ['es', 'Espanhol'], ['fr', 'Francês'], ['it', 'Italiano'], ['de', 'Alemão'], ['nl', 'Holandês'], ['sv', 'Sueco'], ['pl', 'Polonês'], ['uk', 'Ucraniano'], ['ru', 'Russo'], ['tr', 'Turco'], ['ar', 'Árabe'], ['hi', 'Hindi'], ['id', 'Indonésio'], ['ko', 'Coreano']];
export async function missingPairs(from, to) { const { pairsOf } = await import('../engine/translate.js'); const here = (S.getState().models || await S.loadModels())?.translation || []; return pairsOf(from, to).filter(pair => !here.includes(pair)); }

/** Translate the captions of the timeline here, without sending the text to anyone. */
export async function translateCaptions({ from, to, second }) {
  const cues = C.captionCues(S.getState().project);
  if (!cues.length || from === to) return;
  try {
    const { fetchPairs, openTranslator } = await import('../engine/translate.js');
    const missing = await missingPairs(from, to);
    if (missing.length) { await S.runTask(t('Baixando a tradução ({n} MB)', { n: missing.length * 26 }), (report, watch) => fetchPairs(missing, report, watch)); await S.loadModels(); }
    const texts = await S.runTask(t('Traduzindo as legendas'), async (report, watch) => {
      const translator = await openTranslator(from, to);
      watch.cancel = translator.close;
      try { return await translateCues(cues, translator.translate, report); } finally { translator.close(); }
    });
    const found = new Map(cues.map((cue, index) => [cue.id, texts[index]]));
    S.edit(project => P.updateClips(project, [...found.keys()], clip => ({ text: { ...clip.text, ...(second ? { second: found.get(clip.id) } : { content: found.get(clip.id) || clip.text.content, words: undefined }) } })));
    S.notify(t('Legendas traduzidas. Confira gírias e nomes.'), 'ok');
  } catch (error) { S.fail(t('A tradução não terminou.'), error); }
}

const pickSrt = async () => { const path = await openDialog({ multiple: false, title: t('Abrir legenda'), filters: [{ name: 'SRT', extensions: ['srt'] }] }); return path ? parseSrt(await command('read_srt_file', { filePath: path }), '') : null; };
/** Translated cues of a media go under the captions that are already there. */
export const applySecondCues = (mediaId, cues) => S.edit(project => C.addSecondLanguage(project, C.placeCues(project, mediaId, cues, captionLook(), captionPlace()).map(clip => ({ start: clip.start, end: endOf(clip), text: clip.text.content }))));
export async function importSrt(second = false) {
  try {
    const cues = await pickSrt();
    if (!cues) return;
    if (!cues.length) { S.notify(t('O arquivo não tem legendas válidas.'), 'error'); return; }
    if (second) { S.edit(project => C.addSecondLanguage(project, cues)); return; }
    S.edit(project => C.replaceCaptions(project, cues.map(cue => { const clip = P.textClip(cue.text); return { ...clip, caption: true, start: cue.start, out: cue.end - cue.start, p: captionPlace(), text: { ...clip.text, ...captionLook(), content: cue.text } }; })));
  } catch (error) { S.fail(t('Não foi possível abrir a legenda.'), error); }
}
export async function exportSrt(second = false) {
  const cues = C.captionCues(S.getState().project, second);
  if (!cues.length) { S.notify(t('O projeto ainda não tem legendas.')); return; }
  const path = await saveDialog({ title: t('Salvar legenda'), defaultPath: `${S.getState().project.name}.srt`, filters: [{ name: 'SRT', extensions: ['srt'] }] });
  if (!path) return;
  try { await engine('write_text', { path: /\.srt$/i.test(path) ? path : `${path}.srt`, text: `${C.makeSrt(cues)}\n` }); S.notify(t('Legenda salva.'), 'ok'); } catch (error) { S.fail(t('Não foi possível salvar a legenda.'), error); }
}

/** Cut the montage by removing words of the speech. `cuts`: [[clipId, [[from, to]]]], all in one step to undo. */
export function cutWords(cuts) {
  S.edit(project => cuts.reduce((next, [clipId, ranges]) => {
    const clip = P.clipById(next, clipId);
    if (!clip) return next;
    const clock = C.originalClock(clip, clip.original?.mediaId || clip.mediaId);
    return P.removeSourceRanges(next, clipId, ranges.map(([from, to]) => [clock.from(from), clock.from(to)]));
  }, project));
}

// --- Sound -------------------------------------------------------------------------------

export async function silences(options, apply = true) {
  const { project, selection } = S.getState();
  const candidates = (selection.length ? S.selectedClips() : P.clipsOn(project, P.mainTrack(project).id)).filter(clip => soundOf(clip) && !clip.freeze);
  if (!candidates.length) { S.notify(t('Selecione um clipe com fala.')); return null; }
  const found = new Map();
  await S.runTask(t('Procurando silêncios'), async () => { for (const clip of candidates) found.set(clip.id, findSilences(await levelsOf(soundOf(clip).path), clip.in, clip.out, options)); });
  const total = [...found.values()].flat().reduce((sum, [from, to]) => sum + to - from, 0);
  if (apply && total) S.edit(current => candidates.reduce((next, clip) => P.removeSourceRanges(next, clip.id, found.get(clip.id)), current));
  return { count: [...found.values()].flat().length, seconds: total };
}

export async function beats() {
  const clip = S.selectedClips().find(item => item.type === 'audio' && soundOf(item)) || S.getState().project.clips.find(item => item.type === 'audio' && soundOf(item)) || chosenSound();
  if (!clip) { S.notify(t('Selecione uma música.')); return; }
  try {
    const times = await S.runTask(t('Marcando batidas'), async () => findBeats(await levelsOf(soundOf(clip).path), clip.in, clip.out));
    if (!times.length) { S.notify(t('Não encontrei batidas claras neste áudio.')); return; }
    S.edit(project => ({ ...project, markers: [...project.markers.filter(marker => marker.beat !== clip.id), ...times.map(time => ({ id: P.uid(), time: clip.start + localAt(clip, time), color: '#4a90d9', name: '', beat: clip.id }))].sort((a, b) => a.time - b.time) }));
    S.notify(t('{n} batidas marcadas. Os clipes encaixam nelas.', { n: times.length }), 'ok');
  } catch (error) { S.fail(t('Não foi possível ler o áudio.'), error); }
}

export async function duck(low) {
  const music = S.selectedClips().find(clip => clip.type === 'audio');
  if (!music) { S.notify(t('Selecione a música.')); return; }
  const { project } = S.getState();
  const levels = new Map();
  try {
    await S.runTask(t('Ouvindo as falas'), async () => { for (const clip of project.clips) if (clip.id !== music.id && soundOf(clip) && !levels.has(clip.mediaId)) levels.set(clip.mediaId, await levelsOf(soundOf(clip).path)); });
    const keys = duckKeys(project, music.id, S.getState().media, levels, { low });
    if (!keys) { S.notify(t('Não há falas sobre esta música.')); return; }
    S.edit(current => P.updateClips(current, [music.id], clip => ({ kf: { ...clip.kf, volume: keys }, music: true })));
  } catch (error) { S.fail(t('Não foi possível ler o áudio.'), error); }
}

/** Record the microphone and put the narration at the playhead. */
export async function startRecording(onLevel) {
  if (lab.on) throw new Error('CANCELADO');
  const { microphone } = getSettings().video;
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { deviceId: microphone ? { exact: microphone } : undefined, echoCancellation: false, noiseSuppression: true, autoGainControl: true } });
  const context = new AudioContext();
  const source = context.createMediaStreamSource(stream);
  const code = 'registerProcessor("gravador", class extends AudioWorkletProcessor { process(inputs) { if (inputs[0][0]) this.port.postMessage(inputs[0][0].slice()); return true; } });';
  const url = URL.createObjectURL(new Blob([code], { type: 'text/javascript' }));
  await context.audioWorklet.addModule(url);
  URL.revokeObjectURL(url);
  const node = new AudioWorkletNode(context, 'gravador');
  const blocks = [];
  node.port.onmessage = ({ data }) => { blocks.push(data); onLevel?.(data.reduce((peak, value) => Math.max(peak, Math.abs(value)), 0)); };
  source.connect(node);
  const at = S.now();
  return async (keep = true) => {
    stream.getTracks().forEach(track => track.stop());
    await context.close();
    if (!keep || !blocks.length) return;
    const total = blocks.reduce((sum, block) => sum + block.length, 0);
    const pcm = new Int16Array(total);
    let offset = 0;
    for (const block of blocks) { for (let index = 0; index < block.length; index += 1) pcm[offset + index] = clamp(block[index], -1, 1) * 32767; offset += block.length; }
    try {
      const file = await engine('save_recording', { rate: context.sampleRate }, new Uint8Array(pcm.buffer));
      addSound(file, t('Narração'), at);
    } catch (error) { S.fail(t('Não foi possível guardar a gravação.'), error); }
  };
}
function addSound(file, name, at) {
  const media = { id: P.uid(), name, type: 'audio', path: file.path, size: file.bytes, duration: file.duration, hasAudio: true };
  S.setState(s => ({ media: [...s.media, media] }));
  S.insertMedia([media], { time: at });
}
export async function speak(text, voice, rate) {
  try { addSound(await S.runTask(t('Gerando a fala'), () => engine('speak', { text, voice, rate })), text.slice(0, 30), S.now()); return true; }
  catch (error) { S.fail(t('Não foi possível gerar a fala.'), error); return false; }
}

/** The voice in one clip and everything else in another. The first time, the network that does it is downloaded. */
export async function splitVoice() {
  const clip = S.selectedClips().find(soundOf);
  if (!clip) { S.notify(t('Selecione um clipe com som.')); return; }
  const media = S.mediaOf(clip.mediaId);
  try {
    if (!(S.getState().models || await S.loadModels())?.separation?.here) {
      await S.runTask(t('Baixando a separação de voz ({n} MB)', { n: 35 }), (report, watch) => longJob('model_fetch', { kind: 'separation', name: '' }, report, watch));
      await S.loadModels();
    }
    const { separateSound } = await import('../engine/separate.js');
    const { treated } = await import('../engine/processing.js');
    const found = await S.runTask(t('Separando voz e música de “{name}”', { name: clip.name }), (report, watch) => separateSound({ path: media.path, start: clip.in, duration: clip.out - clip.in }, report, watch.signal));
    const parts = [[t('Voz'), found.voice], [t('Música e fundo'), found.music]].map(([name, file]) => ({ id: P.uid(), name: `${name}: ${clip.name}`, type: 'audio', path: file.path, size: file.bytes, duration: file.duration, hasAudio: true, derived: true }));
    S.setState(s => ({ media: [...s.media, ...parts] }));
    S.edit(project => {
      const current = P.clipById(project, clip.id);
      if (!current) return project;
      const { volume } = current.p || {};
      const clips = parts.map(part => {
        const { in: from, out, kf } = treated({ ...current, original: undefined }, part.id, {}, part.duration);
        return { ...P.newClip('audio'), mediaId: part.id, name: part.name, in: from, out, speed: current.speed, curve: current.curve, p: volume === undefined ? {} : { volume }, kf: kf?.volume ? { volume: kf.volume } : undefined, eq: current.eq, fadeIn: current.fadeIn, fadeOut: current.fadeOut };
      });
      let next = current.type === 'audio' ? { ...project, clips: project.clips.filter(item => item.id !== clip.id) } : P.updateClips(project, [clip.id], { muted: true });
      for (const [index, item] of clips.entries()) next = P.addClips(next, [item], { time: current.start, trackId: index ? null : current.type === 'audio' ? current.track : null });
      return next;
    });
    S.notify(t('Voz e música estão em clipes separados.'), 'ok');
  } catch (error) { S.fail(t('Não foi possível separar o som.'), error); }
}

// --- Picture -----------------------------------------------------------------------------

export async function cutScenes() {
  const clip = S.selectedClips().find(item => item.type === 'video');
  if (!clip) { S.notify(t('Selecione um vídeo.')); return; }
  try {
    const times = await S.runTask(t('Procurando cenas'), (report, watch) => longJob('scenes', { path: S.mediaOf(clip.mediaId).path, start: clip.in, duration: clip.out - clip.in }, report, watch));
    const points = times.map(time => clip.start + localAt(clip, clip.in + time)).filter(time => time > clip.start + 0.2 && time < endOf(clip) - 0.2);
    if (!points.length) { S.notify(t('Nenhuma troca de cena foi encontrada.')); return; }
    S.edit(project => points.reduceRight((next, time) => P.splitClip(next, clip.id, time), project));
    S.notify(t('{n} cortes feitos nas trocas de cena.', { n: points.length }), 'ok');
  } catch (error) { S.fail(t('Não foi possível analisar o vídeo.'), error); }
}

const videoAt = (project, time, not) => project.clips.filter(clip => clip.type === 'video' && clip.id !== not && time >= clip.start && time < endOf(clip))[0];
/** The part of the picture inside a square drawn on the monitor, or null over a turned video. */
function insidePicture(video, box) {
  const place = S.getPlayer().renderer.bounds.get(video.id);
  if (!place || place.rotation || place.pitch || place.yaw) return null;
  return { x: (box.x - place.cx) / place.w + 0.5, y: (box.y - place.cy) / place.h + 0.5, w: box.w / place.w, h: box.h / place.h };
}

const FACE_ROOM = [1.55, 1.75];
const putCovers = (video, media, found, options) => {
  let covers = [];
  S.edit(project => { const clip = P.clipById(project, video.id); if (!clip) return project; covers = coverClips(project, clip, media, found, options); return addCovers(project, clip.id, covers); });
  S.select(covers.map(clip => clip.id));
  return covers.length;
};
/** Find every face of the chosen videos and hide each one with a layer that follows it. */
export async function hideFaces(options) {
  const { project } = S.getState();
  const chosen = S.selectedClips().filter(clip => clip.type === 'video');
  const videos = (chosen.length ? chosen : [videoAt(project, S.now())]).filter(clip => clip && !S.mediaOf(clip.mediaId)?.missing);
  if (!videos.length) { S.notify(t('Selecione um vídeo.')); return; }
  try {
    const { followFaces } = await import('../engine/vision.js');
    let count = 0;
    for (const video of videos) {
      const media = S.mediaOf(video.mediaId);
      const found = await S.runTask(t('Procurando rostos'), (report, watch) => followFaces(media, video.in, video.out, report, watch.signal));
      if (found.length) count += putCovers(video, media, found, { ...options, shape: 'circle', room: FACE_ROOM, name: t('Rosto escondido') });
    }
    S.notify(count ? t('Rostos escondidos: {n} camada(s) sobre o vídeo. Veja o trecho todo antes de publicar.', { n: count }) : t('Nenhum rosto foi encontrado. Use o quadro para marcar à mão.'), count ? 'ok' : 'info');
  } catch (error) { S.fail(t('Não foi possível analisar o vídeo.'), error); }
}
/** Hide what is inside a square drawn by the person: a plate, a name, a screen. */
export function hideArea(options) {
  const time = S.now(); const video = S.selectedClips().find(clip => clip.type === 'video' && time >= clip.start && time < endOf(clip)) || videoAt(S.getState().project, time);
  if (!video) { S.notify(t('Deixe o cursor sobre um vídeo em que apareça o que você quer esconder.')); return; }
  S.getPlayer().pause();
  S.setState({ pick: { kind: 'area', text: t('Desenhe um quadro em volta do que deve ser escondido.'), done: async box => {
    if (!box) return;
    const local = insidePicture(video, box);
    if (!local) { S.notify(t('O vídeo de baixo não pode estar girado.')); return; }
    const media = S.mediaOf(video.mediaId);
    try {
      const { trackBox } = await import('../engine/vision.js');
      const at = clamp(sourceAt(video, time - video.start), video.in, video.out - 0.05);
      const { points, lost } = await S.runTask(t('Rastreando movimento'), (report, watch) => trackBox(media, local, at, video.in, video.out, report, watch.signal));
      if (points.length < 2) { S.notify(t('Não consegui seguir essa área. Tente um quadro com mais contraste.'), 'error'); return; }
      putCovers(video, media, [{ points }], { ...options, shape: 'rect', room: [1.12, 1.15], name: t('Área escondida') });
      S.notify(lost ? t('Escondi até onde deu para seguir. Confira o trecho e, se faltar, marque de novo de onde parou.') : t('Área escondida. Confira o trecho todo antes de publicar.'), lost ? 'info' : 'ok');
    } catch (error) { S.fail(t('O rastreamento não terminou.'), error); }
  } } });
}

/** Make the selected text, sticker or picture follow something in the video under it. */
export function follow() {
  const { project } = S.getState();
  const rider = S.selectedClips().find(clip => P.VISUAL.has(clip.type) && (clip.type !== 'adjust' || clip.mask));
  const time = S.now();
  const video = videoAt(project, time, rider?.id);
  if (!rider || !video || time < rider.start || time >= endOf(rider)) { S.notify(t('Selecione um texto ou figurinha sobre um vídeo e deixe o cursor dentro dele.')); return; }
  S.getPlayer().pause();
  S.setState({ pick: { kind: 'area', text: t('Desenhe um quadro em volta do que deve ser seguido.'), done: async box => {
    if (!box) return;
    const place = S.getPlayer().renderer.bounds.get(video.id); const local = insidePicture(video, box);
    if (!local) { S.notify(t('O vídeo de baixo não pode estar girado.')); return; }
    const media = S.mediaOf(video.mediaId);
    const last = Math.min(endOf(rider), endOf(video));
    try {
      const { trackBox } = await import('../engine/vision.js');
      const [from, to] = [sourceAt(video, time - video.start), sourceAt(video, last - video.start)];
      const { points, lost } = await S.runTask(t('Rastreando movimento'), (report, watch) => trackBox(media, local, from, from, to, report, watch.signal));
      if (points.length < 3) { S.notify(t('Não consegui seguir essa área. Tente um quadro com mais contraste.'), 'error'); return; }
      const origin = points[0];
      const clock = moment => clamp(sourceAt(rider, video.start + localAt(video, moment) - rider.start), rider.in, rider.out);
      const at0 = clock(points[0].time); const [x0, y0] = [P.paramAt(rider, 'x', at0), P.paramAt(rider, 'y', at0)];
      const chosen = points.filter((_, index) => index % 2 === 0 || index === points.length - 1);
      const keys = axis => chosen.map(point => ({ t: clock(point.time), v: axis === 'x' ? x0 + (point.x - origin.x) * place.w * 100 : y0 + (point.y - origin.y) * place.h * 100, e: 'linear' }));
      S.edit(current => P.updateClips(current, [rider.id], clip => ({ kf: { ...clip.kf, x: keys('x'), y: keys('y') } })));
      S.notify(lost ? t('Segui até onde deu. Refaça a partir do ponto em que se perdeu.') : t('Movimento rastreado.'), lost ? 'info' : 'ok');
    } catch (error) { S.fail(t('O rastreamento não terminou.'), error); }
  } } });
}

/** The same montage in another shape, with the pictures following the person. */
export async function followedIn(project, ratio, report, signal) {
  const canvas = { ...project.canvas, ratio };
  const frame = P.frameSize(canvas);
  const videos = project.clips.filter(clip => clip.type === 'video' && !S.mediaOf(clip.mediaId)?.missing);
  const { followSubject } = await import('../engine/vision.js');
  const changes = new Map();
  for (const [index, clip] of videos.entries()) {
    const media = S.mediaOf(clip.mediaId);
    const { points } = await followSubject(media, clip.in, clip.out, share => report((index + share) / videos.length), signal);
    const fit = Math.min(frame.width / media.width, frame.height / media.height);
    const scale = Math.max(frame.width / (media.width * fit), frame.height / (media.height * fit));
    const [w, h] = [media.width * fit * scale / frame.width, media.height * fit * scale / frame.height];
    const keys = (name, size) => points.filter((_, order) => order % 2 === 0 || order === points.length - 1).map(point => ({ t: point.time, v: clamp((0.5 - point[name]) * size, -(size - 1) / 2, (size - 1) / 2) * 100, e: 'linear' }));
    const still = frames => frames.every(item => Math.abs(item.v - frames[0].v) < 1.5);
    const [x, y] = [keys('x', w), keys('y', h)];
    const kf = { ...clip.kf }; const p = { ...clip.p, scale: scale * 100 };
    delete kf.scale;
    for (const [name, frames] of [['x', x], ['y', y]]) { if (still(frames)) { delete kf[name]; p[name] = frames[0].v; } else kf[name] = frames; }
    changes.set(clip.id, { p, kf: Object.keys(kf).length ? kf : undefined });
  }
  return current => ({ ...current, canvas, clips: current.clips.map(clip => (changes.has(clip.id) ? { ...clip, ...changes.get(clip.id) } : clip)) });
}
/** Turn the montage into another shape, keeping people inside the frame. */
export async function reframe(ratio) {
  const { project } = S.getState();
  if (!project.clips.some(clip => clip.type === 'video' && !S.mediaOf(clip.mediaId)?.missing)) { S.edit(current => ({ ...current, canvas: { ...current.canvas, ratio } })); return; }
  try {
    S.edit(await S.runTask(t('Reenquadrando'), (report, watch) => followedIn(project, ratio, report, watch.signal)));
    S.notify(t('Vídeo reenquadrado.'), 'ok');
  } catch (error) { S.fail(t('O reenquadramento não terminou.'), error); }
}

export async function importLut() {
  const path = await openDialog({ multiple: false, title: t('Importar LUT'), filters: [{ name: 'LUT', extensions: ['cube'] }] });
  if (!path) return;
  try {
    const { parseCube } = await import('../engine/color.js');
    const lut = parseCube(await engine('read_text', { path }));
    const id = P.uid();
    S.edit(project => P.updateClips({ ...project, luts: { ...project.luts, [id]: { ...lut, name: path.split(/[\\/]/).pop().replace(/\.cube$/i, '') } } }, S.getState().selection, { lut: { id, amount: 100 } }));
  } catch (error) { S.notify(t(errorText(error)), 'error'); }
}
export { durationOf };
