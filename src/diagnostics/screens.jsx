// The part of the diagnostic that opens the whole interface in a hidden area and uses it.
import { Component } from 'react';
import { createRoot } from 'react-dom/client';
import { errorText } from '../api.js';
import { FORMATS, TEXT_STYLES, TRANSITIONS } from '../core/catalog.js';
import { LESSONS } from '../core/lessons.js';
import { KINDS, forgetOwn, ownItems } from '../core/own.js';
import { ANIMATIONS_IN_CODE } from '../core/animations.js';
import { cleanCode } from '../core/codeClip.js';
import * as P from '../core/project.js';
import { sceneAt } from '../core/scene.js';
import { lab } from '../lab.js';
import * as S from '../ui/store.js';
import { COMMANDS, keysOf, run } from '../ui/commands.js';
import { keepStorage, restoreStorage } from '../storage.js';
import { DEFAULTS, PROFILES, allThemes, currentTheme, getSettings, setSettings } from '../ui/settings.js';
import { t } from '../ui/text.js';
import { contrast } from '../ui/themes.js';
import { dice, problemsOf } from './fuzz.js';

const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const settle = async () => { await new Promise(resolve => requestAnimationFrame(() => setTimeout(resolve, 0))); };

class Catcher extends Component {
  state = { broken: false };
  static getDerivedStateFromError() { return { broken: true }; }
  componentDidCatch(error, info) { this.props.onError(error, info?.componentStack); }
  render() { return this.state.broken ? null : this.props.children; }
}

/** The complete interface, out of sight, with every error collected. */
async function openStage(width = 1280, height = 720) {
  const { Shell } = await import('../App.jsx');
  const host = document.createElement('div');
  host.className = 'lab-stage'; host.setAttribute('aria-hidden', 'true');
  Object.assign(host.style, { width: `${width}px`, height: `${height}px` });
  document.body.append(host);
  const errors = [];
  const keep = (error, more = '') => errors.push({ message: errorText(error), stack: `${error?.stack || ''}${more ? `\n${more}` : ''}` });
  const onError = event => { if (!/ResizeObserver/.test(event.message)) keep(event.error || event.message); };
  const onReject = event => { event.preventDefault(); if (!/CANCELADO/.test(errorText(event.reason))) keep(event.reason); };
  window.addEventListener('error', onError); window.addEventListener('unhandledrejection', onReject);
  let root = null;
  const stage = {
    host, errors,
    async mount() { root?.unmount(); root = createRoot(host); root.render(<Catcher onError={keep}><Shell/></Catcher>); await settle(); await pause(60); },
    async resize(w, h) { Object.assign(host.style, { width: `${w}px`, height: `${h}px` }); await settle(); await settle(); },
    take() { return errors.splice(0); },
    async close() { S.setState({ dialog: null, menu: null }); root?.unmount(); await pause(30); host.remove(); window.removeEventListener('error', onError); window.removeEventListener('unhandledrejection', onReject); },
  };
  await stage.mount();
  return stage;
}

const nameOf = element => (element.getAttribute('aria-label') || element.innerText || element.title || element.value || '').trim().replace(/\s+/g, ' ').slice(0, 50);
const whereOf = element => { const parts = []; for (let at = element; at && !at.classList.contains('lab-stage') && parts.length < 5; at = at.parentElement) parts.unshift(`${at.tagName.toLowerCase()}${at.classList.length ? `.${[...at.classList].slice(0, 2).join('.')}` : ''}`); return parts.join(' > '); };

/** Buttons and fields that are cut, without a name, or outside the window. */
function layoutProblems(host) {
  const found = [];
  const window_ = host.getBoundingClientRect();
  for (const element of host.querySelectorAll('button, input, select, textarea')) {
    if (element.closest('.lanes, .ruler, .stage-frame')) continue;
    const box = element.getBoundingClientRect();
    if (box.width < 1 || box.height < 1 || !element.offsetParent) continue;
    if (!nameOf(element)) found.push(`Sem nome para leitor de tela: ${whereOf(element)}`);
    let limit = window_; let [freeX, freeY] = [false, false];
    for (let at = element.parentElement; at && at !== host; at = at.parentElement) {
      const style = getComputedStyle(at);
      if (/auto|scroll/.test(style.overflowX)) freeX = true;
      if (/auto|scroll/.test(style.overflowY)) freeY = true;
      if (style.overflowX === 'hidden' || style.overflowY === 'hidden') { limit = at.getBoundingClientRect(); break; }
    }
    const cut = (!freeX && (box.left < limit.left - 2 || box.right > limit.right + 2)) || (!freeY && (box.top < limit.top - 2 || box.bottom > limit.bottom + 2));
    if (cut) found.push(`Cortado pela borda: “${nameOf(element)}” em ${whereOf(element)}`);
  }
  return [...new Set(found)];
}

