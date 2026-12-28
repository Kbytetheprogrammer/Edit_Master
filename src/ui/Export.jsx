import { useEffect, useRef, useState } from 'react';
import { CheckCircle2 } from 'lucide-react';
import { saveDialog } from '../lab.js';
import { engine, errorText, isCancelled } from '../api.js';
import * as P from '../core/project.js';
import { formatTime } from '../core/time.js';
import * as S from './store.js';
import { setSettings, useSettings } from './settings.js';
import { Button, Chips, Dialog, Row, Section, Select } from './kit.jsx';
import { t } from './text.js';

let known = null;
/** Encoders of the graphics card that really work on this computer. Tested once. */
function useEncoders() {
  const [list, setList] = useState(known);
  useEffect(() => { if (!known) engine('encoders').then(found => { known = found; setList(found); }).catch(() => setList([])); }, []);
  return list;
}
const DEVICES = { nvenc: 'NVIDIA (NVENC)', qsv: 'Intel (Quick Sync)', amf: 'AMD (AMF)' };
const QUALITIES = [[17, 'Máxima'], [20, 'Alta'], [24, 'Equilibrada'], [29, 'Arquivo pequeno']];

/** Rough size, from typical results of each quality. */
function estimate({ width, height, fps, quality, codec, seconds }) {
  const bits = width * height * fps * 0.13 * 2 ** ((20 - quality) / 6) * (codec === 'h265' ? 0.6 : 1) + 192_000;
  const megabytes = bits * seconds / 8 / 1_000_000;
  return megabytes > 1000 ? `${(megabytes / 1000).toFixed(1)} GB` : `${Math.max(1, Math.round(megabytes))} MB`;
}

