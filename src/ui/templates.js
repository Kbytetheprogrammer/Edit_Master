// Opening a template with the person's files, and changing one of its pictures afterwards.
import { MUSIC, SOUNDS } from '../core/sounds.js';
import { assemble, lengthOf, slotsOf, soundsOf, swapSlot } from '../core/templates.js';
import { SHAPES } from '../core/catalog.js';
import * as P from '../core/project.js';
import { openDialog } from '../lab.js';
import * as S from './store.js';
import { join } from './Sounds.jsx';
import { t } from './text.js';

const PICTURES = ['mp4', 'm4v', 'mkv', 'mov', 'avi', 'webm', 'wmv', 'mpeg', 'mpg', '3gp', 'flv', 'ts', 'mts', 'm2ts', 'png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'tif', 'tiff'];
export const templateFile = (folder, name) => join(folder, 'modelos', name);
/** An animated sticker that came with the program. */
export const stickerFile = (folder, id) => join(folder, 'figurinhas', `${id}.webp`);
export const pickPictures = async multiple => { const chosen = await openDialog({ multiple, title: multiple ? t('Escolha seus vídeos e fotos') : t('Escolha um vídeo ou uma foto'), filters: [{ name: t('Vídeos e imagens'), extensions: PICTURES }] }); return chosen ? [chosen].flat() : []; };

/** `files[n]` is the path the person chose for each place; the others keep the example. */
export async function openTemplate(template, { files = {}, words = {}, options = {} } = {}) {
  if (!S.getState().sounds) await S.loadSounds();
  const folder = S.getState().sounds?.folder;
  if (!folder) return false;
  S.newProject({ ratio: template.ratio, background: template.background || '#000000' });
  const opened = S.getState().project; const { height, fps } = opened.canvas;
  const known = new Map(); const pictures = {}; const own = [];
  const bring = async path => { if (!known.has(path)) known.set(path, (await S.importPaths([path]))[0]); return known.get(path); };
  for (const { n, scene } of slotsOf(template)) {
    const mine = files[n] && await bring(files[n]);
    if (mine && mine.type !== 'audio') { pictures[n] = mine; own.push(n); continue; }
    const example = await bring(templateFile(folder, `${scene}.jpg`));
    if (example) { S.patchMedia(example.id, { name: t('Exemplo {n}', { n }), example: true }); pictures[n] = { ...example, name: t('Exemplo {n}', { n }) }; }
  }
  const sounds = {};
  for (const file of soundsOf(template)) {
    const id = file.split('/')[1]; const music = MUSIC.find(item => item[0] === id); const effect = SOUNDS.find(item => item[0] === id);
    const found = await S.importSound({ path: join(folder, 'sons', ...`${file}.ogg`.split('/')), name: music ? music[2] : t(effect[2][0]), author: (music || effect)[3], free: true });
    if (found) sounds[file] = found;
  }
  // Another project was opened, or the editor was closed, while the files were read.
  if (S.getState().project !== opened) return false;
  if (slotsOf(template).some(({ n }) => !pictures[n])) { S.notify(t('As imagens de exemplo deste modelo não foram encontradas. Instale o programa de novo para trazê-las.'), 'error'); return false; }
  const project = assemble(template, { name: t(template.name), words: { ...Object.fromEntries(template.words.map(([id, , example]) => [id, t(example)])), ...words }, options, pictures, sounds, own, canvas: { height, fps } });
  const namesOf = { shape: clip => t(SHAPES.find(item => item[0] === clip.shape.kind)[1]), adjust: () => t('Camada de ajuste') };
  project.clips = project.clips.map(clip => (namesOf[clip.type] ? { ...clip, name: namesOf[clip.type](clip) } : clip));
  S.setState({ project, zoom: Math.max(8, Math.min(90, 900 / lengthOf(template))) });
  if (own.length < template.scenes.length) S.notify(t('Arraste seus vídeos da biblioteca para cima dos exemplos na linha do tempo.'));
  return true;
}

/** Another picture in the place of this one, in every clip of the same place. */
export function putInSlot(clipId, media) {
  if (!media || media.type === 'audio' || media.missing) return false;
  S.edit(project => swapSlot(project, clipId, media));
  const used = P.usedMedia(S.getState().project);
  // An example that nobody uses any more only fills the library. Undo still finds it if it is needed.
  const left = S.getState().media.filter(item => item.example && !used.has(item.id) && !S.getState().past.some(project => P.usedMedia(project).has(item.id))).map(item => item.id);
  if (left.length) S.removeMedia(left);
  return true;
}
export async function chooseForSlot(clipId) {
  const [path] = await pickPictures(false);
  if (path) putInSlot(clipId, (await S.importPaths([path]))[0]);
}