const LANGUAGES = ['pt-BR', 'en', 'es'];
const DIALOGS = ['export', 'settings', 'help', 'ai', 'stock', 'youtube', 'versions', 'template', 'leave', 'background', 'queue', 'draw', 'report', 'search', 'recorder', 'thumbnail', 'advice', 'developer'];

/** A project with one clip of each kind, to show every panel. */
function showcase({ item, projectOf, clipOf }) {
  const project = projectOf([
    clipOf('video', { start: 0 }), { ...clipOf('foto', { start: 3 }), transition: { id: TRANSITIONS[0][0], d: 0.5 } },
    { ...P.textClip('Título de teste', TEXT_STYLES[1]), start: 0.5, out: 2 }, { ...P.textClip('Legenda', TEXT_STYLES[0]), start: 2.6, out: 1, caption: true, p: { y: 36 } },
    { ...P.newClip('shape', { name: 'Forma', shape: { kind: 'star', color: '#ffd60a', stroke: { color: '#111111', width: 2 }, w: 30, h: 30 }, out: 2 }), start: 3 },
    { ...P.newClip('sticker', { name: '🔥', symbol: '🔥', out: 2 }), start: 1 }, { ...P.newClip('code', { name: 'Contador', out: 2, code: cleanCode({ src: ANIMATIONS_IN_CODE[2][2], params: { de: { label: 'De', value: 0, min: 0, max: 100 } } }) }), start: 1 }, { ...P.newClip('adjust', { name: 'Ajuste', out: 2 }), start: 4, layer: true },
    { ...clipOf('som'), start: 0 }, { ...clipOf('vertical'), start: 5, layer: true },
  ]);
  const joined = P.makeCompound(project, [project.clips.at(-1).id], 'Composto');
  return { ...(joined.project || project), markers: [{ id: 'm1', time: 1, color: '#ffd60a', name: '' }], words: { [item('video').id]: [{ w: 'Olá', s: 0.1, e: 0.5 }, { w: 'mundo', s: 0.6, e: 1 }] } };
}
const load = (tools, media) => S.setState({ screen: 'editor', project: showcase(tools), media, filePath: '', past: [], future: [], selection: [], transition: null, range: null, dialog: null, menu: null, pick: null, drag: null, tasks: [], nest: [], step: 'media', panel: 'media' });

/** Settings, storage and open project return to what they were, even after a failure. */
async function* isolated(work) {
  const before = { ...S.getState() }; const settings = getSettings();
  const mine = new Set(KINDS.flatMap(kind => ownItems(kind)).map(item => item.id));
  let stage = null;
  keepStorage();
  lab.on = true; lab.blocked = [];
  if (!settings.editor.mode) setSettings('editor', { mode: 'pro' }); // just installed: the question of the mode covers every screen
  try { stage = await openStage(); yield* work(stage); }
  finally {
    await stage?.close();
    setSettings(null, settings);
    restoreStorage();
    for (const item of KINDS.flatMap(kind => ownItems(kind))) if (!mine.has(item.id)) forgetOwn(item.id);
    S.setState({ ...before, toasts: [], tasks: before.tasks });
    lab.on = false;
  }
}

