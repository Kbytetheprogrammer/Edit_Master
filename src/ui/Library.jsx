import { useEffect, useMemo, useRef, useState } from 'react';
import { AudioLines, Blend, Captions, FileWarning, Film, Folder, Image as ImageIcon, Layers, LoaderCircle, Mic, Music, Plus, Search, Shapes, SlidersHorizontal, Sparkles, Square, Trash2, Type, Upload, Volume2, Wand2 } from 'lucide-react';
import { CAPTION_STYLES, EFFECTS, FILTERS, LAYOUTS, SHAPES, STICKERS, TEXT_STYLES, TRANSITIONS } from '../core/catalog.js';
import * as P from '../core/project.js';
import * as C from '../core/captions.js';
import { formatTime } from '../core/time.js';
import { onThumbnail, thumbnail } from '../engine/thumbs.js';
import { shapePath } from '../engine/drawing.js';
import { engine } from '../api.js';
import * as S from './store.js';
import * as Tools from './tools.js';
import { run, showKeys } from './commands.js';
import { useSettings } from './settings.js';
import { Button, Chips, Color, Empty, Section, Select, Slider, Toggle, Row, Tool, cx, dragOut, openMenu } from './kit.jsx';
import { applyFilter, applyLayout, applyTransition, insertPayload, longest, playAround, toggleEffect } from './payload.js';
import { paint, paintText, refreshSample } from './previews.js';
import { t } from './text.js';

// --- Media -------------------------------------------------------------------------------

function MediaPicture({ media }) {
  const canvas = useRef(null);
  const [, redraw] = useState(0);
  useEffect(() => (media.type === 'audio' || media.missing ? undefined : onThumbnail(media.path, () => redraw(value => value + 1))), [media]);
  useEffect(() => {
    const picture = canvas.current && thumbnail(media, Math.min(1, (media.duration || 0) / 3), 1);
    if (!picture) return;
    canvas.current.width = 200; canvas.current.height = 112;
    const fit = Math.min(200 / picture.width, 112 / picture.height);
    canvas.current.getContext('2d').drawImage(picture, (200 - picture.width * fit) / 2, (112 - picture.height * fit) / 2, picture.width * fit, picture.height * fit);
  });
  if (media.missing) return <FileWarning size="1.8em"/>;
  if (media.loading) return <LoaderCircle size="1.6em" className="spin"/>;
  if (media.type === 'audio') return <Music size="1.8em"/>;
  return <canvas ref={canvas}/>;
}

function MediaCard({ media, used }) {
  const Icon = { video: Film, audio: AudioLines, image: ImageIcon }[media.type];
  const menu = event => openMenu(event, [
    [t('Colocar na linha do tempo'), () => insertPayload({ kind: 'media', ids: [media.id] }), { disabled: media.missing }],
    [media.missing ? t('Localizar arquivo') : t('Trocar arquivo'), () => S.replaceMedia(media.id)],
    media.type === 'video' && !media.proxyPath ? [t('Criar prévia leve'), () => S.lighten(media, true), { disabled: media.missing }] : undefined,
    null, [t('Tirar da biblioteca'), () => S.removeMedia([media.id]), { danger: true }],
  ]);
  const details = [media.duration > 0 && formatTime(media.duration), media.width && media.type !== 'audio' && `${media.width}×${media.height}`].filter(Boolean).join(' · ');
  return <div className={cx('media-card', media.missing && 'missing')} title={`${media.name}\n${media.path}`} onContextMenu={menu} tabIndex={0} role="button" aria-label={media.name} onPointerDown={event => { if (!media.missing && !media.loading) dragOut(event, { kind: 'media', ids: [media.id] }, media.name); }}
    onDoubleClick={() => (media.missing ? S.replaceMedia(media.id) : insertPayload({ kind: 'media', ids: [media.id] }))} onKeyDown={event => { if (event.key === 'Enter') insertPayload({ kind: 'media', ids: [media.id] }); }}>
    <div className="media-picture"><MediaPicture media={media}/>{details && <small>{details}</small>}{used && <em>{t('Em uso')}</em>}
      {!media.missing && !media.loading && <button type="button" className="add" aria-label={t('Colocar na linha do tempo')} title={t('Colocar na linha do tempo')} onClick={() => insertPayload({ kind: 'media', ids: [media.id] })}><Plus size="1.2em"/></button>}</div>
    <span><Icon size="1em"/>{media.name}</span>
  </div>;
}

