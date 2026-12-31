import { useEffect, useMemo, useRef, useState } from 'react';
import { Blend, BookmarkPlus, Captions, Eraser, FileWarning, Film, Folder, FolderInput, LoaderCircle, Mic, Music, Plus, ScanFace, Search, Shapes, SlidersHorizontal, Sparkles, Square, SquareDashed, Trash2, Type, Video, Volume2 } from 'lucide-react';
import { CAPTION_STYLES, EFFECTS, FILTERS, LAYOUTS, SHAPES, STICKERS, TEXT_STYLES, TRANSITIONS } from '../core/catalog.js';
import * as P from '../core/project.js';
import * as C from '../core/captions.js';
import { COVERS } from '../core/censor.js';
import { ownItems } from '../core/own.js';
import { formatTime } from '../core/time.js';
import { onThumbnail, thumbnail } from '../engine/thumbs.js';
import { shapePath } from '../engine/drawing.js';
import { engine } from '../api.js';
import { AnimationsPart } from './CodeClips.jsx';
import * as S from './store.js';
import * as Tools from './tools.js';
import { chooseOwn, dropOwn, keepClip, loadOwn, saveOwn } from './own.js';
import { run, showKeys } from './commands.js';
import { useSettings } from './settings.js';
import { Button, Chips, Color, Empty, Select, Slider, Toggle, Row, Tool, cx, dragOut, openMenu } from './kit.jsx';
import { applyFilter, applyLayout, applyTransition, insertPayload, longest, newProgressBar, playAround, toggleEffect } from './payload.js';
import { Captioner, Translator } from './Captioning.jsx';
import { paint, paintText, refreshSample } from './previews.js';
import Memes, { drawOver, keepPictures } from './Memes.jsx';
import Gifs from './Gifs.jsx';
import BrandPanel from './Brand.jsx';
import Highlights from './Highlights.jsx';
import { SoundLibrary } from './Sounds.jsx';
import { FILLER_PROMPT, findFillers } from '../core/fillers.js';
import { getLanguage, t } from './text.js';

/** A panel with its own index on the left: the parts of the subject, one at a time. */
function Split({ options, value, onChange, foot = [], label, children }) {
  return <div className="split"><nav className="split-index" role="tablist" aria-orientation="vertical" aria-label={label}>{options.map(([id, name]) => <button type="button" role="tab" key={id} aria-selected={value === id} className={cx(value === id && 'active')} onClick={() => onChange(id)}>{t(name)}</button>)}
    {foot.map(([name, open]) => <button type="button" key={name} className="outside" onClick={open}>{t(name)}</button>)}</nav>
    <div className="panel-body" key={value}>{children}</div></div>;
}
const groupOf = (groups, id) => groups.find(group => group[0] === id)?.[2];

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
  const menu = event => openMenu(event, [
    [t('Colocar na linha do tempo'), () => insertPayload({ kind: 'media', ids: [media.id] }), { disabled: media.missing }],
    [media.missing ? t('Localizar arquivo') : t('Trocar arquivo'), () => S.replaceMedia(media.id)],
    media.type === 'video' && !media.proxyPath ? [t('Criar proxy'), () => S.lighten(media, true), { disabled: media.missing }] : undefined,
    media.type === 'audio' ? [t('Guardar em Meus sons'), () => S.keepSounds([media.path]), { disabled: media.missing }] : undefined,
    media.type === 'image' ? [t('Desenhar por cima'), () => drawOver(media.path, media.name.replace(/\.\w+$/, '')), { disabled: media.missing }] : undefined,
    media.type === 'image' ? [t('Guardar em Meus memes'), () => keepPictures([media.path]), { disabled: media.missing }] : undefined,
    null, [t('Tirar da biblioteca'), () => S.removeMedia([media.id]), { danger: true }],
  ]);
  const details = [media.duration > 0 && formatTime(media.duration), media.width && media.type !== 'audio' && `${media.width}×${media.height}`].filter(Boolean).join(' · ');
  return <div className={cx('media-card', media.missing && 'missing')} title={`${media.name}\n${details}\n${media.path}`} onContextMenu={menu} tabIndex={0} role="button" aria-label={media.name} onPointerDown={event => { if (!media.missing && !media.loading) dragOut(event, { kind: 'media', ids: [media.id] }, media.name); }}
    onDoubleClick={() => (media.missing ? S.replaceMedia(media.id) : insertPayload({ kind: 'media', ids: [media.id] }))} onKeyDown={event => { if (event.key === 'Enter') insertPayload({ kind: 'media', ids: [media.id] }); }}>
    <div className="media-picture"><MediaPicture media={media}/>{media.duration > 0 && <small>{formatTime(media.duration)}</small>}
      {!media.missing && !media.loading && <button type="button" className="add" aria-label={t('Colocar na linha do tempo')} title={t('Colocar na linha do tempo')} onClick={() => insertPayload({ kind: 'media', ids: [media.id] })}><Plus size="1.2em"/></button>}</div>
    <span>{media.name}</span>{used && <em>{t('Na montagem')}</em>}
  </div>;
}

