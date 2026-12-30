// Pictures for memes: search on the web, keep the person's own and draw over any of them.
import { useEffect, useRef, useState } from 'react';
import { BookmarkPlus, ExternalLink, Pencil, Plus, Search, X } from 'lucide-react';
import { command, engine, errorText, fileUrl, longJob } from '../api.js';
import { openDialog } from '../lab.js';
import * as S from './store.js';
import { getSettings } from './settings.js';
import { Button, Chips, Empty, Tool } from './kit.jsx';
import { insertPayload } from './payload.js';
import { t } from './text.js';

const TYPES = ['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp'];
export async function loadPictures() { try { S.setState({ pictures: await engine('pictures') }); } catch (error) { S.fail(t('Não foi possível abrir Meus memes.'), error); } }
export async function keepPictures(paths) {
  try { S.setState({ pictures: await engine('pictures_add', { paths }) }); S.notify(t('Guardado em Meus memes.'), 'ok'); } catch (error) { S.fail(t('Não foi possível guardar a imagem.'), error); }
}
async function use(path, gif) {
  const [media] = await S.importPaths([path]);
  if (!media) return;
  if (gif) S.insertGif(media); else insertPayload({ kind: 'media', ids: [media.id] });
}
/** A picture copied in the browser, kept and put in the montage. */
export async function pastePicture(file) {
  try {
    const bitmap = await createImageBitmap(file); const fit = Math.min(1, 4096 / Math.max(bitmap.width, bitmap.height));
    const size = { width: Math.max(1, Math.round(bitmap.width * fit)), height: Math.max(1, Math.round(bitmap.height * fit)) };
    const context = new OffscreenCanvas(size.width, size.height).getContext('2d');
    context.drawImage(bitmap, 0, 0, size.width, size.height); bitmap.close();
    const saved = await engine('pictures_save', { name: t('Imagem colada'), ...size }, new Uint8Array(context.getImageData(0, 0, size.width, size.height).data.buffer));
    S.setState({ pictures: await engine('pictures') });
    await use(saved.path);
    S.notify(t('A imagem copiada entrou na montagem e em Meus memes.'), 'ok');
  } catch (error) { S.fail(t('Não foi possível colar a imagem.'), error); }
}
export const drawOver = (path, name) => S.openPanel('draw', { path, name });

function Tile({ picture, name, note, children, onUse, busy }) {
  // The sites refuse a few pictures when many are asked at once: they come a moment later.
  const tries = useRef(0);
  const again = event => { const image = event.currentTarget; if (++tries.current < 4 && /^https:/.test(picture)) setTimeout(() => { if (image.isConnected) { image.removeAttribute('src'); image.src = picture; } }, 1500 * tries.current); };
  return <li><button type="button" className="meme" disabled={busy} title={note ? `${name}\n${note}` : name} aria-label={t('Colocar {name} na linha do tempo', { name })} onClick={onUse}><img src={picture} alt="" loading="lazy" referrerPolicy="no-referrer" draggable={false} onError={again}/></button><div><span title={name}>{name}</span>{children}</div></li>;
}

const MOVING = /\.(gif|webp)$/i;
export function OwnPictures({ gif }) {
  const every = S.useStore(s => s.pictures); const list = gif ? every?.filter(item => MOVING.test(item.path)) : every;
  useEffect(() => { loadPictures(); }, []);
  const add = async () => { const chosen = await openDialog({ multiple: true, title: gif ? t('Guardar em Meus GIFs') : t('Guardar em Meus memes'), filters: [{ name: gif ? 'GIF' : t('Imagens'), extensions: gif ? ['gif', 'webp'] : TYPES }] }); if (chosen) keepPictures([chosen].flat()); };
  const remove = async item => { try { S.setState({ pictures: await engine('pictures_remove', { path: item.path }) }); } catch (error) { S.fail(t('Não foi possível remover a imagem.'), error); } };
  return <><div className="buttons"><Button icon={Plus} onClick={add}>{gif ? t('Guardar GIFs aqui') : t('Guardar imagens aqui')}</Button>{!gif && <Button icon={Pencil} onClick={() => drawOver('', '')}>{t('Desenhar em branco')}</Button>}</div>
    <p className="hint">{t('Ficam disponíveis em todos os projetos.')}</p>
    {list?.length ? <ul className="memes">{list.map(item => <Tile key={item.path} picture={fileUrl(item.path)} name={item.name} onUse={() => use(item.path, gif)}>{!gif && <Tool icon={Pencil} label={t('Desenhar em {name}', { name: item.name })} onClick={() => drawOver(item.path, item.name)}/>}<Tool icon={X} label={gif ? t('Tirar {name} de Meus GIFs', { name: item.name }) : t('Tirar {name} de Meus memes', { name: item.name })} onClick={() => remove(item)}/></Tile>)}</ul>
      : list && gif ? <Empty title={t('Nenhum GIF guardado')}>{t('Salve no computador o GIF que achou no navegador e guarde aqui. Confira se o dono deixa usar.')}</Empty> : list && <Empty title={t('Nenhuma imagem guardada')}>{t('Salve no computador a imagem que achou no navegador e guarde aqui. Confira se o dono deixa usar.')}</Empty>}</>;
}

