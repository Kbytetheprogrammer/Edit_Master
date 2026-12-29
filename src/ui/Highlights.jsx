// Short videos suggested from a long one: see them on the monitor, choose, export them all.
import { useState } from 'react';
import { Play, Scissors } from 'lucide-react';
import * as P from '../core/project.js';
import * as C from '../core/captions.js';
import { spokenWords, suggestCuts, LENGTHS } from '../core/highlights.js';
import { FITS, shaped } from '../core/shapes.js';
import { formatTime } from '../core/time.js';
import { READINGS, levelsOf } from '../engine/analysis.js';
import { saveDialog } from '../lab.js';
import * as S from './store.js';
import * as Tools from './tools.js';
import { SPOKEN } from './Captioning.jsx';
import { addToLine } from './exportJobs.js';
import { useSettings } from './settings.js';
import { Button, Chips, Empty, Row, Select, Toggle, cx, openMenu } from './kit.jsx';
import { t } from './text.js';

const REASONS = { question: 'Começa com uma pergunta', hook: 'Começo que chama atenção', number: 'Fala de números', laugh: 'Tem risada', rich: 'Vários pontos fortes', loud: 'Fala mais animada', quick: 'Ritmo rápido', closes: 'Termina a ideia' };

/** How loud the speech of a stretch is, next to the whole video. */
async function loudness(words, media) {
  const levels = new Map();
  for (const id of new Set(words.map(word => word.mediaId))) { const file = media.find(item => item.id === id); if (file && !file.missing) await levelsOf(file.path).then(found => levels.set(id, found)).catch(() => {}); }
  const strength = words.map(word => { const list = levels.get(word.mediaId); let [sum, count] = [0, 0]; if (list) for (let at = Math.floor(word.at * READINGS); at < (word.at + word.e - word.s) * READINGS; at += 1) { sum += list[at * 2 + 1] || 0; count += 1; } return count ? sum / count : 0; });
  const mean = strength.reduce((sum, value) => sum + value, 0) / Math.max(1, strength.length);
  return (from, to) => { let [sum, count] = [0, 0]; words.forEach((word, index) => { if (word.s >= from - 0.01 && word.e <= to + 0.01) { sum += strength[index]; count += 1; } }); return mean > 1 && count ? sum / count / mean : 1; };
}

/** The stretch as a montage of its own, with captions when it has none. */
function shortOf(item, { ratio, fit, captions }) {
  const { project, media } = S.getState();
  let next = project;
  if (captions && !C.captionsOf(project).length) for (const [id, words] of Object.entries(project.words)) if (words.length) next = C.replaceCaptions(next, C.placeCues(next, id, C.groupWords(words), Tools.captionLook(), { y: ratio === '9:16' ? 22 : 36 }), id);
  next = P.excerpt(next, item.from, item.to);
  return ratio === project.canvas.ratio ? next : shaped(next, media, ratio, fit);
}

