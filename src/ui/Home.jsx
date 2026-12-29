import { useEffect, useState } from 'react';
import { ArrowLeft, Clapperboard, FolderOpen, Plus, Settings, Trash2, X } from 'lucide-react';
import { FORMATS, TEXT_STYLES } from '../core/catalog.js';
import * as P from '../core/project.js';
import { engine } from '../api.js';
import * as S from './store.js';
import { getSettings, useSettings } from './settings.js';
import { Button, Tool, cx } from './kit.jsx';
import { ClaudeSign } from './ClaudeAccess.jsx';
import { showKeys } from './commands.js';
import { t } from './text.js';

const title = (content, style, start, length, more = {}) => ({ ...P.textClip(t(content), TEXT_STYLES.find(item => item[0] === style)), start, out: length, ...more });
const place = clips => project => clips.reduce((next, clip) => P.addClips(next, [clip], { time: clip.start }), project);
/** Starting points: the texts are ready, only the videos are missing. */
const TEMPLATES = [
  ['Abertura com título', 'Título, subtítulo e nome na tela', {}, () => place([title('Nome do vídeo', 'impacto', 0, 3.5, { p: { y: -6 }, animIn: { id: 'pop', d: 0.5 }, animOut: { id: 'fade', d: 0.4 } }), title('uma frase curta', 'cinema', 0.4, 3.1, { p: { y: 10 }, animIn: { id: 'words', d: 0.8 }, animOut: { id: 'fade', d: 0.4 } }), title('Seu nome', 'rodape', 5, 4, { p: { x: -28, y: 36 }, animIn: { id: 'left', d: 0.5 }, animOut: { id: 'left', d: 0.5 } })])],
  ['Vertical com gancho', 'Para Shorts, Reels e TikTok', { ratio: '9:16', blurBackground: true }, () => place([title('Você precisa ver isto', 'amarelo', 0, 3, { p: { y: -30 }, animIn: { id: 'zoom', d: 0.3 } }), title('Siga para mais', 'etiqueta', 12, 3, { p: { y: 32 }, animIn: { id: 'up', d: 0.4 }, loop: 'pulse' })])],
  ['Antes e depois', 'Dois rótulos e uma divisória', {}, () => place([title('Antes', 'faixa', 0, 5, { p: { x: -25, y: -38 } }), title('Depois', 'faixa', 0, 5, { p: { x: 25, y: -38 } }), { ...P.newClip('shape', { name: t('Linha'), shape: { kind: 'rect', color: '#ffffff', stroke: { color: '#000000', width: 0 }, w: 0.8, h: 100 }, out: 5 }), start: 0 }])],
];

const ago = at => { const minutes = Math.round((Date.now() - at) / 60_000); const format = new Intl.RelativeTimeFormat(getSettings().language, { numeric: 'auto' }); return minutes < 60 ? format.format(-minutes, 'minute') : minutes < 1440 ? format.format(-Math.round(minutes / 60), 'hour') : format.format(-Math.round(minutes / 1440), 'day'); };

function Recent({ item }) {
  return <li><button type="button" title={item.path} onClick={() => S.openProject(item.path)}><span className="recent-art">{item.art ? <img src={item.art} alt=""/> : <Clapperboard aria-hidden/>}</span><b>{item.name}</b><small>{ago(item.at)}</small></button>
    <Tool icon={X} label={t('Tirar {name} da lista', { name: item.name })} onClick={() => S.forget(item.path)}/></li>;
}

/** The main menu: the name, start, load and the last projects. */
function Start({ recents }) {
  const last = recents.slice(0, 5);
  return <div className="start">
    <h1 className="wordmark" aria-label="Edit Master"><span aria-hidden>EDIT</span><strong aria-hidden>MASTER</strong></h1>
    <p className="tagline" translate="no">CREATE WITHOUT LIMITS.</p>
    <div className="start-actions">
      <button type="button" className="start-action primary" title={showKeys('new')} onClick={() => S.setState({ homeStep: 'format' })}><Plus aria-hidden/><span><b>{t('Iniciar projeto')}</b><small>{t('Comece uma edição do zero')}</small></span></button>
      <button type="button" className="start-action" title={showKeys('open')} onClick={() => S.openProject()}><FolderOpen aria-hidden/><span><b>{t('Carregar projeto')}</b><small>{t('Continue de onde parou')}</small></span></button>
    </div>
    <section className="quick"><h2>{t('Acesso rápido')}</h2>
      {last.length ? <ul>{last.map(item => <Recent key={item.path} item={item}/>)}</ul> : <p className="hint">{t('Seus últimos projetos aparecem aqui depois de salvos.')}</p>}</section>
  </div>;
}

