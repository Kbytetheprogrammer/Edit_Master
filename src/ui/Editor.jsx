// The editor window. The two modes share the same project, monitor and timeline: only the
// panels around them change, so switching keeps the selection, the cursor and the undo list.
import { useEffect, useMemo, useState } from 'react';
import { ChevronDown, Film, LoaderCircle, Music, Scissors, Settings, Sparkles, Type, Upload, X } from 'lucide-react';
import * as P from '../core/project.js';
import * as S from './store.js';
import * as Tools from './tools.js';
import { menuItem, run, showKeys } from './commands.js';
import { setSettings, useSettings } from './settings.js';
import { Button, Chips, Section, Slider, Splitter, Tool, cx, openMenu } from './kit.jsx';
import Library, { AudioPanel, CaptionsPanel, EffectsPanel, ElementsPanel, FiltersPanel, MediaPanel, TextPanel, TransitionsPanel } from './Library.jsx';
import Inspector, { Animations, CanvasSettings, Param, Silences, TextContent, TextStyle, Transform, Turn3d, Volume, setSpeed } from './Inspector.jsx';
import Monitor from './Monitor.jsx';
import Timeline from './Timeline.jsx';
import { ExportForm } from './Export.jsx';
import { zoomOnClicks } from './recording.js';
import { t } from './text.js';
import { ClaudeSign } from './ClaudeAccess.jsx';
import mark from '../assets/brand/edit-master-symbol.png';

const MENUS = {
  file: () => [menuItem('new'), menuItem('open'), menuItem('import'), null, menuItem('save'), menuItem('saveAs'), [t('Versões anteriores'), () => S.openPanel('versions'), { disabled: !S.getState().filePath }], [t('Salvar como modelo'), () => S.openPanel('template')], null, menuItem('export'), menuItem('thumbnail'), [t('Voltar ao início'), S.goHome]],
  edit: () => [menuItem('undo'), menuItem('redo'), null, menuItem('cut'), menuItem('copy'), menuItem('paste'), menuItem('pasteStyle'), menuItem('duplicate'), menuItem('delete'), menuItem('rippleDelete'), null, menuItem('selectAll'), menuItem('group'), menuItem('ungroup'), menuItem('compound'), S.getState().nest.length ? menuItem('closeCompound') : menuItem('openCompound'), menuItem('cameras'), null, menuItem('marker'), menuItem('rangeFrom'), menuItem('rangeTo'), menuItem('rangeClear')],
  view: settings => [menuItem('snap', { checked: settings.editor.snap }), menuItem('magnet', { checked: S.getState().project.magnet }), menuItem('guides', { checked: settings.editor.guides }), null, menuItem('zoomIn'), menuItem('zoomOut'), menuItem('zoomFit'), menuItem('fullscreen'), null, menuItem('mode'), menuItem('window', { checked: settings.look.window === 'full' }), menuItem('settings')],
  tools: () => [menuItem('search'), menuItem('record'), [t('Zoom nos cliques da gravação'), () => zoomOnClicks(), { disabled: !S.getState().project.clips.length }], null, ['AI Hub', () => S.openPanel('ai')], ['Media Hub', () => S.openPanel('stock')], ['YouTube', () => S.openPanel('youtube')], null, [t('Fila de exportação'), () => S.openPanel('queue')], [t('Relatar um problema'), () => S.openPanel('report')]],
};
const Menu = ({ name, items }) => <button type="button" className="menu-button" aria-haspopup="menu" onClick={event => openMenu(event, items())}>{name}</button>;