export function MediaPanel({ only }) {
  const { media, project } = S.useStore(s => ({ media: s.media, project: s.project }));
  const [search, setSearch] = useState(''); const [filter, setFilter] = useState('');
  const used = useMemo(() => P.usedMedia(project), [project]);
  const own = media.filter(item => !item.derived && (!only || item.type === only));
  const list = own.filter(item => (!filter || item.type === filter) && item.name.toLowerCase().includes(search.toLowerCase()));
  const missing = own.filter(item => item.missing).length;
  return <div className="panel-body">
    <Button kind="primary wide" icon={Upload} title={showKeys('import')} onClick={() => run('import')}>{only === 'audio' ? t('Importar som') : t('Importar mídia')}</Button>
    {missing > 0 && <div className="warning"><FileWarning size="1.2em"/><span>{t('{n} arquivo(s) não foram encontrados.', { n: missing })}</span><Button onClick={S.findMissing}>{t('Procurar em uma pasta')}</Button></div>}
    {own.length > 4 && <label className="search"><Search size="1em"/><input value={search} onChange={event => setSearch(event.target.value)} placeholder={t('Procurar')} aria-label={t('Procurar mídia')}/></label>}
    {own.length > 4 && !only && <Chips label={t('Tipo')} value={filter} onChange={setFilter} options={[['', t('Tudo')], ['video', t('Vídeos')], ['audio', t('Sons')], ['image', t('Imagens')]]}/>}
    {own.length ? <div className="media-grid">{list.map(item => <MediaCard key={item.id} media={item} used={used.has(item.id)}/>)}</div>
      : only === 'audio' ? <p className="hint">{t('Os sons importados e baixados aparecem aqui.')}</p> : <Empty icon={Folder} title={t('A biblioteca está vazia')}>{t('Importe vídeos, sons e imagens ou solte os arquivos nesta janela.')}</Empty>}
  </div>;
}

// --- Text --------------------------------------------------------------------------------

function TextTile({ style, name, onAdd, payload, active }) {
  const canvas = useRef(null);
  useEffect(() => { paintText(canvas.current, style, t('Seu texto')); }, [style]);
  return <div role="button" tabIndex={0} className={cx('tile text-tile', active && 'active')} title={t(name)} onPointerDown={event => (payload ? dragOut(event, payload, t(name), onAdd) : event.button === 0 && onAdd())} onKeyDown={event => { if (event.key === 'Enter') onAdd(); }}><canvas ref={canvas}/><span>{t(name)}</span></div>;
}
export function TextPanel() {
  return <div className="panel-body"><Button kind="primary wide" icon={Type} onClick={() => insertPayload({ kind: 'text', style: 'simples' })}>{t('Adicionar texto')}</Button>
    <h3>{t('Modelos')}</h3><div className="tiles">{TEXT_STYLES.map(([id, name, style]) => <TextTile key={id} style={style} name={name} payload={{ kind: 'text', style: id }} onAdd={() => insertPayload({ kind: 'text', style: id })}/>)}</div></div>;
}

// --- Sound -------------------------------------------------------------------------------

