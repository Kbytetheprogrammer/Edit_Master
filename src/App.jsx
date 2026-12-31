import { Suspense, lazy, useEffect, useRef, useState } from 'react';
import { CheckCircle2, CircleAlert, Info, X } from 'lucide-react';
import { getCurrentWebview } from '@tauri-apps/api/webview';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { command, desktop } from './api.js';
import { lab } from './lab.js';
import { safeStorageGet, safeStorageSet } from './storage.js';
import * as C from './core/captions.js';
import * as P from './core/project.js';
import * as S from './ui/store.js';
import * as Tools from './ui/tools.js';
import { onKey, onPaste } from './ui/commands.js';
import { checkPlaces } from './ui/places.js';
import { PROFILES, PROFILE_NAMES, getSettings, setSettings, startSettings, useSettings } from './ui/settings.js';
import { Button, Dialog, DragGhost, MenuLayer, cx, useGoodbye } from './ui/kit.jsx';
import Home from './ui/Home.jsx';
import { stopSound } from './ui/Sounds.jsx';
import { recordingBusy, startKeys, useRecording } from './ui/recording.js';
import { offerAssistants } from './ui/ClaudeAccess.jsx';
import { startClaude } from './ui/claude.js';
import { startUpdates } from './ui/updates.js';
import { UpdateCurtain, UpdateNotice } from './ui/Update.jsx';
import { BrandColors } from './ui/Brand.jsx';
import { lineBusy } from './ui/exportJobs.js';
import { t } from './ui/text.js';

// Loaded on first use, so the program opens quickly.
const Editor = lazy(() => import('./ui/Editor.jsx'));
const Settings = lazy(() => import('./ui/Settings.jsx'));
const ExportDialog = lazy(() => import('./ui/Export.jsx'));
const AiHub = lazy(() => import('./AiHub.jsx'));
const StockHub = lazy(() => import('./StockHub.jsx'));
const YouTubePublish = lazy(() => import('./YouTubePublish.jsx'));
const Diagnostics = lazy(() => import('./diagnostics/Diagnostics.jsx'));
const HelpCenter = lazy(() => import('./HelpCenter.jsx'));
const QueueDialog = lazy(() => import('./ui/Export.jsx').then(module => ({ default: module.QueueDialog })));
const Palette = lazy(() => import('./ui/Palette.jsx'));
const RecordDialog = lazy(() => import('./ui/Recording.jsx'));
const RecordingBar = lazy(() => import('./ui/Recording.jsx').then(module => ({ default: module.RecordingBar })));
const DrawDialog = lazy(() => import('./ui/Draw.jsx'));
const ThumbnailDialog = lazy(() => import('./ui/Thumbnail.jsx'));
const ReportDialog = lazy(() => import('./ui/Report.jsx'));
const DeveloperDoor = lazy(() => import('./dev/Developer.jsx').then(module => ({ default: module.DeveloperDoor })));

/** First opening: which mode to use. */
function Welcome() {
  const pick = mode => setSettings('editor', { mode });
  const modes = [
    ['beginner', 'Iniciante', 'Um passo de cada vez, em abas: mídia, corte, texto, áudio, efeitos e exportação.', <><path d="M8 7h24M44 7h24M80 7h24M116 7h24"/><path className="on" d="M44 12h24"/><rect y="18" width="52" height="42"/><rect x="54" y="18" width="106" height="42"/><rect y="62" width="160" height="28"/><rect className="clip" x="8" y="70" width="84" height="12"/></>],
    ['pro', 'Profissional', 'Tudo na tela: biblioteca, monitor, ajustes e linha do tempo com várias faixas.', <><rect y="8" width="46" height="46"/><rect x="48" y="8" width="70" height="46"/><rect x="120" y="8" width="40" height="46"/><path d="M6 16h34M126 16h28M126 24h28M126 32h28M126 40h28"/><rect y="56" width="160" height="34"/><rect className="clip" x="20" y="60" width="46" height="7"/><rect className="clip" x="8" y="70" width="112" height="9"/><rect className="clip" x="30" y="82" width="70" height="5"/></>],
  ];
  return <div className="welcome"><h1>{t('Como você quer editar?')}</h1><p>{t('Dá para trocar a qualquer momento, sem perder nada.')}</p>
    <div>{modes.map(([id, name, about, art]) => <button type="button" key={id} onClick={() => pick(id)}><svg viewBox="0 0 160 90" aria-hidden>{art}</svg><b>{t(name)}</b><span>{t(about)}</span></button>)}</div></div>;
}