export async function* screenChecks({ full }, tools) {
  const { expect, material, item, Failure, Skip, draw, likeness } = tools;
  const media = await material();
  yield* isolated(async function* visit(stage) {
    const clean = (steps = []) => { const errors = stage.take(); if (errors.length) { const failure = new Failure(errors.map(error => error.message).join('\n'), steps); failure.stack = errors[0].stack; throw failure; } };
    const mode = async value => { setSettings('editor', { mode: value }); await settle(); };
    const remount = async () => { stage.take(); await stage.mount(); };
    /** Run and, if the screen broke, put it back together for the next check. */
    const guarded = (steps, work) => async () => { try { const result = await work(); await settle(); clean(steps); return result; } catch (error) { await remount(); throw error; } };

    yield ['Tela inicial e primeira abertura', guarded(['Abrir o programa'], async () => { S.setState({ screen: 'home', homeStep: 'start', dialog: null }); await settle(); expect(stage.host.querySelector('.home .start'), 'O menu principal não apareceu.');
      const start = [...stage.host.querySelectorAll('.start button')].find(button => button.textContent.includes(t('Iniciar projeto'))); expect(start, 'Falta o botão Iniciar projeto.'); start.click(); await settle(); await pause(60);
      expect(stage.host.querySelectorAll('.choose .new-formats button').length === FORMATS.length, 'Os formatos não apareceram depois de Iniciar projeto.'); S.setState({ homeStep: 'start' }); await settle();
      for (const side of ['right', 'left']) { setSettings('look', { gear: side }); await settle(); expect(stage.host.querySelectorAll('.home .gear').length === 1, 'O menu principal precisa ter uma engrenagem só.'); } await mode(''); expect(stage.host.querySelector('.welcome'), 'A pergunta do modo não apareceu.'); await mode('pro'); })];
    yield ['Abrir o editor', guarded(['Abrir um projeto com um clipe de cada tipo'], async () => { load(tools, media); for (let wait = 0; wait < 60 && !(S.getPlayer() && stage.host.querySelector('.timeline')); wait += 1) await pause(100); expect(stage.host.querySelector('.timeline'), 'O editor não apareceu.'); expect(S.getPlayer(), 'O monitor não abriu.'); })];
    yield ['Reproduzir', guarded(['Reproduzir por 1,5 s'], async () => { const player = S.getPlayer(); player.seek(0); player.play(); await pause(1500); const time = player.time; player.pause(); expect(time > 0.3, `O cursor andou só ${time.toFixed(2)} s em 1,5 s.`); return `Andou ${time.toFixed(2)} s em 1,5 s.`; })];
    yield ['Monitor igual à exportação', guarded(['Parar em 1,2 s'], async () => {
      const player = S.getPlayer(); setSettings('power', { quality: 'full', effects: true }); player.seek(1.2); await pause(900);
      const { project } = S.getState(); const layers = sceneAt(project, 1.2, player.limits); const frame = P.frameSize(project.canvas, 360);
      const shown = player.renderer.readPixels(layers, frame.width, frame.height, player.resources());
      const value = likeness(shown, await draw(project, 1.2, frame)); expect(value > 22, `Monitor e exportação diferentes: ${value.toFixed(1)} dB; o normal é acima de 22 dB.`); return `${value.toFixed(1)} dB.`;
    })];
    for (const value of ['beginner', 'pro']) {
      const label = value === 'pro' ? 'profissional' : 'iniciante';
      const places = value === 'pro' ? ['media', 'text', 'audio', 'captions', 'elements', 'transitions', 'effects', 'filters'].map(id => ({ panel: id })) : ['media', 'cut', 'text', 'audio', 'effects', 'export'].map(id => ({ step: id }));
      for (const place of places) yield [`Modo ${label}, painel ${Object.values(place)[0]}`, guarded([`Modo ${label}`, `Painel ${Object.values(place)[0]}`, 'Selecionar um clipe de cada tipo'], async () => {
        await mode(value); S.setState(place);
        for (const clip of [null, ...S.getState().project.clips]) { S.setState({ selection: clip ? [clip.id] : [], transition: null }); await settle(); clean([`Modo ${label}`, `Painel ${Object.values(place)[0]}`, `Selecionar ${clip ? `${clip.type} “${clip.name}”` : 'nada'}`]); }
        S.setState({ selection: [], transition: S.getState().project.clips.find(clip => clip.transition)?.id || null });
        // Every part of the panel, and in the beginner mode every group above it.
        const parts = selector => [...stage.host.querySelectorAll(selector)];
        for (let group = 0; group < Math.max(1, parts('.step-panel > .chips button').length); group += 1) {
          parts('.step-panel > .chips button')[group]?.click(); await settle();
          for (let index = 0; index < parts('.split-index [role=tab]').length; index += 1) { const tab = parts('.split-index [role=tab]')[index]; tab.click(); await settle(); clean([`Modo ${label}`, `Painel ${Object.values(place)[0]}`, `Parte ${nameOf(tab)}`]); }
        }
      })];
    }
    const tabs = ['basic', 'color', 'sound', 'speed', 'motion', 'effects'];
    yield ['Abas de ajustes de cada tipo de clipe', guarded([], async () => {
      await mode('pro'); let count = 0;
      for (const clip of S.getState().project.clips) {
        S.setState({ selection: [clip.id], transition: null }); await settle();
        const total = stage.host.querySelectorAll('.inspector .tabs button').length;
        for (let index = 0; index < total; index += 1) { stage.host.querySelectorAll('.inspector .tabs button')[index]?.click(); await settle(); stage.host.querySelectorAll('.inspector .section.closed .section-title').forEach(button => button.click()); await settle(); count += 1; clean([`Selecionar ${clip.type}`, `Aba ${tabs[index]}`, 'Abrir todas as seções']); }
      }
      return `${count} abas abertas.`;
    })];
    yield ['Animação de abertura', guarded(['Tocar a abertura curta', 'Pular com uma tecla'], async () => {
      const { playOpening } = await import('../ui/opening.js'); const had = document.documentElement.dataset.opened;
      try {
        const began = performance.now(); await Promise.race([playOpening({ kind: 'short', loud: false }), pause(6000).then(() => { throw new Failure('A abertura não terminou em 6 s.'); })]); const whole = performance.now() - began;
        const again = performance.now(); const playing = playOpening({ kind: 'full', loud: false }); await pause(300); window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); await Promise.race([playing, pause(2000).then(() => { throw new Failure('A tecla não pulou a abertura.'); })]); const skipped = performance.now() - again;
        expect(!document.querySelector('.opening') && !document.documentElement.dataset.opening, 'Sobrou algo da abertura na tela.'); return `Inteira em ${(whole / 1000).toFixed(1)} s; pulada em ${(skipped / 1000).toFixed(1)} s.`;
      } finally { if (had === undefined) delete document.documentElement.dataset.opened; }
    })];
    yield ['Buscar um comando', guarded(['Abrir a busca', 'Digitar “legenda”'], async () => {
      const { find } = await import('../ui/Palette.jsx'); expect(typeof find === 'function', 'A busca não carregou.');
      S.setState({ dialog: { name: 'search', props: {} } }); for (let wait = 0; wait < 40 && !stage.host.querySelector('.palette li'); wait += 1) await pause(50);
      const count = stage.host.querySelectorAll('.palette li').length; expect(count > 5, `Só ${count} itens na busca.`); S.setState({ dialog: null }); return `${count} itens.`;
    })];
    for (const name of DIALOGS) yield [`Janela ${name}`, guarded([`Abrir a janela ${name}`], async () => { S.setState({ dialog: { name, props: {} } }); for (let wait = 0; wait < 40 && !stage.host.querySelector('.dialog'); wait += 1) await pause(50); expect(stage.host.querySelector('.dialog'), 'A janela não abriu.'); await pause(80); if (name === 'settings') { const list = () => stage.host.querySelectorAll('.settings-nav [role=tab]'); for (let index = 0; index < list().length; index += 1) { const tab = list()[index]; tab.click(); await settle(); clean(['Abrir Configurações', `Aba ${nameOf(tab)}`]); } } S.setState({ dialog: null }); })];
    for (const [w, h] of full ? [[1920, 1080], [1366, 728], [1100, 680], [960, 620]] : [[1366, 728], [1100, 680]]) for (const textSize of full ? [100, 125] : [100]) yield [`Encaixe em ${w}×${h}, texto ${textSize}%`, guarded([`Janela de ${w}×${h}`, `Texto em ${textSize}%`], async () => {
      const found = [];
      await stage.resize(w, h); setSettings('look', { textSize });
      try {
        for (const value of ['pro', 'beginner']) { await mode(value); for (const step of value === 'pro' ? ['media'] : ['media', 'cut', 'text', 'audio', 'effects', 'export']) { S.setState({ step, panel: 'media', selection: [S.getState().project.clips[0].id] }); await settle(); await settle(); found.push(...layoutProblems(stage.host).map(text => `${value}/${step}: ${text}`)); } }
        for (const name of ['export', 'settings']) { S.setState({ dialog: { name, props: {} } }); await pause(150); found.push(...layoutProblems(stage.host.querySelector('.dialog') || stage.host).map(text => `${name}: ${text}`)); S.setState({ dialog: null }); }
      } finally { setSettings('look', { textSize: 100 }); await stage.resize(1280, 720); }
      expect(!found.length, [...new Set(found)].slice(0, 12).join('\n'));
    })];
    yield ['Temas: leitura e desenho', guarded(['Aplicar cada tema'], async () => {
      const weak = [];
      for (const theme of allThemes()) {
        setSettings('look', { theme: theme.id, auto: 'off' }); await settle();
        const used = currentTheme(); if (used.id !== theme.id) weak.push(`${theme.name}: não foi aplicado.`);
        for (const [selector, what] of [['.panel', 'painel'], ['.topbar', 'barra de cima']]) {
          const element = stage.host.querySelector(selector); if (!element) continue;
          const style = getComputedStyle(element); const [text, second] = ['--text', '--text-3'].map(key => style.getPropertyValue(key).trim()); const back = selector === '.panel' ? theme.panel : theme.frame;
          if (contrast(text, back) < 4.5) weak.push(`${theme.name}, ${what}: texto com contraste ${contrast(text, back).toFixed(1)}.`);
          if (contrast(second, back) < 4) weak.push(`${theme.name}, ${what}: texto secundário com contraste ${contrast(second, back).toFixed(1)}.`);
        }
      }
      expect(!weak.length, weak.join('\n')); return `${allThemes().length} temas.`;
    })];
    yield ['Idiomas', guarded(['Trocar o idioma'], async () => { for (const language of LANGUAGES) { setSettings('language', language); for (const value of ['pro', 'beginner']) { await mode(value); clean([`Idioma ${language}`]); } S.setState({ dialog: { name: 'settings', props: {} } }); await pause(100); S.setState({ dialog: null }); } setSettings('language', 'pt-BR'); })];
    yield ['Opções de aparência e desempenho', guarded(['Ligar e desligar cada opção'], async () => {
      const base = getSettings(); let count = 0;
      const options = { shape: ['round', 'square'], density: ['compact', 'normal', 'wide'], scrollbars: ['thin', 'normal', 'wide'], cursor: ['normal', 'large'], radius: [0, 18], gear: ['left', 'right'], window: ['window', 'borderless', 'full'], motion: ['full', 'normal', 'light'] };
      for (const group of ['look', 'editor', 'power']) for (const [key, value] of Object.entries(DEFAULTS[group])) {
        const values = typeof value === 'boolean' ? [true, false] : options[key] || []; if (key === 'mode') continue;
        for (const next of values) { setSettings(group, { [key]: next }); await settle(); clean([`${group}.${key} = ${next}`]); count += 1; }
        setSettings(group, { [key]: base[group][key] });
      }
      for (const [name, profile] of Object.entries(PROFILES)) { setSettings('power', { ...profile, profile: name }); await settle(); clean([`Perfil ${name}`]); count += 1; }
      setSettings('power', base.power); return `${count} opções.`;
    })];
    yield ['Pedidos do Claude', guarded(['Montar um vídeo pelos comandos que o Claude usa'], async () => {
      await mode('pro'); load(tools, media); for (let wait = 0; wait < 100 && !S.getPlayer(); wait += 1) await pause(50); const { doForClaude } = await import('../ui/claude.js'); const kept = S.getState();
      const ask = async (name, input = {}) => { const reply = await doForClaude(name, input); expect(!reply.error, `${name}: ${reply.error}`); const wrong = problemsOf(S.getState().project, S.getState().media); expect(!wrong.length, `${name}: ${wrong.join(' ')}`); return reply; };
      const first = async (name, input) => (await ask(name, input)).result.clips[0].id; const refused = async (name, input) => expect((await doForClaude(name, input)).error, `${name} aceitou um pedido errado: ${JSON.stringify(input)}`);
      try {
        S.setState({ project: P.createProject('Teste', { height: 360, fps: 30 }), media, past: [], future: [], selection: [], nest: [] }); await settle();
        const video = await first('add_media', { media_id: item('video').id, to: 2 }); const photo = await first('add_media', { media_id: item('foto').id, to: 2 });
        const layer = await first('add_media', { media_id: item('foto').id, at: 0.5, to: 1, layer: true }); const text = await first('add_text', { content: 'Olá', at: 0, seconds: 1.5, params: { yaw: 20 } });
        await ask('add_element', { kind: 'emoji', value: '🔥', at: 1 }); await ask('add_element', { kind: 'shape', value: 'star', at: 1 }); await ask('add_element', { kind: 'adjustment', at: 0 });
        await ask('change_clips', { ids: [layer, text], params: { opacity: 70, pitch: 15 }, animation_in: { id: 'turn3d' }, loop: 'sway3d' }); await ask('set_keyframes', { id: layer, param: 'scale', keys: [{ time: 0, value: 20 }, { time: 1, value: 60 }] });
        await ask('set_transition', { id: photo, transition: TRANSITIONS[0][0] }); await ask('split_clip', { time: 1, id: video }); await ask('trim_clip', { id: photo, edge: 'end', time: 3 }); await ask('move_clip', { id: text, start: 1 });
        await ask('set_format', { format: '9:16' }); await ask('go_to', { time: 1 }); await ask('list_options', { kind: 'params' });
        const seen = await ask('see_frame', { time: 1 }); expect(seen.picture?.length > 2000, 'O quadro veio vazio.');
        // Written in code: an animation with settings, an effect in two versions and a transition.
        const strip = await ask('see_frame', { times: [0, 0.5, 1] }); expect(strip.picture?.length > 2000, 'Os quadros lado a lado vieram vazios.'); await ask('coding_guide', { example: 'contador' });
        const ball = await first('write_animation', { name: 'Bola', at: 0, seconds: 3, settings: { raio: 80 }, code: "const PARAMS = { raio: { label: 'Raio', value: 200, min: 10, max: 500 } }; function draw(ctx, { width, height, progress, params }) { ctx.fillStyle = '#00ff88'; ctx.beginPath(); ctx.arc(width * progress, height / 2, params.raio, 0, 7); ctx.fill(); }" });
        await ask('change_animation', { id: ball, settings: { raio: 120 } }); await ask('set_keyframes', { id: ball, param: 'code.values.raio', keys: [{ time: 0, value: 20 }, { time: 2, value: 300 }] }); await ask('read_code', { id: ball });
        const glsl = tone => `void mainImage(out vec4 c, in vec2 f) { c = vec4(${tone}, texture(iChannel0, f / iResolution.xy).gb, 1.); }`; const made = [];
        made.push((await ask('write_effect', { kind: 'effect', name: 'Teste', code: glsl('0.2') })).result.id); await ask('change_clips', { ids: [ball], effects: [{ id: made[0], amount: 100 }] });
        const second = (await ask('write_effect', { kind: 'effect', name: 'Teste', code: glsl('0.8'), replaces: made[0] })).result; expect(second.clips_changed.includes(ball), 'O efeito novo não entrou no lugar do antigo.');
        const wipe = (await ask('write_effect', { kind: 'transition', name: 'Teste', code: 'vec4 transition(vec2 uv) { return uv.x < progress ? getToColor(uv) : getFromColor(uv); }' })).result.id; await ask('set_transition', { id: photo, transition: wipe });
        await ask('see_frame', { time: 1 }); await refused('write_animation', { name: 'x', code: 'function draw() { while (true) {} }' }); await refused('write_animation', { name: 'x', code: 'nada' }); await refused('write_animation', { name: 'x', file: '\\\\servidor\\a.js' }); await refused('write_effect', { kind: 'effect', name: 'x', code: glsl('nada') });
        const { dropOwn } = await import('../ui/own.js'); for (const id of [second.id, wipe]) await dropOwn(id);
        await ask('delete_clips', { ids: [text] }); await ask('undo'); expect(P.clipById(S.getState().project, text), 'Desfazer não trouxe o texto de volta.');
        await refused('change_clips', { ids: ['nada'] }); await refused('add_media', { media_id: 'nada' }); await refused('import_media', { paths: ['\\\\servidor\\a.mp4'] }); await refused('trim_clip', { id: video, edge: 'meio', time: 1 }); await refused('nada', {});
        return `${S.getState().project.clips.length} clipes montados.`;
      } finally { S.setState({ project: kept.project, media: kept.media, past: kept.past, future: kept.future, selection: [], nest: kept.nest }); await settle(); }
    })];
    yield ['Clipe composto por dentro', guarded(['Abrir o composto', 'Dividir dentro dele', 'Voltar'], async () => {
      await mode('pro'); load(tools, media); await pause(100);
      const compound = S.getState().project.clips.find(clip => clip.type === 'compound'); const clips = S.getState().project.clips.length;
      S.openCompound(compound.id); await settle(); expect(stage.host.querySelector('.nest'), 'A barra de voltar não apareceu.');
      S.getPlayer().seek(1); await settle(); run('split'); await settle(); expect(S.getState().project.clips.length === 2, `Dentro ficaram ${S.getState().project.clips.length} clipes.`);
      expect(S.wholeProject().clips.length === clips, 'O projeto inteiro mudou de tamanho.'); S.closeCompound(); await settle();
      const back = S.getState().project; expect(!S.getState().nest.length && P.clipById(back, compound.id)?.inner.clips.length === 2, 'O que foi editado dentro não voltou para o clipe.'); const found = problemsOf(back, media); expect(!found.length, found.join('\n'));
      run('undo'); await settle(); expect(P.clipById(S.getState().project, compound.id).inner.clips.length === 1, 'Um desfazer não tirou a edição de dentro.');
    })];
    yield ['Aulas tocam na Ajuda', guarded(['Abrir a Ajuda', 'Abrir cada aula no assunto dela'], async () => {
      const files = await S.loadLessons(); if (!files || !Object.keys(files).some(name => files[name] && name.endsWith('.mp4'))) throw new Skip('As aulas não foram instaladas.');
      let count = 0; const wrong = []; const heard = getSettings().lessons; setSettings('lessons', { muted: true }); S.setState({ dialog: { name: 'help', props: {} } }); for (let wait = 0; wait < 60 && !stage.host.querySelector('.settings-nav'); wait += 1) await pause(50);
      const topics = () => [...stage.host.querySelectorAll('.settings-nav [role=tab]')];
      for (let topic = 0; topic < topics().length; topic += 1) {
        topics()[topic].click(); await settle(); const total = stage.host.querySelectorAll('.lessons button').length;
        for (let index = 0; index < total; index += 1) {
          const button = stage.host.querySelectorAll('.lessons button')[index]; const name = nameOf(button); button.click(); await settle();
          let video = null; for (let wait = 0; wait < 120; wait += 1) { video = stage.host.querySelector('.lesson video'); if ((video?.currentTime > 0.3 && video.videoWidth > 0) || stage.host.querySelector('.lesson-missing')) break; await pause(50); }
          if (!(video?.currentTime > 0.3)) wrong.push(`${name}: ${stage.host.querySelector('.lesson-missing')?.innerText || 'não começou a tocar'}`);
          count += 1; topics()[topic].click(); await settle();
        }
      }
      S.setState({ dialog: null }); setSettings('lessons', heard); expect(!wrong.length, wrong.join('\n')); expect(count === LESSONS.length, `${count} aulas na Ajuda, ${LESSONS.length} gravadas.`); return `${count} aulas tocaram, cada uma no seu assunto.`;
    })];
    yield ['Atalhos sem repetição', async () => { const seen = new Map(); const twice = []; for (const id of Object.keys(COMMANDS)) { const keys = keysOf(id); if (keys && seen.has(keys)) twice.push(`${keys}: ${COMMANDS[id][0]} e ${COMMANDS[seen.get(keys)][0]}`); seen.set(keys, id); } expect(!twice.length, twice.join('\n')); return `${seen.size} atalhos.`; }];
  });
}

