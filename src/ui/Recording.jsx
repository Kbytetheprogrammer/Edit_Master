// The window of the recorder, the small bar that stays while it records and the teleprompter.
import { useEffect, useRef, useState } from 'react';
import { AppWindow, Camera, Crop, Mic, Monitor, Pause, Play, RotateCcw, Square, Trash2, Volume2 } from 'lucide-react';
import { command, engine, errorText } from '../api.js';
import { formatTime } from '../core/time.js';
import { targetOf } from '../core/recording.js';
import { finish, giveUp, openCamera, pause, record, useRecording } from './recording.js';
import { DEFAULTS, setSettings, useSettings } from './settings.js';
import { globalComboOf } from './commands.js';
import * as S from './store.js';
import { Component, useComponent } from './Components.jsx';
import { Button, Chips, Dialog, Row, Section, Select, Slider, Toggle, Tool, cx } from './kit.jsx';
import { t } from './text.js';

const KINDS = [['screen', 'Tela inteira', Monitor], ['window', 'Uma janela', AppWindow], ['area', 'Uma área', Crop], ['camera', 'Só a webcam', Camera]];
const even = value => Math.round(value / 2) * 2;

/** What will be recorded, as a picture. In "area" the person draws the rectangle on it. */
function Shot({ target, area, onArea }) {
  const [url, setUrl] = useState(''); const [problem, setProblem] = useState(''); const box = useRef(null);
  const key = target && `${target.kind === 'window' ? 'w' : 's'}${target.id}`;
  useEffect(() => {
    if (!target) return undefined;
    let alive = true; let made = '';
    setUrl(''); setProblem('');
    engine('recorder_shot', { ...target, fps: 5 }).then(bytes => { if (alive) { made = URL.createObjectURL(new Blob([bytes], { type: 'image/jpeg' })); setUrl(made); } }).catch(error => { if (alive) setProblem(errorText(error)); });
    return () => { alive = false; URL.revokeObjectURL(made); };
  }, [key]);
  const draw = event => {
    if (!onArea || event.button !== 0) return;
    const frame = box.current.getBoundingClientRect(); const { w, h } = target.place;
    const at = moved => [Math.min(1, Math.max(0, (moved.clientX - frame.left) / frame.width)), Math.min(1, Math.max(0, (moved.clientY - frame.top) / frame.height))];
    const [x0, y0] = at(event); box.current.setPointerCapture(event.pointerId);
    const move = moved => { const [x, y] = at(moved); const [left, top] = [Math.min(x, x0), Math.min(y, y0)]; onArea({ x: even(left * w), y: even(top * h), w: Math.max(64, even(Math.abs(x - x0) * w)), h: Math.max(64, even(Math.abs(y - y0) * h)) }); };
    const node = box.current; node.addEventListener('pointermove', move); node.addEventListener('pointerup', () => node.removeEventListener('pointermove', move), { once: true });
  };
  if (problem) return <p className="problem">{problem}</p>;
  return <div className={cx('shot', onArea && 'drawing')} ref={box} onPointerDown={draw} style={{ aspectRatio: target ? `${target.place.w} / ${target.place.h}` : '16 / 9' }}>{url && <img src={url} alt={t('O que será gravado')} draggable={false}/>}
    {onArea && area && <i style={{ left: `${area.x / target.place.w * 100}%`, top: `${area.y / target.place.h * 100}%`, width: `${area.w / target.place.w * 100}%`, height: `${area.h / target.place.h * 100}%` }}><small>{area.w}×{area.h}</small></i>}</div>;
}