export default function Highlights() {
  const { project, media, busy } = S.useStore(s => ({ project: s.project, media: s.media, busy: s.tasks.length > 0 }));
  const { power, video } = useSettings();
  const [size, setSize] = useState('medium'); const [language, setLanguage] = useState('auto');
  const [found, setFound] = useState(null); const [chosen, setChosen] = useState([]);
  const [ratio, setRatio] = useState('9:16'); const [fit, setFit] = useState('fill'); const [captions, setCaptions] = useState(true);
  const words = spokenWords(project);
  const search = async () => {
    if (!spokenWords(S.getState().project).length && !(await Tools.autoCaptions(language, { onlyWords: true }))) return;
    const said = spokenWords(S.getState().project);
    try {
      const loud = await S.runTask(t('Procurando os melhores trechos'), () => loudness(said, S.getState().media));
      const list = suggestCuts(said, { range: LENGTHS[size], loud }); setFound(list); setChosen(list.slice(0, 3).map(item => item.from));
    } catch (error) { S.fail(t('Não foi possível ler o áudio.'), error); }
  };
  const see = item => { const player = S.getPlayer(); player?.seek(item.from); player?.play(item.to); };
  const options = { ratio, fit, captions };
  const exportAll = async () => {
    const list = found.filter(item => chosen.includes(item.from)).sort((a, b) => a.from - b.from); if (!list.length) return;
    let path = await saveDialog({ title: t('Exportar'), defaultPath: `${project.name.replace(/[\\/:*?"<>|]/g, '') || 'video'} ${t('corte')}.mp4`, filters: [{ name: 'MP4', extensions: ['mp4'] }] });
    if (!path) return;
    path = path.replace(/\.mp4$/i, '');
    try {
      for (const [index, item] of list.entries()) {
        let next = shortOf(item, options);
        if (fit === 'follow' && ratio !== project.canvas.ratio) next = (await S.runTask(t('Acompanhando a pessoa em {ratio}', { ratio }), (report, watch) => Tools.followedIn(P.excerpt(project, item.from, item.to), ratio, report, watch.signal)))(next);
        const file = `${path} ${index + 1}.mp4`;
        addToLine({ kind: 'mp4', path: file, name: file.split(/[\\/]/).pop(), project: next, media, from: 0, to: item.to - item.from, at: 0, shorter: Math.max(project.canvas.height, 720), fps: project.canvas.fps, codec: 'h264', device: 'cpu', quality: video.quality, rate: 0 });
      }
      S.openPanel('queue');
    } catch (error) { S.fail(t('Não foi possível preparar os outros formatos.'), error); }
  };
  const open = async item => {
    const next = shortOf(item, { ...options, fit: fit === 'follow' ? 'fill' : fit }); const files = S.getState().media;
    if (!(await S.leave())) return;
    S.newProject({}, () => ({ ...next, id: P.createProject().id, name: item.title.replace(/[\\/:*?"<>|…]/g, '').slice(0, 50).trim() || t('corte') })); S.setState({ media: files, savedAs: null });
  };
  return <><p className="hint">{t('Para tirar vídeos curtos de um vídeo longo: uma live, um podcast, uma aula. O programa lê a fala e sugere os trechos que funcionam sozinhos. Quem decide é você.')}</p>
    <Row label={t('Tamanho dos cortes')}><Chips label={t('Tamanho dos cortes')} value={size} onChange={setSize} options={Object.entries(LENGTHS).map(([id, [low, high]]) => [id, `${low} a ${high} s`])}/></Row>
    {!words.length && <Row label={t('Idioma da fala')}><Select label={t('Idioma da fala')} value={language} onChange={setLanguage} options={SPOKEN.map(([id, name]) => [id, t(name)])}/></Row>}
    <Button kind={cx(!found?.length && 'primary', 'wide')} icon={Scissors} disabled={busy || !project.clips.length} onClick={search}>{words.length ? t('Procurar os melhores trechos') : t('Transcrever e procurar os trechos')}</Button>
    {found && !found.length && <Empty title={t('Nenhum trecho sugerido')}>{t('A fala é curta ou tem poucas frases inteiras. Tente um tamanho menor.')}</Empty>}
    {found?.length > 0 && <><ul className="highlights">{found.map(item => <li key={item.from} className={cx(chosen.includes(item.from) && 'chosen')} onContextMenu={event => openMenu(event, [[t('Ver no monitor'), () => see(item)], [t('Abrir como projeto novo'), () => open(item)]])}>
      <input type="checkbox" checked={chosen.includes(item.from)} aria-label={item.title} onChange={event => setChosen(old => (event.target.checked ? [...old, item.from] : old.filter(from => from !== item.from)))}/>
      <button type="button" className="see" aria-label={t('Ver no monitor')} title={t('Ver no monitor')} onClick={() => see(item)}><Play size="1em"/></button>
      <div><b>{item.title}</b><small>{formatTime(item.from)} · {Math.round(item.to - item.from)} s</small><small>{item.reasons.map(reason => t(REASONS[reason])).join(', ')}</small><button type="button" className="link" onClick={() => open(item)}>{t('Abrir como projeto novo')}</button></div></li>)}</ul>
      <Row label={t('Formato')}><Chips label={t('Formato')} value={ratio} onChange={setRatio} options={[['9:16', '9:16'], ['1:1', '1:1'], ['4:5', '4:5'], ['16:9', '16:9']]}/></Row>
      {ratio !== project.canvas.ratio && <Row label={t('Como a imagem entra')}><Select label={t('Como a imagem entra')} value={fit} onChange={setFit} options={FITS.filter(([id]) => id !== 'follow' || power.tracking).map(([id, name]) => [id, t(name)])}/></Row>}
      <Row label={t('Legendas na imagem')}><Toggle label={t('Legendas na imagem')} value={captions} onChange={setCaptions}/></Row>
      <Button kind="primary wide" disabled={busy || !chosen.length} onClick={exportAll}>{t('Exportar {n} corte(s)', { n: found.filter(item => chosen.includes(item.from)).length })}</Button></>}</>;
}