export function MediaPanel({ only }) {
  const { media, project } = S.useStore(s => ({ media: s.media, project: s.project }));
  const [search, setSearch] = useState(''); const [filter, setFilter] = useState('');
  const used = useMemo(() => P.usedMedia(project), [project]);
  const own = media.filter(item => !item.derived && (!only || item.type === only));
  const list = own.filter(item => (!filter || item.type === filter) && item.name.toLowerCase().includes(search.toLowerCase()));
  const missing = own.filter(item => item.missing).length;
  const body = <>
    <div className="media-top"><Button icon={Plus} title={showKeys('import')} onClick={() => run('import')}>{only === 'audio' ? t('Importar som') : t('Importar')}</Button>{!only && <Button icon={Video} title={showKeys('record')} onClick={() => run('record')}>{t('Gravar')}</Button>}{own.length > 4 && <label className="search"><Search size="1em"/><input value={search} onChange={event => setSearch(event.target.value)} placeholder={t('Procurar')} aria-label={t('Procurar mídia')}/></label>}</div>
    {missing > 0 && <div className="warning"><FileWarning size="1.2em"/><span>{t('{n} arquivo(s) não foram encontrados.', { n: missing })}</span><Button onClick={S.findMissing}>{t('Procurar em uma pasta')}</Button></div>}
    {own.length ? <div className="media-grid">{list.map(item => <MediaCard key={item.id} media={item} used={used.has(item.id)}/>)}</div>
      : only === 'audio' ? <p className="hint">{t('Os sons importados e baixados aparecem aqui.')}</p> : <Empty icon={Folder} title={t('A biblioteca está vazia')}>{t('Importe vídeos, sons e imagens ou solte os arquivos nesta janela.')}</Empty>}
  </>;
  return only ? body : <Split label={t('Tipo')} value={filter} onChange={setFilter} options={[['', 'Tudo'], ['video', 'Vídeos'], ['audio', 'Sons'], ['image', 'Imagens']]} foot={[['Media Hub', () => S.openPanel('stock')]]}>{body}</Split>;
}

// --- Text --------------------------------------------------------------------------------

