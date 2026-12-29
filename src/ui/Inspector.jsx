import { useEffect, useRef, useState } from 'react';
import { AlignCenter, AlignLeft, AlignRight, Bold, ChevronLeft, ChevronRight, Crop, Diamond, FlipHorizontal2, FlipVertical2, Italic, Maximize2, MicVocal, Minimize2, Pipette, Play, Plus, RefreshCw, ScanFace, Trash2, Unlink, Waves } from 'lucide-react';
import { effectName, transitionOptions } from '../core/own.js';
import { ANIMATIONS, BLENDS, FORMATS, HSL_BANDS, LOOPS, MASKS, settingOf, SPEED_CURVES, TEXT_ANIMATIONS, VOICES, neutral } from '../core/catalog.js';
import { BUNDLED_FONTS } from '../core/templates.js';
import * as P from '../core/project.js';
import { MAX_SPEED, MIN_SPEED, clamp, durationOf, endOf, formatTime, localAt, sourceAt } from '../core/time.js';
import { curveAt } from '../engine/color.js';
import { stepsOf } from '../engine/processing.js';
import { engine } from '../api.js';
import * as S from './store.js';
import * as Tools from './tools.js';
import { applyFilter, applyTransition, longest, playAround, toggleEffect, transitionName } from './payload.js';
import { useSettings } from './settings.js';
import { Button, Chips, Color, Empty, Number_, Row, Section, Select, Slider, Toggle, Tool, cx, follow } from './kit.jsx';
import KeyGraph from './Graph.jsx';
import { MatchColor, Scopes } from './Scopes.jsx';
import { Cameras } from './CameraPanel.jsx';
import { cameraClip } from './cameras.js';
import { t } from './text.js';

/** Redraw while the playhead moves, at most a few times per second. */
function useClock(active) {
  const [time, setTime] = useState(S.now());
  useEffect(() => {
    if (!active) return undefined;
    let last = 0;
    const read = value => { const now = performance.now(); if (S.getState().playing && now - last < 120) return; last = now; setTime(value); };
    read(S.now());
    return S.onClock(read);
  }, [active]);
  return active ? time : S.now();
}

const LABELS = { x: 'Posição X', y: 'Posição Y', scale: 'Tamanho', rotation: 'Giro', pitch: 'Inclinar (Pitch)', yaw: 'Virar (Yaw)', opacity: 'Opacidade', volume: 'Volume', brightness: 'Brilho', contrast: 'Contraste', saturation: 'Saturação', temperature: 'Temperatura', tint: 'Tonalidade', highlights: 'Realces', shadows: 'Sombras', hue: 'Matiz', fade: 'Desbotar', sharpen: 'Nitidez', blur: 'Desfoque', vignette: 'Vinheta', grain: 'Granulado', cropL: 'Esquerda', cropR: 'Direita', cropT: 'Topo', cropB: 'Base',
  'text.size': 'Tamanho do texto', 'text.width': 'Largura do texto', 'text.spacing': 'Entre letras', 'text.line': 'Entre linhas', 'text.stroke.width': 'Espessura do contorno', 'text.shadow.blur': 'Desfoque da sombra', 'text.shadow.x': 'Sombra: posição X', 'text.shadow.y': 'Sombra: posição Y', 'text.shadow.opacity': 'Sombra: opacidade', 'text.box.opacity': 'Caixa: opacidade', 'text.box.pad': 'Caixa: margem', 'text.box.radius': 'Caixa: cantos',
  'shape.w': 'Largura da forma', 'shape.h': 'Altura da forma', 'shape.stroke.width': 'Contorno da forma', 'mask.w': 'Máscara: largura', 'mask.h': 'Máscara: altura', 'mask.x': 'Máscara: posição X', 'mask.y': 'Máscara: posição Y', 'mask.rotation': 'Máscara: giro', 'mask.feather': 'Máscara: borda',
  'chroma.similarity': 'Fundo verde: alcance', 'chroma.smooth': 'Fundo verde: borda', 'chroma.spill': 'Fundo verde: reflexo', 'filter.amount': 'Intensidade do filtro', 'lut.amount': 'Intensidade do LUT' };
/** The name of a setting as it appears in the list of keyframes and in the graph. */
const nameOf = name => LABELS[name] || (name.startsWith('fx.') ? effectName(name.slice(3)) : name);
const UNITS = { rotation: '°', pitch: '°', yaw: '°', 'text.width': '%', 'mask.rotation': '°', 'filter.amount': '%', 'lut.amount': '%', scale: '%', opacity: '%', volume: '%' };

function Keys({ clip, name, time }) {
  const clock = clamp(sourceAt(clip, time - clip.start), clip.in, clip.out);
  const frames = clip.kf?.[name];
  const here = frames?.some(frame => Math.abs(frame.t - clock) < 0.03);
  const jump = direction => { const next = frames.map(frame => frame.t).filter(value => (direction > 0 ? value > clock + 0.03 : value < clock - 0.03)); if (next.length) S.getPlayer()?.seek(clip.start + localAt(clip, direction > 0 ? Math.min(...next) : Math.max(...next))); };
  return <span className="keys">{frames && <button type="button" aria-label={t('Quadro-chave anterior')} title={t('Quadro-chave anterior')} onClick={() => jump(-1)}><ChevronLeft size="1em"/></button>}
    <button type="button" className={cx('key', frames && 'has', here && 'here')} aria-pressed={Boolean(here)} aria-label={here ? t('Tirar quadro-chave') : t('Criar quadro-chave')} title={here ? t('Tirar quadro-chave') : t('Criar quadro-chave')} onClick={() => S.edit(project => P.toggleKey(project, clip.id, [name], S.now()))}><Diamond size="0.95em" fill={here ? 'currentColor' : 'none'}/></button>
    {frames && <button type="button" aria-label={t('Próximo quadro-chave')} title={t('Próximo quadro-chave')} onClick={() => jump(1)}><ChevronRight size="1em"/></button>}</span>;
}
export function Param({ clip, name, label, unit, simple, min, max, extra }) {
  const time = useClock(Boolean(clip.kf?.[name]));
  const [base, low, high, step] = settingOf(name);
  const value = P.paramAt(clip, name, clamp(sourceAt(clip, time - clip.start), clip.in, clip.out));
  return <Slider label={label || t(nameOf(name))} value={value} base={base} min={min ?? low} max={max ?? high} step={step} unit={unit || UNITS[name] || ''} onChange={next => S.setParams({ [name]: next })} extra={simple ? null : <><Keys clip={clip} name={name} time={time}/>{extra}</>}/>;
}

