import { useEffect, useRef, useState } from 'react';
import { ChevronFirst, ChevronLast, Maximize, Pause, Play, Repeat, RotateCw, SkipBack, SkipForward, Volume2, VolumeX } from 'lucide-react';
import { FORMATS } from '../core/catalog.js';
import * as P from '../core/project.js';
import { EYE, planeOf, toPicture } from '../core/plane.js';
import { endOf, formatTime } from '../core/time.js';
import { Player } from '../engine/player.js';
import * as S from './store.js';
import { run, showKeys } from './commands.js';
import { getSettings, setSettings, useSettings } from './settings.js';
import { Button, Select, Tool, cx, follow, openMenu } from './kit.jsx';
import { errorText } from '../api.js';
import { t } from './text.js';

/** Box over the selected picture: move, resize and turn without leaving the monitor. */
function Handles({ frame }) {
  const { project, selection, pick } = S.useStore(s => ({ project: s.project, selection: s.selection, pick: s.pick }));
  const [bounds, setBounds] = useState(null);
  const [lines, setLines] = useState([]);
  const clip = selection.length === 1 ? P.clipById(project, selection[0]) : null;
  const id = clip && clip.type !== 'audio' && (clip.type !== 'adjust' || clip.mask) ? clip.id : null;
  useEffect(() => {
    const read = () => { const next = id ? S.getPlayer()?.renderer.bounds.get(id) || null : null; setBounds(old => (old === next || (old && next && ['cx', 'cy', 'w', 'h', 'rotation', 'pitch', 'yaw'].every(name => Math.abs(old[name] - next[name]) < 1e-4) && String(old.crop) === String(next.crop)) ? old : next)); };
    read();
    return S.onClock(read);
  }, [id, project]);
  if (!bounds || !clip || pick || P.trackOf(project, clip)?.locked) return null;
  const now = S.now();
  if (now < clip.start - 0.01 || now > endOf(clip) + 0.01) return null;
  const [w, h] = [frame.width, frame.height];
  const [l, r, tp, b] = bounds.crop || [0, 0, 0, 0];
  const value = name => { const player = S.getPlayer(); return P.paramAt(clip, name, S.clamp(S.sourceAt(clip, player.time - clip.start), clip.in, clip.out)); };

  const move = event => {
    if (event.button !== 0) return;
    event.stopPropagation(); event.preventDefault();
    const [x0, y0] = [value('x'), value('y')];
    const base = S.getState().project; const key = `tela:${Date.now()}`;
    follow(event, next => {
      let x = x0 + (next.clientX - event.clientX) / w * 100; let y = y0 + (next.clientY - event.clientY) / h * 100;
      const found = [];
      if (!next.altKey) {
        // Centre, edges and thirds attract the picture.
        const half = [bounds.w / 2 * 100, bounds.h / 2 * 100];
        const attract = (position, size, axis) => { for (const [target, line] of [[0, 50], [-50 + size, 0], [50 - size, 100], [-50 / 3, 100 / 3], [50 / 3, 200 / 3]]) if (Math.abs(position - target) < 1.2) { found.push([axis, line]); return target; } return position; };
        x = attract(x, half[0], 'v'); y = attract(y, half[1], 'h');
      }
      setLines(found);
      S.edit(() => P.setParams(base, [clip.id], { x, y }, S.now()), { key });
    }, () => setLines([]));
  };
  const centre = event => { const area = event.currentTarget.closest('.stage-frame').getBoundingClientRect(); return [area.left + bounds.cx * w, area.top + bounds.cy * h]; };
  const resize = event => {
    event.stopPropagation(); event.preventDefault();
    const [cx_, cy_] = centre(event); const scale = value('scale'); const base = S.getState().project; const key = `tela:${Date.now()}`;
    const start = Math.hypot(event.clientX - cx_, event.clientY - cy_);
    follow(event, next => S.edit(() => P.setParams(base, [clip.id], { scale: scale * Math.hypot(next.clientX - cx_, next.clientY - cy_) / Math.max(4, start) }, S.now()), { key }));
  };
  const turn = event => {
    event.stopPropagation(); event.preventDefault();
    const [cx_, cy_] = centre(event); const rotation = value('rotation'); const base = S.getState().project; const key = `tela:${Date.now()}`;
    const angle = item => Math.atan2(item.clientY - cy_, item.clientX - cx_) * 180 / Math.PI;
    const start = angle(event);
    follow(event, next => { let result = rotation + angle(next) - start; if (result > 180) result -= 360; if (result < -180) result += 360; const near = Math.round(result / 45) * 45; if (Math.abs(result - near) < 3) result = near; S.edit(() => P.setParams(base, [clip.id], { rotation: result }, S.now()), { key }); });
  };
  const box = { left: (bounds.cx - bounds.w / 2 + bounds.w * l) * w, top: (bounds.cy - bounds.h / 2 + bounds.h * tp) * h, width: bounds.w * (1 - l - r) * w, height: bounds.h * (1 - tp - b) * h };
  const origin = `${bounds.cx * w - box.left}px ${bounds.cy * h - box.top}px`;
  return <>
    {lines.map(([axis, at]) => <i key={axis} className={cx('magnet-line', axis)} style={axis === 'v' ? { left: `${at}%` } : { top: `${at}%` }}/>)}
    <div className="handles" style={{ ...box, transform: `rotate(${bounds.rotation}deg)${bounds.pitch || bounds.yaw ? ` perspective(${EYE * Math.max(bounds.w * w, bounds.h * h)}px) rotateX(${bounds.pitch}deg) rotateY(${bounds.yaw}deg)` : ''}`, transformOrigin: origin }} onPointerDown={move} onDoubleClick={() => { if (clip.text) document.querySelector('.inspector textarea, .step-panel textarea')?.focus(); }}>
      {['nw', 'ne', 'sw', 'se'].map(corner => <b key={corner} className={corner} onPointerDown={resize}/>)}
      <b className={cx('turn', box.top + box.height > h - 8 && 'inside')} onPointerDown={turn}><RotateCw size={11}/></b>
    </div>
  </>;
}

