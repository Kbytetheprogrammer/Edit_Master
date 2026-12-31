// One numeric setting: the bar, the value and its keyframes.
import { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, Diamond } from 'lucide-react';
import { effectName } from '../core/own.js';
import * as P from '../core/project.js';
import { clamp, localAt, sourceAt } from '../core/time.js';
import { Slider, cx } from './kit.jsx';
import * as S from './store.js';
import { t } from './text.js';

/** Redraw while the playhead moves, at most a few times per second. */
export function useClock(active) {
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
export const nameOf = (name, clip) => LABELS[name] || (name.startsWith('fx.') ? effectName(name.slice(3)) : name.startsWith('code.values.') ? clip?.code?.params.find(param => param.id === name.slice(12))?.label || name.slice(12) : name);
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
  const [base, low, high, step] = P.limitsOf(clip, name);
  const value = P.paramAt(clip, name, clamp(sourceAt(clip, time - clip.start), clip.in, clip.out));
  return <Slider label={label || t(nameOf(name, clip))} value={value} base={base} min={min ?? low} max={max ?? high} step={step} unit={unit || UNITS[name] || ''} onChange={next => S.setParams({ [name]: next })} extra={simple ? null : <><Keys clip={clip} name={name} time={time}/>{extra}</>}/>;
}