const patch = (field, values, key) => S.update(clip => ({ [field]: { ...clip[field], ...values } }), { key: `${field}:${key || Object.keys(values).join()}` });
const cleared = names => () => S.update(clip => ({ p: Object.fromEntries(Object.entries(clip.p).filter(([name]) => !names.includes(name))), kf: clip.kf && Object.fromEntries(Object.entries(clip.kf).filter(([name]) => !names.includes(name))) }));

// --- Position and shape ------------------------------------------------------------------

export function Transform({ clip, simple }) {
  const fill = () => { const frame = P.frameSize(S.getState().project.canvas); S.edit(project => P.updateClips(project, S.getState().selection, item => { const size = S.pictureSize(item); const fit = Math.min(frame.width / size.width, frame.height / size.height); return { p: { ...item.p, x: 0, y: 0, scale: Math.max(frame.width / (size.width * fit), frame.height / (size.height * fit)) * 100 } }; })); };
  const picture = P.PICTURE.has(clip.type);
  return <>
    <div className="buttons icons">{picture && <><Tool icon={Maximize2} label={t('Preencher a tela')} onClick={fill}/><Tool icon={Minimize2} label={t('Caber na tela')} onClick={() => S.setParams({ x: 0, y: 0, scale: 100 })}/></>}
      <Tool icon={FlipHorizontal2} label={t('Espelhar na horizontal')} active={clip.flipH} onClick={() => S.update({ flipH: clip.flipH ? undefined : true })}/><Tool icon={FlipVertical2} label={t('Espelhar na vertical')} active={clip.flipV} onClick={() => S.update({ flipV: clip.flipV ? undefined : true })}/>
      <Tool icon={RefreshCw} label={t('Voltar ao original')} onClick={cleared(['x', 'y', 'scale', 'rotation', 'pitch', 'yaw', 'opacity'])}/></div>
    <Param clip={clip} name="scale" simple={simple}/>{!simple && <><Param clip={clip} name="x"/><Param clip={clip} name="y"/></>}<Param clip={clip} name="rotation" simple={simple} min={-180} max={180}/>{!clip.text && <Param clip={clip} name="opacity" simple={simple}/>}
  </>;
}
/** The picture turned in space, seen with perspective. */
export function Turn3d({ clip, simple }) {
  const limit = simple ? 75 : 180;
  return <Section title={t('Giro 3D')} action={<Tool icon={RefreshCw} label={t('Tirar o giro 3D')} onClick={cleared(['pitch', 'yaw'])}/>}>
    <Param clip={clip} name="pitch" simple={simple} min={-limit} max={limit}/><Param clip={clip} name="yaw" simple={simple} min={-limit} max={limit}/>
    <p className="hint">{t('Pitch inclina para cima e para baixo. Yaw vira para os lados.')}</p></Section>;
}
const CropBox = ({ clip }) => <Section title={t('Recortar')} open={['cropL', 'cropR', 'cropT', 'cropB'].some(name => clip.p[name] || clip.kf?.[name])} action={<Tool icon={Crop} label={t('Tirar o recorte')} onClick={cleared(['cropL', 'cropR', 'cropT', 'cropB'])}/>}>{['cropL', 'cropR', 'cropT', 'cropB'].map(name => <Param key={name} clip={clip} name={name}/>)}</Section>;

const NEW_MASK = { type: 'circle', x: 0, y: 0, w: 60, h: 60, rotation: 0, feather: 8, invert: false };
function Mask({ clip }) {
  const { mask } = clip;
  const row = (label, name) => <Param clip={clip} name={`mask.${name}`} label={t(label)}/>;
  return <Section title={t('Máscara')} open={Boolean(mask)} enabled={Boolean(mask)} onEnable={on => S.update({ mask: on ? NEW_MASK : undefined })}>{mask && <>
    <Chips label={t('Forma')} value={mask.type} onChange={type => patch('mask', { type })} options={MASKS.map(([id, name]) => [id, t(name)])}/>
    {mask.type !== 'linear' && <>{mask.type !== 'mirror' && row('Largura', 'w')}{row('Altura', 'h')}</>}
    {row('Posição X', 'x')}{row('Posição Y', 'y')}{row('Giro', 'rotation')}{row('Suavizar borda', 'feather')}
    <Row label={t('Inverter')}><Toggle label={t('Inverter')} value={mask.invert} onChange={invert => patch('mask', { invert })}/></Row></>}</Section>;
}

function Background({ clip }) {
  const { cutout } = useSettings().power;
  const { chroma } = clip;
  const pick = () => S.setState({ pick: { kind: 'color', text: t('Clique na cor que deve sumir.'), done: color => { S.update(item => ({ chroma: { similarity: 28, smooth: 12, spill: 60, ...item.chroma, on: Boolean(color) || Boolean(item.chroma?.color), color: color || item.chroma?.color || '#00c040' } })); } } });
  // The picture must appear untouched while the colour is chosen.
  const begin = () => { S.update(item => ({ chroma: { similarity: 28, smooth: 12, spill: 60, color: '#00c040', ...item.chroma, on: false } })); pick(); };
  return <Section title={t('Fundo')} open={Boolean(chroma?.on || clip.cutout)}>
    <Row label={t('Tirar uma cor (fundo verde)')}><Tool icon={Pipette} label={t('Escolher a cor na imagem')} onClick={begin}/><Toggle label={t('Tirar uma cor (fundo verde)')} value={Boolean(chroma?.on)} onChange={on => S.update(item => ({ chroma: { similarity: 28, smooth: 12, spill: 60, color: '#00c040', ...item.chroma, on } }))}/></Row>
    {chroma?.on && <><Row label={t('Cor')}><Color label={t('Cor')} value={chroma.color} onChange={color => patch('chroma', { color })}/></Row>
      <Param clip={clip} name="chroma.similarity" label={t('Alcance')}/><Param clip={clip} name="chroma.smooth" label={t('Suavizar borda')}/><Param clip={clip} name="chroma.spill" label={t('Limpar reflexo')}/></>}
    {cutout && clip.type !== 'compound' && <Row label={t('Recortar a pessoa')} hint={t('Tira o fundo sem tela verde. Exige mais do computador.')}><Toggle label={t('Recortar a pessoa')} value={Boolean(clip.cutout)} onChange={on => S.update({ cutout: on || undefined })}/></Row>}
  </Section>;
}

