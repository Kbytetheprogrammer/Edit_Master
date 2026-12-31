import { useEffect, useMemo, useState } from 'react';
import { openDialog as open } from './lab.js';
import { command, engine, errorText, longJob } from './api.js';
import { Button, Chips, Empty, Row, Select, Toggle } from './ui/kit.jsx';
import { getSettings, setSettings, useSettings } from './ui/settings.js';
import { runTask, useStore } from './ui/store.js';
import { Feedback, KeyField } from './ui/HubParts.jsx';
import { Working } from './ui/Captioning.jsx';
import { t } from './ui/text.js';

const PROVIDERS = [
  { id: 'pexels', label: 'Pexels', site: 'https://www.pexels.com/api/' },
  { id: 'pixabay', label: 'Pixabay', site: 'https://pixabay.com/api/docs/' },
  { id: 'freesound', label: 'Freesound', site: 'https://freesound.org/apiv2/apply/' },
];

const MEDIA_TYPES = {
  pexels: [{ id: 'image', label: 'Imagens' }, { id: 'video', label: 'Vídeos' }],
  pixabay: [{ id: 'image', label: 'Imagens' }, { id: 'video', label: 'Vídeos' }],
  freesound: [{ id: 'audio', label: 'Áudios' }],
};

/** One found item, the same in every source. */
function Result({ item, busy, loading, onAdd }) {
  const size = item.seconds ? `${Math.floor(item.seconds / 60)}:${String(Math.round(item.seconds % 60)).padStart(2, '0')}` : item.height ? `${item.width}×${item.height}` : '';
  const kind = item.kind || item.mediaType;
  return <li>{kind === 'audio' ? <audio controls preload="none" src={item.previewUrl}/> : item.previewUrl ? <img src={item.previewUrl} alt="" loading="lazy" referrerPolicy="no-referrer"/> : <span className="no-picture"/>}
    <b title={item.name}>{item.name || t('Sem nome')}</b><small>{[item.author, item.license, item.source, size].filter(Boolean).join(', ')}</small>
    <div><Button disabled={busy} onClick={onAdd}>{loading ? t('Baixando…') : t('Baixar')}</Button><a href={item.pageUrl} target="_blank" rel="noreferrer">{t('Ver no site')}</a></div></li>;
}

const KINDS = [['image', 'Imagens'], ['video', 'Vídeos'], ['audio', 'Sons']];
const SOURCES = { image: 'Openverse, Wikimedia Commons, NASA', video: 'Wikimedia Commons, NASA', audio: 'Openverse, Wikimedia Commons' };