/** The webcam and the level of the microphone, before recording. */
function Check({ options, onProblem }) {
  const picture = useRef(null); const level = useRef(null);
  const { microphone } = useSettings().video;
  const camera = options.camera || options.kind === 'camera'; const { cameraId, voice } = options;
  useEffect(() => {
    if (!camera && !voice) return undefined;
    let alive = true; let stream = null; let sound = null; let frame = 0;
    openCamera({ camera, cameraId, voice }).then(async found => {
      if (!alive) { found.getTracks().forEach(track => track.stop()); return; }
      stream = found; onProblem('');
      if (picture.current) picture.current.srcObject = found;
      if (!found.getAudioTracks().length) return;
      sound = new AudioContext(); const meter = sound.createAnalyser(); meter.fftSize = 512; sound.createMediaStreamSource(found).connect(meter);
      const values = new Float32Array(512);
      const look = () => { meter.getFloatTimeDomainData(values); if (level.current) level.current.style.transform = `scaleX(${Math.min(1, values.reduce((peak, value) => Math.max(peak, Math.abs(value)), 0) * 1.6)})`; frame = requestAnimationFrame(look); };
      look();
    }).catch(error => { if (alive) onProblem(/NotFound|not found/i.test(`${error.name} ${error.message}`) ? t('Nenhuma webcam ou microfone foi encontrado.') : `${t('Não foi possível usar a webcam ou o microfone.')} ${errorText(error)}`); });
    return () => { alive = false; cancelAnimationFrame(frame); stream?.getTracks().forEach(track => track.stop()); sound?.close(); };
  }, [camera, cameraId, voice, microphone]);
  return <>{camera && <video ref={picture} className={cx('check-camera', options.kind !== 'camera' && options.shape)} autoPlay muted playsInline/>}{voice && <i className="level" title={t('Nível do microfone')}><b ref={level}/></i>}</>;
}

function useDevices() {
  const [list, setList] = useState([]);
  const look = () => navigator.mediaDevices?.enumerateDevices().then(setList).catch(() => {});
  useEffect(() => { look(); const timer = setTimeout(look, 2500); navigator.mediaDevices?.addEventListener('devicechange', look); return () => { clearTimeout(timer); navigator.mediaDevices?.removeEventListener('devicechange', look); }; }, []);
  const names = (kind, usual, other) => [['', usual], ...list.filter(item => item.kind === kind && item.deviceId && item.deviceId !== 'default' && item.deviceId !== 'communications').map((item, index) => [item.deviceId, item.label || `${other} ${index + 1}`])];
  return { cameras: names('videoinput', t('Webcam padrão'), t('Webcam')), microphones: names('audioinput', t('Microfone padrão'), t('Microfone')) };
}

const keysHint = ({ keyToggle, keyPause, anywhere }) => [keyToggle && (anywhere ? t('{keys} começa e termina, mesmo com outro programa na frente.', { keys: keyToggle }) : t('{keys} termina, mesmo com outro programa na frente.', { keys: keyToggle })), keyPause && t('{keys} pausa.', { keys: keyPause })].filter(Boolean).join(' ');

/** The two keys that work with any program in front. Used here and in the settings. */
export function RecorderKeys() {
  const { recorder } = useSettings(); const given = S.useStore(s => s.recorderKeys);
  const set = values => setSettings('recorder', values);
  const [waiting, setWaiting] = useState('');
  const why = { taken: t('Outro programa já usa esta combinação. Escolha outra.'), invalid: t('Use Ctrl ou Alt com uma letra ou um número, ou uma tecla de F1 a F12.'), same: t('As duas ações precisam de teclas diferentes.') };
  const press = (event, name) => {
    if (waiting !== name) return;
    event.preventDefault(); event.stopPropagation();
    if (event.key === 'Escape') { setWaiting(''); return; }
    const keys = globalComboOf(event);
    if (keys) { set({ [name]: keys }); setWaiting(''); }
  };
  const line = (name, which, label) => <Row label={label} hint={why[given?.[which]]}><button type="button" className={cx('keys', waiting === name && 'waiting')} aria-label={t('Mudar atalho de {name}', { name: label })} onClick={() => setWaiting(name)} onBlur={() => setWaiting('')} onKeyDown={event => press(event, name)}>{waiting === name ? t('Pressione as teclas') : recorder[name] || t('Nenhum')}</button><Tool icon={RotateCcw} label={t('Voltar ao padrão')} disabled={recorder[name] === DEFAULTS.recorder[name]} onClick={() => set({ [name]: DEFAULTS.recorder[name] })}/></Row>;
  return <>{line('keyToggle', 'toggle', t('Começar e terminar a gravação'))}{line('keyPause', 'pause', t('Pausar e continuar a gravação'))}
    <Row label={t('Começar com outro programa na frente')} hint={t('Grava do jeito que a janela do gravador estava da última vez. Desligado, a tecla só termina.')}><Toggle label={t('Começar com outro programa na frente')} value={recorder.anywhere} onChange={anywhere => set({ anywhere })}/></Row></>;
}

