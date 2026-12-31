import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Braces, ArrowLeft, ArrowLeftRight, AudioLines, Blend, Boxes, ChevronsLeft, ChevronsRight, Crosshair, Eye, EyeOff, Flag, Image as ImageIcon, Lock, LockOpen, Magnet, Minus, Plus, Redo2, Scissors, Shapes, Snowflake, SlidersHorizontal, SmilePlus, Star, Trash2, Type, Undo2, Video, Volume2, VolumeX, ZoomIn } from 'lucide-react';
import * as P from '../core/project.js';
import { clamp, durationOf, endOf, formatTime, localAt } from '../core/time.js';
import { levelsOf, waveColumns } from '../engine/analysis.js';
import { onThumbnail, thumbnail } from '../engine/thumbs.js';
import { stepsOf, hasSteps } from '../engine/processing.js';
import * as S from './store.js';
import { menuItem, run, showKeys } from './commands.js';
import { useSettings } from './settings.js';
import { Button, Tool, cx, follow, openMenu } from './kit.jsx';
import { insertPayload } from './payload.js';
import { chooseForSlot, putInSlot } from './templates.js';
import { t } from './text.js';

const ICONS = { video: Video, image: ImageIcon, audio: AudioLines, text: Type, sticker: SmilePlus, shape: Shapes, code: Braces, adjust: SlidersHorizontal, compound: Boxes };
const rowHeight = (track, small) => (small ? 0.8 : 1) * (track.main ? 62 : track.kind === 'audio' ? 46 : 38);
const HEAD = 34;
/** Empty strip above the tracks: what is dropped there gets a new layer. */
const SPARE = 20;

/** Pictures and sound of a clip, drawn only for the part that is visible. */
const ClipArt = memo(function ClipArt({ clip, media, width, height, top, from, to, pictures, waves }) {
  const canvas = useRef(null);
  const [round, setRound] = useState(0);
  const refresh = useCallback(() => setRound(value => value + 1), []);
  useEffect(() => (media && pictures && media.type !== 'audio' ? onThumbnail(media.path, refresh) : undefined), [media, pictures, refresh]);
  const [levels, setLevels] = useState(null);
  const sound = waves && media?.hasAudio && !media.missing;
  useEffect(() => {
    if (!sound) { setLevels(null); return undefined; }
    let alive = true;
    levelsOf(media.path).then(value => alive && setLevels(value)).catch(() => {});
    return () => { alive = false; };
  }, [sound, media?.path]);
  const [left, right] = [Math.max(0, Math.floor(from)), Math.min(width, Math.ceil(to))];
  useLayoutEffect(() => {
    const target = canvas.current;
    if (!target || right <= left) return;
    const ratio = Math.min(2, devicePixelRatio || 1);
    target.width = Math.round((right - left) * ratio); target.height = Math.round(height * ratio);
    const context = target.getContext('2d');
    context.scale(ratio, ratio);
    const visual = pictures && media && media.type !== 'audio' && clip.type !== 'audio';
    const waveHeight = !sound ? 0 : visual ? height * 0.36 : height;
    if (visual) {
      const area = height;
      const cell = Math.max(28, area * (media.width && media.height ? media.width / media.height : 16 / 9));
      const duration = durationOf(clip);
      const spacing = Math.max(1, Math.round(cell / width * duration * (clip.speed || 1)));
      for (let x = Math.floor(left / cell) * cell; x < right; x += cell) {
        const source = clip.in + (clip.out - clip.in) * clamp(x / width, 0, 1);
        const picture = thumbnail(media, source, spacing);
        if (picture) context.drawImage(picture, x - left, 0, cell, area);
      }
    }
    if (levels && waveHeight) {
      const columns = Math.min(4000, Math.ceil(width / 2));
      const wave = waveColumns(levels, clip, columns);
      const style = getComputedStyle(target);
      if (visual) { context.fillStyle = 'rgba(0,0,0,.45)'; context.fillRect(0, height - waveHeight, right - left, waveHeight); }
      context.fillStyle = visual ? 'rgba(255,255,255,.8)' : style.color;
      const step = width / columns;
      for (let column = Math.floor(left / step); column < Math.min(columns, right / step + 1); column += 1) {
        const size = Math.max(1, Math.min(1, wave[column] / 255 * (clip.p?.volume ?? 100) / 100) * (waveHeight - 4));
        context.fillRect(column * step - left, visual ? height - size - 1 : (height - size) / 2, Math.max(1, step - 0.6), size);
      }
    }
  }, [clip, media, width, height, left, right, levels, pictures, sound, round]);
  if (right <= left) return null;
  return <canvas ref={canvas} className="clip-art" style={{ left, top, width: right - left, height }}/>;
});

