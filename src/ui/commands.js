// Every action of the editor, with its shortcut. Menus, buttons and the keyboard use this list.
import * as S from './store.js';
import { getSettings, setSettings } from './settings.js';
import { t } from './text.js';
import { endOf } from '../core/time.js';
import * as P from '../core/project.js';
import { cameraClip, chooseCamera, joinCameras } from './cameras.js';

const go = delta => () => { const player = S.getPlayer(); player?.pause(); player?.seek(player.time + delta()); };
const frame = () => 1 / S.getState().project.canvas.fps;
const cutPoint = direction => () => {
  const { project } = S.getState();
  const time = S.now();
  const points = [0, ...project.clips.flatMap(clip => [clip.start, endOf(clip)])].filter(point => (direction > 0 ? point > time + 0.01 : point < time - 0.01));
  if (points.length) S.getPlayer()?.seek(direction > 0 ? Math.min(...points) : Math.max(...points));
};
const nextMarker = direction => () => {
  const points = S.getState().project.markers.map(marker => marker.time).filter(point => (direction > 0 ? point > S.now() + 0.01 : point < S.now() - 0.01));
  if (points.length) S.getPlayer()?.seek(direction > 0 ? Math.min(...points) : Math.max(...points));
};
const zoom = factor => () => S.setState(s => ({ zoom: Math.min(600, Math.max(2, s.zoom * factor)) }));
const mark = edge => () => {
  const time = S.now();
  const range = S.getState().range || { from: 0, to: S.getPlayer()?.end || 0 };
  const next = edge === 'from' ? { from: time, to: range.to > time ? range.to : S.getPlayer()?.end || time } : { from: range.from < time ? range.from : 0, to: time };
  S.setState({ range: next.to - next.from > 0.05 ? next : null });
};
/** Show another part of the file, one frame at a time, without moving the cut. */
const slip = direction => () => S.edit(project => S.getState().selection.reduce((next, id) => { const clip = P.clipById(next, id); return P.slipClip(next, id, direction * frame() * (clip.speed || 1), P.sourceLimit(clip, S.mediaOf(clip.mediaId))); }, project), { key: 'deslizar' });
const has = s => s.selection.length > 0;