/** Choosing a colour or an area of the picture for another tool. */
function PickLayer() {
  const pick = S.useStore(s => s.pick);
  const [box, setBox] = useState(null);
  if (!pick) return null;
  const finish = value => { S.setState({ pick: null }); setBox(null); pick.done(value); };
  const down = event => {
    const area = event.currentTarget.getBoundingClientRect();
    const at = item => [S.clamp((item.clientX - area.left) / area.width, 0, 1), S.clamp((item.clientY - area.top) / area.height, 0, 1)];
    const [x, y] = at(event);
    if (pick.kind === 'color') {
      const { canvas } = S.getPlayer().renderer;
      const copy = new OffscreenCanvas(canvas.width, canvas.height).getContext('2d', { willReadFrequently: true });
      copy.drawImage(canvas, 0, 0);
      const { data } = copy.getImageData(Math.min(canvas.width - 3, Math.round(x * canvas.width)), Math.min(canvas.height - 3, Math.round(y * canvas.height)), 3, 3);
      const mean = [0, 1, 2].map(channel => Math.round([...Array(9)].reduce((sum, _, index) => sum + data[index * 4 + channel], 0) / 9));
      finish(`#${mean.map(value => value.toString(16).padStart(2, '0')).join('')}`);
      return;
    }
    follow(event, next => { const [x2, y2] = at(next); setBox({ x: Math.min(x, x2), y: Math.min(y, y2), w: Math.abs(x2 - x), h: Math.abs(y2 - y) }); }, next => { const [x2, y2] = at(next); finish({ x: Math.min(x, x2), y: Math.min(y, y2), w: Math.max(0.03, Math.abs(x2 - x)), h: Math.max(0.03, Math.abs(y2 - y)) }); });
  };
  return <div className="pick-layer" onPointerDown={down}><p>{pick.text}<button type="button" onPointerDown={event => event.stopPropagation()} onClick={() => finish(null)}>{t('Cancelar')}</button></p>
    {box && <i style={{ left: `${box.x * 100}%`, top: `${box.y * 100}%`, width: `${box.w * 100}%`, height: `${box.h * 100}%` }}/>}</div>;
}