const Clip = memo(function Clip({ clip, media, zoom, height, selected, locked, shift, pictures, waves, view, joined, band, enter, onDown, onTrim, onOpen }) {
  const width = durationOf(clip) * zoom;
  const left = clip.start * zoom;
  const Icon = ICONS[clip.type] || Video;
  const kind = clip.type === 'audio' ? 'audio' : ['video', 'image', 'compound'].includes(clip.type) ? 'video' : 'overlay';
  const keys = selected && clip.kf ? [...new Set(Object.values(clip.kf).flat().filter(frame => frame.t >= clip.in - 0.01 && frame.t <= clip.out + 0.01).map(frame => Math.round(localAt(clip, frame.t) * 1000) / 1000))] : [];
  const speed = clip.curve ? t('curva') : clip.speed !== 1 ? `${(+clip.speed).toFixed(2).replace(/\.?0+$/, '')}×` : '';
  const steps = hasSteps(stepsOf(clip));
  return <div className={cx('clip', kind, selected && 'selected', locked && 'locked', media?.missing && 'missing', shift && 'moving', clip.group && 'grouped', enter)} style={{ left, width: Math.max(4, width), height: height - 4, transform: shift ? `translate(${shift.x}px, ${shift.y}px)` : undefined }}
    onPointerDown={event => onDown(event, clip)} onContextMenu={event => onDown(event, clip)} onDoubleClick={clip.type === 'compound' ? () => onOpen(clip.id) : undefined} title={`${clip.name || t('Clipe')} · ${formatTime(durationOf(clip))}`} role="button" tabIndex={-1} aria-label={clip.name || t('Clipe')} aria-pressed={selected}>
    {(pictures || waves) && media && <ClipArt clip={clip} media={media} width={width} height={height - 6 - (kind === 'overlay' ? 0 : band)} top={kind === 'overlay' ? 0 : band} from={view[0] - left} to={view[1] - left} pictures={pictures} waves={waves && !clip.muted}/>}
    {width > 26 && <span className="clip-name"><Icon size="1em" aria-hidden/><b>{media?.missing ? `${t('Arquivo perdido')}: ` : ''}{clip.text ? clip.text.content : clip.symbol || clip.name}</b>{speed && <em>{speed}</em>}{clip.freeze !== undefined && <Snowflake size="0.9em"/>}{steps && <Star size="0.9em"/>}{clip.muted && <VolumeX size="0.9em"/>}</span>}
    {clip.fadeIn > 0 && <i className="fade-in" style={{ width: Math.min(width, clip.fadeIn * zoom) }}/>}{clip.fadeOut > 0 && <i className="fade-out" style={{ width: Math.min(width, clip.fadeOut * zoom) }}/>}
    {keys.map(local => <i key={local} className="key-dot" style={{ left: local * zoom }} onPointerDown={event => { event.stopPropagation(); S.getPlayer()?.seek(clip.start + local); }}/>)}
    {!locked && <><i className="edge start" onPointerDown={event => onTrim(event, clip, 'start')}/><i className="edge end" onPointerDown={event => onTrim(event, clip, 'end')}/></>}
    {joined && <button type="button" className={cx('joint', clip.transition && 'filled')} style={clip.transition ? { width: Math.max(16, clip.transition.d * zoom), marginLeft: -Math.max(16, clip.transition.d * zoom) / 2 } : undefined} title={clip.transition ? t('Transição') : t('Adicionar transição')} aria-label={clip.transition ? t('Transição') : t('Adicionar transição')}
      onPointerDown={event => event.stopPropagation()} onClick={() => S.setState({ transition: clip.id, selection: [], panel: 'transitions', step: 'effects' })}><Blend size="0.9em"/></button>}
  </div>;
});