function Recorder() {
  const [state, setState] = useState('idle'); const [count, setCount] = useState(0);
  const stop = useRef(null); const level = useRef(null);
  useEffect(() => () => { stop.current?.(false); }, []);
  useEffect(() => { if (state !== 'recording') return undefined; const began = Date.now(); const timer = setInterval(() => setCount((Date.now() - began) / 1000), 200); return () => clearInterval(timer); }, [state]);
  const begin = async () => {
    setState('waiting'); setCount(0);
    try { stop.current = await Tools.startRecording(value => { if (level.current) level.current.style.transform = `scaleX(${Math.min(1, value * 1.4)})`; }); setState('recording'); S.getPlayer()?.setVolume(0); S.getPlayer()?.play(); }
    catch (error) { setState('idle'); S.fail(t('Não foi possível usar o microfone.'), error); }
  };
  const end = async () => { S.getPlayer()?.pause(); S.getPlayer()?.setVolume(1); setState('idle'); const finish = stop.current; stop.current = null; await finish?.(); };
  return state === 'recording'
    ? <div className="recorder"><i className="level"><b ref={level}/></i><span>{formatTime(count)}</span><Button kind="danger" icon={Square} onClick={end}>{t('Parar')}</Button></div>
    : <Button icon={Mic} className="wide" disabled={state === 'waiting'} onClick={begin}>{t('Gravar narração')}</Button>;
}
function Speech() {
  const [text, setText] = useState(''); const [voices, setVoices] = useState(null); const [voice, setVoice] = useState(''); const [rate, setRate] = useState(0); const [busy, setBusy] = useState(false);
  useEffect(() => { engine('voices').then(list => { setVoices(list); setVoice(list.find(item => item.language.startsWith('pt'))?.name || list[0]?.name || ''); }).catch(() => setVoices([])); }, []);
  if (voices && !voices.length) return <p className="hint">{t('Nenhuma voz instalada. No Windows: Configurações › Hora e idioma › Fala.')}</p>;
  return <>
    <textarea rows={3} value={text} onChange={event => setText(event.target.value)} placeholder={t('Escreva o que será falado')} aria-label={t('Escreva o que será falado')}/>
    <Select label={t('Voz')} value={voice} onChange={setVoice} options={(voices || []).map(item => [item.name, `${item.name} (${item.language})`])}/>
    <Slider label={t('Ritmo')} value={rate} min={-10} max={10} onChange={setRate}/>
    <Button kind="primary" icon={Volume2} disabled={!text.trim() || busy || !voices} onClick={async () => { setBusy(true); if (await Tools.speak(text, voice, rate)) setText(''); setBusy(false); }}>{t('Gerar fala')}</Button>
  </>;
}
export function AudioPanel() {
  return <div className="panel-body"><Recorder/>
    <Section title={t('Texto para fala')} open={false}><Speech/></Section>
    <Button icon={Music} className="wide" onClick={() => S.openPanel('stock')}>{t('Buscar sons gratuitos')}</Button>
    <h3>{t('Sons do projeto')}</h3><MediaPanel only="audio"/></div>;
}

// --- Elements ----------------------------------------------------------------------------

function ShapeTile({ kind, name }) {
  const canvas = useRef(null);
  useEffect(() => { const c = canvas.current.getContext('2d'); canvas.current.width = 72; canvas.current.height = 72; c.fillStyle = getComputedStyle(canvas.current).color; const flat = kind === 'line' || kind.startsWith('arrow'); shapePath(c, kind, 8, flat ? 22 : 8, 56, flat ? 28 : 56); c.fill(); }, [kind]);
  return <button type="button" className="tile square" title={t(name)} aria-label={t(name)} onClick={() => insertPayload({ kind: 'shape', id: kind })}><canvas ref={canvas}/></button>;
}
export function ElementsPanel({ simple }) {
  return <div className="panel-body">
    <Section title={t('Figurinhas')}><div className="stickers">{STICKERS.map(symbol => <button type="button" key={symbol} aria-label={symbol} onClick={() => insertPayload({ kind: 'sticker', symbol })}>{symbol}</button>)}</div>
      <Button icon={Upload} onClick={async () => { const items = await S.importFiles(); if (items.length) insertPayload({ kind: 'media', ids: items.map(item => item.id) }); }}>{t('Usar uma imagem ou GIF')}</Button></Section>
    <Section title={t('Formas e setas')}><div className="tiles small">{SHAPES.map(([id, name]) => <ShapeTile key={id} kind={id} name={name}/>)}</div></Section>
    <Section title={t('Telas divididas')}><p className="hint">{t('Selecione dois ou mais clipes e escolha o desenho.')}</p><div className="tiles small">{LAYOUTS.map(([id, name, cells]) => <button type="button" key={id} className="tile layout" title={t(name)} aria-label={t(name)} onClick={() => applyLayout(id)}><svg viewBox="0 0 160 90">{cells.map(([x, y, w, h], index) => <rect key={index} x={x * 160 + 2} y={y * 90 + 2} width={w * 160 - 4} height={h * 90 - 4} rx="4"/>)}</svg></button>)}</div></Section>
    {!simple && <Button icon={Layers} className="wide" onClick={() => insertPayload({ kind: 'adjust' })}>{t('Camada de ajuste')}</Button>}
  </div>;
}