function Clock() {
  const [time, setTime] = useState(() => new Date());
  useEffect(() => { const timer = setInterval(() => setTime(new Date()), 10_000); return () => clearInterval(timer); }, []);
  return <time className="clock">{time.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</time>;
}

function ProjectName() {
  const { name, dirty, inside } = S.useStore(s => ({ name: (s.nest[0]?.project || s.project).name, dirty: S.isChanged(s), inside: s.nest.length > 0 }));
  return <div className="project"><input className="project-name" value={name} disabled={inside} aria-label={t('Nome do projeto')} onChange={event => S.updateProject({ name: event.target.value }, 'nome')} onBlur={event => { if (!event.target.value.trim()) S.updateProject({ name: t('Projeto sem título') }, 'nome'); }}/>
    <button type="button" className="save-state" disabled={!dirty} title={showKeys('save')} onClick={() => run('save')}>{dirty ? t('Salvar') : t('Salvo')}</button></div>;
}
/** Shows the mode in use. A click offers the two. */
function ModeTab({ simple }) {
  const option = (mode, name, note) => [t(name), () => setSettings('editor', { mode }), { checked: simple === (mode === 'beginner'), note: t(note) }];
  return <button type="button" className="mode-tab" aria-haspopup="menu" title={t('Trocar o modo de edição')} aria-label={t('Modo de edição: {name}', { name: simple ? t('Iniciante') : t('Profissional') })}
    onClick={event => openMenu(event, [option('beginner', 'Iniciante', 'Uma etapa de cada vez, em abas'), option('pro', 'Profissional', 'Todos os painéis na tela')])}>{simple ? t('Iniciante') : t('Profissional')}<ChevronDown aria-hidden/></button>;
}

/** The same bar in both modes. In the middle goes what guides the work: the name or the steps. */
function TopBar({ simple }) {
  const settings = useSettings();
  const gear = <Tool icon={Settings} label={t('Configurações')} keys={showKeys('settings')} onClick={() => run('settings')}/>;
  return <header className="topbar">
    <div><button type="button" className="mark" aria-label={t('Voltar ao início')} title={t('Voltar ao início')} onClick={S.goHome}><img src={mark} alt=""/></button>{settings.look.gear === 'left' && gear}
      {simple ? <ProjectName/> : <nav className="menubar"><Menu name={t('Arquivo')} items={MENUS.file}/><Menu name={t('Editar')} items={MENUS.edit}/><Menu name={t('Ver')} items={() => MENUS.view(settings)}/><Menu name={t('Ferramentas')} items={MENUS.tools}/><button type="button" className="menu-button" onClick={() => run('help')}>{t('Ajuda')}</button></nav>}</div>
    {simple ? <Steps/> : <ProjectName/>}
    <div>{settings.look.clock && <Clock/>}
      <ClaudeSign/><ModeTab simple={simple}/>
      {settings.look.gear === 'right' && gear}
      {!simple && <Button kind="primary" onClick={() => run('export')}>{t('Exportar')}</Button>}</div>
  </header>;
}

// --- Beginner mode -----------------------------------------------------------------------

const STEPS = [['media', 'Mídia', Film], ['cut', 'Cortar', Scissors], ['text', 'Texto', Type], ['audio', 'Áudio', Music], ['effects', 'Efeitos', Sparkles], ['export', 'Exportar', Upload]];

/** Settings that only the professional mode can change, by name. */
const PRO = [['mask', 'máscara'], ['chroma', 'fundo verde'], ['blend', 'mesclagem'], ['curves', 'curvas'], ['hsl', 'cores por tom'], ['wheels', 'rodas de cor'], ['lut', 'LUT'], ['eq', 'equalizador'], ['curve', 'curva de velocidade'], ['inner', 'clipe composto']];
function ProNote({ clip }) {
  const names = PRO.filter(([field]) => (field === 'chroma' ? clip.chroma?.on : clip[field])).map(item => t(item[1]));
  if (clip.kf && Object.keys(clip.kf).length) names.push(t('quadros-chave'));
  if (clip.type === 'adjust') names.push(t('camada de ajuste'));
  return names.length ? <div className="pro-note"><div><b>{t('Ajuste profissional')}</b><small>{t('Este clipe usa {names}. Continua valendo aqui.', { names: names.join(', ') })}</small></div><Button onClick={() => setSettings('editor', { mode: 'pro' })}>{t('Abrir')}</Button></div> : null;
}

const block = (x, w, gone) => <rect x={x} y="6" width={w} height="12" className={gone ? 'gone' : undefined}/>;
const CURSOR = <path d="M28 1v22"/>;
/** What each cut does, drawn: the clip, the cursor and the part that goes away. */
const CUTS = [
  ['split', 'Dividir', 'Corta em dois no cursor', <>{block(2, 24)}{block(30, 24)}{CURSOR}</>],
  ['trimStart', 'Tirar o começo', 'Fica só o que vem depois do cursor', <>{block(2, 24, true)}{block(29, 25)}{CURSOR}</>],
  ['trimEnd', 'Tirar o final', 'Fica só o que vem antes do cursor', <>{block(2, 25)}{block(30, 24, true)}{CURSOR}</>],
  ['delete', 'Excluir', 'Tira o clipe selecionado', block(2, 52, true)],
];

function CutStep({ clip }) {
  const busy = S.useStore(s => s.tasks.length > 0);
  const [threshold, setThreshold] = useState(-38); const [minimum, setMinimum] = useState(0.5);
  const paced = clip && ['video', 'audio', 'compound'].includes(clip.type) && clip.freeze === undefined;
  return <div className="panel-body">
    <ul className="cuts">{CUTS.map(([id, name, about, art]) => <li key={id}><button type="button" disabled={id === 'delete' && !clip} onClick={() => run(id)}><svg viewBox="0 0 56 24" aria-hidden>{art}</svg><span><b>{t(name)}</b><small>{t(about)}</small></span></button></li>)}</ul>
    {!clip && <p className="hint">{t('Clique em um clipe na linha do tempo para ver mais opções.')}</p>}
    {paced && <Section title={t('Velocidade')}><Chips label={t('Velocidade')} value={clip.curve ? '' : clip.speed} onChange={setSpeed} options={[0.5, 1, 1.5, 2, 4].map(value => [value, `${String(value).replace('.', ',')}×`])}/><Slider label={t('Velocidade')} value={clip.curve ? 1 : clip.speed} base={1} min={0.1} max={10} step={0.05} unit="×" onChange={setSpeed}/></Section>}
    {clip && P.PICTURE.has(clip.type) && <Section title={t('Tamanho e giro')}><Transform clip={clip} simple/></Section>}
    {clip && P.PICTURE.has(clip.type) && <Turn3d clip={clip} simple/>}
    {paced && clip.type !== 'compound' && <Section title={t('Tirar partes em silêncio')} open={false}><Silences {...{ threshold, setThreshold, minimum, setMinimum, busy }}/></Section>}
  </div>;
}
/** The panel asked for from outside (command search, help) opens in its step. */
function useStepPart(panels, initial) {
  const wanted = S.useStore(s => s.wanted);
  const asked = panels.includes(wanted?.panel) ? wanted : null;
  const [state, setState] = useState(() => ({ part: asked?.panel || initial, seen: asked }));
  return [asked && asked !== state.seen ? asked.panel : state.part, part => setState({ part, seen: asked })];
}
function TextStep({ clip }) {
  const [part, setPart] = useStepPart(['text', 'captions'], clip?.caption ? 'captions' : 'text');
  return <><Chips label={t('Texto')} value={part} onChange={setPart} options={[['text', t('Títulos')], ['captions', t('Legendas')]]}/>
    {clip?.text && !clip.caption && part === 'text' ? <div className="panel-body"><TextContent clip={clip}/><TextStyle clip={clip} simple/><Section title={t('Animações')}><Animations clip={clip} simple/></Section><Turn3d clip={clip} simple/><Button className="wide" onClick={() => S.select([])}>{t('Criar outro texto')}</Button></div> : part === 'text' ? <TextPanel/> : <CaptionsPanel simple/>}</>;
}
function EffectsStep({ clip }) {
  const [part, setPart] = useStepPart(['transitions', 'filters', 'effects', 'elements'], 'transitions');
  const Body = { transitions: TransitionsPanel, filters: FiltersPanel, effects: EffectsPanel, elements: ElementsPanel }[part];
  return <><Chips label={t('Efeitos')} value={part} onChange={setPart} options={[['transitions', t('Transições')], ['filters', t('Filtros')], ['effects', t('Efeitos')], ['elements', t('Elementos')]]}/>
    <Body simple/>
    {clip && P.PICTURE.has(clip.type) && part === 'filters' && <div className="panel-body short"><Section title={t('Luz e cor')} open={false}>{['brightness', 'contrast', 'saturation', 'temperature'].map(name => <Param key={name} clip={clip} name={name} simple/>)}</Section></div>}</>;
}

function Steps() {
  const step = S.useStore(s => s.step);
  return <nav className="steps" role="tablist" aria-label={t('Etapas')}>{STEPS.map(([id, name, Icon]) => <button type="button" role="tab" key={id} aria-selected={step === id} className={cx(step === id && 'active')} onClick={() => S.setState({ step: id })}><Icon size="1.35em" aria-hidden/><span>{t(name)}</span></button>)}</nav>;
}
function StepPanel() {
  const { step, project, selection } = S.useStore(s => ({ step: s.step, project: s.project, selection: s.selection }));
  const clip = selection.length ? P.clipById(project, selection[0]) : null;
  return <aside className="step-panel panel" aria-label={t(STEPS.find(item => item[0] === step)[1])}>
    {clip && step !== 'export' && <ProNote clip={clip}/>}
    {step === 'media' && <><MediaPanel/><div className="panel-body short"><Section title={t('Formato do vídeo')}><CanvasSettings simple/></Section></div></>}
    {step === 'cut' && <CutStep clip={clip}/>}
    {step === 'text' && <TextStep key={`${clip?.id}`} clip={clip}/>}
    {step === 'audio' && <>{clip && ['video', 'audio', 'compound'].includes(clip.type) && <div className="panel-body short"><Section title={t('Som do clipe')}><Volume clip={clip} simple/></Section>{clip.type === 'audio' && <Button className="wide" onClick={() => Tools.duck(25)}>{t('Abaixar a música quando alguém fala')}</Button>}</div>}<AudioPanel/></>}
    {step === 'effects' && <EffectsStep clip={clip}/>}
    {step === 'export' && <div className="panel-body"><ExportForm simple/></div>}
  </aside>;
}

// --- Window ------------------------------------------------------------------------------

function StatusBar() {
  const { tasks, missing } = S.useStore(s => ({ tasks: s.tasks, missing: s.media.filter(item => item.missing && !item.derived).length }));
  if (!tasks.length && !missing) return null;
  return <footer className="statusbar" role="status">
    {tasks.map(task => <span className="task" key={task.id}><LoaderCircle className="spin" size="1.1em"/><span>{task.label}</span>{task.share > 0 && <><i className="bar"><b style={{ width: `${task.share * 100}%` }}/></i><small>{Math.floor(task.share * 100)}%</small></>}<button type="button" aria-label={t('Cancelar {name}', { name: task.label })} title={t('Cancelar')} onClick={task.cancel}><X size="1em"/></button></span>)}
    {missing > 0 && <button type="button" className="link" onClick={S.findMissing}>{t('{n} arquivo(s) não encontrados. Localizar', { n: missing })}</button>}
  </footer>;
}

export default function Editor() {
  const settings = useSettings();
  const simple = settings.editor.mode !== 'pro';
  const { swapPanels, monitorTop } = settings.look;
  const [sizes, setSizes] = useState(settings.layout);
  useEffect(() => { setSizes(settings.layout); }, [settings.layout]);
  // Saved only when the divider stops moving.
  useEffect(() => { if (sizes === settings.layout) return undefined; const timer = setTimeout(() => setSettings('layout', sizes), 400); return () => clearTimeout(timer); }, [sizes, settings.layout]);
  const change = name => value => setSizes(old => ({ ...old, [name]: value }));
  const [left, right] = simple ? ['step', null] : swapPanels ? ['inspector', 'library'] : ['library', 'inspector'];
  const areas = useMemo(() => {
    const upper = right ? '"left s1 monitor s2 right"' : '"left s1 monitor monitor monitor"';
    const lower = '"timeline timeline timeline timeline timeline"'; const bar = '"s3 s3 s3 s3 s3"';
    return monitorTop ? `${upper} ${bar} ${lower}` : `${lower} ${bar} ${upper}`;
  }, [right, monitorTop]);
  const room = 'minmax(0, 1fr)';
  const place = {
    gridTemplateAreas: areas,
    // In a small window both sides give room to the monitor.
    gridTemplateColumns: `max(220px, min(${sizes[left]}px, 37vw)) auto minmax(240px, 1fr) auto ${right ? `max(220px, min(${sizes[right]}px, 30vw))` : '0'}`,
    gridTemplateRows: monitorTop ? `${room} auto minmax(150px, min(62vh, ${sizes.timeline}px))` : `minmax(150px, min(62vh, ${sizes.timeline}px)) auto ${room}`,
  };
  const panel = name => (name === 'library' ? <Library/> : name === 'inspector' ? <Inspector/> : <StepPanel/>);
  return <main className={cx('editor', simple && 'simple')}>
    <TopBar simple={simple}/>
    <div className="workspace" style={place}>
      <div className="slot" style={{ gridArea: 'left' }} key="left">{panel(left)}</div>
      <Splitter key="s1" area="s1" label={t('Largura do painel')} value={sizes[left]} min={220} max={620} onChange={change(left)}/>
      <div className="slot" style={{ gridArea: 'monitor' }} key="monitor"><Monitor simple={simple}/></div>
      {right && <Splitter key="s2" area="s2" sign={-1} label={t('Largura do painel')} value={sizes[right]} min={220} max={620} onChange={change(right)}/>}
      {right && <div className="slot" style={{ gridArea: 'right' }} key="right">{panel(right)}</div>}
      <Splitter key="s3" area="s3" vertical sign={monitorTop ? -1 : 1} label={t('Altura da linha do tempo')} value={sizes.timeline} min={150} max={900} onChange={change('timeline')}/>
      <div className="slot" style={{ gridArea: 'timeline' }} key="timeline"><Timeline simple={simple}/></div>
    </div>
    <StatusBar/>
  </main>;
}
