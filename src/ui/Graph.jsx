// Graph of the keyframes: time from left to right, value from bottom to top. The dots are the
// keyframes and the handles bend the way between two of them.
import { useRef, useState } from 'react';
import { EASINGS } from '../core/catalog.js';
import * as P from '../core/project.js';
import { HANDLES, clamp, keyValue, localAt, sourceAt } from '../core/time.js';
import * as S from './store.js';
import { Chips, Select, cx, follow } from './kit.jsx';
import { t } from './text.js';

const [W, H, PAD] = [100, 62, 5];

export default function KeyGraph({ clip, nameOf, time }) {
  const names = Object.keys(clip.kf);
  const [chosen, setChosen] = useState(names[0]); const [segment, setSegment] = useState(0);
  const box = useRef(null);
  const name = names.includes(chosen) ? chosen : names[0];
  const frames = clip.kf[name];
  const at = Math.min(segment, Math.max(0, frames.length - 2));
  const [first, last] = [clip.in, clip.out];
  const samples = Array.from({ length: 121 }, (_, index) => { const moment = first + (last - first) * index / 120; return [moment, keyValue(frames, moment, 0)]; });
  const values = [...samples.map(item => item[1]), ...frames.map(frame => frame.v)];
  // The scale stays still while something is dragged, or the point would run from the pointer.
  const held = useRef(null);
  const limits = P.limitsOf(clip, name);
  const [low, high] = held.current || (() => { const [a, b] = [Math.min(...values), Math.max(...values)]; const room = Math.max((b - a) * 0.25, (limits ? limits[2] - limits[1] : 100) * 0.02); return [a - room, b + room]; })();
  const x = moment => PAD + (moment - first) / (last - first) * (W - PAD * 2);
  const y = value => H - PAD - (value - low) / (high - low) * (H - PAD * 2);
  const read = event => { const area = box.current.getBoundingClientRect(); const [px, py] = [(event.clientX - area.left) / area.width * W, (event.clientY - area.top) / area.height * H]; return [first + (px - PAD) / (W - PAD * 2) * (last - first), low + (H - PAD - py) / (H - PAD * 2) * (high - low)]; };
  const drag = (event, move) => {
    event.preventDefault(); event.stopPropagation();
    if (event.button !== 0) return;
    held.current = [low, high];
    const base = S.getState().project; const key = `grafico:${Date.now()}`;
    follow(event, next => S.edit(() => move(base, read(next)), { key }), () => { held.current = null; });
  };
  const [from, to] = [frames[at], frames[at + 1]];
  const bent = to && from.e !== 'hold' && Math.abs(to.v - from.v) > 1e-6;
  const handles = bent ? (Array.isArray(from.e) ? from.e : HANDLES[from.e] || HANDLES.linear) : null;
  const spot = index => [from.t + handles[index] * (to.t - from.t), from.v + handles[index + 1] * (to.v - from.v)];
  const bend = index => event => drag(event, (base, [moment, value]) => { const next = [...handles]; next[index] = clamp((moment - from.t) / (to.t - from.t), 0, 1); next[index + 1] = clamp((value - from.v) / (to.v - from.v), -2, 3); return P.easeKey(base, clip.id, name, at, next); });
  const clock = clamp(sourceAt(clip, time - clip.start), first, last);
  return <div className="key-graph">
    {names.length > 1 && <Select label={t('Ajuste')} value={name} onChange={value => { setChosen(value); setSegment(0); }} options={names.map(id => [id, t(nameOf(id))])}/>}
    <svg ref={box} className="curve graph" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={t('Gráfico do movimento')} onDoubleClick={event => { const [moment] = read(event); S.edit(project => P.toggleKey(project, clip.id, [name], clip.start + localAt(clip, clamp(moment, first, last)))); }}>
      <path d={`M${PAD} ${H / 2}H${W - PAD}M${W / 2} ${PAD}V${H - PAD}`}/><path className="now" d={`M${x(clock)} 0V${H}`}/>
      {to && <polyline className="part" points={samples.filter(([moment]) => moment >= from.t && moment <= to.t).map(([moment, value]) => `${x(moment)},${y(value)}`).join(' ')}/>}
      <polyline points={samples.map(([moment, value]) => `${x(moment)},${y(value)}`).join(' ')}/>
      {frames.slice(0, -1).map((frame, index) => <rect key={frame.t} className="stretch" x={x(frame.t)} width={Math.max(0, x(frames[index + 1].t) - x(frame.t))} height={H} onPointerDown={() => setSegment(index)}/>)}
      {handles && [0, 2].map(index => { const [moment, value] = spot(index); const root = index ? to : from; return <g key={index} className="handle"><path d={`M${x(root.t)} ${y(root.v)}L${x(moment)} ${y(value)}`}/><circle cx={x(moment)} cy={y(value)} r="1.9" onPointerDown={bend(index)}/></g>; })}
      {frames.map((frame, index) => <circle key={frame.t} className={cx('dot', index === at && 'active')} cx={x(frame.t)} cy={y(frame.v)} r="2.3" onPointerDown={event => { setSegment(Math.min(index, frames.length - 2)); drag(event, (base, [moment, value]) => P.moveKey(base, clip.id, name, index, { t: clamp(moment, first, last), v: value })); }} onDoubleClick={event => { event.stopPropagation(); S.edit(project => P.toggleKey(project, clip.id, [name], clip.start + localAt(clip, frame.t))); }}/>)}
    </svg>
    {to && <Chips label={t('Movimento')} value={Array.isArray(from.e) ? '' : from.e} onChange={way => S.edit(project => P.easeKey(project, clip.id, name, at, way))} options={EASINGS.map(([id, label]) => [id, t(label)])}/>}
    <p className="hint">{t('Arraste os pontos e as alças. Dois cliques criam ou apagam um ponto.')}</p>
  </div>;
}