// --- Effects, filters and transitions ----------------------------------------------------

let turn = Promise.resolve();
/** Tile drawn with the real effect. It moves only while the pointer is over it. */
function EffectTile({ kind, id, name, active, onPick, sample }) {
  const canvas = useRef(null); const frame = useRef(0);
  const settings = useSettings();
  useEffect(() => {
    let alive = true;
    // One at a time, leaving the interface free between them.
    turn = turn.then(() => new Promise(resolve => setTimeout(() => { if (alive && canvas.current) { try { paint(canvas.current, kind, id); } catch { /* the monitor already reported it */ } } resolve(); }, 0)));
    return () => { alive = false; cancelAnimationFrame(frame.current); };
  }, [kind, id, sample]);
  const enter = () => { if (!settings.look.animations) return; const began = performance.now(); const next = now => { if (!canvas.current) return; paint(canvas.current, kind, id, ((now - began) / 1400) % 1); frame.current = requestAnimationFrame(next); }; frame.current = requestAnimationFrame(next); };
  const leave = () => { cancelAnimationFrame(frame.current); if (canvas.current) paint(canvas.current, kind, id); };
  return <div role="button" tabIndex={0} className={cx('tile', active && 'active')} aria-pressed={active} title={t(name)} onPointerEnter={enter} onPointerLeave={leave} onPointerDown={event => dragOut(event, { kind, id }, t(name), () => onPick(id))} onKeyDown={event => { if (event.key === 'Enter') onPick(id); }}><canvas ref={canvas}/><span>{t(name)}</span></div>;
}
function useSample() { const [sample, setSample] = useState(0); useEffect(() => { refreshSample(); setSample(1); }, []); return sample; }

export function TransitionsPanel() {
  const { transition, project } = S.useStore(s => ({ transition: s.transition, project: s.project }));
  const sample = useSample();
  const clip = transition ? P.clipById(project, transition) : null;
  const { transitionSeconds } = useSettings().editor;
  const seconds = clip?.transition?.d ?? transitionSeconds;
  return <div className="panel-body">
    <Slider label={t('Duração')} value={seconds} base={transitionSeconds} min={0.1} max={clip ? Math.max(0.2, Math.min(4, longest(project, clip))) : 3} step={0.05} unit=" s" disabled={!clip?.transition} onChange={value => applyTransition(null, { seconds: value })}/>
    <div className="buttons"><Button disabled={!clip?.transition} onClick={() => applyTransition(clip.transition.id, { all: true, seconds })}>{t('Usar em todos os cortes')}</Button><Button disabled={!clip?.transition} onClick={() => S.remove()} icon={Trash2} aria-label={t('Remover')} title={t('Remover')}/></div>
    <p className="hint">{t('Passe o mouse para ver. O clique aplica no corte mais perto do cursor.')}</p>
    <div className="tiles">{TRANSITIONS.map(([id, name]) => <EffectTile key={id} kind="transition" id={id} name={name} sample={sample} active={clip?.transition?.id === id} onPick={value => { const target = applyTransition(value); if (target) playAround(P.clipById(S.getState().project, target.id)); }}/>)}</div>
  </div>;
}
const firstPicture = s => P.clipById(s.project, s.selection.find(id => { const clip = P.clipById(s.project, id); return clip && clip.type !== 'audio'; }));
export function EffectsPanel() {
  const clip = S.useStore(firstPicture); const sample = useSample();
  return <div className="panel-body"><p className="hint">{clip ? t('O clique liga ou desliga no clipe selecionado.') : t('Sem seleção, o efeito vai para o clipe sob o cursor.')}</p>
    <div className="tiles">{EFFECTS.map(([id, name]) => <EffectTile key={id} kind="effect" id={id} name={name} sample={sample} active={clip?.fx?.some(effect => effect.id === id)} onPick={toggleEffect}/>)}</div></div>;
}
export function FiltersPanel() {
  const clip = S.useStore(firstPicture); const sample = useSample();
  return <div className="panel-body">
    {clip?.filter && <Slider label={t('Intensidade')} value={clip.filter.amount} base={100} min={0} max={100} unit="%" onChange={amount => S.update({ filter: { ...clip.filter, amount } }, { key: 'filtro' })}/>}
    {clip?.filter && <Button onClick={() => applyFilter(null)}>{t('Sem filtro')}</Button>}
    <div className="tiles">{FILTERS.map(([id, name]) => <EffectTile key={id} kind="filter" id={id} name={name} sample={sample} active={clip?.filter?.id === id} onPick={applyFilter}/>)}</div></div>;
}