function TextTile({ style, name, onAdd, payload, active, menu }) {
  const canvas = useRef(null);
  useEffect(() => { paintText(canvas.current, style, t('Seu texto')); }, [style]);
  return <div role="button" tabIndex={0} className={cx('tile text-tile', active && 'active')} title={t(name)} onContextMenu={menu} onPointerDown={event => (payload ? dragOut(event, payload, t(name), onAdd) : event.button === 0 && onAdd())} onKeyDown={event => { if (event.key === 'Enter') onAdd(); }}><canvas ref={canvas}/><span>{t(name)}</span></div>;
}
/** Bring from a file, and keep what the selected clip has. */
function OwnActions({ kind, clip, hint }) {
  return <><div className="buttons"><Button icon={FolderInput} onClick={() => chooseOwn(kind)}>{t('Importar')}</Button>{kind !== 'transition' && <Button icon={BookmarkPlus} disabled={!clip} title={clip ? undefined : t('Selecione um clipe para guardar o estilo dele.')} onClick={() => keepClip(clip, kind)}>{t('Guardar do clipe')}</Button>}</div>
    <p className="hint">{t(hint)}</p></>;
}
const ownMenu = item => event => openMenu(event, [[t('Salvar em arquivo'), () => saveOwn(item.id)], null, [t('Excluir'), () => dropOwn(item.id), { danger: true }]]);
const useOwn = (...kinds) => { S.useStore(s => s.own); useEffect(() => { loadOwn(); }, []); return kinds.flatMap(ownItems); };

const firstText = s => P.clipById(s.project, s.selection.find(id => P.clipById(s.project, id)?.text));
export function TextPanel() {
  const clip = S.useStore(firstText); const mine = useOwn('text');
  const [part, setPart] = S.usePart('text', '');
  return <Split label={t('Texto')} value={part} onChange={setPart} options={[['', 'Modelos'], ['own', 'Meus textos'], ['memes', 'Memes']]}>
    {part === 'memes' && <Memes/>}
    {part === 'own' ? <><OwnActions kind="text" clip={clip} hint="Aceita estilos do Edit Master e fontes TTF, OTF ou WOFF. As fontes aparecem na lista de fontes do texto."/>
      <div className="tiles">{mine.map(item => <TextTile key={item.id} style={item.text} name={item.name} menu={ownMenu(item)} payload={{ kind: 'text', style: item.id }} onAdd={() => insertPayload({ kind: 'text', style: item.id })}/>)}</div></>
      : part === '' && <><Button className="wide" icon={Plus} onClick={() => insertPayload({ kind: 'text', style: 'simples' })}>{t('Adicionar texto')}</Button>
    <div className="tiles">{TEXT_STYLES.map(([id, name, style]) => <TextTile key={id} style={style} name={name} payload={{ kind: 'text', style: id }} onAdd={() => insertPayload({ kind: 'text', style: id })}/>)}</div></>}</Split>;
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
  const [part, setPart] = S.usePart('audio', () => (S.getState().media.some(item => item.type === 'audio' && !item.derived) ? 'own' : 'music'));
  return <Split label={t('Áudio')} value={part} onChange={setPart} options={[['own', 'Do projeto'], ['music', 'Músicas'], ['effects', 'Efeitos'], ['mine', 'Meus sons'], ['voice', 'Narração'], ['speech', 'Texto para fala']]} foot={[['Procurar na internet', () => S.openPanel('stock', { start: 'audio' })]]}>
    {part === 'own' && <MediaPanel only="audio"/>}{part === 'music' && <SoundLibrary kind="music"/>}{part === 'effects' && <SoundLibrary kind="effects"/>}{part === 'mine' && <SoundLibrary kind="own"/>}{part === 'voice' && <><p className="hint">{t('O monitor toca enquanto você fala, sem som, para não gravar a montagem junto.')}</p><Recorder/></>}{part === 'speech' && <Speech/>}</Split>;
}

// --- Elements ----------------------------------------------------------------------------