function Ruler({ zoom, view, fps, markers, range, onHold }) {
  const canvas = useRef(null);
  const [left, right] = view;
  useLayoutEffect(() => {
    const target = canvas.current; const ratio = devicePixelRatio || 1;
    target.width = Math.round((right - left) * ratio); target.height = Math.round(26 * ratio);
    const context = target.getContext('2d'); context.scale(ratio, ratio);
    const style = getComputedStyle(target);
    context.font = `${11 * (parseFloat(style.getPropertyValue('--fz')) || 1)}px ${style.fontFamily}`;
    const steps = [1 / fps, 5 / fps, 10 / fps, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 1800];
    const major = steps.find(step => step * zoom >= 74) || 3600;
    const minor = major / (major === 1 / fps ? 1 : 5);
    context.strokeStyle = style.getPropertyValue('--line-3'); context.fillStyle = style.getPropertyValue('--text-3');
    context.beginPath();
    for (let index = Math.floor(left / zoom / minor); index * minor * zoom <= right; index += 1) {
      const x = Math.round(index * minor * zoom - left) + 0.5;
      const big = index % 5 === 0 || minor === major;
      context.moveTo(x, big ? 14 : 20); context.lineTo(x, 26);
      if (big) context.fillText(formatTime(index * minor, major < 1 ? fps : 0), x + 4, 13);
    }
    context.stroke();
  });
  const drag = event => {
    if (event.button !== 0) return;
    // Past the edges the timeline runs along with the playhead, both ways, even with the pointer still.
    const ruler = event.currentTarget; const element = ruler.closest('.timeline-scroll');
    const seek = () => S.getPlayer()?.seek(Math.max(0, (clamp(place, ...edges()) - ruler.getBoundingClientRect().left) / zoom));
    const edges = () => { const bounds = element.getBoundingClientRect(); return [bounds.left, bounds.right]; };
    let place = event.clientX; let timer = 0;
    const run = () => {
      const [first, last] = edges(); const past = place < first + 24 ? place - first - 24 : place > last - 24 ? place - last + 24 : 0;
      const before = element.scrollLeft;
      if (past) element.scrollLeft += clamp(past * 0.5, -40, 40);
      if (element.scrollLeft !== before) seek();
      timer = requestAnimationFrame(run);
    };
    S.getPlayer()?.pause(); seek(); timer = requestAnimationFrame(run); onHold(true);
    follow(event, next => { place = next.clientX; seek(); }, () => { cancelAnimationFrame(timer); onHold(false); });
  };
  return <div className="ruler" onPointerDown={drag}><canvas ref={canvas} style={{ left, width: right - left }}/>
    {range && <i className="range" style={{ left: range.from * zoom, width: (range.to - range.from) * zoom }}/>}
    {markers.map(marker => <button type="button" key={marker.id} className="marker" style={{ left: marker.time * zoom, color: marker.color }} title={marker.name || formatTime(marker.time)} aria-label={`${t('Marcador')} ${formatTime(marker.time)}`} onPointerDown={event => event.stopPropagation()} onClick={() => S.getPlayer()?.seek(marker.time)}
      onContextMenu={event => openMenu(event, [[t('Excluir marcador'), () => S.edit(project => ({ ...project, markers: project.markers.filter(item => item.id !== marker.id) }))], ...[['#ffd60a', t('Amarelo')], ['#ff5247', t('Vermelho')], ['#3dbb7d', t('Verde')], ['#4a90d9', t('Azul')]].map(([color, name]) => [name, () => S.edit(project => ({ ...project, markers: project.markers.map(item => (item.id === marker.id ? { ...item, color } : item)) })), { checked: marker.color === color }])])}><Flag size="1em" fill="currentColor"/></button>)}
  </div>;
}

function TrackHead({ track, number, height, simple }) {
  const Icon = track.kind === 'audio' ? AudioLines : Video;
  const name = track.main ? t('Principal') : track.kind === 'audio' ? t('Áudio {n}', { n: number }) : t('Camada {n}', { n: number });
  if (simple) return <div className="track-head simple" style={{ height }} title={name}><Icon size="1.1em"/></div>;
  return <div className="track-head" style={{ height }}><span title={name}>{name}</span><div>
    <button type="button" className={cx(track.locked && 'on')} title={track.locked ? t('Destravar faixa') : t('Travar faixa')} aria-label={track.locked ? t('Destravar faixa') : t('Travar faixa')} aria-pressed={track.locked} onClick={() => S.updateTrack(track.id, { locked: !track.locked })}>{track.locked ? <Lock size="1em"/> : <LockOpen size="1em"/>}</button>
    {track.kind === 'visual' && <button type="button" className={cx(track.hidden && 'on')} title={track.hidden ? t('Mostrar faixa') : t('Ocultar faixa')} aria-label={track.hidden ? t('Mostrar faixa') : t('Ocultar faixa')} aria-pressed={track.hidden} onClick={() => S.updateTrack(track.id, { hidden: !track.hidden })}>{track.hidden ? <EyeOff size="1em"/> : <Eye size="1em"/>}</button>}
    <button type="button" className={cx(track.muted && 'on')} title={track.muted ? t('Ativar som da faixa') : t('Silenciar faixa')} aria-label={track.muted ? t('Ativar som da faixa') : t('Silenciar faixa')} aria-pressed={track.muted} onClick={() => S.updateTrack(track.id, { muted: !track.muted })}>{track.muted ? <VolumeX size="1em"/> : <Volume2 size="1em"/>}</button>
  </div></div>;
}

