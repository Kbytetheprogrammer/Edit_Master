// The editor window. The two modes share the same project, monitor and timeline: only the
// panels around them change, so switching keeps the selection, the cursor and the undo list.
import { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, Film, LoaderCircle, Music, Redo2, Scissors, Settings, SlidersHorizontal, Sparkles, Trash2, Type, Undo2, Upload, X } from 'lucide-react';
import * as P from '../core/project.js';
import * as S from './store.js';
import * as Tools from './tools.js';
import { menuItem, run, showKeys } from './commands.js';
import { setSettings, useSettings } from './settings.js';
import { Button, Chips, Section, Slider, Splitter, Tool, cx, openMenu } from './kit.jsx';
import Library, { AudioPanel, CaptionsPanel, EffectsPanel, ElementsPanel, FiltersPanel, MediaPanel, TextPanel, TransitionsPanel } from './Library.jsx';
import Inspector, { Animations, CanvasSettings, Param, Silences, TextContent, TextStyle, Transform, TransitionSettings, Volume, setSpeed } from './Inspector.jsx';
import Monitor from './Monitor.jsx';
import Timeline from './Timeline.jsx';
import { ExportForm } from './Export.jsx';
import { t } from './text.js';

const MENUS = {
  file: () => [menuItem('new'), menuItem('open'), menuItem('import'), null, menuItem('save'), menuItem('saveAs'), [t('Versões anteriores'), () => S.openPanel('versions'), { disabled: !S.getState().filePath }], [t('Salvar como modelo'), () => S.openPanel('template')], null, menuItem('export'), [t('Voltar ao início'), S.goHome]],
  edit: () => [menuItem('undo'), menuItem('redo'), null, menuItem('cut'), menuItem('copy'), menuItem('paste'), menuItem('pasteStyle'), menuItem('duplicate'), menuItem('delete'), menuItem('rippleDelete'), null, menuItem('selectAll'), menuItem('group'), menuItem('ungroup'), menuItem('compound'), null, menuItem('marker'), menuItem('rangeFrom'), menuItem('rangeTo'), menuItem('rangeClear')],
  view: settings => [menuItem('snap', { checked: settings.editor.snap }), menuItem('magnet', { checked: S.getState().project.magnet }), menuItem('guides', { checked: settings.editor.guides }), null, menuItem('zoomIn'), menuItem('zoomOut'), menuItem('zoomFit'), menuItem('fullscreen'), null, menuItem('mode'), menuItem('settings')],
  tools: () => [['AI Hub', () => S.openPanel('ai')], ['Media Hub', () => S.openPanel('stock')], ['YouTube', () => S.openPanel('youtube')]],
};
const Menu = ({ name, items }) => <button type="button" className="menu-button" aria-haspopup="menu" onClick={event => openMenu(event, items())}>{name}</button>;