export function ExportForm({ simple, onClose }) {
  const { project, media, range } = S.useStore(s => ({ project: s.project, media: s.media, range: s.range }));
  const { video, power } = useSettings();
  const encoders = useEncoders();
  const [kind, setKind] = useState(video.format);
  const [part, setPart] = useState(range ? 'range' : 'all');
  const [work, setWork] = useState(null); const [done, setDone] = useState(null); const [problem, setProblem] = useState('');
  const stop = useRef(null);
  const [options, setOptions] = useState({ shorter: Math.max(project.canvas.height, 480), fps: project.canvas.fps, codec: video.codec, device: video.device, quality: video.quality });
  const change = values => { setOptions(old => ({ ...old, ...values })); setSettings('video', { ...('codec' in values && { codec: values.codec }), ...('device' in values && { device: values.device }), ...('quality' in values && { quality: values.quality }) }); };
  const total = P.projectEnd(project);
  const span = part === 'range' && range ? [range.from, Math.min(range.to, total)] : [0, total];
  const seconds = Math.max(0, span[1] - span[0]);
  const movie = kind === 'mp4' || kind === 'mov';
  const picture = kind !== 'audio';
  const gif = kind === 'gif';
  const shorter = gif ? Math.min(options.shorter, 480) : options.shorter;
  const fps = gif ? Math.min(options.fps, 15) : options.fps;
  const { width, height } = P.frameSize(project.canvas, shorter);
  const devices = [['cpu', t('Processador (compatível com tudo)')], ...(encoders || []).filter(item => item.codec === options.codec).map(item => [item.device, DEVICES[item.device]])];
  const device = devices.some(item => item[0] === options.device) ? options.device : 'cpu';

  useEffect(() => () => { stop.current?.abort(); }, []);
  const begin = async () => {
    setProblem(''); setDone(null);
    const extension = kind === 'still' ? 'png' : kind === 'audio' ? 'mp3' : kind;
    const filters = kind === 'audio' ? ['mp3', 'wav', 'flac', 'm4a', 'ogg'].map(id => ({ name: id.toUpperCase(), extensions: [id] })) : [{ name: extension.toUpperCase(), extensions: [extension] }];
    let path = await saveDialog({ title: t('Exportar'), defaultPath: `${project.name.replace(/[\\/:*?"<>|]/g, '') || 'video'}.${extension}`, filters });
    if (!path) return;
    if (!/\.\w{2,4}$/.test(path)) path += `.${extension}`;
    const { exportSound, exportStill, exportVideo } = await import('../engine/exporter.js');
    const player = S.getPlayer();
    player?.pause();
    const controller = new AbortController(); stop.current = controller;
    setWork({ stage: 'audio', share: 0 });
    // The monitor stops drawing so the whole graphics card works for the export.
    if (player) player.hold = true;
    try {
      const wantsCutout = kind !== 'audio' && project.clips.some(clip => clip.cutout || clip.inner?.clips.some(inner => inner.cutout));
      const cutout = wantsCutout ? await (await import('../engine/vision.js')).exactCutout() : null;
      const result = kind === 'audio' ? await exportSound(project, media, { path, from: span[0], to: span[1] }, setWork, controller.signal)
        : kind === 'still' ? await exportStill(project, media, path, S.now(), shorter, { cutout })
          : await exportVideo(project, media, { path, format: kind, codec: options.codec, device, quality: options.quality, shorter, fps, from: span[0], to: span[1], cutout }, setWork, controller.signal);
      setDone({ ...result, kind });
      setSettings('video', { format: kind });
    } catch (error) { if (isCancelled(error)) S.notify(t('Exportação cancelada.')); else setProblem(t(errorText(error))); }
    finally { if (player) { player.hold = false; player.invalidate(); } stop.current = null; setWork(null); }
  };

  if (work) {
    const share = work.stage === 'finish' ? 1 : work.share;
    return <div className="exporting"><b>{Math.floor(share * 100)}%</b><div className="bar"><i style={{ width: `${share * 100}%` }}/></div>
      <p>{work.stage === 'audio' ? t('Preparando o som') : work.stage === 'finish' ? t('Fechando o arquivo') : t('Criando a imagem')}{work.seconds > 1 && share > 0.03 && ` · ${t('faltam {n}', { n: formatTime(work.seconds) })}`}</p>
      <Button onClick={() => stop.current?.abort()}>{t('Cancelar')}</Button></div>;
  }
  if (done) return <div className="export-done"><CheckCircle2 size="2.4em"/><b>{t('Pronto!')}</b><p className="path">{done.path}</p>{done.bytes > 0 && <p className="hint">{`${(done.bytes / 1_000_000).toFixed(1)} MB`}</p>}
    <div className="buttons">{(done.kind === 'mp4' || done.kind === 'mov') && <Button kind="primary" onClick={() => S.openPanel('youtube', { path: done.path })}>{t('Publicar no YouTube')}</Button>}<Button onClick={() => setDone(null)}>{t('Exportar de novo')}</Button>{onClose && <Button onClick={onClose}>{t('Fechar')}</Button>}</div></div>;

  const kinds = [['mp4', 'MP4'], ...(simple ? [] : [['mov', 'MOV']]), ['gif', 'GIF'], ['audio', 'Só o som'], ['still', 'Foto']];
  const facts = kind === 'still' ? `${width}×${height}` : kind === 'audio' ? formatTime(seconds) : [formatTime(seconds), movie && t('cerca de {n}', { n: estimate({ width, height, fps, quality: options.quality, codec: options.codec, seconds }) })].filter(Boolean).join(', ');
  return <div className="export-form">
    <Row label={t('Formato')}><Chips label={t('Formato')} value={kind} onChange={setKind} options={kinds.map(([id, name]) => [id, t(name)])}/></Row>
    {picture && <Row label={t('Tamanho')}><Select label={t('Tamanho')} value={shorter} onChange={value => change({ shorter: Number(value) })} options={(gif ? [240, 360, 480] : [480, 720, 1080, 1440, 2160]).map(value => { const size = P.frameSize(project.canvas, value); return [value, `${value === 2160 ? '4K' : `${value}p`} (${size.width}×${size.height})`]; })}/></Row>}
    {(movie || gif) && <Row label={t('Quadros por segundo')}><Select label={t('Quadros por segundo')} value={fps} onChange={value => change({ fps: Number(value) })} options={(gif ? [8, 10, 12, 15] : [24, 25, 30, 50, 60]).map(value => [value, value])}/></Row>}
    {movie && <Row label={t('Qualidade')}><Select label={t('Qualidade')} value={QUALITIES.reduce((best, item) => (Math.abs(item[0] - options.quality) < Math.abs(best - options.quality) ? item[0] : best), 20)} onChange={quality => change({ quality: Number(quality) })} options={QUALITIES.map(([id, name]) => [id, t(name)])}/></Row>}
    {kind !== 'still' && range && <Row label={t('Trecho')}><Chips label={t('Trecho')} value={part} onChange={setPart} options={[['all', t('Tudo')], ['range', `${formatTime(range.from)} a ${formatTime(range.to)}`]]}/></Row>}
    {movie && !simple && <Section title={t('Avançado')}><Row label={t('Compressão')} hint={options.codec === 'h265' ? t('Arquivo menor. Alguns aparelhos antigos não abrem.') : t('Abre em qualquer lugar.')}><Chips label={t('Compressão')} value={options.codec} onChange={codec => change({ codec })} options={[['h264', 'H.264'], ['h265', 'H.265']]}/></Row>
      <Row label={t('Quem faz a conversão')} hint={encoders === null ? t('Testando a placa de vídeo…') : encoders.length ? undefined : t('A placa de vídeo deste computador não oferece conversão.')}><Select label={t('Quem faz a conversão')} value={device} onChange={value => change({ device: value })} options={devices}/></Row></Section>}
    {!power.effects && picture && <p className="hint">{t('Os efeitos desligados na prévia aparecem no arquivo exportado.')}</p>}
    {problem && <p className="problem" role="alert">{problem}</p>}
    <div className="export-go"><span>{facts}</span><Button kind="primary big" disabled={!project.clips.length} onClick={begin}>{t('Exportar')}</Button></div>
    {!project.clips.length && <p className="hint">{t('Coloque algo na linha do tempo para exportar.')}</p>}
  </div>;
}
/** The frame under the cursor, with the shape the file will have. */
function Cover() {
  const holder = useRef(null);
  const { name, canvas } = S.useStore(s => ({ name: s.project.name, canvas: s.project.canvas }));
  useEffect(() => {
    const player = S.getPlayer(); if (!player) return;
    const target = holder.current; const source = player.renderer.canvas;
    const { width, height } = P.frameSize(canvas, 480);
    target.width = width; target.height = height;
    // Copied right after a drawing: the picture of the monitor does not survive the frame.
    const before = player.onDraw;
    player.onDraw = (...values) => { before?.(...values); target.getContext('2d').drawImage(source, 0, 0, width, height); player.onDraw = before; };
    player.invalidate();
    return () => { if (player.onDraw !== before) player.onDraw = before; };
  }, [canvas]);
  return <figure className="cover"><canvas ref={holder}/><figcaption>{name}</figcaption></figure>;
}
export default function ExportDialog({ onClose }) {
  return <Dialog title={t('Exportar')} size="large" onClose={onClose}><div className="export-window"><Cover/><ExportForm onClose={onClose}/></div></Dialog>;
}