/** Free catalogues that answer without a key. */
function FreeSearch({ onMediaAdded, first }) {
  const { freeFolder } = useSettings().storage; const places = useStore(state => state.places);
  const [kind, setKind] = useState(first);
  const [query, setQuery] = useState('');
  const [openUse, setOpenUse] = useState(true);
  const [found, setFound] = useState({ items: [], problems: [], page: 0, words: '' });
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState('');
  const [feedback, setFeedback] = useState(null);
  const fail = (text, error) => { if (!errorText(error).includes('CANCELADO')) setFeedback({ bad: true, text: `${t(text)} ${t(errorText(error))}` }); };

  const search = async (page = 1, type = kind) => {
    const words = page > 1 ? found.words : query.trim();
    if (!words || busy) return;
    setBusy(true); setFeedback(null);
    try {
      const { items, problems } = await engine('free_search', { query: words, kind: type, page, openUse });
      setFound(old => ({ items: page > 1 ? [...old.items, ...items.filter(item => !old.items.some(other => other.id === item.id))] : items, problems, page, words, more: items.length > 0 }));
      if (!items.length && !problems.length) setFeedback({ text: page > 1 ? t('Não há mais resultados.') : t('Nada encontrado. Tente outra palavra, de preferência em inglês.') });
    } catch (error) { fail('A busca falhou.', error); }
    finally { setBusy(false); }
  };
  const change = type => { setKind(type); setFound({ items: [], problems: [], page: 0, words: '' }); if (query.trim()) search(1, type); };
  const chooseFolder = async () => { const folder = await open({ directory: true, multiple: false, title: t('Escolha onde salvar') }); if (folder) setSettings('storage', { freeFolder: folder }); };
  const add = async item => {
    setLoading(item.id); setFeedback(null);
    try {
      const folder = getSettings().storage.freeFolder || await engine('free_folder');
      const file = await runTask(t('Baixando “{name}”', { name: item.name }), (report, watch) => longJob('free_download', { id: item.id, folder }, report, watch));
      await onMediaAdded?.(file);
      setFeedback({ text: t('“{name}” está na biblioteca.', { name: file.name }) });
    } catch (error) { fail('Não foi possível baixar.', error); }
    finally { setLoading(''); }
  };

  return <>
    <form className="hub-search" onSubmit={event => { event.preventDefault(); search(); }}>
      <Chips label={t('Tipo')} value={kind} onChange={change} options={KINDS.map(([id, name]) => [id, t(name)])}/>
      <input autoFocus value={query} aria-label={t('Procurar')} onChange={event => setQuery(event.target.value)} placeholder={kind === 'audio' ? t('chuva, passos, multidão') : t('praia, cidade à noite, café')}/>
      <Button kind="primary" disabled={busy || !query.trim()} onClick={() => search()}>{busy ? t('Procurando…') : t('Procurar')}</Button></form>
    <Feedback value={feedback}/>
    {found.problems.map(problem => <p className="hint" key={problem.source}>{problem.source}: {t(problem.error)}</p>)}
    {found.items.length ? <><ul className="hub-results">{found.items.map(item => <Result key={item.id} item={item} busy={Boolean(loading)} loading={loading === item.id} onAdd={() => add(item)}/>)}</ul>
      {found.more && <Button disabled={busy} onClick={() => search(found.page + 1)}>{busy ? t('Procurando…') : t('Mais resultados')}</Button>}</>
      : !feedback && <Empty title={t('Busca grátis, sem chave')}>{t('Resultados de {sources}. Em inglês aparece mais coisa.', { sources: SOURCES[kind] })}</Empty>}
    <Row label={t('Só mídia liberada para editar e monetizar')} hint={t('Vale para o Openverse. Confira a licença no site antes de publicar e dê o crédito quando ela pedir.')}><Toggle label={t('Só mídia liberada para editar e monetizar')} value={openUse} onChange={setOpenUse}/></Row>
    <Row label={t('Guardar em')} hint={freeFolder || places?.videos.folder || t('Pasta Vídeos, Edit Master')}><Button onClick={chooseFolder}>{t('Escolher')}</Button></Row>
    <p className="hint">{t('Esta busca usa o Openverse, mas não é feita nem aprovada por ele, pela Wikimedia ou pela NASA.')}</p>
  </>;
}

export default function StockHub({ onMediaAdded, start = 'image' }) {
  const [part, setPart] = useState('free');
  return <div className="hub"><Chips label="Media Hub" value={part} onChange={setPart} options={[['free', t('Sem chave')], ['keys', t('Com chave própria')]]}/>
    {part === 'free' ? <FreeSearch onMediaAdded={onMediaAdded} first={start}/> : <KeyedSearch onMediaAdded={onMediaAdded}/>}<Working/></div>;
}

