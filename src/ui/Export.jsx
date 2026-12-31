import { useEffect, useRef, useState } from 'react';
import { CheckCircle2, CircleAlert, FolderOpen, Image, ListPlus, LoaderCircle, X } from 'lucide-react';
import { saveDialog } from '../lab.js';
import { engine, errorText, isCancelled } from '../api.js';
import * as P from '../core/project.js';
import { formatTime } from '../core/time.js';
import { FORMATS } from '../core/catalog.js';
import { FITS, pathFor, shaped } from '../core/shapes.js';
import * as S from './store.js';
import { setSettings, useSettings } from './settings.js';
import { Button, Chips, Dialog, Empty, Row, Section, Select, Slider, Tool, cx } from './kit.jsx';
import { addToLine, clearLine, doExport, encoders as testEncoders, leaveLine, useLine } from './exportJobs.js';
import { followedIn } from './tools.js';
import { showKeys } from './commands.js';
import { savedAt, suggested } from './places.js';
import { t } from './text.js';

function useEncoders() {
  const [list, setList] = useState(null);
  useEffect(() => { testEncoders().then(setList).catch(() => setList([])); }, []);
  return list;
}
const DEVICES = { nvenc: 'NVIDIA (NVENC)', qsv: 'Intel (Quick Sync)', amf: 'AMD (AMF)' };
const QUALITIES = [[17, 'Máxima'], [20, 'Alta'], [24, 'Equilibrada'], [29, 'Arquivo pequeno']];

/** Usual rate for a sharp picture, in Mbps. */
const usualRate = (width, height, fps, codec) => Math.max(1, Math.round(width * height * fps * 0.13 * (codec === 'h265' ? 0.6 : 1) / 1e6));