// --- Captions ----------------------------------------------------------------------------

const LANGUAGES = [['auto', 'Detectar idioma'], ['pt', 'Português'], ['en', 'Inglês'], ['es', 'Espanhol'], ['fr', 'Francês'], ['it', 'Italiano'], ['de', 'Alemão'], ['ja', 'Japonês']];

/** Edit the video by editing what was said. */
function Transcript({ project }) {
  const [marked, setMarked] = useState(null);
  const clips = project.clips.filter(clip => (clip.type === 'video' || clip.type === 'audio') && !clip.muted && !clip.original?.steps.reverse && project.words[clip.original?.mediaId || clip.mediaId]).sort((a, b) => a.start - b.start);
  const parts = clips.map(clip => { const id = clip.original?.mediaId || clip.mediaId; const clock = C.originalClock(clip, id); return { clip, clock, words: project.words[id].filter(word => clock.from((word.s + word.e) / 2) > clip.in && clock.from((word.s + word.e) / 2) < clip.out) }; });
  const span = marked && [Math.min(marked.from, marked.to), Math.max(marked.from, marked.to)];
  const seek = (part, word) => S.getPlayer()?.seek(part.clip.start + S.localAt(part.clip, S.clamp(part.clock.from(word.s), part.clip.in, part.clip.out)) + 0.01);
  if (!parts.some(part => part.words.length)) return <p className="hint">{t('Transcreva primeiro para cortar o vídeo pelo texto.')}</p>;
  const cutMarked = () => { const words = parts.find(part => part.clip.id === marked.clip).words; Tools.cutWords(marked.clip, [[words[span[0]].s, words[span[1]].e]]); setMarked(null); };
  return <div className="transcript">{parts.map(part => <p key={part.clip.id}>{part.words.map((word, index) => <span key={index} className={cx(marked?.clip === part.clip.id && index >= span[0] && index <= span[1] && 'marked')}
    onPointerDown={() => { setMarked({ clip: part.clip.id, from: index, to: index }); seek(part, word); }} onPointerEnter={event => { if (event.buttons === 1 && marked?.clip === part.clip.id) setMarked({ ...marked, to: index }); }}>{word.w} </span>)}</p>)}
    <Button kind="danger" icon={Trash2} disabled={!marked} onClick={cutMarked}>{t('Cortar o trecho marcado')}</Button></div>;
}