/** id: [name, keys, action, when it is available] */
export const COMMANDS = {
  new: ['Novo projeto', 'Ctrl+N', async () => { if (await S.leave()) S.startNew(); }],
  open: ['Abrir projeto', 'Ctrl+O', async () => { if (await S.leave()) S.openProject(); }],
  save: ['Salvar', 'Ctrl+S', () => S.saveProject()],
  saveAs: ['Salvar como', 'Ctrl+Shift+S', () => S.saveProject({ as: true })],
  import: ['Importar mídia', 'Ctrl+I', () => S.importFiles()],
  export: ['Exportar', 'Ctrl+E', () => { S.closeCompound(0); S.openPanel('export'); }],
  undo: ['Desfazer', 'Ctrl+Z', S.undo, s => s.past.length > 0],
  redo: ['Refazer', 'Ctrl+Y', S.redo, s => s.future.length > 0],
  cut: ['Recortar', 'Ctrl+X', S.cut, has],
  copy: ['Copiar', 'Ctrl+C', S.copy, has],
  paste: ['Colar', 'Ctrl+V', S.paste, S.hasCopied],
  pasteStyle: ['Colar só os ajustes', 'Ctrl+Shift+V', S.pasteStyle, s => has(s) && S.hasCopied()],
  duplicate: ['Duplicar', 'Ctrl+D', S.duplicate, has],
  delete: ['Excluir', 'Delete', () => S.remove(), s => has(s) || Boolean(s.transition)],
  rippleDelete: ['Excluir e fechar o espaço', 'Shift+Delete', () => S.remove(true), has],
  selectAll: ['Selecionar tudo', 'Ctrl+A', () => S.setState(s => ({ selection: s.project.clips.map(clip => clip.id), transition: null }))],
  group: ['Agrupar', 'Ctrl+G', S.group, s => s.selection.length > 1],
  ungroup: ['Desagrupar', 'Ctrl+Shift+G', S.ungroup, has],
  compound: ['Criar clipe composto', 'Alt+G', S.compound, has],
  openCompound: ['Editar dentro do clipe composto', 'Alt+Enter', () => S.openCompound(S.selectedClips().find(clip => clip.type === 'compound').id), s => S.selectedClips().some(clip => clip.type === 'compound') && Boolean(s)],
  closeCompound: ['Sair do clipe composto', 'Alt+Delete', () => S.closeCompound(), s => s.nest.length > 0],
  cameras: ['Juntar câmeras', 'Alt+C', () => joinCameras(), s => s.selection.length > 1],
  ...Object.fromEntries([1, 2, 3, 4].map(number => [`camera${number}`, [`Câmera ${number}`, String(number), () => chooseCamera(number - 1), s => (cameraClip(s.project, S.now())?.multi.angles.length || 0) >= number]])),
  split: ['Dividir', 'S', S.split],
  trimStart: ['Cortar o que vem antes', 'Q', () => S.trimTo('start')],
  trimEnd: ['Cortar o que vem depois', 'W', () => S.trimTo('end')],
  freeze: ['Congelar quadro', 'Shift+F', S.freeze],
  slipBack: ['Deslizar o conteúdo para trás', 'Alt+ArrowLeft', slip(-1), has],
  slipForward: ['Deslizar o conteúdo para frente', 'Alt+ArrowRight', slip(1), has],
  detach: ['Separar áudio', 'Ctrl+U', S.detachAudio, has],
  marker: ['Marcador', 'M', () => S.addMarker()],
  nextMarker: ['Próximo marcador', 'Shift+M', nextMarker(1)],
  previousMarker: ['Marcador anterior', 'Ctrl+Shift+M', nextMarker(-1)],
  rangeFrom: ['Marcar início do trecho', 'I', mark('from')],
  rangeTo: ['Marcar fim do trecho', 'O', mark('to')],
  rangeClear: ['Limpar trecho', 'Alt+X', () => S.setState({ range: null })],
  play: ['Reproduzir ou pausar', 'Space', () => S.getPlayer()?.toggle()],
  shuttleBack: ['Rodar para trás', 'J', () => S.getPlayer()?.shuttle(-1)],
  shuttleStop: ['Parar', 'K', () => S.getPlayer()?.pause()],
  shuttleForward: ['Rodar para frente', 'L', () => S.getPlayer()?.shuttle(1)],
  start: ['Ir para o início', 'Home', () => S.getPlayer()?.seek(0)],
  end: ['Ir para o fim', 'End', () => S.getPlayer()?.seek(S.getPlayer().end)],
  back: ['Quadro anterior', 'ArrowLeft', go(() => -frame())],
  forward: ['Próximo quadro', 'ArrowRight', go(frame)],
  backSecond: ['Voltar 1 segundo', 'Shift+ArrowLeft', go(() => -1)],
  forwardSecond: ['Avançar 1 segundo', 'Shift+ArrowRight', go(() => 1)],
  previousCut: ['Corte anterior', 'ArrowUp', cutPoint(-1)],
  nextCut: ['Próximo corte', 'ArrowDown', cutPoint(1)],
  window: ['Alternar tela cheia e janela', 'F11', () => setSettings('look', { window: getSettings().look.window === 'full' ? 'window' : 'full' })],
  fullscreen: ['Monitor em tela cheia', 'F', () => { if (document.fullscreenElement) document.exitFullscreen(); else document.querySelector('.stage')?.requestFullscreen(); }],
  zoomIn: ['Aproximar a linha do tempo', 'Ctrl+=', zoom(1.35)],
  zoomOut: ['Afastar a linha do tempo', 'Ctrl+-', zoom(1 / 1.35)],
  zoomFit: ['Ver tudo na linha do tempo', 'Ctrl+0', () => window.dispatchEvent(new Event('ajustar-linha'))],
  snap: ['Encaixe automático', 'N', () => setSettings('editor', { snap: !getSettings().editor.snap })],
  magnet: ['Ímã da faixa principal', 'Shift+N', () => S.edit(project => P.tidy(null, { ...project, magnet: !project.magnet }))],
  guides: ['Guias e margens', "Ctrl+;", () => setSettings('editor', { guides: !getSettings().editor.guides })],
  mode: ['Trocar entre iniciante e profissional', 'F4', () => setSettings('editor', { mode: getSettings().editor.mode === 'pro' ? 'beginner' : 'pro' })],
  record: ['Gravar tela', 'Ctrl+Shift+R', () => S.openPanel('recorder')],
  thumbnail: ['Criar miniatura', 'Alt+M', () => S.openPanel('thumbnail'), s => s.project.clips.length > 0],
  search: ['Buscar comandos', 'Ctrl+K', () => S.openPanel('search')],
  settings: ['Configurações', 'Ctrl+,', () => S.openPanel('settings')],
  help: ['Ajuda', 'F1', () => S.openPanel('help')],
};