const AVOID = /^(Ouvir |Procurar no navegador|Abrir no GitHub|Abrir no reprodutor|AI Hub|Media Hub|YouTube|Buscar sons gratuitos|Gravar narração|Tela cheia)/;

/** One random step on the interface. Returns what was done, in words. */
async function randomStep(stage, random) {
  if (random.chance(0.3)) {
    const id = random.pick(Object.keys(COMMANDS).filter(name => !['fullscreen', 'window', 'new', 'open'].includes(name)));
    run(id); return `Comando “${COMMANDS[id][0]}”`;
  }
  if (random.chance(0.12)) { const time = random.real(0, S.getPlayer()?.end || 1); S.getPlayer()?.seek(time); return `Cursor em ${time.toFixed(2)} s`; }
  if (random.chance(0.15)) { const clip = random.pick(S.getState().project.clips); if (clip) { S.select([clip.id], { add: random.chance(0.3) }); return `Selecionar ${clip.type} “${clip.name}”`; } }
  const all = [...(stage.host.querySelector('.menu') || stage.host.querySelector('.dialog') || stage.host).querySelectorAll('button:not(:disabled), select:not(:disabled), input:not(:disabled), textarea, [role=button]')].filter(element => element.offsetParent && !AVOID.test(nameOf(element)));
  const element = random.pick(all);
  if (!element) return 'Nada para clicar';
  const name = nameOf(element) || whereOf(element);
  const type = (native, value) => { Object.getOwnPropertyDescriptor(Object.getPrototypeOf(native), 'value').set.call(native, value); native.dispatchEvent(new Event(native.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true })); };
  if (element.tagName === 'SELECT') { const option = random.pick([...element.options]); type(element, option.value); return `Escolher “${option.text}” em “${name}”`; }
  if (element.type === 'range') { const value = random.real(Number(element.min), Number(element.max)); type(element, String(value)); return `Mover “${name}” para ${value.toFixed(2)}`; }
  if (element.type === 'color') { const value = `#${random.int(0, 0xffffff).toString(16).padStart(6, '0')}`; type(element, value); return `Cor ${value} em “${name}”`; }
  if (element.tagName === 'INPUT' || element.tagName === 'TEXTAREA') { const value = random.pick(['', '0', '-5', '999999', 'texto', '😀 ação', '1,5', 'a'.repeat(300)]); element.focus(); type(element, value); element.blur(); return `Digitar “${value.slice(0, 20)}” em “${name}”`; }
  const box = element.getBoundingClientRect(); const point = { bubbles: true, button: 0, pointerId: 1, clientX: box.left + box.width / 2, clientY: box.top + box.height / 2 };
  element.dispatchEvent(new PointerEvent('pointerdown', point)); window.dispatchEvent(new PointerEvent('pointerup', point)); element.click();
  return `Clicar em “${name}”`;
}