function Clock() {
  const [time, setTime] = useState(() => new Date());
  useEffect(() => { const timer = setInterval(() => setTime(new Date()), 10_000); return () => clearInterval(timer); }, []);
  return <time className="clock">{time.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</time>;
}

function TopBar({ simple }) {
  const { name, dirty, past, future } = S.useStore(s => ({ name: s.project.name, dirty: s.savedAs !== s.project, past: s.past.length, future: s.future.length }));
  const settings = useSettings();
  return <header className="topbar">
    <Tool icon={ArrowLeft} label={t('Voltar ao início')} onClick={S.goHome}/>
    {simple ? <><Button onClick={() => run('save')} title={showKeys('save')}>{t('Salvar')}</Button><Tool icon={Undo2} label={t('Desfazer')} keys={showKeys('undo')} disabled={!past} onClick={() => run('undo')}/><Tool icon={Redo2} label={t('Refazer')} keys={showKeys('redo')} disabled={!future} onClick={() => run('redo')}/></>
      : <nav className="menubar"><Menu name={t('Arquivo')} items={MENUS.file}/><Menu name={t('Editar')} items={MENUS.edit}/><Menu name={t('Ver')} items={() => MENUS.view(settings)}/><Menu name={t('Ferramentas')} items={MENUS.tools}/><button type="button" className="menu-button" onClick={() => run('help')}>{t('Ajuda')}</button></nav>}
    <input className="project-name" value={name} aria-label={t('Nome do projeto')} onChange={event => S.updateProject({ name: event.target.value }, 'nome')} onBlur={event => { if (!event.target.value.trim()) S.updateProject({ name: t('Projeto sem título') }, 'nome'); }}/>
    <i className={cx('dot', dirty && 'on')} title={dirty ? t('Há mudanças não salvas') : t('Tudo salvo')}/>
    <span className="grow"/>
    {settings.look.clock && <Clock/>}
    <Chips label={t('Modo de edição')} value={simple ? 'beginner' : 'pro'} onChange={mode => setSettings('editor', { mode })} options={[['beginner', t('Iniciante')], ['pro', t('Profissional')]]}/>
    <Tool icon={Settings} label={t('Configurações')} keys={showKeys('settings')} onClick={() => run('settings')}/>
    <Button kind="primary" icon={Upload} onClick={() => (simple ? S.setState({ step: 'export' }) : run('export'))}>{t('Exportar')}</Button>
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
  return names.length ? <div className="pro-note"><SlidersHorizontal size="1.2em" aria-hidden/><div><b>{t('Ajuste profissional')}</b><small>{t('Este clipe usa {names}. Continua valendo aqui.', { names: names.join(', ') })}</small></div><Button onClick={() => setSettings('editor', { mode: 'pro' })}>{t('Abrir')}</Button></div> : null;
}

function CutStep({ clip }) {
  const busy = S.useStore(s => s.tasks.length > 0);
  const [threshold, setThreshold] = useState(-38); const [minimum, setMinimum] = useState(0.5);
  const paced = clip && ['video', 'audio', 'compound'].includes(clip.type) && clip.freeze === undefined;
  return <div className="panel-body">
    <div className="big-buttons"><Button icon={Scissors} onClick={() => run('split')}>{t('Dividir no cursor')}</Button><Button onClick={() => run('trimStart')}>{t('Cortar o que vem antes')}</Button><Button onClick={() => run('trimEnd')}>{t('Cortar o que vem depois')}</Button><Button icon={Trash2} disabled={!clip} onClick={() => run('delete')}>{t('Excluir')}</Button></div>
    {!clip && <p className="hint">{t('Clique em um clipe na linha do tempo para ver mais opções.')}</p>}
    {paced && <Section title={t('Velocidade')}><Chips label={t('Velocidade')} value={clip.curve ? '' : clip.speed} onChange={setSpeed} options={[0.5, 1, 1.5, 2, 4].map(value => [value, `${String(value).replace('.', ',')}×`])}/><Slider label={t('Velocidade')} value={clip.curve ? 1 : clip.speed} base={1} min={0.1} max={10} step={0.05} unit="×" onChange={setSpeed}/></Section>}
    {clip && P.PICTURE.has(clip.type) && <Section title={t('Tamanho e giro')}><Transform clip={clip} simple/></Section>}
    {paced && clip.type !== 'compound' && <Section title={t('Tirar partes em silêncio')} open={false}><Silences {...{ threshold, setThreshold, minimum, setMinimum, busy }}/></Section>}
  </div>;
}
function TextStep({ clip }) {
  const [part, setPart] = useState(clip?.caption ? 'captions' : 'text');
  return <><Chips label={t('Texto')} value={part} onChange={setPart} options={[['text', t('Títulos')], ['captions', t('Legendas')]]}/>
    {clip?.text && !clip.caption && part === 'text' ? <div className="panel-body"><TextContent clip={clip}/><TextStyle clip={clip} simple/><Section title={t('Animações')}><Animations clip={clip} simple/></Section><Button className="wide" onClick={() => S.select([])}>{t('Criar outro texto')}</Button></div> : part === 'text' ? <TextPanel/> : <CaptionsPanel simple/>}</>;
}
function EffectsStep({ clip, joint }) {
  const [part, setPart] = useState('transitions');
  const Body = { transitions: TransitionsPanel, filters: FiltersPanel, effects: EffectsPanel, elements: ElementsPanel }[part];
  return <><Chips label={t('Efeitos')} value={part} onChange={setPart} options={[['transitions', t('Transições')], ['filters', t('Filtros')], ['effects', t('Efeitos')], ['elements', t('Elementos')]]}/>
    {joint?.transition && part === 'transitions' && <div className="panel-body short"><TransitionSettings clip={joint}/></div>}
    <Body simple/>
    {clip && P.PICTURE.has(clip.type) && part === 'filters' && <div className="panel-body short"><Section title={t('Luz e cor')} open={false}>{['brightness', 'contrast', 'saturation', 'temperature'].map(name => <Param key={name} clip={clip} name={name} simple/>)}</Section></div>}</>;
}

function Steps() {
  const step = S.useStore(s => s.step);
  return <nav className="steps" role="tablist" aria-label={t('Etapas')}>{STEPS.map(([id, name, Icon], index) => <button type="button" role="tab" key={id} aria-selected={step === id} className={cx(step === id && 'active')} onClick={() => S.setState({ step: id })}><i>{index + 1}</i><Icon size="1.25em" aria-hidden/><span>{t(name)}</span></button>)}</nav>;
}
function StepPanel() {
  const { step, project, selection, transition } = S.useStore(s => ({ step: s.step, project: s.project, selection: s.selection, transition: s.transition }));
  const clip = selection.length ? P.clipById(project, selection[0]) : null;
  const joint = transition ? P.clipById(project, transition) : null;
  return <aside className="step-panel panel" aria-label={t(STEPS.find(item => item[0] === step)[1])}>
    {clip && step !== 'export' && <ProNote clip={clip}/>}
    {step === 'media' && <><MediaPanel/><div className="panel-body short"><Section title={t('Formato do vídeo')}><CanvasSettings simple/></Section></div></>}
    {step === 'cut' && <CutStep clip={clip}/>}
    {step === 'text' && <TextStep key={`${clip?.id}`} clip={clip}/>}
    {step === 'audio' && <>{clip && ['video', 'audio', 'compound'].includes(clip.type) && <div className="panel-body short"><Section title={t('Som do clipe')}><Volume clip={clip} simple/></Section>{clip.type === 'audio' && <Button className="wide" onClick={() => Tools.duck(25)}>{t('Abaixar a música quando alguém fala')}</Button>}</div>}<AudioPanel/></>}
    {step === 'effects' && <EffectsStep clip={clip} joint={joint}/>}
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
    gridTemplateColumns: `minmax(220px, ${sizes[left]}px) auto minmax(240px, 1fr) auto ${right ? `minmax(220px, ${sizes[right]}px)` : '0'}`,
    gridTemplateRows: monitorTop ? `${room} auto minmax(150px, min(62vh, ${sizes.timeline}px))` : `minmax(150px, min(62vh, ${sizes.timeline}px)) auto ${room}`,
  };
  const panel = name => (name === 'library' ? <Library/> : name === 'inspector' ? <Inspector/> : <StepPanel/>);
  return <main className={cx('editor', simple && 'simple')}>
    <TopBar simple={simple}/>
    {simple && <Steps/>}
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