/** Rough size, from typical results of each quality. */
function estimate({ width, height, fps, quality, rate, codec, seconds }) {
  // ProRes 422 HQ: Apple gives 220 Mbps for 1920×1080 at 29.97.
  const picture = codec === 'prores' ? width * height * fps * 3.54 : rate ? rate * 1e6 : width * height * fps * 0.13 * 2 ** ((20 - quality) / 6) * (codec === 'h265' ? 0.6 : 1);
  const bits = picture + (codec === 'prores' ? 1_536_000 : 192_000);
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
  const [also, setAlso] = useState([]); const [fit, setFit] = useState('fill');
  const [options, setOptions] = useState({ shorter: Math.max(project.canvas.height, 480), fps: project.canvas.fps, codec: video.codec, device: video.device, quality: video.quality, rate: video.rate });
  const change = values => { setOptions(old => ({ ...old, ...values })); setSettings('video', { ...('codec' in values && { codec: values.codec }), ...('device' in values && { device: values.device }), ...('quality' in values && { quality: values.quality }), ...('rate' in values && { rate: values.rate }) }); };
  const total = P.projectEnd(project);
  const span = part === 'range' && range ? [range.from, Math.min(range.to, total)] : [0, total];
  const seconds = Math.max(0, span[1] - span[0]);
  const movie = kind === 'mp4' || kind === 'mov';
  const picture = kind !== 'audio';
  const gif = kind === 'gif';
  const shorter = gif ? Math.min(options.shorter, 480) : options.shorter;
  const fps = gif ? Math.min(options.fps, 15) : options.fps;
  const { width, height } = P.frameSize(project.canvas, shorter);
  const codec = simple ? 'h264' : options.codec === 'prores' && kind !== 'mov' ? 'h264' : options.codec;
  const rate = simple || codec === 'prores' ? 0 : options.rate;
  const cards = (encoders || []).filter(item => item.codec === codec);
  const refused = cards.filter(item => !item.works);
  const devices = [['cpu', t('Processador (compatível com tudo)')], ...cards.filter(item => item.works).map(item => [item.device, DEVICES[item.device]])];
  const device = devices.some(item => item[0] === options.device) ? options.device : 'cpu';

  useEffect(() => () => { stop.current?.abort(); }, []);
  /** Ask where to save and describe the export. */
  const choose = async () => {
    const extension = kind === 'still' ? 'png' : kind === 'audio' ? 'mp3' : kind;
    const filters = kind === 'audio' ? ['mp3', 'wav', 'flac', 'm4a', 'ogg'].map(id => ({ name: id.toUpperCase(), extensions: [id] })) : [{ name: extension.toUpperCase(), extensions: [extension] }];
    let path = await saveDialog({ title: t('Exportar'), defaultPath: await suggested(`${project.name.replace(/[\\/:*?"<>|]/g, '') || 'video'}.${extension}`), filters });
    if (!path) return null;
    if (!/\.\w{2,4}$/.test(path)) path += `.${extension}`;
    savedAt(path); setSettings('video', { format: kind });
    return { kind, path, name: path.split(/[\\/]/).pop(), project, media, from: span[0], to: span[1], at: S.now(), shorter, fps, codec, device, quality: options.quality, rate };
  };
  /** The same montage in each shape chosen, one file for each. */
  const versions = async job => {
    const list = [];
    for (const ratio of also) {
      let other = shaped(project, media, ratio, fit);
      if (fit === 'follow') other = (await S.runTask(t('Acompanhando a pessoa em {ratio}', { ratio }), (report, watch) => followedIn(project, ratio, report, watch.signal)))(other);
      const path = pathFor(job.path, ratio);
      list.push({ ...job, path, name: path.split(/[\\/]/).pop(), project: other });
    }
    return list;
  };
  const wait = async () => {
    const job = await choose();
    if (!job) return;
    const others = movie ? also.length : 0;
    addToLine(job); S.openPanel('queue');
    if (others) try { (await versions(job)).forEach(addToLine); } catch (error) { S.fail(t('Não foi possível preparar os outros formatos.'), error); }
  };
  const begin = async () => {
    setProblem(''); setDone(null);
    const job = await choose();
    if (!job) return;
    const player = S.getPlayer();
    player?.pause();
    const controller = new AbortController(); stop.current = controller;
    setWork({ stage: 'audio', share: 0 });
    // The monitor stops drawing so the whole graphics card works for the export.
    if (player) player.hold = true;
    try { setDone({ ...await doExport(job, setWork, controller.signal), kind }); }
    catch (error) { if (isCancelled(error)) S.notify(t('Exportação cancelada.')); else setProblem(t(errorText(error))); }
    finally { if (player) { player.hold = false; player.invalidate(); } stop.current = null; setWork(null); }
  };

  if (work) {
    const share = work.stage === 'finish' ? 1 : work.share;
    return <div className="exporting"><b>{Math.floor(share * 100)}%</b><div className="bar"><i style={{ width: `${share * 100}%` }}/></div>
      <p>{work.stage === 'audio' ? t('Preparando o som') : work.stage === 'finish' ? t('Fechando o arquivo') : t('Criando a imagem')}{work.seconds > 1 && share > 0.03 && ` · ${t('faltam {n}', { n: formatTime(work.seconds) })}`}</p>
      <Button onClick={() => stop.current?.abort()}>{t('Cancelar')}</Button></div>;
  }
  if (done) return <div className="export-done"><CheckCircle2 size="2.4em"/><b>{t('Pronto!')}</b><p className="path">{done.path}</p>{done.bytes > 0 && <p className="hint">{`${(done.bytes / 1_000_000).toFixed(1)} MB`}</p>}
    <div className="buttons">{(done.kind === 'mp4' || done.kind === 'mov') && <Button kind="primary" onClick={() => S.openPanel('youtube', { path: done.path })}>{t('Publicar no YouTube')}</Button>}<Button icon={FolderOpen} onClick={() => engine('place_show', { path: done.path }).catch(error => S.fail(t('Não foi possível abrir a pasta.'), error))}>{t('Abrir a pasta')}</Button><Button onClick={() => setDone(null)}>{t('Exportar de novo')}</Button>{onClose && <Button onClick={onClose}>{t('Fechar')}</Button>}</div></div>;

  const kinds = [['mp4', 'MP4'], ...(simple ? [] : [['mov', 'MOV']]), ['gif', 'GIF'], ['audio', 'Só o som'], ['still', 'Foto']];
  const facts = kind === 'still' ? `${width}×${height}` : kind === 'audio' ? formatTime(seconds) : [formatTime(seconds), movie && t('cerca de {n}', { n: estimate({ width, height, fps, quality: options.quality, rate, codec, seconds }) })].filter(Boolean).join(', ');
  return <div className="export-form">
    <Row label={t('Formato')}><Chips label={t('Formato')} value={kind} onChange={setKind} options={kinds.map(([id, name]) => [id, t(name)])}/></Row>
    {picture && <Row label={t('Tamanho')}><Select label={t('Tamanho')} value={shorter} onChange={value => change({ shorter: Number(value) })} options={(gif ? [240, 360, 480] : [480, 720, 1080, 1440, 2160]).map(value => { const size = P.frameSize(project.canvas, value); return [value, `${value === 2160 ? '4K' : `${value}p`} (${size.width}×${size.height})`]; })}/></Row>}
    {(movie || gif) && <Row label={t('Quadros por segundo')}><Select label={t('Quadros por segundo')} value={fps} onChange={value => change({ fps: Number(value) })} options={(gif ? [8, 10, 12, 15] : [24, 25, 30, 50, 60]).map(value => [value, value])}/></Row>}
    {movie && !rate && codec !== 'prores' && <Row label={t('Qualidade')}><Select label={t('Qualidade')} value={QUALITIES.reduce((best, item) => (Math.abs(item[0] - options.quality) < Math.abs(best - options.quality) ? item[0] : best), 20)} onChange={quality => change({ quality: Number(quality) })} options={QUALITIES.map(([id, name]) => [id, t(name)])}/></Row>}
    {kind !== 'still' && range && <Row label={t('Trecho')}><Chips label={t('Trecho')} value={part} onChange={setPart} options={[['all', t('Tudo')], ['range', `${formatTime(range.from)} a ${formatTime(range.to)}`]]}/></Row>}
    {movie && <Row label={t('Exportar também em')} hint={also.length ? t('Sai um arquivo para cada formato, um depois do outro.') : undefined} stacked><div className="chips many" role="group" aria-label={t('Exportar também em')}>{FORMATS.filter(([id]) => id !== project.canvas.ratio && ['16:9', '9:16', '1:1', '4:5'].includes(id)).map(([id, name]) => <button type="button" key={id} aria-pressed={also.includes(id)} className={cx(also.includes(id) && 'active')} onClick={() => setAlso(old => (old.includes(id) ? old.filter(item => item !== id) : [...old, id]))}>{t(name)} {id}</button>)}</div>
      {also.length > 0 && <Select label={t('Como a imagem entra')} value={fit} onChange={setFit} options={FITS.filter(([id]) => id !== 'follow' || power.tracking).map(([id, name]) => [id, t(name)])}/>}</Row>}
    {movie && !simple && <Section title={t('Avançado')}><Row label={t('Compressão')} hint={codec === 'prores' ? t('Para continuar em outro editor. O arquivo fica muito maior.') : codec === 'h265' ? t('Arquivo menor. Alguns aparelhos antigos não abrem.') : t('Abre em qualquer lugar.')}><Chips label={t('Compressão')} value={codec} onChange={value => change({ codec: value })} options={[['h264', 'H.264'], ['h265', 'H.265'], ...(kind === 'mov' ? [['prores', 'ProRes']] : [])]}/></Row>
      {codec !== 'prores' && <><Row label={t('Controlar por')}><Chips label={t('Controlar por')} value={rate ? 'rate' : 'quality'} onChange={mode => change({ rate: mode === 'rate' ? usualRate(width, height, fps, codec) : 0 })} options={[['quality', t('Qualidade')], ['rate', t('Taxa de bits')]]}/></Row>
        {rate > 0 && <Slider label={t('Taxa de bits')} value={rate} base={usualRate(width, height, fps, codec)} min={1} max={150} step={1} unit=" Mbps" onChange={value => change({ rate: value })}/>}
        <Row label={t('Quem faz a conversão')} hint={encoders === null ? t('Testando a placa de vídeo…') : undefined}><Select label={t('Quem faz a conversão')} value={device} onChange={value => change({ device: value })} options={devices}/></Row>
        {refused.length > 0 && <details className="refused"><summary>{devices.length > 1 ? t('Outras placas que não convertem aqui') : t('Por que a placa de vídeo não aparece?')}</summary><ul>{refused.map(item => <li key={item.device} title={item.detail}><b>{DEVICES[item.device]}</b> {t(item.problem)}</li>)}</ul><p className="hint">{t('A placa continua ajudando a desenhar a prévia e o vídeo. Só a gravação do arquivo fica com o processador.')}</p></details>}</>}</Section>}
    {!power.effects && picture && <p className="hint">{t('Os efeitos desligados na prévia aparecem no arquivo exportado.')}</p>}
    {problem && <p className="problem" role="alert">{problem}</p>}
    <div className="export-go"><span>{facts}</span>{!simple && kind !== 'still' && !(movie && also.length) && <Button icon={ListPlus} disabled={!project.clips.length} onClick={wait}>{t('Pôr na fila')}</Button>}<Button kind="primary big" disabled={!project.clips.length} onClick={movie && also.length ? wait : begin}>{movie && also.length ? t('Exportar {n} vídeos', { n: also.length + 1 }) : t('Exportar')}</Button></div>
    {picture && project.clips.length > 0 && <Button icon={Image} kind="tool" className="wide" title={showKeys('thumbnail')} onClick={() => S.openPanel('thumbnail')}>{t('Criar miniatura')}</Button>}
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

const STATES = { waiting: 'Esperando', working: 'Exportando', done: 'Pronto', failed: 'Falhou' };
/** The exports that wait, one at a time, while the editing goes on. */
export function QueueDialog({ onClose }) {
  const line = useLine();
  const over = line.some(job => job.state === 'done' || job.state === 'failed');
  return <Dialog title={t('Fila de exportação')} onClose={onClose} footer={<>{over && <Button onClick={clearLine}>{t('Limpar os prontos')}</Button>}<Button onClick={() => S.openPanel('export')}>{t('Pôr outro vídeo')}</Button><Button kind="primary" onClick={onClose}>{t('Continuar editando')}</Button></>}>
    {line.length ? <ul className="queue">{line.map(job => <li key={job.id} className={job.state}>
      {job.state === 'done' ? <CheckCircle2 size="1.3em"/> : job.state === 'failed' ? <CircleAlert size="1.3em"/> : <LoaderCircle size="1.3em" className={cx(job.state === 'working' && 'spin')}/>}
      <div><b title={job.path}>{job.name}</b><small>{job.state === 'working' ? `${Math.floor(job.share * 100)}%${job.seconds > 1 && job.share > 0.03 ? ` · ${t('faltam {n}', { n: formatTime(job.seconds) })}` : ''}` : job.state === 'failed' ? t(job.problem) : t(STATES[job.state])}</small>{job.state === 'working' && <div className="bar"><i style={{ width: `${job.share * 100}%` }}/></div>}</div>
      <Tool icon={X} label={job.state === 'working' || job.state === 'waiting' ? t('Cancelar') : t('Tirar da lista')} onClick={() => leaveLine(job.id)}/></li>)}</ul>
      : <Empty title={t('Nada na fila')}>{t('Em Exportar, clique em Pôr na fila. Dá para juntar vários formatos e continuar editando.')}</Empty>}
    <p className="hint">{t('Cada item guarda a montagem como estava. A exportação é feita um por vez, mesmo com esta janela fechada.')}</p></Dialog>;
}