function ShapeTile({ kind, name }) {
  const canvas = useRef(null);
  useEffect(() => { const c = canvas.current.getContext('2d'); canvas.current.width = 72; canvas.current.height = 72; c.fillStyle = getComputedStyle(canvas.current).color; const flat = kind === 'line' || kind.startsWith('arrow'); shapePath(c, kind, 8, flat ? 22 : 8, 56, flat ? 28 : 56); c.fill(); }, [kind]);
  return <button type="button" className="tile square" title={t(name)} aria-label={t(name)} onClick={() => insertPayload({ kind: 'shape', id: kind })}><canvas ref={canvas}/></button>;
}
export function ElementsPanel({ simple }) {
  const [part, setPart] = S.usePart('elements', 'stickers'); const animations = useOwn('animation');
  return <Split label={t('Elementos')} value={part} onChange={setPart} options={[['stickers', 'Figurinhas'], ['gifs', 'GIFs'], ['shapes', 'Formas'], ['code', 'Animações'], ['layouts', 'Telas divididas'], ['brand', 'Minha marca'], ...(simple ? [] : [['adjust', 'Camada de ajuste']])]}>
    {part === 'stickers' && <><Button icon={Plus} onClick={async () => { const items = await S.importFiles(); if (items.length) insertPayload({ kind: 'media', ids: items.map(item => item.id) }); }}>{t('Usar uma imagem ou GIF')}</Button><div className="stickers">{STICKERS.map(symbol => <button type="button" key={symbol} aria-label={symbol} onClick={() => insertPayload({ kind: 'sticker', symbol })}>{symbol}</button>)}</div></>}
    {part === 'gifs' && <Gifs/>}
    {part === 'code' && <AnimationsPart mine={animations} menuOf={ownMenu}/>}
    {part === 'brand' && <BrandPanel/>}
    {part === 'shapes' && <><Button className="wide" icon={Plus} onClick={() => S.insert([newProgressBar()], { time: 0 })}>{t('Barra de progresso do vídeo')}</Button><div className="tiles small">{SHAPES.map(([id, name]) => <ShapeTile key={id} kind={id} name={name}/>)}</div></>}
    {part === 'layouts' && <><p className="hint">{t('Selecione dois ou mais clipes e escolha o desenho.')}</p><div className="tiles small">{LAYOUTS.map(([id, name, cells]) => <button type="button" key={id} className="tile layout" title={t(name)} aria-label={t(name)} onClick={() => applyLayout(id)}><svg viewBox="0 0 160 90">{cells.map(([x, y, w, h], index) => <rect key={index} x={x * 160 + 2} y={y * 90 + 2} width={w * 160 - 4} height={h * 90 - 4}/>)}</svg></button>)}</div></>}
    {part === 'adjust' && <><p className="hint">{t('Cor, filtros e efeitos desta camada valem para tudo que está embaixo dela.')}</p><Button icon={Plus} onClick={() => insertPayload({ kind: 'adjust' })}>{t('Colocar no cursor')}</Button></>}
  </Split>;
}

// --- Effects, filters and transitions ----------------------------------------------------

let turn = Promise.resolve();
/** Tile drawn with the real effect. It moves only while the pointer is over it. */
function EffectTile({ kind, id, name, active, onPick, sample, menu }) {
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
  return <div role="button" tabIndex={0} className={cx('tile', active && 'active')} aria-pressed={active} title={t(name)} onContextMenu={menu} onPointerEnter={enter} onPointerLeave={leave} onPointerDown={event => dragOut(event, { kind, id }, t(name), () => onPick(id))} onKeyDown={event => { if (event.key === 'Enter') onPick(id); }}><canvas ref={canvas}/><span>{t(name)}</span></div>;
}
function useSample() { const [sample, setSample] = useState(0); useEffect(() => { refreshSample(); setSample(1); }, []); return sample; }

