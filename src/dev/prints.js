// Good pictures of the program: a demonstration project, nothing of the person on the screen and
// more pixels than the monitor has. Only the developer mode loads this file.
import { command, engine, errorText, fileUrl } from '../api.js';
import { CAPTION_STYLES } from '../core/catalog.js';
import * as P from '../core/project.js';
import { durationOf, endOf } from '../core/time.js';
import { TEMPLATES } from '../core/templates.js';
import { lab } from '../lab.js';
import { keepStorage, restoreStorage } from '../storage.js';
import { builtIn } from '../ui/CodeClips.jsx';
import { newAnimation } from '../ui/codeLab.js';
import { allThemes, getSettings, resetSettings, setSettings } from '../ui/settings.js';
import * as S from '../ui/store.js';
import { openTemplate, templateFile } from '../ui/templates.js';
import { t } from '../ui/text.js';

const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const until = async (ready, most = 10_000) => { const end = performance.now() + most; while (!ready() && performance.now() < end) await pause(60); return Boolean(ready()); };
export const SIZES = [['1600x900', '1600 × 900'], ['1920x1080', '1920 × 1080'], ['1280x720', '1280 × 720'], ['', 'Tamanho da janela']];
export const sizeOf = text => { const [width, height] = (text || `${window.innerWidth}x${window.innerHeight}`).split('x').map(Number); return { width, height }; };

/** What the home shows in the place of the projects of the person: `true` shows examples, `false` shows theirs again. */
export async function coverRecents(on) {
  if (!on) { S.setState({ showcase: null }); return; }
  if (!S.getState().sounds) await S.loadSounds();
  const folder = S.getState().sounds?.folder; const day = 86_400_000;
  const examples = [['Viagem para a serra', 'montanha', 0.04], ['Café da manhã em um minuto', 'cafe', 1], ['Volta de bicicleta', 'estrada', 3], ['Show de sábado', 'noite', 6], ['Balões de julho', 'baloes', 12]];
  S.setState({ showcase: examples.map(([name, scene, days]) => ({ path: `${scene}.edm`, name: t(name), art: folder ? fileUrl(templateFile(folder, `${scene}.jpg`)) : '', at: Date.now() - days * day })) });
}

const add = (project, clip, time) => P.addClips(project, [clip], { time });
/** A finished montage made only with what comes with the program. */
export async function demonstration() {
  if (!await openTemplate(TEMPLATES.find(item => item.id === 'viagem'), { words: { lugar: t('Serra e mar') } })) throw new Error('O projeto de demonstração não abriu.');
  const style = { ...P.textClip('').text, ...CAPTION_STYLES.find(item => item[0] === 'karaoke')[2] };
  const name = newAnimation(await builtIn('nome')); const counter = newAnimation(await builtIn('contador'));
  name.code = { ...name.code, values: { ...name.code.values, nome: t('Viagem para a serra'), funcao: t('Quatro dias de estrada') } };
  counter.code = { ...counter.code, values: { ...counter.code.values, ate: 640, depois: ' km' } };
  let { project } = S.getState();
  for (const [time, out, text] of [[4.1, 1.8, 'A gente saiu antes do sol nascer'], [6, 1.8, 'e a estrada estava vazia'], [7.9, 1.9, 'até a primeira curva da serra']]) project = add(project, { ...P.textClip(t(text)), caption: true, out, p: { y: 36 }, text: { ...style, content: t(text) } }, time);
  project = add(project, { ...name, out: 3.6 }, 12.2);
  project = add(project, { ...counter, out: 3 }, 16.2);
  S.setState({ project: { ...project, name: t('Viagem para a serra') }, selection: [], past: [], future: [], toasts: [] });
  if (!await until(() => S.getPlayer())) throw new Error('O monitor não abriu.');
  S.getPlayer().seek(2.2); await pause(400);
}