export function clipMenu(event, clip) {
  openMenu(event, [
    menuItem('split'), menuItem('cut'), menuItem('copy'), menuItem('paste'), menuItem('pasteStyle'), menuItem('duplicate'), null,
    ...(clip.slot ? [[t('Trocar o vídeo deste lugar…'), () => chooseForSlot(clip.id)], null] : []),
    clip.type === 'video' ? menuItem('detach') : undefined, clip.type === 'video' ? menuItem('freeze') : undefined,
    ['video', 'audio', 'compound'].includes(clip.type) ? [clip.muted ? t('Ativar som') : t('Silenciar'), () => S.update({ muted: clip.muted ? undefined : true })] : undefined,
    ...(clip.type === 'compound' ? [menuItem('openCompound'), [t('Desfazer clipe composto'), S.breakApart]] : [menuItem('compound')]), S.getState().selection.length > 1 && clip.type === 'video' ? menuItem('cameras') : undefined,
    clip.group ? menuItem('ungroup') : menuItem('group'), null,
    menuItem('delete', { danger: true }), menuItem('rippleDelete', { danger: true }),
  ]);
}

export default function Timeline({ simple = false }) {
  const { project, selection, zoom, transition, range, media, past, future, nest } = S.useStore(s => ({ nest: s.nest, project: s.project, selection: s.selection, zoom: s.zoom, transition: s.transition, range: s.range, media: s.media, past: s.past.length, future: s.future.length }));
  const receiving = S.useStore(s => Boolean(s.drag));
  // After an edit (never while zooming or dragging) clips slide to their new place.
  const still = useRef(new Set()); const pressing = useRef(false);
  const seen = useRef(null); const [settling, setSettling] = useState(false);
  const fresh = useMemo(() => (seen.current ? new Set(project.clips.filter(clip => !seen.current.has(clip.id)).map(clip => clip.id)) : new Set()), [project.clips]);
  useLayoutEffect(() => {
    const first = !seen.current; seen.current = new Set(project.clips.map(clip => clip.id));
    if (first) return undefined;
    setSettling(true); const timer = setTimeout(() => { setSettling(false); if (!pressing.current) still.current = new Set(); }, 420); return () => clearTimeout(timer);
  }, [project.clips]);
  const settings = useSettings();
  const { snap, followPlayhead } = settings.editor;
  const scroller = useRef(null); const head = useRef(null); const heads = useRef(null);
  const [view, setView] = useState([0, 1600]);
  const [drag, setDrag] = useState(null);
  const [guide, setGuide] = useState(null); const [slipping, setSlipping] = useState(null);
  const [box, setBox] = useState(null);
  const byId = useMemo(() => new Map(media.map(item => [item.id, item])), [media]);
  const end = P.projectEnd(project);
  const width = Math.max(end * zoom + 400, (view[1] - view[0]) - 2);
  const rows = useMemo(() => {
    const visual = project.tracks.filter(track => track.kind === 'visual').reverse();
    const audio = project.tracks.filter(track => track.kind === 'audio');
    let top = SPARE;
    return [...visual.map((track, index) => ({ track, number: visual.length - index - 1 })), ...audio.map((track, index) => ({ track, number: index + 1 }))].map(row => { const height = rowHeight(row.track, simple); const result = { ...row, top, height }; top += height; return result; });
  }, [project.tracks, simple]);
  const tall = rows.length ? rows.at(-1).top + rows.at(-1).height : 0;

  const readView = useCallback(() => {
    const element = scroller.current;
    if (!element) return;
    if (heads.current) heads.current.scrollTop = element.scrollTop;
    setView(old => { const next = [element.scrollLeft, element.scrollLeft + element.clientWidth]; return old[0] === next[0] && old[1] === next[1] ? old : next; });
  }, []);
  useEffect(() => { const observer = new ResizeObserver(readView); observer.observe(scroller.current); return () => observer.disconnect(); }, [readView]);

  const held = useRef(false); const away = useRef(false);
  const hold = useCallback(value => { held.current = value; }, []);
  /** The person moved the timeline: from here on the playhead does not pull it back while it is out of sight. */
  const byHand = useCallback(() => { away.current = true; requestAnimationFrame(() => { const element = scroller.current; if (!element) return; const at = S.now() * S.getState().zoom - element.scrollLeft; away.current = at < 0 || at > element.clientWidth - 60; }); }, []);
  const walk = direction => { const element = scroller.current; element.scrollTo({ left: element.scrollLeft + direction * element.clientWidth * 0.7, behavior: settings.look.animations ? 'smooth' : 'auto' }); away.current = true; };
  const reveal = () => { const element = scroller.current; away.current = false; element.scrollLeft = Math.max(0, S.now() * zoom - element.clientWidth / 2); };

  // The playhead moves without redrawing the rest.
  useEffect(() => {
    let last = S.now();
    const place = time => {
      if (!head.current) return;
      const x = time * zoom; const step = time - last; last = time;
      head.current.style.transform = `translateX(${x}px)`;
      const element = scroller.current;
      const wide = element.clientWidth; const at = x - element.scrollLeft;
      if (!step || held.current) return;
      if (S.getState().playing && Math.abs(step) < 2.5) {
        // Who moved the timeline to look at another part stays there, until the playhead shows up again.
        if (away.current && at >= 0 && at <= wide - 60) away.current = false;
        if (followPlayhead && !away.current && (at > wide - 60 || at < 0)) element.scrollLeft = Math.max(0, at < 0 ? x - wide + 80 : x - 80);
      } else { away.current = false; if (at < 0 || at > wide) element.scrollLeft = Math.max(0, x - wide / 2); }
    };
    place(S.now());
    return S.onClock(place);
  }, [zoom, followPlayhead]);

  // Zoom keeps the point under the playhead (or the pointer) where it is.
  const anchor = useRef(null); const lastZoom = useRef(zoom);
  useLayoutEffect(() => {
    if (lastZoom.current === zoom) return;
    const element = scroller.current;
    const { time, x } = anchor.current || { time: S.now(), x: clamp(S.now() * lastZoom.current - element.scrollLeft, 0, element.clientWidth) };
    element.scrollLeft = time * zoom - x;
    anchor.current = null; lastZoom.current = zoom; readView();
  }, [zoom, readView]);
  useEffect(() => {
    const element = scroller.current;
    const wheel = event => {
      if (event.ctrlKey || event.metaKey) {
        event.preventDefault();
        const x = event.clientX - element.getBoundingClientRect().left;
        anchor.current = { time: (element.scrollLeft + x) / S.getState().zoom, x };
        S.setState(s => ({ zoom: clamp(s.zoom * Math.exp(-event.deltaY * 0.002), 2, 600) }));
        return;
      }
      // With every track in sight, or over the ruler, the plain wheel goes back and forward in time.
      const level = event.shiftKey || event.target.closest('.ruler') || element.scrollHeight <= element.clientHeight + 1;
      if (level && !event.deltaX) { event.preventDefault(); element.scrollLeft += event.deltaY; }
      byHand();
    };
    // The middle button holds the timeline and drags it; the scroll bar is a press on the element itself.
    const press = event => {
      if (event.button === 0 && event.target === element) { follow(event, byHand, byHand); return; }
      if (event.button !== 1) return;
      event.preventDefault();
      const [x, y, left, top] = [event.clientX, event.clientY, element.scrollLeft, element.scrollTop];
      follow(event, next => { element.scrollLeft = left - next.clientX + x; element.scrollTop = top - next.clientY + y; byHand(); });
    };
    const fit = () => { const length = P.projectEnd(S.getState().project); if (length) { S.setState({ zoom: clamp((element.clientWidth - 40) / length, 2, 600) }); element.scrollLeft = 0; } };
    element.addEventListener('wheel', wheel, { passive: false }); element.addEventListener('pointerdown', press);
    window.addEventListener('ajustar-linha', fit);
    return () => { element.removeEventListener('wheel', wheel); element.removeEventListener('pointerdown', press); window.removeEventListener('ajustar-linha', fit); };
  }, [byHand]);

  const placeOf = event => { const area = scroller.current.querySelector('.lanes').getBoundingClientRect(); return { x: event.clientX - area.left, y: event.clientY - area.top }; };
  const reach = 9 / zoom;

  const onDown = useCallback((event, clip) => {
    event.stopPropagation();
    if (event.type === 'contextmenu') { if (!S.getState().selection.includes(clip.id)) S.select([clip.id]); clipMenu(event, clip); return; }
    if (event.button !== 0) return;
    const add = event.shiftKey || event.ctrlKey || event.metaKey;
    const already = S.getState().selection.includes(clip.id);
    if (add || !already) S.select([clip.id], { add });
    const base = S.getState().project;
    if (add || P.trackOf(base, clip)?.locked) return;
    const origin = placeOf(event);
    if (event.altKey && P.TIMED.has(clip.type)) {
      // Slip: the cut stays, the part of the file inside it changes.
      const limit = P.sourceLimit(clip, S.mediaOf(clip.mediaId)); const key = `deslizar:${Date.now()}`; const player = S.getPlayer();
      player?.pause(); if (player && (player.time < clip.start || player.time >= endOf(clip))) player.seek(clip.start);
      setSlipping(clip.id);
      follow(event, next => S.edit(() => P.slipClip(base, clip.id, (origin.x - placeOf(next).x) / zoom * (clip.speed || 1), limit), { key }), () => setSlipping(null));
      return;
    }
    let result = null;
    follow(event, next => {
      const point = placeOf(next);
      if (!result && Math.hypot(point.x - origin.x, point.y - origin.y) < 5) return;
      const ids = S.getState().selection.filter(id => !P.trackOf(base, P.clipById(base, id))?.locked);
      const moving = ids.map(id => P.clipById(base, id));
      let delta = Math.max((point.x - origin.x) / zoom, -Math.min(...moving.map(item => item.start)));
      const element = scroller.current; const bounds = element.getBoundingClientRect();
      if (next.clientX > bounds.right - 30) element.scrollLeft += 14; else if (next.clientX < bounds.left + 30) element.scrollLeft -= 14;
      let line = null;
      if (snap) {
        const points = P.snapPoints(base, ids, S.now());
        const starts = P.snap(clip.start + delta, points, reach); const ends = P.snap(endOf(clip) + delta, points, reach);
        if (starts !== null && (ends === null || Math.abs(starts - clip.start - delta) <= Math.abs(ends - endOf(clip) - delta))) { delta = starts - clip.start; line = starts; } else if (ends !== null) { delta = ends - endOf(clip); line = ends; }
      }
      const same = rows.filter(row => row.track.kind === (clip.type === 'audio' ? 'audio' : 'visual'));
      const over = rows.find(row => point.y >= row.top && point.y < row.top + row.height);
      let target = clip.track;
      if (ids.length === 1 || moving.every(item => item.track === clip.track)) {
        if (over && over.track.kind === same[0].track.kind) target = over.track.id;
        else if (same[0].track.kind === 'visual' ? point.y < SPARE : point.y >= tall) target = 'new';
      }
      const own = rows.find(row => row.track.id === clip.track);
      const row = rows.find(item => item.track.id === target);
      const y = target === 'new' ? (same[0].track.kind === 'visual' ? -own.top : tall - own.top) : row.top - own.top;
      result = { ids, delta, target };
      setGuide(line); setDrag({ ids: new Set(ids), x: delta * zoom, y, target });
    }, () => {
      setDrag(null); setGuide(null); still.current = new Set(result?.ids);
      if (!result) { if (already && !add && S.getState().selection.length > 1) S.select([clip.id]); if (settings.editor.seekOnClick && !result) S.getPlayer()?.seek(clamp(origin.x / zoom, clip.start, endOf(clip) - 0.001)); return; }
      const { ids, delta, target } = result;
      S.edit(project_ => (target === 'new' ? (ids.length === 1 ? P.moveToNewTrack(project_, ids[0], clip.start + delta) : P.moveClips(project_, ids, delta)) : P.moveClips(project_, ids, delta, target === clip.track ? null : target)));
    });
  }, [zoom, snap, rows, tall, reach, settings.editor.seekOnClick]);

  const onTrim = useCallback((event, clip, edge) => {
    event.stopPropagation();
    if (event.button !== 0) return;
    S.select([clip.id]);
    const base = S.getState().project;
    const origin = event.clientX;
    const limit = P.sourceLimit(clip, S.mediaOf(clip.mediaId));
    const key = `trim:${clip.id}:${Date.now()}`;
    let changed = false;
    S.getPlayer()?.pause();
    pressing.current = true; still.current = new Set([clip.id]);
    follow(event, next => {
      let time = (edge === 'start' ? clip.start : endOf(clip)) + (next.clientX - origin) / zoom;
      const found = snap ? P.snap(time, P.snapPoints(base, [clip.id], S.now()), reach) : null;
      if (found !== null) time = found;
      setGuide(found); changed = true;
      S.edit(() => P.trimClip(base, clip.id, edge, time, limit), { key });
      const now_ = P.clipById(S.getState().project, clip.id);
      if (now_ && clip.type !== 'audio') S.getPlayer()?.seek(edge === 'start' ? now_.start : endOf(now_) - 0.02);
    }, () => { pressing.current = false; setGuide(null); if (!changed) S.getPlayer()?.seek(edge === 'start' ? clip.start : endOf(clip) - 0.02); });
  }, [zoom, snap, reach]);

  const onEmpty = event => {
    if (event.button !== 0) return;
    const origin = placeOf(event);
    const before = event.shiftKey ? S.getState().selection : [];
    let moved = false;
    follow(event, next => {
      const point = placeOf(next);
      if (!moved && Math.hypot(point.x - origin.x, point.y - origin.y) < 5) return;
      moved = true;
      const area = { left: Math.min(origin.x, point.x), top: Math.min(origin.y, point.y), right: Math.max(origin.x, point.x), bottom: Math.max(origin.y, point.y) };
      setBox(area);
      const inside = S.getState().project.clips.filter(clip => { const row = rows.find(item => item.track.id === clip.track); return row && clip.start * zoom < area.right && endOf(clip) * zoom > area.left && row.top < area.bottom && row.top + row.height > area.top; }).map(clip => clip.id);
      S.setState({ selection: P.withGroups(S.getState().project, [...new Set([...before, ...inside])]), transition: null });
    }, () => {
      setBox(null);
      if (moved) return;
      S.setState({ selection: [], transition: null });
      S.getPlayer()?.seek(origin.x / zoom);
    });
  };

  const lanes = useRef(null);
  useEffect(() => {
    const drop = event => {
      const { payload, x, y } = event.detail;
      const area = lanes.current.getBoundingClientRect();
      const row = rows.find(item => y - area.top >= item.top && y - area.top < item.top + item.height);
      const time = Math.max(0, (x - area.left) / zoom);
      // Over an example of a template, a picture takes its place.
      const example = payload.kind === 'media' && payload.ids.length === 1 && row && project.clips.find(clip => clip.track === row.track.id && clip.slot && !clip.slot.own && time >= clip.start && time < endOf(clip));
      if (example && !row.track.locked && putInSlot(example.id, S.mediaOf(payload.ids[0]))) return;
      const near = snap ? P.snap(time, P.snapPoints(S.getState().project, [], S.now()), reach) : null;
      insertPayload(payload, { time: near ?? time, trackId: row?.track.id || 'new' });
    };
    const target = lanes.current.closest('[data-drop]');
    target.addEventListener('soltar', drop);
    return () => target.removeEventListener('soltar', drop);
  }, [rows, zoom, snap, reach, project]);

  const neighbours = useMemo(() => new Set(project.clips.filter(clip => P.PICTURE.has(clip.type) && P.previousNeighbour(project, clip) && P.PICTURE.has(P.previousNeighbour(project, clip).type)).map(clip => clip.id)), [project]);
  const [from, to] = [view[0] - 200, view[1] + 200];

  return <section className={cx('timeline panel', simple && 'simple', receiving && 'receiving', slipping && 'slipping', nest.length > 0 && 'inside')} aria-label={t('Linha do tempo')} data-drop="timeline">
    {nest.length > 0 && <nav className="nest" aria-label={t('Clipe composto aberto')}><Button icon={ArrowLeft} title={showKeys('closeCompound')} onClick={() => S.closeCompound()}>{t('Voltar')}</Button>{nest.map((level, depth) => <button type="button" key={level.id} onClick={() => S.closeCompound(depth)}>{depth ? nest[depth - 1].name : t('Vídeo inteiro')}</button>)}<b>{nest.at(-1).name}</b></nav>}
    <div className="timeline-bar">
      <Tool icon={Undo2} label={t('Desfazer')} keys={showKeys('undo')} disabled={!past} onClick={() => run('undo')}/><Tool icon={Redo2} label={t('Refazer')} keys={showKeys('redo')} disabled={!future} onClick={() => run('redo')}/><i className="gap"/>
      <Tool icon={Scissors} label={t('Dividir')} keys={showKeys('split')} onClick={() => run('split')}/><Tool icon={Trash2} label={t('Excluir')} keys={showKeys('delete')} disabled={!selection.length && !transition} onClick={() => run('delete')}/>
      {!simple && <><Tool icon={Flag} label={t('Marcador')} keys={showKeys('marker')} onClick={() => run('marker')}/><i className="gap"/>
        <Tool icon={Magnet} label={t('Ímã da faixa principal')} keys={showKeys('magnet')} active={project.magnet} onClick={() => run('magnet')}/><Tool icon={ArrowLeftRight} label={t('Encaixe automático')} keys={showKeys('snap')} active={snap} onClick={() => run('snap')}/></>}
      <span className="grow"/>
      <Tool icon={ChevronsLeft} label={t('Voltar na linha do tempo')} disabled={view[0] <= 0} onClick={() => walk(-1)}/><Tool icon={Crosshair} label={t('Ir até a agulha')} onClick={reveal}/><Tool icon={ChevronsRight} label={t('Avançar na linha do tempo')} disabled={view[1] >= width - 1} onClick={() => walk(1)}/><i className="gap"/>
      <Tool icon={Minus} label={t('Afastar a linha do tempo')} keys={showKeys('zoomOut')} onClick={() => run('zoomOut')}/>
      <input type="range" className="zoom" aria-label={t('Zoom da linha do tempo')} min={Math.log(2)} max={Math.log(600)} step="0.01" value={Math.log(zoom)} onChange={event => S.setState({ zoom: Math.exp(Number(event.target.value)) })}/>
      <Tool icon={Plus} label={t('Aproximar a linha do tempo')} keys={showKeys('zoomIn')} onClick={() => run('zoomIn')}/><Tool icon={ZoomIn} label={t('Ver tudo na linha do tempo')} keys={showKeys('zoomFit')} onClick={() => run('zoomFit')}/>
    </div>
    <div className="timeline-body">
      <div className="track-heads" ref={heads}><div style={{ height: HEAD + SPARE }}/>{rows.map(row => <TrackHead key={row.track.id} {...row} simple={simple}/>)}<div style={{ height: 40 }}/></div>
      <div className="timeline-scroll" ref={scroller} onScroll={readView}>
        <div className="timeline-area" style={{ width, minHeight: `max(100%, ${tall + HEAD + 40}px)` }}>
          <Ruler zoom={zoom} view={view} fps={project.canvas.fps} markers={project.markers} range={range} onHold={hold}/>
          <div className={cx('lanes', settling && !drag && 'gliding')} ref={lanes} onPointerDown={onEmpty}>
            <div className={cx('lane spare', drag?.target === 'new' && 'target')} style={{ top: 0, height: SPARE }}>{(receiving || drag) && <span>{t('Nova camada')}</span>}</div>
            {rows.map(({ track, top, height }) => <div key={track.id} className={cx('lane', track.kind, track.main && 'main', track.hidden && 'off', drag?.target === track.id && 'target')} style={{ top, height }}/>)}
            {rows.map(({ track, top, height }) => <div key={track.id} className="lane-clips" style={{ top }}>
              {project.clips.filter(clip => clip.track === track.id && endOf(clip) * zoom > from && clip.start * zoom < to).map(clip => <Clip key={clip.id} enter={fresh.has(clip.id) ? 'fresh' : still.current.has(clip.id) ? 'placed' : ''} clip={clip} media={byId.get(clip.mediaId)} zoom={zoom} height={height} selected={selection.includes(clip.id)} locked={track.locked}
                shift={drag?.ids.has(clip.id) ? drag : null} pictures={settings.power.thumbnails} waves={settings.power.waveforms} view={view} joined={neighbours.has(clip.id)} band={Math.round(17 * settings.look.textSize / 100)} onDown={onDown} onTrim={onTrim} onOpen={S.openCompound}/>)}
            </div>)}
            {guide !== null && <i className="snap-line" style={{ left: guide * zoom }}/>}
            {box && <i className="select-box" style={{ left: box.left, top: box.top, width: box.right - box.left, height: box.bottom - box.top }}/>}
            {!project.clips.length && <p className="timeline-hint">{t('Arraste uma mídia para cá ou clique em “+” na biblioteca.')}</p>}
          </div>
          <div className="playhead" ref={head}><i/></div>
        </div>
      </div>
    </div>
  </section>;
}