export default function RecordDialog({ onClose }) {
  const { recorder: options, video } = useSettings();
  const set = values => setSettings('recorder', values);
  const { part } = useComponent('gravador'); const { part: ffmpeg } = useComponent('ffmpeg');
  const [sources, setSources] = useState(null); const [windowId, setWindow] = useState(null); const [problem, setProblem] = useState('');
  const { cameras, microphones } = useDevices();
  const refresh = () => engine('recorder_sources').then(setSources).catch(() => setSources({ screens: [], windows: [] }));
  useEffect(() => { refresh(); window.addEventListener('focus', refresh); return () => window.removeEventListener('focus', refresh); }, []);
  if (part && ffmpeg && !(part.installed && ffmpeg.installed)) return <Dialog title={t('Gravar tela')} size="small" onClose={onClose}><p>{t('Falta uma parte para gravar. Ela pode ser instalada agora.')}</p>{!part.installed && <Row label={t('Gravador de tela')}><Component id="gravador" short/></Row>}{!ffmpeg.installed && <Row label="FFmpeg"><Component id="ffmpeg" short/></Row>}</Dialog>;
  const { screens = [], windows = [], left = [] } = sources || {};
  const { screen, chosen, area, whole, target } = targetOf(options, { screens, windows }, { windowId });
  const setArea = place => set({ area: [place.x, place.y, place.w, place.h].join() });
  const shown = options.kind === 'window' ? target : whole;
  const ready = options.kind === 'camera' || target;
  const film = options.camera || options.kind === 'camera';
  return <Dialog title={t('Gravar tela')} size="large" onClose={onClose} footer={<><span className="grow hint">{keysHint(options)}</span><Button kind="primary big" className="record-go" disabled={!ready} onClick={() => record(options, target)}>{t('Gravar')}</Button></>}>
    <div className="recorder-window">
      <div>
        <div className="record-kinds" role="tablist">{KINDS.map(([id, name, Icon]) => <button type="button" role="tab" key={id} aria-selected={options.kind === id} className={cx(options.kind === id && 'active')} onClick={() => { set({ kind: id }); refresh(); }}><Icon size="1.4em" aria-hidden/><span>{t(name)}</span></button>)}</div>
        {options.kind !== 'camera' && (shown ? <Shot target={shown} area={area} onArea={options.kind === 'area' ? setArea : null}/> : sources && <p className="hint">{options.kind === 'window' ? t('Nenhuma janela aberta. Janelas minimizadas não aparecem aqui.') : t('Nenhuma tela foi encontrada.')}</p>)}
        {options.kind === 'area' && <p className="hint">{t('Arraste sobre a imagem para marcar a área.')}</p>}
        {(film || options.voice) && <div className="check"><Check options={options} onProblem={setProblem}/></div>}
        {problem && <p className="problem" role="alert">{problem}</p>}
      </div>
      <div>
        {options.kind === 'window' && windows.length > 0 && <Row label={t('Janela')}><Select label={t('Janela')} value={chosen?.id} onChange={value => setWindow(Number(value))} options={windows.map(item => [item.id, item.title.slice(0, 60)])}/></Row>}
        {(options.kind === 'screen' || options.kind === 'area') && screens.length > 1 && <Row label={t('Tela')}><Select label={t('Tela')} value={screen?.id} onChange={value => set({ screen: String(value), area: '' })} options={screens.map((item, index) => [item.id, `${t('Tela {n}', { n: index + 1 })} (${item.w}×${item.h})`])}/></Row>}
        {options.kind !== 'camera' && <Row label={<><Volume2 size="1.1em"/> {t('Som do computador')}</>}><Toggle label={t('Som do computador')} value={options.sound} onChange={sound => set({ sound })}/></Row>}
        <Row label={<><Mic size="1.1em"/> {t('Microfone')}</>}><Toggle label={t('Microfone')} value={options.voice} onChange={voice => set({ voice })}/></Row>
        {options.voice && microphones.length > 2 && <Select label={t('Microfone')} value={video.microphone} options={microphones} onChange={microphone => setSettings('video', { microphone })}/>}
        {options.kind !== 'camera' && <Row label={<><Camera size="1.1em"/> {t('Webcam no canto')}</>}><Toggle label={t('Webcam no canto')} value={options.camera} onChange={camera => set({ camera })}/></Row>}
        {film && cameras.length > 2 && <Select label={t('Webcam')} value={options.cameraId} options={cameras} onChange={cameraId => set({ cameraId })}/>}
        {options.camera && options.kind !== 'camera' && <><Row label={t('Forma')}><Chips label={t('Forma')} value={options.shape} onChange={shape => set({ shape })} options={[['circle', t('Círculo')], ['rect', t('Retângulo')]]}/></Row>
          <Row label={t('Canto')}><Select label={t('Canto')} value={options.corner} onChange={corner => set({ corner })} options={[['br', t('Embaixo, à direita')], ['bl', t('Embaixo, à esquerda')], ['tr', t('Em cima, à direita')], ['tl', t('Em cima, à esquerda')]]}/></Row></>}
        {options.kind !== 'camera' && <Row label={t('Zoom automático nos cliques')} hint={t('Fica em quadros-chave, fáceis de mudar ou tirar.')}><Toggle label={t('Zoom automático nos cliques')} value={options.zoom} onChange={zoom => set({ zoom })}/></Row>}
        <Section title={t('Teleprompter')} open={options.prompter} enabled={options.prompter} onEnable={prompter => set({ prompter })}>{options.prompter && <><textarea rows={5} value={options.script} aria-label={t('Roteiro')} placeholder={t('Cole aqui o que você vai falar. O texto sobe sozinho e não aparece na gravação.')} onChange={event => set({ script: event.target.value })}/>
          <Slider label={t('Velocidade')} value={options.pace} base={22} min={5} max={90} onChange={pace => set({ pace })}/><Slider label={t('Tamanho')} value={options.letters} base={26} min={14} max={60} onChange={letters => set({ letters })}/></>}</Section>
        <Section title={t('Atalhos')} open={false}><RecorderKeys/></Section>
        <Section title={t('Mais opções')} open={false}>
          {options.kind !== 'camera' && <><Row label={t('Quadros por segundo')} hint={options.fps > 30 ? t('60 pesa mais. Em computador fraco, prefira 30.') : undefined}><Chips label={t('Quadros por segundo')} value={options.fps} onChange={fps => set({ fps })} options={[[15, '15'], [30, '30'], [60, '60']]}/></Row>
            <Row label={t('Tamanho')}><Select label={t('Tamanho')} value={options.height} onChange={height => set({ height: Number(height) })} options={[[0, t('Igual à tela')], [1080, t('Até 1080p')], [720, t('Até 720p, mais leve')]]}/></Row>
            <Row label={t('Mostrar o cursor')}><Toggle label={t('Mostrar o cursor')} value={options.cursor} onChange={cursor => set({ cursor })}/></Row>
            <Row label={t('Encolher o Edit Master')} hint={t('Vira uma barra pequena que não aparece na gravação. Desligue para gravar o próprio editor.')}><Toggle label={t('Encolher o Edit Master')} value={options.small} onChange={small => set({ small })}/></Row></>}
          <Row label={t('Contagem antes de começar')}><Chips label={t('Contagem antes de começar')} value={options.countdown} onChange={countdown => set({ countdown })} options={[[0, t('Sem')], [3, '3 s'], [5, '5 s'], [10, '10 s']]}/></Row>
        </Section>
        {left.length > 0 && <div className="warning"><span>{t('Uma gravação anterior não foi fechada, mas o vídeo dela está inteiro.')}</span><Button onClick={async () => { onClose(); if (S.getState().screen !== 'editor') S.newProject(); await S.importPaths(left); }}>{t('Trazer para a biblioteca')}</Button></div>}
      </div>
    </div></Dialog>;
}