/** The name of the person in the folders of Windows gives place to a neutral one while the picture is taken. */
const PERSON = /([A-Z]:\\Users\\|\/home\/|\/Users\/)[^\\/"<>|:*?]+/gi;
export const withoutPerson = (text, neutral = t('Você')) => text.replace(PERSON, (_, folder) => `${folder}${neutral}`);
function maskPerson() {
  const undo = []; const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) { const node = walker.currentNode; const before = node.data; const after = withoutPerson(before); if (after !== before) { node.data = after; undo.push(() => { node.data = before; }); } }
  for (const field of document.querySelectorAll('input:not([type=range], [type=color], [type=checkbox]), textarea')) { const before = field.value; const after = withoutPerson(before); if (after !== before) { field.value = after; undo.push(() => { field.value = before; }); } }
  return () => undo.forEach(work => work());
}

/** One picture of what is on the screen now. Returns the file. */
async function shot(name) {
  document.activeElement?.blur?.();
  await document.fonts.ready; await pause(100);
  const back = maskPerson();
  try { return await command('dev_shot', { name }); } finally { back(); }
}
const stage = on => { if (on) document.documentElement.dataset.prints = ''; else delete document.documentElement.dataset.prints; };

/** A picture of this very screen, at the chosen size. Nothing else changes. */
export async function takeOne({ size = '', scale = 2, cover = true } = {}) {
  const { showcase, developer } = S.getState();
  stage(true); S.setState({ developer: false });
  try {
    if (cover && S.getState().screen === 'home') await coverRecents(true);
    await command('dev_stage', { ...sizeOf(size), scale }); await pause(900);
    return await shot(`tela-${S.getState().dialog?.name || S.getState().screen}`.replace('home', 'inicio'));
  } finally { await command('dev_stage', {}).catch(() => {}); S.setState({ showcase, developer }); stage(false); }
}

const press = async (selector, text) => { const target = [...document.querySelectorAll(selector)].find(item => !text || item.textContent.trim() === t(text)); if (!target) throw new Error(`Não achei ${text || selector} na tela.`); target.click(); await pause(150); };
const choose = async (fits, tab = 'Básico') => {
  const clip = S.getState().project.clips.find(fits); if (!clip) throw new Error('A demonstração não tem o clipe desta tela.');
  S.select([clip.id]); S.getPlayer().seek(clip.start + durationOf(clip) * 0.6); await pause(250); await press('.inspector [role=tab]', tab);
};
const see = time => { S.select([]); S.getPlayer().seek(time); };
/** The whole montage on the timeline: texts above, the main track, the music below. */
async function wholeTimeline() {
  const area = document.querySelector('.timeline-scroll'); if (!area) return;
  const { project } = S.getState(); const heads = [...area.parentElement.querySelectorAll('.track-head')];
  const main = heads.find(head => (head.title || head.querySelector('span')?.title) === t('Principal')) || heads.at(-1);
  S.setState({ zoom: (area.clientWidth - 40) / Math.max(1, ...project.clips.map(endOf)) }); await pause(80);
  area.scrollLeft = 0; area.scrollTop = main.offsetTop + main.offsetHeight - heads[0].offsetTop - area.clientHeight * 0.62;
}
const mode = async value => { setSettings('editor', { mode: value }); await pause(500); await until(() => S.getPlayer()); };
const page = id => async () => { S.setState({ dialog: null }); await pause(400); S.openPanel('settings', { page: id }); };