/** Sites that only answer to who has an account: an extra. */
function KeyedSearch({ onMediaAdded }) {
  const [provider, setProvider] = useState('pexels');
  const [mediaType, setMediaType] = useState('image');
  const [query, setQuery] = useState('');
  const [keyStatuses, setKeyStatuses] = useState({ pexels: false, pixabay: false, freesound: false });
  const [busyKey, setBusyKey] = useState(false);
  const [busySearch, setBusySearch] = useState(false);
  const [downloadingId, setDownloadingId] = useState('');
  const [results, setResults] = useState([]);
  const [feedback, setFeedback] = useState(null);
  const good = (text, values) => setFeedback({ text: t(text, values) });
  const bad = (text, error) => setFeedback({ bad: true, text: `${t(text)}${error ? ` ${t(errorText(error))}` : ''}` });

  const selectedProvider = PROVIDERS.find(item => item.id === provider) || PROVIDERS[0];
  const hasKey = Boolean(keyStatuses[provider]);
  const types = useMemo(() => MEDIA_TYPES[provider] || MEDIA_TYPES.pexels, [provider]);

  useEffect(() => {
    if (!types.some(item => item.id === mediaType)) setMediaType(types[0].id);
    setResults([]);
    setFeedback(null);
  }, [provider]);

  useEffect(() => {
    let cancelled = false;
    command('stock_provider_key_status', { provider })
      .then(value => { if (!cancelled) setKeyStatuses(old => ({ ...old, [provider]: Boolean(value) })); })
      .catch(error => { if (!cancelled) bad('Não foi possível consultar a chave.', error); });
    return () => { cancelled = true; };
  }, [provider]);

  const saveKey = async apiKey => {
    setBusyKey(true);
    try { await command('save_stock_provider_key', { provider, apiKey }); setKeyStatuses(old => ({ ...old, [provider]: true })); setFeedback(null); return true; }
    catch (error) { bad('Não foi possível salvar a chave.', error); return false; }
    finally { setBusyKey(false); }
  };
  const removeKey = async () => {
    setBusyKey(true);
    try { await command('remove_stock_provider_key', { provider }); setKeyStatuses(old => ({ ...old, [provider]: false })); setResults([]); good('Chave removida.'); }
    catch (error) { bad('Não foi possível remover a chave.', error); }
    finally { setBusyKey(false); }
  };

  const search = async () => {
    if (!hasKey || !query.trim() || busySearch) return;
    setBusySearch(true); setFeedback(null);
    try {
      const found = await command('search_stock_media', { provider, query: query.trim(), mediaType });
      setResults(Array.isArray(found) ? found : []);
      if (!found?.length) good('Nada encontrado. Tente outra palavra.');
    } catch (error) { setResults([]); bad('A busca falhou.', error); }
    finally { setBusySearch(false); }
  };

  const addToLibrary = async (item) => {
    setDownloadingId(item.id);
    try {
      const folder = await open({ directory: true, multiple: false, title: t('Escolha onde salvar') });
      if (!folder || Array.isArray(folder)) return;
      const downloaded = await command('download_stock_media', {
        provider: item.provider,
        mediaType: item.mediaType,
        downloadUrl: item.downloadUrl,
        filename: item.name,
        targetFolder: folder,
        sourcePageUrl: item.pageUrl,
        author: item.author,
        license: item.license,
        licenseUrl: item.licenseUrl,
      });
      await onMediaAdded?.(downloaded);
      good('“{name}” está na biblioteca.', { name: downloaded.name });
    } catch (error) { bad('Não foi possível baixar.', error); }
    finally { setDownloadingId(''); }
  };

  return <>
    <Chips label={t('Site')} value={provider} onChange={setProvider} options={PROVIDERS.map(item => [item.id, item.label])}/>
    {!hasKey && <p className="hint">{t('Cada pessoa usa a própria chave, que é gratuita.')} <a href={selectedProvider.site} target="_blank" rel="noreferrer">{t('Pedir uma chave ao {name}', { name: selectedProvider.label })}</a></p>}
    <KeyField key={provider} brand={selectedProvider.label} ready={hasKey} busy={busyKey} onSave={saveKey} onRemove={removeKey}/>
    <form className="hub-search" onSubmit={event => { event.preventDefault(); search(); }}><input value={query} aria-label={t('Procurar')} onChange={event => setQuery(event.target.value)} placeholder={provider === 'freesound' ? t('chuva, passos, multidão') : t('praia, cidade à noite, café')}/>
      {types.length > 1 && <Select label={t('Tipo')} value={mediaType} onChange={setMediaType} options={types.map(type => [type.id, t(type.label)])}/>}
      <Button kind="primary" disabled={busySearch || !hasKey || !query.trim()} onClick={search}>{busySearch ? t('Procurando…') : t('Procurar')}</Button></form>
    <Feedback value={feedback}/>
    {results.length ? <ul className="hub-results">{results.map(item => <Result key={`${item.provider}-${item.id}`} item={item} busy={Boolean(downloadingId)} loading={downloadingId === item.id} onAdd={() => addToLibrary(item)}/>)}</ul>
      : hasKey && !feedback && <Empty title={t('Procure imagens, vídeos e sons')}>{t('O autor e a licença ficam guardados junto do arquivo e do projeto. Confira a licença antes de publicar.')}</Empty>}
  </>;
}