export function WebPictures({ gif }) {
  const [query, setQuery] = useState(''); const [busy, setBusy] = useState(false); const [getting, setGetting] = useState('');
  const [found, setFound] = useState({ items: [], problems: [], page: 0, words: '' }); const [problem, setProblem] = useState('');
  const search = async (page = 1) => {
    const words = page > 1 ? found.words : query.trim();
    setBusy(true); setProblem('');
    try {
      const { items, problems } = await engine('free_search', { query: words, kind: gif ? 'gif' : 'meme', page, openUse: false });
      setFound(old => ({ items: page > 1 ? [...old.items, ...items.filter(item => !old.items.some(other => other.id === item.id))] : items, problems, page, words, more: Boolean(words) && items.length > 0 }));
      if (!items.length && !problems.length) setProblem(t('Nada encontrado. Tente outra palavra, de preferência em inglês.'));
    } catch (error) { if (!errorText(error).includes('CANCELADO')) setProblem(`${t('A busca falhou.')} ${t(errorText(error))}`); }
    finally { setBusy(false); }
  };
  useEffect(() => { if (!gif) search(); }, []);
  const browser = async () => { const words = query.trim() || (gif ? 'dança' : 'homem mostrando quadro branco'); try { await command('open_page', { address: `https://www.google.com/search?udm=2&q=${encodeURIComponent(`${words} ${gif ? 'gif' : 'meme'}`)}${gif ? '&tbs=itp:animated' : ''}` }); } catch (error) { S.fail(t('Não foi possível abrir o navegador.'), error); } };
  const get = async (item, then) => {
    setGetting(item.id);
    try {
      const folder = getSettings().storage.freeFolder || await engine('free_folder');
      const file = await S.runTask(t('Baixando “{name}”', { name: item.name }), (report, watch) => longJob('free_download', { id: item.id, folder }, report, watch));
      await S.addDownloaded(file); await then(file);
    } catch (error) { S.fail(t('Não foi possível baixar.'), error); }
    finally { setGetting(''); }
  };
  return <><form className="meme-search" onSubmit={event => { event.preventDefault(); search(); }}><label className="search"><Search size="1em" aria-hidden/><input value={query} onChange={event => setQuery(event.target.value)} placeholder={gif ? t('gato, dança, fogo') : t('homem com quadro, gato, susto')} aria-label={gif ? t('Procurar GIFs') : t('Procurar memes')}/></label><Button disabled={busy} onClick={() => search()}>{busy ? t('Procurando…') : t('Procurar')}</Button></form>
    <Button icon={ExternalLink} className="wide" onClick={browser}>{t('Procurar no navegador')}</Button>
    <p className="hint">{gif ? t('No navegador, clique com o botão direito no GIF, escolha Salvar imagem como e guarde o arquivo em Meus GIFs. Copiar e colar traz só um quadro, parado.') : t('No navegador, clique com o botão direito na imagem, escolha Copiar imagem e aperte Ctrl+V aqui.')}</p>
    {problem && <p className="hint" role="status">{problem}</p>}{found.problems.map(item => <p className="hint" key={item.source}>{item.source}: {t(item.error)}</p>)}
    <ul className="memes">{found.items.map(item => <Tile key={item.id} picture={item.previewUrl} name={item.name || t('Sem nome')} note={[item.author, item.license && t(item.license), item.source].filter(Boolean).join(', ')} busy={Boolean(getting)} onUse={() => get(item, file => use(file.path, gif))}>
      {gif ? <Tool icon={BookmarkPlus} label={t('Guardar em Meus GIFs')} disabled={Boolean(getting)} onClick={() => get(item, file => keepPictures([file.path]))}/> : <Tool icon={Pencil} label={t('Desenhar em {name}', { name: item.name })} disabled={Boolean(getting)} onClick={() => get(item, file => drawOver(file.path, item.name))}/>}</Tile>)}</ul>
    {found.more && <Button disabled={busy} onClick={() => search(found.page + 1)}>{t('Mais resultados')}</Button>}
    <p className="hint">{gif ? t('GIFs livres da Wikimedia e do Openverse, sem chave. São mais desenhos, ciência e arquivo do que memes de filmes e séries, que têm dono. A licença aparece ao passar o mouse.') : t('Imagens do Imgflip, do Openverse e da Wikimedia. Meme famoso costuma ter dono: confira antes de usar em vídeo que rende dinheiro. Imagem de banco com marca d’água só sem marca depois de comprada no site dela.')}</p></>;
}

export default function Memes() {
  const [part, setPart] = useState('web');
  return <><Chips label={t('Memes')} value={part} onChange={setPart} options={[['web', t('Procurar na internet')], ['own', t('Meus memes')]]}/>{part === 'web' ? <WebPictures/> : <OwnPictures/>}</>;
}