/** Once, on this computer: the profile that suits it, when it is not the one in use. */
function AdviceDialog({ onClose }) {
  const machine = S.useStore(s => s.machine);
  const weak = machine.profile === 'light';
  const use = () => { setSettings('power', { ...PROFILES[machine.profile], profile: machine.profile }); onClose(); };
  return <Dialog title={weak ? t('Recomendamos o modo Ultra leve') : t('Seu computador aguenta o perfil Completo')} size="small" onClose={onClose} footer={<><Button onClick={onClose}>{t('Agora não')}</Button><Button kind="primary" autoFocus onClick={use}>{t('Usar {name}', { name: t(PROFILE_NAMES[machine.profile]) })}</Button></>}>
    <p>{S.describeMachine(machine)}</p><p>{weak ? t('Neste computador a edição fica mais rápida com a prévia menor e sem os recursos que mais pesam. O vídeo exportado sai com a mesma qualidade.') : t('A prévia fica sempre inteira e a interface ganha todas as animações.')}</p><p className="hint">{t('Dá para trocar depois em Configurações, Otimização.')}</p></Dialog>;
}
async function advise() {
  if (lab.on || S.getState().testing || safeStorageGet('edit-master-advised')) return;
  const machine = await S.lookAtMachine();
  if (!machine || S.getState().testing) return;
  safeStorageSet('edit-master-advised', 'sim');
  const { profile } = getSettings().power;
  if (machine.profile !== profile && ((machine.profile === 'light' && profile !== 'custom') || (machine.profile === 'full' && profile === 'balanced')) && !S.getState().dialog) S.openPanel('advice');
}

function LeaveDialog({ onClose }) {
  const name = S.useStore(s => s.project.name);
  return <Dialog title={t('Salvar “{name}”?', { name })} size="small" onClose={() => onClose(null)} footer={<><Button onClick={() => onClose(null)}>{t('Cancelar')}</Button><Button onClick={() => onClose('discard')}>{t('Sair sem salvar')}</Button><Button kind="primary" autoFocus onClick={() => onClose('save')}>{t('Salvar')}</Button></>}><p>{t('As mudanças que não foram salvas vão se perder.')}</p></Dialog>;
}
function VersionsDialog({ onClose }) {
  const [list, setList] = useState(null);
  useEffect(() => { S.listVersions().then(setList).catch(() => setList([])); }, []);
  const label = name => { const [, date, hour, minute] = name.match(/^(\d{4}-\d\d-\d\d)-(\d\d)-(\d\d)/) || []; return date ? new Date(`${date}T${hour}:${minute}:00Z`).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }) : name; };
  return <Dialog title={t('Versões anteriores')} size="small" onClose={onClose}><p className="hint">{t('O projeto abre como estava. Nada é apagado: salve para ficar com esta versão.')}</p>
    <ul className="recents">{list?.map(item => <li key={item.name}><button type="button" onClick={async () => { onClose(); if (await S.leave()) S.openVersion(item.name); }}><b>{label(item.name)}</b></button></li>)}</ul>{list && !list.length && <p className="hint">{t('Ainda não há versões guardadas.')}</p>}</Dialog>;
}
function TemplateDialog({ onClose }) {
  const [name, setName] = useState(S.getState().project.name);
  const save = async event => { event.preventDefault(); if (!name.trim()) return; try { await S.saveTemplate(name.trim()); onClose(); } catch (error) { S.fail(t('Não foi possível salvar o modelo.'), error); } };
  return <Dialog title={t('Salvar como modelo')} size="small" onClose={onClose}><form className="inline-form" onSubmit={save}><input autoFocus value={name} maxLength={60} aria-label={t('Nome do modelo')} onChange={event => setName(event.target.value)}/><Button kind="primary" type="submit">{t('Salvar')}</Button></form><p className="hint">{t('O modelo guarda a montagem e usa os mesmos arquivos de mídia.')}</p></Dialog>;
}

/** The online services were made before 0.9.5 and receive the project in their own format. */
function Hub({ name, props, onClose }) {
  const { project, media, selection } = S.useStore(s => ({ project: s.project, media: s.media, selection: s.selection }));
  const [chosen, setChosen] = useState(() => P.clipById(project, selection[0])?.mediaId || media.find(item => item.type !== 'image' && !item.derived)?.id || '');
  if (name === 'ai') return <Dialog title="AI Hub" size="large" onClose={onClose}><AiHub mediaItems={media.filter(item => !item.derived && !item.missing).map(item => ({ ...item, sourcePath: item.path }))} selectedMediaId={chosen} onSelectMedia={setChosen} subtitles={C.captionsBySource(project)} onApplySrt={Tools.applySourceCues} onSecond={Tools.applySecondCues}/></Dialog>;
  if (name === 'stock') return <Dialog title="Media Hub" size="large" onClose={onClose}><StockHub onMediaAdded={S.addDownloaded} start={props.start}/></Dialog>;
  return <Dialog title={t('Publicar no YouTube')} size="large" onClose={onClose}><YouTubePublish initialVideoPath={props.path || ''} initialTitle={project.name}/></Dialog>;
}