function Timecode({ fps, total }) {
  const text = useRef(null); const level = useRef(null);
  useEffect(() => {
    const show = time => { if (text.current) text.current.textContent = formatTime(time, fps); if (level.current) level.current.style.transform = `scaleX(${Math.min(1, S.getPlayer()?.level() || 0)})`; };
    show(S.now());
    return S.onClock(show);
  }, [fps]);
  return <div className="timecode"><span ref={text}/><small>/ {formatTime(total, fps)}</small><i className="level" aria-hidden><b ref={level}/></i></div>;
}

export default function Monitor({ simple }) {
  const holder = useRef(null); const place = useRef(null);
  const { project, media, playing } = S.useStore(s => ({ project: s.project, media: s.media, playing: s.playing }));
  const settings = useSettings();
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [problem, setProblem] = useState('');
  const [loop, setLoop] = useState(false);
  const looping = useRef(false); looping.current = loop;

  useEffect(() => {
    // A fresh canvas for each monitor: a graphics context cannot be opened twice.
    const canvas = document.createElement('canvas');
    canvas.setAttribute('aria-label', t('Imagem da montagem'));
    place.current.prepend(canvas);
    let player;
    try { player = new Player(canvas); } catch (error) { setProblem(errorText(error)); return undefined; }
    S.setPlayer(player);
    player.setProject(S.getState().project, S.getState().media);
    player.onTime = S.tick;
    player.onDraw = () => { if (!player.playing) S.tick(player.time); };
    player.onState = value => {
      S.setState({ playing: value });
      if (!value && looping.current && player.time >= (S.getState().range?.to ?? player.end) - 0.03 && !player.leaving) { player.seek(S.getState().range?.from ?? 0); player.play(S.getState().range?.to ?? null); }
    };
    player.onMediaError = S.unplayable;
    player.onCodeProblem = S.codeStopped;
    player.onError = error => S.notify(t(errorText(error)), 'error');
    player.volume = getSettings().video.volume;
    return () => { player.leaving = true; player.dispose(); canvas.remove(); S.setPlayer(null); S.setState({ playing: false }); };
  }, []);
  useEffect(() => { S.getPlayer()?.setProject(project, media); }, [project, media]);
  const { quality, fps, proxies, effects, cutout } = settings.power;
  useEffect(() => { S.getPlayer()?.setSettings({ quality, fps, proxies: proxies !== 'off', effects, cutout }); }, [quality, fps, proxies, effects, cutout]);
  // The recognition library only enters when a clip asks for the cut-out.
  const wantsCutout = cutout && project.clips.some(clip => clip.cutout || clip.inner?.clips.some(inner => inner.cutout));
  useEffect(() => {
    const player = S.getPlayer();
    if (!player || !wantsCutout) return;
    import('../engine/vision.js').then(({ LiveCutout }) => {
      const live = new LiveCutout(() => player.invalidate(), error => S.notify(`${t('O recorte de pessoas não pôde ser carregado.')} ${errorText(error)}`, 'error'));
      player.cutout = (item, picture) => live.mask(item, picture);
      player.invalidate();
    });
  }, [wantsCutout]);

  const { width: fw, height: fh } = P.frameSize(project.canvas);
  useEffect(() => {
    const measure = () => { const box = holder.current.getBoundingClientRect(); const fit = Math.min(box.width / fw, box.height / fh); setSize({ width: Math.floor(fw * fit), height: Math.floor(fh * fit) }); S.getPlayer()?.invalidate(); };
    const observer = new ResizeObserver(measure);
    observer.observe(holder.current); measure();
    return () => observer.disconnect();
  }, [fw, fh]);

  const pickClip = event => {
    if (event.button !== 0) return;
    const player = S.getPlayer(); if (!player) return;
    const area = event.currentTarget.getBoundingClientRect();
    const [x, y] = [(event.clientX - area.left) / area.width, (event.clientY - area.top) / area.height];
    const hits = [...player.renderer.bounds].filter(([, item]) => { const at = toPicture(planeOf({ ...item, cx: item.cx * fw, cy: item.cy * fh, w: item.w * fw, h: item.h * fh }), x * fw, y * fh); if (!at) return false; const [u, v] = [at[0] / 2 + 0.5, at[1] / 2 + 0.5]; const [l, r, tp, b] = item.crop || [0, 0, 0, 0]; return u > l && u < 1 - r && v > tp && v < 1 - b; }).map(([id]) => id).filter(id => P.clipById(project, id));
    S.select(hits.length ? [hits.at(-1)] : []);
  };
  const { guides } = settings.editor;
  return <section className="monitor panel" aria-label={t('Monitor')}>
    <div className="stage"><div className="stage-room" ref={holder}><div className="stage-frame" style={size} ref={place} onPointerDown={pickClip}>
      {guides && <div className="guides" aria-hidden><i/><i/><i/><i/><b/><em/></div>}
      {guides && size.height > size.width * 1.5 && <div className="covered" aria-hidden><i/><i/><i/><span>{t('Aqui ficam os botões e o texto do TikTok, Reels e Shorts')}</span></div>}
      {!playing && <Handles frame={size}/>}
      <PickLayer/>
      {problem && <p className="stage-problem">{t(problem)}</p>}
    </div></div>
      <div className="transport">
        <Timecode fps={project.canvas.fps} total={P.projectEnd(project)}/>
        <div className="transport-main">
          {!simple && <Tool icon={ChevronFirst} label={t('Corte anterior')} keys={showKeys('previousCut')} onClick={() => run('previousCut')}/>}
          <Tool icon={SkipBack} label={t('Quadro anterior')} keys={showKeys('back')} onClick={() => run('back')}/>
          <button type="button" className="play" aria-label={playing ? t('Pausar') : t('Reproduzir')} title={`${playing ? t('Pausar') : t('Reproduzir')} (${showKeys('play')})`} onClick={() => run('play')}>{playing ? <Pause size="1.4em" fill="currentColor"/> : <Play size="1.4em" fill="currentColor"/>}</button>
          <Tool icon={SkipForward} label={t('Próximo quadro')} keys={showKeys('forward')} onClick={() => run('forward')}/>
          {!simple && <Tool icon={ChevronLast} label={t('Próximo corte')} keys={showKeys('nextCut')} onClick={() => run('nextCut')}/>}
        </div>
        <div className="transport-end">
          <Tool icon={Repeat} label={t('Repetir')} active={loop} onClick={() => setLoop(!loop)}/>
          <Tool icon={settings.video.volume ? Volume2 : VolumeX} label={settings.video.volume ? t('Silenciar monitor') : t('Ativar som do monitor')} onClick={() => { const volume = settings.video.volume ? 0 : 1; setSettings('video', { volume }); S.getPlayer()?.setVolume(volume); }}/>
          {!simple && <Select label={t('Qualidade da prévia')} value={quality} onChange={value => setSettings('power', { quality: value, profile: 'custom' })} options={[['auto', t('Auto')], ['full', t('Total')], ['half', '1/2'], ['quarter', '1/4']]}/>}
          <Button kind="tool ratio" title={t('Formato do vídeo')} aria-label={t('Formato do vídeo')} onClick={event => openMenu(event, FORMATS.map(([id, name]) => [`${id}  ${t(name)}`, () => S.edit(old => ({ ...old, canvas: { ...old.canvas, ratio: id } })), { checked: project.canvas.ratio === id }]))}>{project.canvas.ratio}</Button>
          <Tool icon={Maximize} label={t('Tela cheia')} keys={showKeys('fullscreen')} onClick={() => run('fullscreen')}/>
        </div>
      </div>
    </div>
  </section>;
}
