// Animated pictures: the ones that come with the program, the web and the person's own.
import { useEffect, useState } from 'react';
import { GIFS, GIF_GROUPS } from '../core/gifs.js';
import { fileUrl } from '../api.js';
import sheet from '../assets/figurinhas.webp';
import * as S from './store.js';
import { Chips, dragOut } from './kit.jsx';
import { insertPayload } from './payload.js';
import { stickerFile } from './templates.js';
import { OwnPictures, WebPictures } from './Memes.jsx';
import { getLanguage, t } from './text.js';

const nameOf = ([, , pt, en, es]) => ({ en, es }[getLanguage()] || pt);
const ROWS = Math.ceil(GIFS.length / 10);
const plain = text => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

/** Still, from one sheet, until the pointer is over it: seventy moving at once would weigh on a simple computer. */
function Sticker({ gif, folder }) {
  const [moving, setMoving] = useState(false); const name = nameOf(gif); const place = GIFS.indexOf(gif); const payload = { kind: 'gif', id: gif[0], name };
  return <div role="button" tabIndex={0} className="gif-sticker" title={name} aria-label={t('Colocar {name} na linha do tempo', { name })} onPointerEnter={() => setMoving(true)} onPointerLeave={() => setMoving(false)} onFocus={() => setMoving(true)} onBlur={() => setMoving(false)}
    onPointerDown={event => dragOut(event, payload, name, () => insertPayload(payload))} onKeyDown={event => { if (event.key === 'Enter') insertPayload(payload); }}>{moving ? <img src={fileUrl(stickerFile(folder, gif[0]))} alt="" draggable={false}/> : <i style={{ backgroundImage: `url(${sheet})`, backgroundSize: `1000% ${ROWS * 100}%`, backgroundPosition: `${(place % 10) / 9 * 100}% ${Math.floor(place / 10) / (ROWS - 1) * 100}%` }}/>}</div>;
}

function Ready() {
  const folder = S.useStore(s => s.sounds?.folder); const [group, setGroup] = useState(''); const [words, setWords] = useState('');
  useEffect(() => { if (!folder) S.loadSounds(); }, [folder]);
  const wanted = plain(words.trim()); const list = GIFS.filter(([, own, ...names]) => (!group || own === group) && (!wanted || names.some(name => plain(name).includes(wanted))));
  return <><input className="gif-filter" value={words} onChange={event => setWords(event.target.value)} placeholder={t('fogo, risada, coração')} aria-label={t('Filtrar figurinhas animadas')}/>
    <Chips label={t('Grupo')} value={group} onChange={setGroup} options={GIF_GROUPS.map(([id, name]) => [id, t(name)])}/>
    {folder && <div className="gif-stickers">{list.map(gif => <Sticker key={gif[0]} gif={gif} folder={folder}/>)}</div>}{!list.length && <p className="hint">{t('Nada encontrado aqui. Tente Procurar na internet.')}</p>}
    <p className="hint">{t('Emojis animados do Google, licença CC BY 4.0. Ao publicar, dê o crédito na descrição: “Noto Animated Emoji, Google, CC BY 4.0”.')}</p></>;
}

export default function Gifs() {
  const [part, setPart] = useState('ready');
  return <><Chips className="one-line" label="GIFs" value={part} onChange={setPart} options={[['ready', t('Prontos')], ['web', t('Procurar na internet')], ['own', t('Meus GIFs')]]}/>
    {part === 'ready' ? <Ready/> : part === 'web' ? <WebPictures key="gif" gif/> : <OwnPictures gif/>}</>;
}