// --- Text --------------------------------------------------------------------------------

let families = null;
export function useFonts() {
  const [list, setList] = useState(families || BUNDLED_FONTS);
  useEffect(() => { if (!families) engine('fonts').then(names => { families = [...new Set([...BUNDLED_FONTS, ...names])]; setList(families); }).catch(() => {}); }, []);
  return list;
}
export function TextContent({ clip }) {
  const change = content => patchText({ content, words: undefined }, 'content');
  return <textarea rows={3} value={clip.text.content} aria-label={t('Texto')} onChange={event => change(event.target.value)}/>;
}
const patchText = (values, key) => S.update(clip => (clip.text ? { text: { ...clip.text, ...values }, name: values.content ?? clip.name } : {}), { key: `text:${key || Object.keys(values).join()}` });
export function TextStyle({ clip, simple }) {
  const fonts = [...S.useStore(s => s.ownFonts), ...useFonts()];
  const { text } = clip;
  const part = (field, values) => patchText({ [field]: { ...text[field], ...values } }, `${field}:${Object.keys(values).join()}`);
  return <>
    <Select label={t('Fonte')} value={text.font || ''} onChange={font => patchText({ font })} options={[['', t('Padrão')], ...(text.font && !fonts.includes(text.font) ? [[text.font, text.font]] : []), ...fonts.map(name => [name, name])]}/>
    <div className="buttons icons"><Tool icon={Bold} label={t('Negrito')} active={text.bold} onClick={() => patchText({ bold: !text.bold })}/><Tool icon={Italic} label={t('Itálico')} active={text.italic} onClick={() => patchText({ italic: !text.italic })}/><Button className={cx('tool', text.upper && 'active')} aria-pressed={Boolean(text.upper)} onClick={() => patchText({ upper: !text.upper })}>AA</Button><i className="gap"/>
      {[['left', AlignLeft, 'Alinhar à esquerda'], ['center', AlignCenter, 'Centralizar'], ['right', AlignRight, 'Alinhar à direita']].map(([id, icon, name]) => <Tool key={id} icon={icon} label={t(name)} active={text.align === id} onClick={() => patchText({ align: id })}/>)}</div>
    <Param clip={clip} name="text.size" label={t('Tamanho')} simple={simple}/>
    <Row label={t('Cor')}><Color label={t('Cor')} value={text.color} onChange={color => patchText({ color })}/></Row>
    <Param clip={clip} name="opacity" simple={simple}/>
    {!simple && <><Param clip={clip} name="text.width" label={t('Largura')} simple={simple}/><Param clip={clip} name="text.spacing" label={t('Entre letras')} simple={simple}/><Param clip={clip} name="text.line" label={t('Entre linhas')} simple={simple}/></>}
    <Section title={t('Contorno')} open={Boolean(text.stroke)} enabled={Boolean(text.stroke)} onEnable={on => patchText({ stroke: on ? { color: '#000000', width: 10 } : null })}>{text.stroke && <><Param clip={clip} name="text.stroke.width" label={t('Espessura')} simple={simple}/><Row label={t('Cor')}><Color label={t('Cor do contorno')} value={text.stroke.color} onChange={color => part('stroke', { color })}/></Row></>}</Section>
    <Section title={t('Sombra')} open={Boolean(text.shadow)} enabled={Boolean(text.shadow)} onEnable={on => patchText({ shadow: on ? { color: '#000000', blur: 14, x: 4, y: 4, opacity: 80 } : null })}>{text.shadow && <><Row label={t('Cor')}><Color label={t('Cor da sombra')} value={text.shadow.color} onChange={color => part('shadow', { color })}/></Row><Param clip={clip} name="text.shadow.blur" label={t('Desfoque')} simple={simple}/>{!simple && <><Param clip={clip} name="text.shadow.x" label={t('Posição X')} simple={simple}/><Param clip={clip} name="text.shadow.y" label={t('Posição Y')} simple={simple}/><Param clip={clip} name="text.shadow.opacity" label={t('Opacidade')} simple={simple}/></>}</>}</Section>
    <Section title={t('Caixa')} open={Boolean(text.box)} enabled={Boolean(text.box)} onEnable={on => patchText({ box: on ? { color: '#000000', opacity: 70, pad: 28, radius: 12 } : null })}>{text.box && <><Row label={t('Cor')}><Color label={t('Cor da caixa')} value={text.box.color} onChange={color => part('box', { color })}/></Row><Param clip={clip} name="text.box.opacity" label={t('Opacidade')} simple={simple}/>{!simple && <><Param clip={clip} name="text.box.pad" label={t('Margem')} simple={simple}/><Param clip={clip} name="text.box.radius" label={t('Cantos')} simple={simple}/></>}</>}</Section>
    {!simple && <Section title={t('Palavra destacada')} open={false} enabled={Boolean(text.mark)} onEnable={on => patchText({ mark: on ? { mode: 'color', color: '#ffd60a' } : null })}>{text.mark && <Row label={t('Destaque')}><Select label={t('Destaque')} value={text.mark.mode} onChange={mode => part('mark', { mode })} options={[['color', t('Cor')], ['box', t('Caixa')], ['reveal', t('Surgir')]]}/><Color label={t('Cor do destaque')} value={text.mark.color} onChange={color => part('mark', { color })}/></Row>}</Section>}
    {!simple && <Section title={t('Segunda linha (outro idioma)')} open={Boolean(text.second)}><textarea rows={2} value={text.second || ''} aria-label={t('Segunda linha (outro idioma)')} onChange={event => patchText({ second: event.target.value || undefined })}/><Row label={t('Cor')}><Color label={t('Cor')} value={text.secondColor || text.color} onChange={secondColor => patchText({ secondColor })}/></Row></Section>}
  </>;
}
function ShapeStyle({ clip }) {
  const { shape } = clip;
  const change = values => patch('shape', values);
  return <Section title={t('Forma')}><Row label={t('Cor')}><Color label={t('Cor')} value={shape.color} onChange={color => change({ color })}/></Row><Row label={t('Só o contorno')}><Toggle label={t('Só o contorno')} value={shape.hollow} onChange={hollow => change({ hollow })}/></Row>
    <Param clip={clip} name="shape.w" label={t('Largura')}/><Param clip={clip} name="shape.h" label={t('Altura')}/>
    <Param clip={clip} name="shape.stroke.width" label={t('Contorno')}/><Row label={t('Cor do contorno')}><Color label={t('Cor do contorno')} value={shape.stroke.color} onChange={color => change({ stroke: { ...shape.stroke, color } })}/></Row></Section>;
}