/** [name of the file, what to do, how long the screen takes to be ready] */
export const SCREENS = [
  ['inicio', () => S.setState({ screen: 'home', homeStep: 'start', dialog: null }), 1500],
  ['novo-projeto', () => S.setState({ homeStep: 'format' }), 1500],
  ['editor-profissional', async () => { S.setState({ homeStep: 'start', screen: 'editor' }); await mode('pro'); S.goTo('media', ''); see(2.2); }, 2500],
  ['textos', () => { S.goTo('text', ''); see(2.2); }, 1200],
  ['musicas', () => S.goTo('audio', 'music'), 900],
  ['legendas', () => { S.goTo('captions', 'list'); see(4.8); }, 900],
  ['gifs', () => { S.goTo('elements', 'gifs'); see(8.6); }, 1500],
  ['animacoes', async () => { S.goTo('elements', 'code'); await choose(clip => clip.code); }, 1800],
  ['transicoes', () => { S.goTo('transitions', ''); see(6.1); }, 1800],
  ['efeitos', () => { S.goTo('effects', ''); see(10.6); }, 1800],
  ['filtros', () => S.goTo('filters'), 1800],
  ['cor', async () => { S.goTo('media', ''); await choose(clip => clip.type === 'image', 'Cor'); }, 900],
  ['movimento', () => choose(clip => clip.type === 'text' && !clip.caption, 'Movimento'), 900],
  ['som', () => choose(clip => clip.type === 'audio' && durationOf(clip) > 10, 'Som'), 900],
  ['editor-iniciante', async () => { await mode('beginner'); S.goTo('media', ''); see(13.8); }, 1800],
  ['iniciante-texto', () => { S.goTo('text', ''); see(2.2); }, 1200],
  ['iniciante-efeitos', () => { S.goTo('effects', ''); see(10.6); }, 1800],
  ['exportar', async () => { await mode('pro'); S.goTo('media', ''); see(2.2); S.openPanel('export'); }, 1500],
  ['miniatura', () => S.openPanel('thumbnail'), 2500],
  ['ajuda', () => S.openPanel('help'), 1500],
  ['personalizacao', page('look'), 1200], ['armazenamento', page('storage'), 1500], ['otimizacao', page('power'), 1200], ['assistentes', page('claude'), 1200], ['novidades', page('about'), 1200],
];

/**
 * Every picture, alone. Settings, project and screen return to what they were.
 * Returns the files, and in `problems` the screens that could not be taken.
 */
export async function takeAll({ size = '1600x900', scale = 2, language, theme, only, signal } = {}, onStep = () => {}) {
  const before = { ...S.getState() }; const settings = getSettings(); const time = S.now(); const files = []; const problems = [];
  S.getPlayer()?.pause();
  keepStorage(); lab.on = true; lab.blocked = []; lab.allowed = new Set(['derived']); // the small pictures of the timeline
  stage(true);
  const look = allThemes().find(item => theme && [item.id, item.name.toLowerCase()].includes(theme.toLowerCase()));
  try {
    await engine('dev_album');
    if (language) setSettings('language', language);
    setSettings('look', { wallpaper: '', ...(look && { theme: look.id, auto: 'off' }) });
    setSettings('power', { quality: 'full' }); setSettings('editor', { mode: 'pro' });
    const { width, height } = sizeOf(size);
    resetSettings('layout'); setSettings('layout', { timeline: Math.round(height * 0.38) });
    // Through the home: the editor of the person closes, and the one of the pictures opens with its own sizes.
    S.setState({ screen: 'home', homeStep: 'start', dialog: null, menu: null, toasts: [], recovery: null, developer: false }); await pause(200);
    await coverRecents(true);
    await command('dev_stage', { width, height, scale }); await pause(500);
    await demonstration();
    const list = SCREENS.map((item, index) => [index + 1, ...item]).filter(item => !only || only.includes(item[1]));
    for (const [index, [number, name, act, wait]] of list.entries()) {
      if (signal?.aborted) break;
      onStep(index + 1, list.length, name);
      try { if (number > 2 && S.getState().screen !== 'editor') { S.setState({ screen: 'editor' }); await until(() => S.getPlayer()); }
        await act(); await pause(wait / 2); await wholeTimeline(); await pause(wait / 2); files.push(await shot(`${String(number).padStart(2, '0')}-${name}`)); } catch (error) { problems.push(`${name}: ${errorText(error)}`); }
    }
  } catch (error) { problems.push(errorText(error)); } finally {
    await command('dev_stage', {}).catch(() => {});
    S.setState({ screen: 'home', dialog: null }); await pause(200);
    setSettings(null, settings); restoreStorage(); S.setState({ ...before, toasts: [], tasks: S.getState().tasks });
    lab.on = false; lab.allowed = new Set(); stage(false);
    S.getPlayer()?.seek(time);
  }
  return { files, problems };
}

/** `edit-master.exe --prints <key>`: open with the key, take everything, close. */
export async function printsAlone(request) {
  let problems = [];
  try {
    await engine('dev_open', { key: request.key });
    ({ problems } = await takeAll({ size: request.width ? `${request.width}x${request.height}` : undefined, scale: request.scale || undefined, language: request.language || undefined, theme: request.theme || undefined }));
  } catch (error) { problems = [errorText(error)]; }
  await command('dev_finish', { problems });
}