const TRANSITION_GROUPS = [
  ['', 'Todas'], ['basic', 'Básicas', ['fade', 'black', 'white', 'blur', 'noise', 'zoomIn', 'zoomOut', 'spin']],
  ['move', 'Movimento', ['slideL', 'slideR', 'slideU', 'slideD', 'pushL', 'pushR', 'pushU', 'pushD', 'whipL', 'whipR', 'squeeze']],
  ['wipe', 'Cortinas', ['wipeL', 'wipeR', 'wipeU', 'wipeD', 'diag', 'blindsH', 'blindsV', 'splitH', 'splitV']],
  ['shape', 'Formas', ['circle', 'circleIn', 'rect', 'clock', 'checker', 'heart']], ['light', 'Impacto', ['glitch', 'pixel', 'ripple', 'leak', 'white', 'whipL', 'whipR']],
];
const EFFECT_GROUPS = [
  ['', 'Todos'], ['motion', 'Movimento', ['shake', 'pulse', 'strobe', 'wave', 'swirl']], ['retro', 'Retrô', ['vhs', 'scan', 'film', 'sepia', 'leak', 'halftone']],
  ['digital', 'Digital', ['glitch', 'rgb', 'pixel', 'night', 'edges']], ['lens', 'Lente', ['glow', 'fisheye', 'tilt', 'mirror', 'kaleido']], ['colour', 'Cor', ['negative', 'sepia', 'duotone', 'poster', 'night']],
];
export function TransitionsPanel() {
  const [group, setGroup] = S.usePart('transitions', '');
  const { transition, project } = S.useStore(s => ({ transition: s.transition, project: s.project }));
  const sample = useSample();
  const clip = transition ? P.clipById(project, transition) : null;
  const { transitionSeconds } = useSettings().editor;
  const seconds = clip?.transition?.d ?? transitionSeconds;
  const inside = groupOf(TRANSITION_GROUPS, group); const mine = useOwn('transition');
  const pick = value => { const target = applyTransition(value); if (target) playAround(P.clipById(S.getState().project, target.id)); };
  return <Split label={t('Transições')} value={group} onChange={setGroup} options={[...TRANSITION_GROUPS, ['own', 'Minhas']]}>
    {group === 'own' && <OwnActions kind="transition" hint="Aceita transições .glsl do gl-transitions e estilos do Edit Master."/>}
    <Slider label={t('Duração')} value={seconds} base={transitionSeconds} min={0.1} max={clip ? Math.max(0.2, Math.min(4, longest(project, clip))) : 3} step={0.05} unit=" s" disabled={!clip?.transition} onChange={value => applyTransition(null, { seconds: value })}/>
    <div className="buttons"><Button disabled={!clip?.transition} onClick={() => applyTransition(clip.transition.id, { all: true, seconds })}>{t('Usar em todos os cortes')}</Button><Button disabled={!clip?.transition} onClick={() => S.remove()} icon={Trash2} aria-label={t('Remover')} title={t('Remover')}/></div>
    <p className="hint">{t('Passe o mouse para ver. O clique aplica no corte mais perto do cursor.')}</p>
    <div className="tiles">{(group === 'own' ? mine.map(item => [item.id, item.name, item]) : TRANSITIONS.filter(item => !inside || inside.includes(item[0]))).map(([id, name, item]) => <EffectTile key={id} kind="transition" id={id} name={name} sample={sample} active={clip?.transition?.id === id} menu={group === 'own' ? ownMenu(item) : undefined} onPick={pick}/>)}</div>
  </Split>;
}
const firstPicture = s => P.clipById(s.project, s.selection.find(id => { const clip = P.clipById(s.project, id); return clip && clip.type !== 'audio'; }));
/** Faces, plates, names on a screen: covered by a layer that walks with them. */
function Hiding() {
  const busy = S.useStore(s => s.tasks.length > 0); const { tracking } = useSettings().power;
  const [look, setLook] = useState('blur'); const [amount, setAmount] = useState(70);
  if (!tracking) return <Empty title={t('Este recurso está desligado')}><p>{t('Ele é pesado para computadores mais fracos.')}</p><Button onClick={() => S.openPanel('settings', { page: 'power' })}>{t('Abrir Otimização')}</Button></Empty>;
  return <><Chips label={t('Como esconder')} value={look} onChange={setLook} options={COVERS.map(([id, name]) => [id, t(name)])}/>
    <Slider label={t('Força')} value={amount} base={70} min={20} max={100} unit="%" onChange={setAmount}/>
    <Button kind="primary wide" icon={ScanFace} disabled={busy} onClick={() => Tools.hideFaces({ look, amount })}>{t('Esconder os rostos do vídeo')}</Button>
    <p className="hint">{t('Procura todos os rostos e acompanha cada um. Para mostrar uma pessoa, apague a camada dela.')}</p>
    <Button className="wide" icon={SquareDashed} disabled={busy} onClick={() => Tools.hideArea({ look, amount })}>{t('Esconder uma placa ou outra coisa')}</Button>
    <p className="hint">{t('Pare onde ela aparece bem e desenhe um quadro em volta. O desfoque segue a placa para frente e para trás.')}</p></>;
}
export function EffectsPanel() {
  const clip = S.useStore(firstPicture); const sample = useSample();
  const [group, setGroup] = S.usePart('effects', ''); const inside = groupOf(EFFECT_GROUPS, group); const mine = useOwn('effect', 'look');
  return <Split label={t('Efeitos')} value={group} onChange={setGroup} options={[...EFFECT_GROUPS, ['hide', 'Esconder rosto ou placa'], ['own', 'Meus']]}>{group === 'hide' ? <Hiding/> : <>
    {group === 'own' && <OwnActions kind="effect" clip={clip} hint="Aceita efeitos .glsl do Shadertoy com uma imagem só e estilos do Edit Master."/>}<p className="hint">{clip ? t('O clique liga ou desliga no clipe selecionado.') : t('Sem seleção, o efeito vai para o clipe sob o cursor.')}</p>
    <div className="tiles">{(group === 'own' ? mine.map(item => [item.id, item.name, item]) : EFFECTS.filter(item => !inside || inside.includes(item[0]))).map(([id, name, item]) => <EffectTile key={id} kind="effect" id={id} name={name} sample={sample} menu={group === 'own' ? ownMenu(item) : undefined} active={clip?.fx?.some(effect => effect.id === id)} onPick={toggleEffect}/>)}</div></>}</Split>;
}
export function FiltersPanel() {
  const clip = S.useStore(firstPicture); const sample = useSample();
  return <div className="panel-body">
    {clip?.filter && <Slider label={t('Intensidade')} value={clip.filter.amount} base={100} min={0} max={100} unit="%" onChange={amount => S.update({ filter: { ...clip.filter, amount } }, { key: 'filtro' })}/>}
    {clip?.filter && <Button onClick={() => applyFilter(null)}>{t('Sem filtro')}</Button>}
    <div className="tiles">{FILTERS.map(([id, name]) => <EffectTile key={id} kind="filter" id={id} name={name} sample={sample} active={clip?.filter?.id === id} onPick={applyFilter}/>)}</div></div>;
}