// --- Colour ------------------------------------------------------------------------------

function Curves({ clip }) {
  const [channel, setChannel] = useState('all'); const box = useRef(null);
  const curves = clip.curves || {};
  const points = curves[channel] || [[0, 0], [1, 1]];
  const store = (list, key) => { const flat = list.length === 2 && list.every(([x, y]) => Math.abs(x - y) < 0.002); const next = { ...curves, [channel]: flat ? undefined : list }; S.update({ curves: Object.values(next).some(Boolean) ? next : undefined }, { key }); };
  const down = event => {
    event.preventDefault();
    const area = box.current.getBoundingClientRect();
    const at = item => [clamp((item.clientX - area.left) / area.width, 0, 1), clamp(1 - (item.clientY - area.top) / area.height, 0, 1)];
    const [x, y] = at(event);
    let list = points.map(point => [...point]);
    let index = list.findIndex(point => Math.hypot(point[0] - x, point[1] - y) < 0.06);
    if (event.button === 2 || event.detail === 2) { if (index > 0 && index < list.length - 1) store(list.filter((_, position) => position !== index)); return; }
    if (index < 0) { list = [...list, [x, y]].sort((a, b) => a[0] - b[0]); index = list.findIndex(point => point[0] === x); }
    const key = `curva:${Date.now()}`;
    store(list, key);
    follow(event, next => { const [nx, ny] = at(next); const fixed = index === 0 ? 0 : index === list.length - 1 ? 1 : clamp(nx, list[index - 1][0] + 0.02, list[index + 1][0] - 0.02); list = list.map((point, position) => (position === index ? [fixed, ny] : point)); store(list, key); });
  };
  const line = list => Array.from({ length: 41 }, (_, index) => `${index * 2.5},${100 - curveAt(list, index / 40) * 100}`).join(' ');
  return <><Chips label={t('Canal')} value={channel} onChange={setChannel} options={[['all', 'RGB'], ['r', t('Vermelho')], ['g', t('Verde')], ['b', t('Azul')]]}/>
    <svg ref={box} className={cx('curve', channel)} viewBox="0 0 100 100" preserveAspectRatio="none" onPointerDown={down} onContextMenu={event => event.preventDefault()}><path d="M25 0V100M50 0V100M75 0V100M0 25H100M0 50H100M0 75H100M0 100L100 0"/><polyline points={line(points)}/>{points.map(([x, y], index) => <circle key={index} cx={x * 100} cy={100 - y * 100} r="2.2"/>)}</svg>
    <div className="buttons"><Button onClick={() => store([[0, 0], [1, 1]])}>{t('Limpar curva')}</Button><Button onClick={() => store([[0, 0], [0.25, 0.18], [0.75, 0.83], [1, 1]])}>{t('Curva em S')}</Button></div></>;
}
function Wheel({ label, value = [0, 0, 0], onChange }) {
  const box = useRef(null);
  const down = event => { event.preventDefault(); const area = box.current.getBoundingClientRect(); const key = `roda:${Date.now()}`; const read = item => { let [x, y] = [(item.clientX - area.left) / area.width * 2 - 1, (item.clientY - area.top) / area.height * 2 - 1]; const size = Math.hypot(x, y); if (size > 1) { x /= size; y /= size; } onChange([+x.toFixed(3), +y.toFixed(3), value[2]], key); }; if (event.detail === 2) { onChange([0, 0, 0], key); return; } read(event); follow(event, read); };
  return <div className="wheel"><span>{label}</span><div ref={box} onPointerDown={down}><i style={{ left: `${value[0] * 50 + 50}%`, top: `${value[1] * 50 + 50}%` }}/></div><input type="range" min="-1" max="1" step="0.01" aria-label={`${label}: ${t('luz')}`} value={value[2]} onChange={event => onChange([value[0], value[1], Number(event.target.value)], `luz:${label}`)} onDoubleClick={() => onChange([value[0], value[1], 0])}/></div>;
}
function Hsl({ clip }) {
  const [band, setBand] = useState(0);
  const values = clip.hsl?.[band] || [0, 0, 0];
  const change = (index, value) => { const next = values.map((old, position) => (position === index ? value : old)); S.update(item => ({ hsl: { ...item.hsl, [band]: next } }), { key: `hsl:${band}:${index}` }); };
  return <><div className="bands">{HSL_BANDS.map(([name, color], index) => <button type="button" key={name} title={t(name)} aria-label={t(name)} aria-pressed={band === index} className={cx(band === index && 'active', clip.hsl?.[index]?.some(Boolean) && 'used')} style={{ background: color }} onClick={() => setBand(index)}/>)}</div>
    {['Matiz', 'Saturação', 'Luminosidade'].map((name, index) => <Slider key={name} label={t(name)} value={values[index]} min={-100} max={100} onChange={value => change(index, value)}/>)}
    {clip.hsl && <Button onClick={() => S.update({ hsl: undefined })}>{t('Limpar')}</Button>}</>;
}
const BASIC = ['brightness', 'contrast', 'saturation', 'temperature', 'tint', 'highlights', 'shadows', 'hue', 'fade'];
const DETAIL = ['sharpen', 'blur', 'vignette', 'grain'];
function ColorTab({ clip }) {
  const luts = S.useStore(s => s.project.luts);
  const wheel = (name, value, key) => S.update(item => { const wheels = { ...item.wheels, [name]: value }; return { wheels: Object.values(wheels).some(list => list?.some(Boolean)) ? wheels : undefined }; }, { key });
  return <>
    <Section title={t('Medidores')} open={false}><Scopes/></Section>
    {P.PICTURE.has(clip.type) && <Section title={t('Igualar a cor')} open={false}><MatchColor clip={clip}/></Section>}
    {clip.filter && <Section title={t('Filtro')}><Param clip={clip} name="filter.amount" label={t('Intensidade')}/><Button onClick={() => applyFilter(null)}>{t('Sem filtro')}</Button></Section>}
    <Section title={t('Luz e cor')} action={<Tool icon={RefreshCw} label={t('Voltar ao original')} onClick={cleared(BASIC)}/>}>{BASIC.map(name => <Param key={name} clip={clip} name={name}/>)}</Section>
    <Section title={t('Detalhe')} open={DETAIL.some(name => clip.p[name] || clip.kf?.[name])}>{DETAIL.map(name => <Param key={name} clip={clip} name={name}/>)}</Section>
    <Section title={t('Rodas de cor')} open={Boolean(clip.wheels)}><div className="wheels">{[['lift', 'Sombras'], ['gamma', 'Meios-tons'], ['gain', 'Realces']].map(([id, name]) => <Wheel key={id} label={t(name)} value={clip.wheels?.[id]} onChange={(value, key) => wheel(id, value, key)}/>)}</div></Section>
    <Section title={t('Curvas')} open={Boolean(clip.curves)}><Curves clip={clip}/></Section>
    <Section title={t('Cores separadas (HSL)')} open={Boolean(clip.hsl)}><Hsl clip={clip}/></Section>
    <Section title="LUT" open={Boolean(clip.lut)}>{Object.keys(luts).length > 0 && <Select label="LUT" value={clip.lut?.id || ''} onChange={id => S.update({ lut: id ? { id, amount: clip.lut?.amount ?? 100 } : undefined })} options={[['', t('Nenhuma')], ...Object.entries(luts).map(([id, lut]) => [id, lut.name])]}/>}
      {clip.lut && <Param clip={clip} name="lut.amount" label={t('Intensidade')}/>}<Button icon={Plus} onClick={Tools.importLut}>{t('Importar arquivo .cube')}</Button></Section>
  </>;
}