function Dialogs() {
  const dialog = S.useStore(s => s.dialog);
  useSettings(); // the dialogs follow the language
  if (!dialog) return null;
  const { name, props } = dialog; const onClose = answer => S.closeDialog(answer);
  if (name === 'leave') return <LeaveDialog onClose={onClose}/>;
  if (name === 'background') return <BackgroundDialog onClose={onClose}/>;
  if (name === 'export') return <ExportDialog onClose={() => onClose()}/>;
  if (name === 'settings') return <Settings onClose={() => onClose()} {...props}/>;
  if (name === 'versions') return <VersionsDialog onClose={() => onClose()}/>;
  if (name === 'advice') return <AdviceDialog onClose={() => onClose()}/>;
  if (name === 'template') return <TemplateDialog onClose={() => onClose()}/>;
  if (name === 'recorder') return <RecordDialog onClose={() => onClose()}/>;
  if (name === 'search') return <Palette onClose={() => onClose()}/>;
  if (name === 'queue') return <QueueDialog onClose={() => onClose()}/>;
  if (name === 'draw') return <DrawDialog onClose={() => onClose()} {...props}/>;
  if (name === 'thumbnail') return <ThumbnailDialog onClose={() => onClose()}/>;
  if (name === 'report') return <ReportDialog onClose={() => onClose()}/>;
  if (name === 'developer') return <DeveloperDoor onClose={() => onClose()}/>;
  if (name === 'help') return <Dialog title={t('Ajuda')} size="settings" onClose={() => onClose()}><HelpCenter {...props}/></Dialog>;
  return <Hub name={name} props={props} onClose={() => onClose()}/>;
}

function Toast({ id, text, kind, action }) {
  const box = useRef(null); useGoodbye(box, 'toast');
  const Icon = { ok: CheckCircle2, error: CircleAlert }[kind] || Info;
  return <div ref={box} className={cx('toast', kind)} role={kind === 'error' ? 'alert' : 'status'}><Icon size="1.3em" aria-hidden/><span>{text}</span>{action && <Button onClick={() => { S.dismiss(id); action.run(); }}>{action.label}</Button>}<button type="button" className="close" aria-label={t('Fechar')} onClick={() => S.dismiss(id)}><X size="1.1em"/></button></div>;
}
function Toasts() {
  const toasts = S.useStore(s => s.toasts);
  return <div className="toasts" aria-live="polite"><UpdateNotice/>{toasts.map(item => <Toast key={item.id} {...item}/>)}</div>;
}

/** Close for good, or wait beside the clock. The first time, the person is asked. */
async function closeProgram() {
  const { background } = getSettings().power;
  let wait = background === 'on' || (background === 'auto' && Boolean((await S.lookAtMachine())?.strong));
  if (wait && background === 'auto') {
    const answer = await S.ask('background');
    if (!answer) return;
    setSettings('power', { background: answer }); wait = answer === 'on';
  }
  S.getPlayer()?.pause(); stopSound();
  if (wait) S.setState({ ...S.emptyHome() });
  await command('close_program', { request: { background: wait, open: t('Abrir o Edit Master'), quit: t('Sair de vez') } }).catch(() => getCurrentWindow().destroy());
}
function BackgroundDialog({ onClose }) {
  return <Dialog title={t('O Edit Master vai ficar pronto para a próxima vez')} size="small" onClose={() => onClose(null)} footer={<><Button onClick={() => onClose('off')}>{t('Prefiro fechar de vez')}</Button><Button kind="primary" autoFocus onClick={() => onClose('on')}>{t('Entendi')}</Button></>}>
    <p>{t('Ele fica parado perto do relógio, usando pouca memória, e abre quase na hora da próxima vez.')}</p><p className="hint">{t('Dá para trocar depois em Configurações, Otimização.')}</p></Dialog>;
}

/** Everything that is seen. The complete diagnostic opens a second one, out of sight, to use it. */
export function Shell() {
  const screen = S.useStore(s => s.screen);
  const settings = useSettings();
  const { stage, small } = useRecording();
  // While the window is only the bar of the recorder, there is no room to draw the editor.
  if (small) return <><Suspense fallback={null}><RecordingBar/></Suspense><Toasts/></>;
  return <>
    <div className="wallpaper" aria-hidden/>
    {!settings.editor.mode ? <Welcome/> : screen === 'home' ? <Home/> : <Suspense fallback={<div className="loading">{t('Abrindo o editor…')}</div>}><Editor/></Suspense>}
    <Suspense fallback={null}><Dialogs/></Suspense>
    {stage !== 'idle' && <Suspense fallback={null}><RecordingBar/></Suspense>}
    <MenuLayer/><DragGhost/><UpdateCurtain/><Toasts/><BrandColors/>
  </>;
}

