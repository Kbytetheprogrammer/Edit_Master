import { useEffect, useState } from 'react';
import { Trash2, X } from 'lucide-react';
import { FORMATS, TEXT_STYLES } from '../core/catalog.js';
import * as P from '../core/project.js';
import { engine } from '../api.js';
import * as S from './store.js';
import { getSettings } from './settings.js';
import { Button, Tool } from './kit.jsx';
import { t } from './text.js';
import mark from '../assets/brand/edit-master-symbol.png';

const title = (content, style, start, length, more = {}) => ({ ...P.textClip(t(content), TEXT_STYLES.find(item => item[0] === style)), start, out: length, ...more });
const place = clips => project => clips.reduce((next, clip) => P.addClips(next, [clip], { time: clip.start }), project);
/** Starting points: the texts are ready, only the videos are missing. */
const TEMPLATES = [
  ['Abertura com título', 'Título, subtítulo e nome na tela', {}, () => place([title('Nome do vídeo', 'impacto', 0, 3.5, { p: { y: -6 }, animIn: { id: 'pop', d: 0.5 }, animOut: { id: 'fade', d: 0.4 } }), title('uma frase curta', 'cinema', 0.4, 3.1, { p: { y: 10 }, animIn: { id: 'words', d: 0.8 }, animOut: { id: 'fade', d: 0.4 } }), title('Seu nome', 'rodape', 5, 4, { p: { x: -28, y: 36 }, animIn: { id: 'left', d: 0.5 }, animOut: { id: 'left', d: 0.5 } })])],
  ['Vertical com gancho', 'Para Shorts, Reels e TikTok', { ratio: '9:16', blurBackground: true }, () => place([title('Você precisa ver isto', 'amarelo', 0, 3, { p: { y: -30 }, animIn: { id: 'zoom', d: 0.3 } }), title('Siga para mais', 'etiqueta', 12, 3, { p: { y: 32 }, animIn: { id: 'up', d: 0.4 }, loop: 'pulse' })])],
  ['Antes e depois', 'Dois rótulos e uma divisória', {}, () => place([title('Antes', 'faixa', 0, 5, { p: { x: -25, y: -38 } }), title('Depois', 'faixa', 0, 5, { p: { x: 25, y: -38 } }), { ...P.newClip('shape', { name: t('Linha'), shape: { kind: 'rect', color: '#ffffff', stroke: { color: '#000000', width: 0 }, w: 0.8, h: 100 }, out: 5 }), start: 0 }])],
];

const ago = at => { const minutes = Math.round((Date.now() - at) / 60_000); const format = new Intl.RelativeTimeFormat(getSettings().language, { numeric: 'auto' }); return minutes < 60 ? format.format(-minutes, 'minute') : minutes < 1440 ? format.format(-Math.round(minutes / 60), 'hour') : format.format(-Math.round(minutes / 1440), 'day'); };

export default function Home() {
  const { recents, recovery } = S.useStore(s => ({ recents: s.recents, recovery: s.recovery }));
  const [own, setOwn] = useState([]);
  const list = () => engine('store_list', { bucket: 'modelos' }).then(setOwn).catch(() => {});
  useEffect(() => { S.loadRecents(); list(); }, []);
  const folder = path => path.replace(/[\\/][^\\/]*$/, '');
  return <main className="home">
    <header><img src={mark} alt=""/><b>Edit Master</b><span className="grow"/><button type="button" className="menu-button" onClick={() => S.openPanel('help')}>{t('Ajuda')}</button><button type="button" className="menu-button" onClick={() => S.openPanel('settings')}>{t('Configurações')}</button></header>
    {recovery && <div className="recovery" role="status"><p><b>{t('O programa fechou sem salvar “{name}”.', { name: recovery.name })}</b> {t('Última cópia: {when}.', { when: ago(recovery.at) })}</p><Button kind="primary" onClick={S.recover}>{t('Recuperar')}</Button><Button kind="tool" onClick={S.discardRecovery}>{t('Descartar')}</Button></div>}
    <div className="home-body">
      <section className="new-project"><h2>{t('Novo projeto')}</h2>
        <div className="new-formats">{FORMATS.map(([id, name, use]) => { const [w, h] = id.split(':').map(Number); const k = 128 / Math.sqrt(w * w + h * h); return <button type="button" key={id} onClick={() => S.newProject({ ratio: id })}><i style={{ width: w * k, height: h * k }}>{id}</i><b>{t(name)}</b><small>{t(use)}</small></button>; })}</div></section>
      <section className="projects"><h2>{t('Projetos')}<Button onClick={() => S.openProject()}>{t('Abrir arquivo')}</Button></h2>
        {recents.length ? <ul>{recents.map(item => <li key={item.path}><button type="button" title={item.path} onClick={() => S.openProject(item.path)}><b>{item.name}</b><span>{folder(item.path)}</span><time>{ago(item.at)}</time></button><Tool icon={X} label={t('Tirar da lista')} onClick={() => S.forget(item.path)}/></li>)}</ul> : <p className="hint">{t('Os projetos salvos aparecem aqui.')}</p>}</section>
      <section className="templates"><h2>{t('Modelos')}</h2><ul>
        {own.map(item => <li key={item.name}><button type="button" onClick={() => S.openStored('modelos', item.name, { keepPath: false })}><b>{item.name}</b><small>{t('Seu modelo')}</small></button><Tool icon={Trash2} label={t('Excluir modelo')} onClick={async () => { await engine('store_delete', { bucket: 'modelos', name: item.name }); list(); }}/></li>)}
        {TEMPLATES.map(([name, about, canvas, build]) => <li key={name}><button type="button" onClick={() => S.newProject(canvas, build())}><b>{t(name)}</b><small>{t(about)}</small></button></li>)}</ul></section>
    </div>
  </main>;
}