// --- Speed, sound, movement --------------------------------------------------------------

function SpeedCurve({ clip }) {
  const box = useRef(null);
  const scale = value => 50 - Math.log(value) / Math.log(MAX_SPEED) * 48;
  const down = event => {
    const area = box.current.getBoundingClientRect(); const key = `ritmo:${Date.now()}`;
    const at = item => [clamp((item.clientX - area.left) / area.width, 0, 1), clamp(MAX_SPEED ** ((50 - (item.clientY - area.top) / area.height * 100) / 48), MIN_SPEED, MAX_SPEED)];
    const [p, v] = at(event);
    let list = clip.curve.map(point => ({ ...point }));
    let index = list.findIndex(point => Math.abs(point.p - p) < 0.04 && Math.abs(scale(point.v) - scale(v)) < 9);
    const store = next => S.edit(project => P.tidy(project, P.updateClips(project, [clip.id], { curve: next }), [clip.id]), { key });
    if (event.detail === 2) { if (index > 0 && index < list.length - 1) store(list.filter((_, position) => position !== index)); return; }
    if (index < 0) { list = [...list, { p, v }].sort((a, b) => a.p - b.p); index = list.findIndex(point => point.p === p); }
    follow(event, next => { const [np, nv] = at(next); const fixed = index === 0 ? 0 : index === list.length - 1 ? 1 : clamp(np, list[index - 1].p + 0.02, list[index + 1].p - 0.02); list = list.map((point, position) => (position === index ? { p: fixed, v: Math.abs(nv - 1) < 0.08 ? 1 : nv } : point)); store(list); });
  };
  return <svg ref={box} className="curve speed" viewBox="0 0 100 100" preserveAspectRatio="none" onPointerDown={down}><path d="M0 50H100M25 0V100M50 0V100M75 0V100"/><polyline points={clip.curve.map(point => `${point.p * 100},${scale(point.v)}`).join(' ')}/>{clip.curve.map((point, index) => <circle key={index} cx={point.p * 100} cy={scale(point.v)} r="2.2"><title>{`${point.v.toFixed(2)}×`}</title></circle>)}</svg>;
}
export const setSpeed = speed => S.edit(project => P.tidy(project, P.updateClips(project, S.getState().selection, clip => (['video', 'audio', 'compound'].includes(clip.type) ? { speed: clamp(speed, MIN_SPEED, MAX_SPEED), curve: undefined } : {})), S.getState().selection), { key: 'velocidade' });
function SpeedTab({ clip }) {
  const { power } = useSettings();
  const busy = S.useStore(s => s.tasks.length > 0);
  const steps = stepsOf(clip); const video = clip.type === 'video';
  const curve = points => S.edit(project => P.tidy(project, P.updateClips(project, [clip.id], { speed: 1, curve: points }), [clip.id]));
  return <>
    <Section title={t('Velocidade')}><Slider label={t('Constante')} value={clip.curve ? 1 : clip.speed} base={1} min={MIN_SPEED} max={MAX_SPEED} step={0.05} unit="×" disabled={Boolean(clip.curve)} onChange={setSpeed}/><Chips label={t('Velocidade')} value={clip.curve ? '' : clip.speed} onChange={setSpeed} options={[0.25, 0.5, 1, 1.5, 2, 4].map(value => [value, `${String(value).replace('.', ',')}×`])}/><p className="hint">{t('Duração: {n}', { n: formatTime(durationOf(clip), 30) })}</p></Section>
    <Section title={t('Curva de velocidade')} enabled={Boolean(clip.curve)} onEnable={on => curve(on ? [{ p: 0, v: 1 }, { p: 0.5, v: 1 }, { p: 1, v: 1 }] : undefined)}>{clip.curve && <><Chips label={t('Curvas prontas')} value="" onChange={id => curve(SPEED_CURVES.find(item => item[0] === id)[2].map(([p, v]) => ({ p, v })))} options={SPEED_CURVES.map(([id, name]) => [id, t(name)])}/><SpeedCurve clip={clip}/><p className="hint">{t('Clique para criar um ponto; dois cliques apagam.')}</p></>}</Section>
    {clip.type !== 'compound' && <Section title={t('Tratamentos')}>
      <Row label={t('Reverso')}><Toggle label={t('Reverso')} disabled={busy} value={steps.reverse} onChange={reverse => S.applySteps(clip, { reverse })}/></Row>
      {video && power.smooth && <Row label={t('Câmera lenta suave')} hint={t('Cria quadros novos. Demora mais.')}><Toggle label={t('Câmera lenta suave')} disabled={busy} value={steps.smooth > 0} onChange={on => S.applySteps(clip, { smooth: on ? clamp((S.mediaOf(clip.original?.mediaId || clip.mediaId)?.fps || 30) * clamp(1 / (clip.speed || 1), 2, 4), 60, 240) : 0 })}/></Row>}
      {video && <Row label={t('Reduzir ruído da imagem')} hint={t('Limpa os pontinhos de vídeos escuros.')}><Select label={t('Reduzir ruído da imagem')} disabled={busy} value={steps.clean} onChange={value => S.applySteps(clip, { clean: Number(value) })} options={[[0, t('Não')], [25, t('Leve')], [50, t('Média')], [90, t('Forte')]]}/></Row>}
      {video && power.stabilize && <Row label={t('Estabilizar a imagem')}><Select label={t('Estabilizar a imagem')} disabled={busy} value={steps.stabilize} onChange={value => S.applySteps(clip, { stabilize: Number(value) })} options={[[0, t('Não')], [20, t('Leve')], [45, t('Média')], [80, t('Forte')]]}/></Row>}
      {video && <Button onClick={S.freeze}>{t('Congelar este quadro')}</Button>}
    </Section>}
  </>;
}
export function Volume({ clip, simple }) {
  return <><Param clip={clip} name="volume" simple={simple}/>
    <Slider label={t('Entrada suave')} value={clip.fadeIn || 0} min={0} max={Math.min(10, durationOf(clip))} step={0.1} unit=" s" onChange={value => S.update({ fadeIn: value || undefined }, { key: 'fadeIn' })}/><Slider label={t('Saída suave')} value={clip.fadeOut || 0} min={0} max={Math.min(10, durationOf(clip))} step={0.1} unit=" s" onChange={value => S.update({ fadeOut: value || undefined }, { key: 'fadeOut' })}/>
    <Row label={t('Sem som')}><Toggle label={t('Sem som')} value={Boolean(clip.muted)} onChange={on => S.update({ muted: on || undefined })}/></Row></>;
}
function AudioTab({ clip }) {
  const busy = S.useStore(s => s.tasks.length > 0);
  const [low, setLow] = useState(25); const [threshold, setThreshold] = useState(-38); const [minimum, setMinimum] = useState(0.5);
  const steps = stepsOf(clip); const eq = clip.eq || {}; const file = clip.type !== 'compound';
  return <>
    <Section title={t('Volume')}><Volume clip={clip}/>{clip.type === 'video' && <Button icon={Unlink} onClick={S.detachAudio} disabled={clip.muted}>{t('Separar áudio do vídeo')}</Button>}{file && <Button icon={MicVocal} title={t('Cria um clipe só com a voz e outro com o resto. Em computador fraco demora mais.')} onClick={Tools.splitVoice} disabled={busy || clip.muted}>{t('Separar voz e música')}</Button>}</Section>
    {file && <Section title={t('Limpeza e voz')}><Row label={t('Reduzir ruído')}><Toggle label={t('Reduzir ruído')} disabled={busy} value={steps.denoise} onChange={denoise => S.applySteps(clip, { denoise })}/></Row><Row label={t('Igualar o volume')}><Toggle label={t('Igualar o volume')} disabled={busy} value={steps.normalize} onChange={normalize => S.applySteps(clip, { normalize })}/></Row>
      <Row label={t('Efeito de voz')}><Select label={t('Efeito de voz')} disabled={busy} value={steps.voice} onChange={voice => S.applySteps(clip, { voice })} options={VOICES.map(([id, name]) => [id, t(name)])}/></Row></Section>}
    {file && <Section title={t('Equalizador')} open={Boolean(clip.eq)}>{[['low', 'Graves'], ['mid', 'Médios'], ['high', 'Agudos']].map(([id, name]) => <Slider key={id} label={t(name)} value={eq[id] || 0} min={-18} max={18} step={0.5} unit=" dB" onChange={value => patch('eq', { [id]: value })}/>)}</Section>}
    {clip.type === 'audio' && <Section title={t('Música')}><Slider label={t('Volume durante a fala')} value={low} base={25} min={0} max={90} unit="%" onChange={setLow}/><div className="buttons"><Button disabled={busy} onClick={() => Tools.duck(low)}>{t('Abaixar na fala')}</Button><Button icon={Waves} disabled={busy} onClick={Tools.beats}>{t('Marcar batidas')}</Button></div></Section>}
    {file && <Section title={t('Remover silêncios')} open={false}><Silences {...{ threshold, setThreshold, minimum, setMinimum, busy }}/></Section>}
  </>;
}
export function Silences({ threshold, setThreshold, minimum, setMinimum, busy }) {
  const [found, setFound] = useState(null);
  const options = { threshold, minimum };
  return <><Slider label={t('Sensibilidade')} value={threshold} base={-38} min={-55} max={-20} unit=" dB" onChange={setThreshold}/><Slider label={t('Silêncio mínimo')} value={minimum} base={0.5} min={0.2} max={3} step={0.1} unit=" s" onChange={setMinimum}/>
    <div className="buttons"><Button disabled={busy} onClick={async () => setFound(await Tools.silences(options, false))}>{t('Medir')}</Button><Button kind="primary" disabled={busy} onClick={async () => { const result = await Tools.silences(options); if (result) { setFound(null); S.notify(t('{n} silêncio(s) removidos, {s} s a menos.', { n: result.count, s: result.seconds.toFixed(1) }), 'ok'); } }}>{t('Remover')}</Button></div>
    {found && <p className="hint">{t('{n} silêncio(s), {s} s no total.', { n: found.count, s: found.seconds.toFixed(1) })}</p>}</>;
}