export function CaptionsPanel({ simple }) {
  const { project, busy } = S.useStore(s => ({ project: s.project, busy: s.tasks.length > 0 }));
  const [language, setLanguage] = useState('auto');
  const captions = C.captionsOf(project);
  const look = Tools.captionLook();
  const mark = look.mark || null;
  return <div className="panel-body">
    <Select label={t('Idioma da fala')} value={language} onChange={setLanguage} options={LANGUAGES.map(([id, name]) => [id, t(name)])}/>
    <Button kind="primary wide" icon={Wand2} disabled={busy} onClick={() => Tools.autoCaptions(language)}>{t('Gerar legendas automáticas')}</Button>
    <div className="buttons"><Button icon={Upload} onClick={() => Tools.importSrt()}>{t('Abrir SRT')}</Button><Button disabled={!captions.length} onClick={event => openMenu(event, [[t('Salvar legenda'), () => Tools.exportSrt()], [t('Salvar segundo idioma'), () => Tools.exportSrt(true), { disabled: !captions.some(clip => clip.text.second) }]])}>{t('Salvar SRT')}</Button></div>
    <Section title={t('Estilo')}><div className="tiles">{CAPTION_STYLES.map(([id, name, style]) => <TextTile key={id} style={style} name={name} onAdd={() => Tools.setCaptionLook(style)}/>)}</div>
      <Slider label={t('Tamanho')} value={look.size} base={6.2} min={2} max={20} step={0.1} onChange={size => Tools.setCaptionLook({ size })}/>
      <Slider label={t('Altura')} value={project.captionPlace?.y ?? 36} base={36} min={-45} max={45} step={0.5} onChange={y => Tools.setCaptionLook({}, { y })}/>
      <Row label={t('Cor')}><Color label={t('Cor')} value={look.color} onChange={color => Tools.setCaptionLook({ color })}/></Row>
      <Row label={t('Destacar a palavra falada')}><Toggle label={t('Destacar a palavra falada')} value={Boolean(mark)} onChange={on => Tools.setCaptionLook({ mark: on ? { mode: 'color', color: '#ffd60a' } : null })}/></Row>
      {mark && <Row label={t('Destaque')}><Select label={t('Destaque')} value={mark.mode} onChange={mode => Tools.setCaptionLook({ mark: { ...mark, mode } })} options={[['color', t('Cor')], ['box', t('Caixa')], ['reveal', t('Surgir')]]}/><Color label={t('Cor do destaque')} value={mark.color} onChange={color => Tools.setCaptionLook({ mark: { ...mark, color } })}/></Row>}
    </Section>
    {!simple && <Section title={t('Segundo idioma')} open={false}><p className="hint">{t('Traduza no AI Hub ou abra um SRT traduzido: ele entra embaixo da legenda.')}</p><div className="buttons"><Button icon={Upload} disabled={!captions.length} onClick={() => Tools.importSrt(true)}>{t('Abrir SRT traduzido')}</Button><Button icon={Sparkles} onClick={() => S.openPanel('ai')}>AI Hub</Button></div></Section>}
    {!simple && <Section title={t('Cortar pelo texto da fala')} open={false}><Button disabled={busy} onClick={() => Tools.autoCaptions(language, { onlyWords: true })}>{t('Transcrever sem criar legendas')}</Button><Transcript project={project}/></Section>}
    <Section title={t('Legendas ({n})', { n: captions.length })}>{captions.length ? <ul className="caption-list">{captions.map(clip => <li key={clip.id}><button type="button" onClick={() => { S.select([clip.id]); S.getPlayer()?.seek(clip.start + 0.01); }}>{formatTime(clip.start)}</button>
      <div><textarea rows={1} value={clip.text.content} aria-label={t('Texto da legenda')} onChange={event => { const content = event.target.value; S.edit(current => P.updateClips(current, [clip.id], old => ({ text: { ...old.text, content, words: old.text.words?.length === content.split(/\s+/).filter(Boolean).length ? old.text.words : undefined } })), { key: `cue:${clip.id}` }); }}/>{clip.text.second && <small>{clip.text.second}</small>}</div>
      <Tool icon={Trash2} label={t('Excluir')} onClick={() => S.edit(current => P.removeClips(current, [clip.id]))}/></li>)}</ul> : <p className="hint">{t('Nenhuma legenda ainda.')}</p>}</Section>
  </div>;
}

export const PANELS = [
  ['media', 'Mídia', Film, MediaPanel], ['text', 'Texto', Type, TextPanel], ['audio', 'Áudio', Music, AudioPanel], ['captions', 'Legendas', Captions, CaptionsPanel], ['elements', 'Elementos', Shapes, ElementsPanel],
  ['transitions', 'Transições', Blend, TransitionsPanel], ['effects', 'Efeitos', Sparkles, EffectsPanel], ['filters', 'Filtros', SlidersHorizontal, FiltersPanel],
];
export default function Library() {
  const active = S.useStore(s => s.panel);
  const { buttonLabels } = useSettings().look;
  const [, name, , Body] = PANELS.find(panel => panel[0] === active) || PANELS[0];
  return <aside className="library panel" aria-label={t('Biblioteca')}>
    <nav className={cx('rail', !buttonLabels && 'bare')} role="tablist" aria-orientation="vertical">{PANELS.map(([id, label, Icon]) => <button type="button" role="tab" key={id} aria-selected={active === id} title={t(label)} className={cx(active === id && 'active')} onClick={() => S.setState({ panel: id })}><Icon size="1.35em" aria-hidden/><span>{t(label)}</span></button>)}</nav>
    <div className="library-main"><h2>{t(name)}</h2><Body/></div>
  </aside>;
}