/** After "Iniciar projeto": what kind of video it will be. */
function ChooseFormat({ onBack }) {
  const [own, setOwn] = useState([]);
  const list = () => engine('store_list', { bucket: 'modelos' }).then(found => setOwn(found || [])).catch(() => {});
  useEffect(() => { list(); }, []);
  return <div className="choose">
    <header><Tool icon={ArrowLeft} label={t('Voltar')} onClick={onBack}/><h1>{t('Que vídeo você quer criar?')}</h1></header>
    <div className="new-formats">{FORMATS.map(([id, name, use], index) => { const [w, h] = id.split(':').map(Number); const k = 150 / Math.sqrt(w * w + h * h); return <button type="button" key={id} autoFocus={index === 0} onClick={() => S.newProject({ ratio: id })}><i style={{ width: w * k, height: h * k }}>{id}</i><b>{t(name)}</b><small>{t(use)}</small></button>; })}</div>
    <section className="templates"><h2>{t('Ou comece por um modelo')}</h2><ul>
      {own.map(item => <li key={item.name}><button type="button" onClick={() => S.openStored('modelos', item.name, { keepPath: false })}><b>{item.name}</b><small>{t('Seu modelo')}</small></button><Tool icon={Trash2} label={t('Excluir modelo')} onClick={async () => { await engine('store_delete', { bucket: 'modelos', name: item.name }); list(); }}/></li>)}
      {TEMPLATES.map(([name, about, canvas, build]) => <li key={name}><button type="button" onClick={() => S.newProject(canvas, build())}><b>{t(name)}</b><small>{t(about)}</small></button></li>)}</ul></section>
  </div>;
}

export default function Home() {
  const { recents, recovery, step } = S.useStore(s => ({ recents: s.recents, recovery: s.recovery, step: s.homeStep }));
  const { look } = useSettings();
  const back = () => S.setState({ homeStep: 'start' });
  // The logo that came from the opening is already in place; the next time the menu enters by itself.
  useEffect(() => { S.loadRecents(); return () => { delete document.documentElement.dataset.opened; }; }, []);
  useEffect(() => {
    if (step !== 'format') return undefined;
    const keys = event => { if (event.key === 'Escape' && !S.getState().dialog) back(); };
    window.addEventListener('keydown', keys);
    return () => window.removeEventListener('keydown', keys);
  }, [step]);
  return <main className="home">
    <header className={cx(look.gear === 'right' && 'mirrored')}><button type="button" className="gear" aria-label={t('Configurações')} title={`${t('Configurações')} (${showKeys('settings')})`} onClick={() => S.openPanel('settings')}><Settings strokeWidth={1.6} aria-hidden/></button><span className="grow"/><ClaudeSign/><button type="button" className="menu-button" title={showKeys('record')} onClick={() => S.openPanel('recorder')}>{t('Gravar tela')}</button><button type="button" className="menu-button" onClick={() => S.openPanel('help')}>{t('Ajuda')}</button></header>
    {recovery && <div className="recovery" role="status"><p><b>{t('O programa fechou sem salvar “{name}”.', { name: recovery.name })}</b> {t('Última cópia: {when}.', { when: ago(recovery.at) })}</p><Button kind="primary" onClick={S.recover}>{t('Recuperar')}</Button><Button kind="tool" onClick={S.discardRecovery}>{t('Descartar')}</Button></div>}
    <div className="home-body">{step === 'format' ? <ChooseFormat onBack={back}/> : <Start recents={recents}/>}</div>
  </main>;
}