// --- Captions ----------------------------------------------------------------------------

/** Edit the video by editing what was said. */
function Transcript({ project, language, busy }) {
  const [marked, setMarked] = useState(null); const [extra, setExtra] = useState(null);
  const clips = project.clips.filter(clip => (clip.type === 'video' || clip.type === 'audio') && !clip.muted && !clip.original?.steps.reverse && project.words[clip.original?.mediaId || clip.mediaId]).sort((a, b) => a.start - b.start);
  const parts = clips.map(clip => { const id = clip.original?.mediaId || clip.mediaId; const clock = C.originalClock(clip, id); return { clip, clock, words: project.words[id].filter(word => clock.from((word.s + word.e) / 2) > clip.in && clock.from((word.s + word.e) / 2) < clip.out) }; });
  const span = marked && [Math.min(marked.from, marked.to), Math.max(marked.from, marked.to)];
  const seek = (part, word) => S.getPlayer()?.seek(part.clip.start + S.localAt(part.clip, S.clamp(part.clock.from(word.s), part.clip.in, part.clip.out)) + 0.01);
  const speech = language === 'auto' ? getLanguage().slice(0, 2) : language;
  // Transcribed again, this time asking for what is usually left out.
  const look = async () => { if (await Tools.autoCaptions(language, { onlyWords: true, prompt: FILLER_PROMPT[speech] || FILLER_PROMPT.pt })) setExtra(new Set()); };
  const spoken = new Map(parts.map(part => [part.clip.id, extra ? findFillers(part.words, speech).filter(index => !extra.has(`${part.clip.id}:${index}`)) : []]));
  const count = [...spoken.values()].reduce((sum, list) => sum + list.length, 0);
  const keep = key => setExtra(old => new Set([...old, key]));
  const cutFillers = () => { Tools.cutWords(parts.map(part => [part.clip.id, spoken.get(part.clip.id).map(index => [part.words[index].s, part.words[index].e])]).filter(([, ranges]) => ranges.length)); setExtra(null); };
  const hesitations = <><Button icon={Eraser} disabled={busy} onClick={look}>{t('Marcar hesitações')}</Button>
    {extra && (count ? <div className="fillers"><span>{t('{n} hesitação(ões) marcada(s). Clique em uma para deixar no vídeo.', { n: count })}</span><Button kind="danger" icon={Trash2} onClick={cutFillers}>{t('Cortar as hesitações')}</Button></div> : <p className="hint">{t('Nenhuma hesitação foi encontrada. O Whisper às vezes deixa de escrever um “é…” mais curto.')}</p>)}</>;
  if (!parts.some(part => part.words.length)) return <>{hesitations}<p className="hint">{t('Transcreva primeiro para cortar o vídeo pelo texto.')}</p></>;
  const cutMarked = () => { const words = parts.find(part => part.clip.id === marked.clip).words; Tools.cutWords([[marked.clip, [[words[span[0]].s, words[span[1]].e]]]]); setMarked(null); };
  return <div className="transcript">{hesitations}{parts.map(part => <p key={part.clip.id}>{part.words.map((word, index) => <span key={index} className={cx(spoken.get(part.clip.id).includes(index) && 'filler', marked?.clip === part.clip.id && index >= span[0] && index <= span[1] && 'marked')}
    onPointerDown={() => { seek(part, word); if (spoken.get(part.clip.id).includes(index)) keep(`${part.clip.id}:${index}`); else setMarked({ clip: part.clip.id, from: index, to: index }); }} onPointerEnter={event => { if (event.buttons === 1 && marked?.clip === part.clip.id) setMarked({ ...marked, to: index }); }}>{word.w} </span>)}</p>)}
    <Button kind="danger" icon={Trash2} disabled={!marked} onClick={cutMarked}>{t('Cortar o trecho marcado')}</Button></div>;
}