export function Animations({ clip, simple }) {
  const list = clip.text ? [...ANIMATIONS, ...TEXT_ANIMATIONS] : ANIMATIONS;
  const side = (field, name) => { const value = clip[field]; return <><Row label={t(name)}><Select label={t(name)} value={value?.id || ''} onChange={id => { S.update({ [field]: id ? { id, d: value?.d || Math.min(0.6, durationOf(clip) / 2) } : undefined }); S.getPlayer()?.seek(field === 'animIn' ? clip.start : Math.max(clip.start, endOf(clip) - 1)); S.getPlayer()?.play(field === 'animIn' ? Math.min(endOf(clip), clip.start + 1.2) : endOf(clip) - 0.02); }} options={[['', t('Nenhuma')], ...list.map(([id, label]) => [id, t(label)])]}/></Row>
    {value && <Slider label={t('Duração')} value={value.d} base={0.6} min={0.1} max={Math.max(0.2, Math.min(5, durationOf(clip)))} step={0.05} unit=" s" onChange={d => patch(field, { d })}/>}</>; };
  return <>{side('animIn', 'Entrada')}{side('animOut', 'Saída')}{!simple && <Row label={t('Durante')}><Select label={t('Durante')} value={clip.loop || ''} onChange={loop => S.update({ loop: loop || undefined })} options={LOOPS.map(([id, name]) => [id, t(name)])}/></Row>}</>;
}
function MotionTab({ clip }) {
  const { tracking } = useSettings().power;
  const frames = Object.entries(clip.kf || {});
  const time = useClock(frames.length > 0);
  const { ratio } = S.useStore(s => s.project.canvas);
  return <>
    <Section title={t('Animações')}><Animations clip={clip}/></Section>
    <Section title={t('Quadros-chave')} open={frames.length > 0}><p className="hint">{t('Clique no losango ao lado de um ajuste, ande com o cursor e mude o valor.')}</p>{frames.length > 0 && <>
      <KeyGraph clip={clip} nameOf={nameOf} time={time}/>
      <ul className="plain">{frames.map(([name, list]) => <li key={name}><span>{t(nameOf(name))}</span><small>{list.length}</small><Tool icon={Trash2} label={t('Tirar animação')} onClick={() => S.edit(project => P.dropKeys(project, clip.id, name))}/></li>)}</ul></>}</Section>
    {tracking && <Section title={t('Automático')}><Button icon={ScanFace} onClick={Tools.follow}>{t('Seguir algo no vídeo')}</Button>
      {clip.type === 'video' && <><Button onClick={Tools.cutScenes}>{t('Cortar nas trocas de cena')}</Button><Row label={t('Reenquadrar tudo')} hint={t('Mantém as pessoas no quadro.')}><Select label={t('Reenquadrar tudo')} value="" onChange={value => value && Tools.reframe(value)} options={[['', t('Escolher')], ...FORMATS.filter(item => item[0] !== ratio).map(([id, name]) => [id, `${t(name)} ${id}`])]}/></Row></>}</Section>}
  </>;
}
function EffectsTab({ clip }) {
  return clip.fx?.length ? <Section title={t('Efeitos')}>{clip.fx.map(effect => <Param key={effect.id} clip={clip} name={`fx.${effect.id}`} unit="%"
    extra={<button type="button" className="key" aria-label={t('Tirar')} title={t('Tirar')} onClick={() => toggleEffect(effect.id)}><Trash2 size="1em"/></button>}/>)}</Section>
    : <Empty title={t('Nenhum efeito')}><Button onClick={() => S.setState({ panel: 'effects' })}>{t('Escolher efeito')}</Button></Empty>;
}