/** The setup test opens the installed program with `--autoteste`: run the diagnostic, write the report, close. */
async function testAlone() {
  if (!desktop || !await command('self_test').catch(() => false)) return;
  S.setState({ testing: true }); // as in Settings: the diagnostic takes the place of the editor
  await S.loadTools();
  const { diagnose } = await import('./diagnostics/Diagnostics.jsx');
  const { GROUPS } = await import('./diagnostics/suite.js');
  const note = text => command('write_runtime_diagnostic', { message: `AUTOTESTE: ${text}` }).catch(() => {});
  try {
    const { results, report } = await diagnose({ groups: GROUPS.map(item => item[0]), full: false, seed: 1 }, result => { if (result.state !== 'ok') note(`${result.state} ${result.name}: ${result.detail}`); }, ({ name }) => note(name));
    await command('finish_self_test', { report, failures: results.filter(item => item.state === 'failed').length });
  } catch (error) { await command('finish_self_test', { report: `O diagnóstico parou: ${error?.stack || error}`, failures: 1 }); }
}

/** `edit-master.exe --prints <key>`: take the pictures of every screen and close. Without the key of this computer nothing is taken. */
async function printsAsked() {
  const request = await command('dev_request').catch(() => null);
  if (!request) return;
  lab.on = true; // no invitation or notice over the screens
  await S.loadTools();
  await (await import('./dev/prints.js')).printsAlone(request);
}

export default function App() {
  const testing = S.useStore(s => s.testing);
  const ready = Boolean(useSettings().editor.mode) && !testing;
  useEffect(() => { if (!ready) return undefined; const timer = setTimeout(() => { advise().then(() => setTimeout(() => { if (!lab.on) offerAssistants(); }, 2500)); }, 700); return () => clearTimeout(timer); }, [ready]);
  useEffect(() => { startSettings(); checkPlaces(); S.offerFfmpeg(); S.tryGraphics(); testAlone(); printsAsked(); const stops = [S.startKeeping(), startClaude(), startUpdates(), startKeys()]; return () => stops.forEach(stop => stop()); }, []);
  useEffect(() => {
    const keys = event => { if (S.getState().testing) return; if (event.ctrlKey && event.shiftKey && event.code === 'KeyD' && !S.getState().dialog) { event.preventDefault(); S.setState({ testing: true }); return; }
      if (event.ctrlKey && event.shiftKey && event.code === 'F9' && S.getState().developer) { event.preventDefault(); import('./dev/Developer.jsx').then(module => module.pictureNow()); return; }
      onKey(event); };
    // The WebView's own menu (reload, back) does not belong in an editor; text fields keep theirs.
    const context = event => { if (!event.target.closest('input, textarea')) event.preventDefault(); };
    const paste = event => { if (!S.getState().testing) onPaste(event); };
    window.addEventListener('keydown', keys); window.addEventListener('contextmenu', context); window.addEventListener('paste', paste);
    return () => { window.removeEventListener('keydown', keys); window.removeEventListener('contextmenu', context); window.removeEventListener('paste', paste); };
  }, []);
  useEffect(() => {
    if (!desktop) return undefined;
    const stops = [
      getCurrentWebview().onDragDropEvent(({ payload }) => {
        const inside = S.getState().screen === 'editor' && !S.getState().dialog && !S.getState().testing;
        if (payload.type === 'enter' || payload.type === 'over') document.documentElement.classList.toggle('dropping', inside);
        else document.documentElement.classList.remove('dropping');
        if (payload.type === 'drop' && inside) S.importPaths(payload.paths);
      }),
      getCurrentWindow().onCloseRequested(async event => { event.preventDefault(); if (S.getState().dialog?.name === 'leave') return; if (recordingBusy()) { S.notify(t('Termine a gravação antes de fechar.')); return; } if (lineBusy()) { S.openPanel('queue'); S.notify(t('Ainda há vídeo na fila. Espere terminar ou cancele para fechar.')); return; } if (await S.leave()) await closeProgram(); }),
    ];
    return () => stops.forEach(stop => stop.then(end => end()).catch(() => {}));
  }, []);
  return testing ? <Suspense fallback={null}><Diagnostics/><Toasts/></Suspense> : <Shell/>;
}
