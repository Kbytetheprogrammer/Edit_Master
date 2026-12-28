import { useEffect, useMemo, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { openDialog as open } from './lab.js';
import { errorText } from './api.js';
import { Button, Chips, Empty, Select } from './ui/kit.jsx';
import { Feedback, KeyField } from './ui/HubParts.jsx';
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

export default function StockHub({ onMediaAdded, start = 'pexels' }) {
  const [provider, setProvider] = useState(start);
  const [mediaType, setMediaType] = useState(start === 'freesound' ? 'audio' : 'image');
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
    invoke('stock_provider_key_status', { provider })
      .then(value => { if (!cancelled) setKeyStatuses(old => ({ ...old, [provider]: Boolean(value) })); })
      .catch(error => { if (!cancelled) bad('Não foi possível consultar a chave.', error); });
    return () => { cancelled = true; };
  }, [provider]);

  const saveKey = async apiKey => {
    setBusyKey(true);
    try { await invoke('save_stock_provider_key', { provider, apiKey }); setKeyStatuses(old => ({ ...old, [provider]: true })); setFeedback(null); return true; }
    catch (error) { bad('Não foi possível salvar a chave.', error); return false; }
    finally { setBusyKey(false); }
  };
  const removeKey = async () => {
    setBusyKey(true);
    try { await invoke('remove_stock_provider_key', { provider }); setKeyStatuses(old => ({ ...old, [provider]: false })); setResults([]); good('Chave removida.'); }
    catch (error) { bad('Não foi possível remover a chave.', error); }
    finally { setBusyKey(false); }
  };

  const search = async () => {
    if (!hasKey || !query.trim() || busySearch) return;
    setBusySearch(true); setFeedback(null);
    try {
      const found = await invoke('search_stock_media', { provider, query: query.trim(), mediaType });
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
      const downloaded = await invoke('download_stock_media', {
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

  return <div className="hub">
    <Chips label={t('Site')} value={provider} onChange={setProvider} options={PROVIDERS.map(item => [item.id, item.label])}/>
    {!hasKey && <p className="hint">{t('Cada pessoa usa a própria chave, que é gratuita.')} <a href={selectedProvider.site} target="_blank" rel="noreferrer">{t('Pedir uma chave ao {name}', { name: selectedProvider.label })}</a></p>}
    <KeyField key={provider} brand={selectedProvider.label} ready={hasKey} busy={busyKey} onSave={saveKey} onRemove={removeKey}/>
    <form className="hub-search" onSubmit={event => { event.preventDefault(); search(); }}><input value={query} aria-label={t('Procurar')} onChange={event => setQuery(event.target.value)} placeholder={provider === 'freesound' ? t('chuva, passos, multidão') : t('praia, cidade à noite, café')}/>
      {types.length > 1 && <Select label={t('Tipo')} value={mediaType} onChange={setMediaType} options={types.map(type => [type.id, t(type.label)])}/>}
      <Button kind="primary" disabled={busySearch || !hasKey || !query.trim()} onClick={search}>{busySearch ? t('Procurando…') : t('Procurar')}</Button></form>
    <Feedback value={feedback}/>
    {results.length ? <ul className="hub-results">{results.map(item => <li key={`${item.provider}-${item.id}`}>
      {item.mediaType === 'audio' ? <audio controls preload="none" src={item.previewUrl}/> : <img src={item.previewUrl} alt="" loading="lazy"/>}
      <b title={item.name}>{item.name}</b><small>{[item.author, item.license].filter(Boolean).join(', ')}</small>
      <div><Button disabled={Boolean(downloadingId)} onClick={() => addToLibrary(item)}>{downloadingId === item.id ? t('Baixando…') : t('Baixar')}</Button><a href={item.pageUrl} target="_blank" rel="noreferrer">{t('Ver no site')}</a></div></li>)}</ul>
      : hasKey && !feedback && <Empty title={t('Procure imagens, vídeos e sons')}>{t('O autor e a licença ficam guardados junto do arquivo e do projeto. Confira a licença antes de publicar.')}</Empty>}
  </div>;
}