// --- Project and transition --------------------------------------------------------------

export function CanvasSettings({ simple }) {
  const canvas = S.useStore(s => s.project.canvas);
  const change = (values, key) => S.edit(project => ({ ...project, canvas: { ...project.canvas, ...values } }), { key });
  return <>
    <div className="formats">{FORMATS.map(([id, name, use]) => { const [w, h] = id.split(':').map(Number); const k = 26 / Math.max(w, h); return <button type="button" key={id} aria-pressed={canvas.ratio === id} className={cx(canvas.ratio === id && 'active')} title={t(use)} onClick={() => change({ ratio: id })}><i style={{ width: w * k, height: h * k }}/><span>{t(name)}</span><small>{id}</small></button>; })}</div>
    {!simple && <><Row label={t('Resolução')}><Select label={t('Resolução')} value={canvas.height} onChange={height => change({ height: Number(height) })} options={[[720, '720p'], [1080, '1080p'], [1440, '1440p'], [2160, '4K']]}/></Row><Row label={t('Quadros por segundo')}><Select label={t('Quadros por segundo')} value={canvas.fps} onChange={fps => change({ fps: Number(fps) })} options={[24, 25, 30, 50, 60].map(value => [value, value])}/></Row></>}
    <Row label={t('Fundo desfocado')} hint={t('Preenche as sobras com a própria imagem.')}><Toggle label={t('Fundo desfocado')} value={canvas.blurBackground} onChange={blurBackground => change({ blurBackground })}/></Row>
    <Row label={t('Cor de fundo')}><Color label={t('Cor de fundo')} value={canvas.background} onChange={background => change({ background }, 'fundo')}/></Row>
  </>;
}
function ProjectTab() {
  const { project, media } = S.useStore(s => ({ project: s.project, media: s.media }));
  const { width, height } = P.frameSize(project.canvas);
  return <><Section title={t('Projeto')}><Row label={t('Nome')} stacked><input value={project.name} aria-label={t('Nome do projeto')} onChange={event => S.updateProject({ name: event.target.value }, 'nome')}/></Row><CanvasSettings/></Section>
    <p className="hint pad">{t('{w}×{h}, {d}, {n} clipe(s), {m} arquivo(s).', { w: width, h: height, d: formatTime(P.projectEnd(project)), n: project.clips.length, m: media.filter(item => !item.derived).length })}</p><p className="hint pad">{t('Selecione um clipe para ver os ajustes dele.')}</p></>;
}
export function TransitionSettings({ clip }) {
  const project = S.useStore(s => s.project);
  const max = Math.max(0.2, Math.min(4, longest(project, clip)));
  return clip.transition ? <Section title={t('Transição')}><Row label={t('Tipo')}><Select label={t('Tipo')} value={clip.transition.id} onChange={id => applyTransition(id)} options={transitionOptions().map(([id, name]) => [id, t(name)])}/></Row><Slider label={t('Duração')} value={clip.transition.d} base={0.6} min={0.1} max={max} step={0.05} unit=" s" onChange={seconds => applyTransition(null, { seconds })}/>
    <div className="buttons"><Button icon={Play} onClick={() => playAround(clip)}>{t('Ver')}</Button><Button onClick={() => applyTransition(clip.transition.id, { all: true, seconds: clip.transition.d })}>{t('Usar em todos os cortes')}</Button><Button icon={Trash2} aria-label={t('Remover')} title={t('Remover')} onClick={() => S.remove()}/></div></Section>
    : <Empty title={t('Corte sem transição')}>{t('Escolha uma transição na biblioteca.')}</Empty>;
}

