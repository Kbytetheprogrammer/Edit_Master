// Music, effects and the person's own sounds: listen first, then put in the montage.
import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { ExternalLink, Pause, Play, Plus, Search, X } from 'lucide-react';
import { MUSIC, MUSIC_GROUPS, SOUNDS, SOUND_GROUPS } from '../core/sounds.js';
import { formatTime } from '../core/time.js';
import { engine, fileUrl } from '../api.js';
import { openDialog } from '../lab.js';
import * as S from './store.js';
import { getSettings } from './settings.js';
import { Button, Chips, Empty, Tool, cx, dragOut } from './kit.jsx';
import { insertPayload } from './payload.js';
import { getLanguage, t } from './text.js';

// One sound at a time, whoever asked for it.
const listeners = new Set();
let audio = null; let playing = { path: '', share: 0 };
const tell = next => { playing = next; listeners.forEach(listener => listener()); };
const usePlaying = () => useSyncExternalStore(listener => { listeners.add(listener); return () => listeners.delete(listener); }, () => playing);
export function stopSound() { audio?.pause(); audio = null; if (playing.path) tell({ path: '', share: 0 }); }
function listen(path) {
  const same = playing.path === path;
  stopSound();
  if (same) return;
  S.getPlayer()?.pause();
  const own = new Audio(fileUrl(path)); audio = own;
  own.volume = getSettings().video.volume;
  own.ontimeupdate = () => { if (audio === own && own.duration) tell({ path, share: own.currentTime / own.duration }); };
  own.onended = () => { if (audio === own) stopSound(); };
  tell({ path, share: 0 });
  own.play().catch(error => { if (audio !== own) return; stopSound(); if (error.name !== 'AbortError') S.fail(t('Não foi possível tocar este som.'), error); });
}

export const join = (folder, ...parts) => { const bar = folder.includes('\\') ? '\\' : '/'; return [folder.replace(/[\\/]$/, ''), ...parts].join(bar); };
const nameOf = names => names[{ en: 1, es: 2 }[getLanguage()] || 0];

/** What each part of the library shows: { path, name, author, length, group }. */
export function soundsOf(kind, folder, own) {
  if (kind === 'music') return MUSIC.map(([id, group, name, author, length]) => ({ path: join(folder, 'sons', 'musicas', `${id}.ogg`), group, name, author, length, free: true, music: true }));
  if (kind === 'effects') return SOUNDS.map(([id, group, names, author, length]) => ({ path: join(folder, 'sons', 'efeitos', `${id}.ogg`), group, name: nameOf(names), all: names.join(' '), author, length, free: true }));
  return own;
}

function Line({ item, onRemove }) {
  const { path, share } = usePlaying();
  const on = path === item.path;
  const payload = { kind: 'sound', sound: item };
  return <li className={cx(on && 'playing')} onPointerDown={event => dragOut(event, payload, item.name)}>
    <button type="button" className="listen" aria-label={on ? t('Parar {name}', { name: item.name }) : t('Ouvir {name}', { name: item.name })} onClick={() => listen(item.path)}>{on ? <Pause size="1.1em"/> : <Play size="1.1em"/>}</button>
    <div title={item.author ? `${item.name}\n${item.author}` : item.name} onDoubleClick={() => insertPayload(payload)}><b>{item.name}</b>{item.length > 0 && <small>{item.length < 10 ? `${item.length.toFixed(1).replace('.', ',')} s` : formatTime(item.length)}</small>}</div>
    {onRemove && <Tool icon={X} label={t('Tirar {name} de Meus sons', { name: item.name })} onClick={onRemove}/>}
    <Tool icon={Plus} label={t('Colocar {name} na linha do tempo', { name: item.name })} onClick={() => { stopSound(); insertPayload(payload); }}/>
    {on && <i className="listened" style={{ transform: `scaleX(${share})` }}/>}
  </li>;
}

const TYPES = ['mp3', 'wav', 'ogg', 'opus', 'm4a', 'aac', 'flac', 'wma', 'aiff', 'aif'];
export function SoundLibrary({ kind }) {
  const library = S.useStore(s => s.sounds);
  const [group, setGroup] = useState(''); const [search, setSearch] = useState('');
  useEffect(() => { S.loadSounds(); return stopSound; }, []);
  const all = useMemo(() => (library ? soundsOf(kind, library.folder, library.own) : []), [kind, library]);
  const words = search.trim().toLowerCase();
  const list = all.filter(item => (words ? `${item.name} ${item.all || ''} ${item.author || ''}`.toLowerCase().includes(words) : !group || item.group === group));
  const groups = { music: MUSIC_GROUPS, effects: SOUND_GROUPS }[kind];
  const add = async () => {
    const chosen = await openDialog({ multiple: true, title: t('Guardar em Meus sons'), filters: [{ name: t('Sons'), extensions: TYPES }] });
    if (chosen) S.keepSounds([chosen].flat());
  };
  const remove = async item => { stopSound(); try { S.setState({ sounds: await engine('sounds_remove', { path: item.path }) }); } catch (error) { S.fail(t('Não foi possível remover o som.'), error); } };
  return <>
    {(groups || all.length > 6) && <label className="search"><Search size="1em" aria-hidden/><input value={search} onChange={event => setSearch(event.target.value)} placeholder={t('Procurar som')} aria-label={t('Procurar som')}/></label>}
    {groups && !words && <Chips className="sound-groups" label={t('Tipo de som')} value={group} onChange={setGroup} options={[['', t('Todos')], ...groups.map(([id, name]) => [id, t(name)])]}/>}
    {kind === 'own' && <><Button icon={Plus} className="wide" onClick={add}>{t('Guardar sons aqui')}</Button><p className="hint">{t('Ficam disponíveis em todos os projetos.')}</p></>}
    {list.length > 0 ? <ul className="sounds">{list.map(item => <Line key={item.path} item={item} onRemove={kind === 'own' ? () => remove(item) : null}/>)}</ul>
      : words ? <p className="hint">{t('Nada encontrado.')}</p>
        : kind === 'own' && library && <Empty title={t('Nenhum som guardado')}>{t('Guarde aqui os memes, músicas e efeitos que você baixou. Confira se o autor deixa usar no seu vídeo.')}</Empty>}
    {kind === 'music' && <p className="hint">{t('Livres para qualquer vídeo, sem precisar dar crédito.')} <a href="https://ncs.io" target="_blank" rel="noreferrer">{t('Baixar músicas da NCS')} <ExternalLink size="0.9em" aria-hidden/></a></p>}
    {kind === 'effects' && <p className="hint">{t('Livres para qualquer vídeo, sem precisar dar crédito.')}</p>}
  </>;
}