/** The text goes up by itself. The wheel moves it, the space bar of the bar stops it. */
function Teleprompter({ script, moving }) {
  const { pace, letters } = useSettings().recorder;
  const box = useRef(null); const place = useRef(0);
  useEffect(() => {
    if (!moving) return undefined;
    let last = performance.now(); let frame = 0;
    const step = now => { const node = box.current; if (!node) return; if (Math.abs(node.scrollTop - place.current) > 2) place.current = node.scrollTop; place.current += (now - last) / 1000 * pace * letters / 26; last = now; node.scrollTop = place.current; frame = requestAnimationFrame(step); };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [moving, pace, letters]);
  return <div className="prompter" ref={box} style={{ fontSize: `${letters}px` }} tabIndex={0} aria-label={t('Roteiro')}><p>{script}</p></div>;
}

/** What stays on the screen while it records. */
export function RecordingBar() {
  const now = useRecording(); const face = useRef(null); const { recorder } = useSettings();
  useEffect(() => { if (face.current) face.current.srcObject = now.stream; }, [now.stream]);
  if (now.stage === 'idle') return null;
  const drag = event => { if (now.small && event.button === 0 && !event.target.closest('button, input, .prompter')) command('window_action', { action: 'drag' }).catch(() => {}); };
  const recording = now.stage === 'recording'; const film = now.stream?.getVideoTracks().length > 0;
  return <div className={cx('recording-bar', now.small && 'alone', now.prompter && 'reading')} role="region" aria-label={t('Gravação')} onPointerDown={drag}>
    <div className="recording-line">
      {film && <video ref={face} autoPlay muted playsInline/>}
      {now.stage === 'counting' ? <b className="recording-count">{now.count || '…'}</b> : <><i className={cx('recording-dot', recording && 'on')}/><time>{formatTime(now.seconds)}</time></>}
      <span className="grow hint">{now.stage === 'saving' ? t('Guardando…') : now.stage === 'paused' ? t('Em pausa') : now.stage === 'counting' ? t('Prepare-se') : ''}</span>
      {now.prompter && <Slider label={t('Velocidade')} value={recorder.pace} min={5} max={90} onChange={pace => setSettings('recorder', { pace })}/>}
      {(recording || now.stage === 'paused') && <Tool icon={recording ? Pause : Play} label={recording ? t('Pausar') : t('Continuar')} keys={recorder.keyPause} onClick={pause}/>}
      {now.stage !== 'saving' && <Tool icon={Trash2} label={t('Descartar')} onClick={giveUp}/>}
      <Button kind="danger" icon={Square} disabled={!['recording', 'paused', 'counting'].includes(now.stage)} title={recorder.keyToggle} onClick={finish}>{now.stage === 'counting' ? t('Cancelar') : t('Terminar')}</Button>
    </div>
    {now.prompter && <Teleprompter script={now.prompter} moving={recording}/>}
  </div>;
}