export async function* useChecks({ full, seed }, tools) {
  const media = await tools.material();
  yield* isolated(async function* visit(stage) {
    const steps = full ? 120 : 60;
    for (let round = 0; round < (full ? 30 : 6); round += 1) yield [`Sessão ${round + 1} (${steps} passos)`, async () => {
      const random = dice(seed * 1000 + round); const log = [`semente ${seed * 1000 + round}`];
      setSettings(null, { ...structuredClone(DEFAULTS), editor: { ...DEFAULTS.editor, mode: round % 2 ? 'beginner' : 'pro' }, power: { ...DEFAULTS.power, cutout: false } });
      stage.take(); load(tools, media); await stage.mount(); await pause(200);
      log.push(`Modo ${round % 2 ? 'iniciante' : 'profissional'}, projeto com um clipe de cada tipo`);
      for (let index = 0; index < steps; index += 1) {
        let errors = [];
        try { log.push(await randomStep(stage, random)); } catch (error) { errors.push({ message: errorText(error), stack: error.stack }); }
        await settle();
        const { dialog, screen, project, menu } = S.getState();
        if (['ai', 'stock', 'youtube', 'diagnostics'].includes(dialog?.name)) S.setState({ dialog: null });
        if (dialog?.name === 'leave' && random.chance(0.5)) S.closeDialog(null); else if (dialog && random.chance(0.15)) S.closeDialog();
        if (menu && random.chance(0.4)) S.setState({ menu: null });
        if (S.getState().pick && random.chance(0.5)) S.setState({ pick: null });
        errors = [...errors, ...stage.take()];
        if (!errors.length && screen === 'editor') errors = problemsOf(project, S.getState().media, { times: [S.now()], inner: S.getState().nest.length > 0 }).map(message => ({ message }));
        if (errors.length) { const failure = new tools.Failure(errors.map(error => error.message).join('\n'), log.length > 26 ? [...log.slice(0, 2), `(${log.length - 26} passos antes)`, ...log.slice(-24)] : log); if (errors[0].stack) failure.stack = errors[0].stack; throw failure; }
        if (S.getState().screen !== 'editor') { S.setState({ dialog: null }); load(tools, media); await pause(60); }
      }
      return `${steps} passos.`;
    }];
  });
}