/** The camera in use is the one under the cursor, even while the selected piece has already passed. */
function CameraSection({ clip }) {
  const time = useClock(true); const project = S.useStore(s => s.project);
  return <Section title={t('Câmeras')}><Cameras clip={cameraClip(project, time, clip.multi.id) || clip}/></Section>;
}

const TABS = [
  ['basic', 'Básico', () => true], ['color', 'Cor', clip => P.VISUAL.has(clip.type)], ['sound', 'Som', clip => ['video', 'audio', 'compound'].includes(clip.type)],
  ['speed', 'Velocidade', clip => ['video', 'audio', 'compound'].includes(clip.type) && clip.freeze === undefined], ['motion', 'Movimento', clip => P.VISUAL.has(clip.type) && clip.type !== 'adjust'], ['effects', 'Efeitos', clip => P.VISUAL.has(clip.type)],
];
export function Place({ clip }) {
  const move = start => S.edit(project => P.moveClips(project, [clip.id], start - clip.start), { key: 'inicio' });
  const resize = length => S.edit(project => P.trimClip(project, clip.id, 'end', clip.start + length, P.sourceLimit(clip, S.mediaOf(clip.mediaId))), { key: 'duracao' });
  return <div className="place"><label>{t('Início')}<Number_ label={t('Início')} value={clip.start} min={0} step={0.01} unit=" s" onChange={move}/></label><label>{t('Duração')}<Number_ label={t('Duração')} value={durationOf(clip)} min={0.04} step={0.01} unit=" s" onChange={resize}/></label></div>;
}
export default function Inspector() {
  const { clips, transition } = S.useStore(s => ({ clips: s.selection.map(id => P.clipById(s.project, id)).filter(Boolean).length, transition: s.transition }));
  const project = S.useStore(s => s.project); const selection = S.useStore(s => s.selection);
  const [tab, setTab] = useState('basic');
  const clip = clips ? P.clipById(project, selection[0]) : null;
  const joint = transition && P.clipById(project, transition);
  const shown = clip ? TABS.filter(([, , fits]) => fits(clip)) : [];
  const active = shown.some(item => item[0] === tab) ? tab : clip?.type === 'audio' ? 'sound' : 'basic';
  const picture = clip && P.PICTURE.has(clip.type);
  return <aside className="inspector panel" aria-label={t('Ajustes')}>
    {!clip ? <div className="panel-body">{joint ? <TransitionSettings clip={joint}/> : <ProjectTab/>}</div> : <>
      <header className="inspector-head"><b title={clip.name}>{clips > 1 ? t('{n} clipes', { n: clips }) : clip.text ? clip.text.content : clip.name}</b>{joint && <small>{t(transitionName(joint.transition?.id))}</small>}</header>
      <div className="tabs" role="tablist">{shown.map(([id, name]) => <button type="button" role="tab" key={id} aria-selected={active === id} className={cx(active === id && 'active')} onClick={() => setTab(id)}>{t(name)}</button>)}</div>
      <div className="panel-body" key={`${clip.id}:${active}`}>
        {active === 'basic' && <>
          <Place clip={clip}/>
          {clip.multi && <CameraSection clip={clip}/>}
          {clip.text && <Section title={t('Texto')}><TextContent clip={clip}/><TextStyle clip={clip}/></Section>}
          {clip.shape && <ShapeStyle clip={clip}/>}
          {clip.type !== 'audio' && (clip.type !== 'adjust' || clip.mask) && <Section title={t('Posição e tamanho')}><Transform clip={clip}/></Section>}
          {clip.type !== 'audio' && clip.type !== 'adjust' && <Turn3d clip={clip}/>}
          {clip.type !== 'audio' && <Section title={t('Mesclagem')} open={Boolean(clip.blend)}><Row label={t('Modo')}><Select label={t('Modo')} value={clip.blend || 'normal'} onChange={blend => S.update({ blend: blend === 'normal' ? undefined : blend })} options={BLENDS.map(([id, name]) => [id, t(name)])}/></Row>{clip.type === 'adjust' && <Param clip={clip} name="opacity"/>}</Section>}
          {picture && <><Background clip={clip}/><CropBox clip={clip}/></>}
          {clip.type !== 'audio' && <Mask clip={clip}/>}
          {clip.type === 'compound' && <Button kind="primary" onClick={() => S.openCompound(clip.id)}>{t('Editar o que está dentro')}</Button>}
          {clip.type === 'compound' && <Button onClick={S.breakApart}>{t('Desfazer clipe composto')}</Button>}
        </>}
        {active === 'color' && <ColorTab clip={clip}/>}
        {active === 'sound' && <AudioTab clip={clip}/>}
        {active === 'speed' && <SpeedTab clip={clip}/>}
        {active === 'motion' && <MotionTab clip={clip}/>}
        {active === 'effects' && <EffectsTab clip={clip}/>}
      </div></>}
  </aside>;
}
export { neutral };