export function CaptionsPanel({ simple }) {
  const { project, busy } = S.useStore(s => ({ project: s.project, busy: s.tasks.length > 0 }));
  const [language, setLanguage] = useState('auto');
  const captions = C.captionsOf(project);
  const look = Tools.captionLook();
  const mark = look.mark || null;
  const [part, setPart] = S.usePart('captions', 'make');
  return <Split label={t('Legendas')} value={part} onChange={setPart} options={[['make', 'Criar'], ['style', 'Estilo'], ['list', 'Textos'], ['second', 'Outro idioma'], ['shorts', 'Cortes curtos'], ...(simple ? [] : [['words', 'Cortar pela fala']])]}>
    {part === 'make' && <><Captioner language={language} onLanguage={setLanguage}/>
      <div className="buttons"><Button onClick={() => Tools.importSrt()}>{t('Abrir SRT')}</Button><Button disabled={!captions.length} onClick={event => openMenu(event, [[t('Salvar legenda'), () => Tools.exportSrt()], [t('Salvar segundo idioma'), () => Tools.exportSrt(true), { disabled: !captions.some(clip => clip.text.second) }]])}>{t('Salvar SRT')}</Button></div></>}
    {part === 'style' && <><div className="tiles">{CAPTION_STYLES.map(([id, name, style]) => <TextTile key={id} style={style} name={name} onAdd={() => Tools.setCaptionLook(style)}/>)}</div>
      <Slider label={t('Tamanho')} value={look.size} base={6.2} min={2} max={20} step={0.1} onChange={size => Tools.setCaptionLook({ size })}/>
      <Slider label={t('Altura')} value={project.captionPlace?.y ?? 36} base={36} min={-45} max={45} step={0.5} onChange={y => Tools.setCaptionLook({}, { y })}/>
      <Row label={t('Cor')}><Color label={t('Cor')} value={look.color} onChange={color => Tools.setCaptionLook({ color })}/></Row>
      <Row label={t('Destacar a palavra falada')}><Toggle label={t('Destacar a palavra falada')} value={Boolean(mark)} onChange={on => Tools.setCaptionLook({ mark: on ? { mode: 'color', color: '#ffd60a' } : null })}/></Row>
      {mark && <Row label={t('Destaque')}><Select label={t('Destaque')} value={mark.mode} onChange={mode => Tools.setCaptionLook({ mark: { ...mark, mode } })} options={[['color', t('Cor')], ['box', t('Caixa')], ['reveal', t('Surgir')]]}/><Color label={t('Cor do destaque')} value={mark.color} onChange={color => Tools.setCaptionLook({ mark: { ...mark, color } })}/></Row>}</>}
    {part === 'shorts' && <Highlights/>}
    {part === 'second' && <><Translator/><div className="buttons"><Button disabled={!captions.length} onClick={() => Tools.importSrt(true)}>{t('Abrir SRT traduzido')}</Button></div></>}
    {part === 'words' && <><Button disabled={busy} onClick={() => Tools.autoCaptions(language, { onlyWords: true })}>{t('Transcrever sem criar legendas')}</Button><Transcript project={project} language={language} busy={busy}/></>}
    {part === 'list' && (captions.length ? <ul className="caption-list">{captions.map(clip => <li key={clip.id}><button type="button" onClick={() => { S.select([clip.id]); S.getPlayer()?.seek(clip.start + 0.01); }}>{formatTime(clip.start)}</button>
      <div><textarea rows={clip.text.content.split('\n').length} value={clip.text.content} aria-label={t('Texto da legenda')} onChange={event => { const content = event.target.value; S.edit(current => P.updateClips(current, [clip.id], old => ({ text: { ...old.text, content, words: old.text.words?.length === content.split(/\s+/).filter(Boolean).length ? old.text.words : undefined } })), { key: `cue:${clip.id}` }); }}/>{clip.text.second && <small>{clip.text.second}</small>}</div>
      <Tool icon={Trash2} label={t('Excluir')} onClick={() => S.edit(current => P.removeClips(current, [clip.id]))}/></li>)}</ul> : <p className="hint">{t('Nenhuma legenda ainda.')}</p>)}
  </Split>;
}

export const PANELS = [
  ['media', 'Mídia', Film, MediaPanel], ['text', 'Texto', Type, TextPanel], ['audio', 'Áudio', Music, AudioPanel], ['captions', 'Legendas', Captions, CaptionsPanel], ['elements', 'Elementos', Shapes, ElementsPanel],
  ['transitions', 'Transições', Blend, TransitionsPanel], ['effects', 'Efeitos', Sparkles, EffectsPanel], ['filters', 'Filtros', SlidersHorizontal, FiltersPanel],
];
export default function Library() {
  const active = S.useStore(s => s.panel);
  const { buttonLabels } = useSettings().look;
  const [, , , Body] = PANELS.find(panel => panel[0] === active) || PANELS[0];
  return <aside className="library panel" aria-label={t('Biblioteca')}>
    <nav className={cx('rail', !buttonLabels && 'bare')} role="tablist">{PANELS.map(([id, label, Icon]) => <button type="button" role="tab" key={id} aria-selected={active === id} aria-label={t(label)} title={t(label)} className={cx(active === id && 'active')} onClick={() => S.setState({ panel: id })}><Icon size="1.4em" strokeWidth={1.7} aria-hidden/><span>{t(label)}</span></button>)}</nav>
    <Body/>
  </aside>;
}