export const keysOf = id => getSettings().shortcuts[id] ?? COMMANDS[id][1];
const NAMES = { Space: 'Espaço', ArrowLeft: '←', ArrowRight: '→', ArrowUp: '↑', ArrowDown: '↓', Delete: 'Del' };
export const showKeys = id => keysOf(id).split('+').map(key => (NAMES[key] ? t(NAMES[key]) : key)).join('+');
export const available = id => COMMANDS[id][3]?.(S.getState()) ?? true;
export const run = id => { if (available(id)) COMMANDS[id][2](); };
export const menuItem = (id, options) => [t(COMMANDS[id][0]), () => run(id), { keys: showKeys(id), disabled: !available(id), ...options }];

/** Text of the keys pressed, in the format of the list above. */
export function comboOf(event) {
  if (['Control', 'Shift', 'Alt', 'Meta', 'Dead'].includes(event.key)) return '';
  const base = event.key === ' ' ? 'Space' : event.key.length === 1 ? (event.code.startsWith('Digit') ? event.code.slice(5) : event.key.toUpperCase()) : event.key === 'Backspace' ? 'Delete' : event.key;
  const symbol = /^[^\p{L}\d]$/u.test(base);
  return [(event.ctrlKey || event.metaKey) && 'Ctrl', event.altKey && 'Alt', event.shiftKey && !symbol && 'Shift', base === '+' ? '=' : base].filter(Boolean).join('+');
}

/** Same text for keys that go to Windows: the key itself counts, not the symbol it writes. */
export function globalComboOf(event) {
  const { code } = event;
  const name = /^Key[A-Z]$/.test(code) ? code.slice(3) : /^Digit\d$/.test(code) ? code.slice(5) : /^(F\d+|Pause|ScrollLock|Insert|Home|End|PageUp|PageDown)$/.test(code) ? code : '';
  return name && [event.ctrlKey && 'Ctrl', event.altKey && 'Alt', event.shiftKey && 'Shift', name].filter(Boolean).join('+');
}

export function onKey(event) {
  const { screen, dialog, menu } = S.getState();
  if (dialog || menu || event.defaultPrevented) return;
  const typing = event.target.closest?.('input:not([type=range]):not([type=color]), textarea, select, [contenteditable=true]');
  const combo = comboOf(event);
  if (!combo) return;
  if (typing && !/^(Ctrl\+[SOEK]|F\d+)$/.test(combo)) return;
  // Space on a button would press it twice.
  if (combo === 'Space' && event.target.closest?.('button')) event.target.blur();
  const id = Object.keys(COMMANDS).find(name => keysOf(name) === combo);
  // The browser hands over what was copied outside; `onPaste` decides between that and the copied clips.
  if (id === 'paste' && combo === 'Ctrl+V' && screen === 'editor') return;
  if (!id || (screen !== 'editor' && !['new', 'open', 'settings', 'help', 'window', 'search', 'record'].includes(id))) return;
  event.preventDefault();
  run(id);
}

/** Ctrl+V: a picture copied in the browser enters the montage; otherwise, the clips copied here. */
export async function onPaste(event) {
  const { screen, dialog, menu } = S.getState();
  if (dialog || menu || screen !== 'editor' || keysOf('paste') !== 'Ctrl+V' || event.target.closest?.('input, textarea, [contenteditable=true]')) return;
  event.preventDefault();
  const picture = [...event.clipboardData?.files || []].find(file => file.type.startsWith('image/'));
  if (picture) await (await import('./Memes.jsx')).pastePicture(picture); else run('paste');
}
