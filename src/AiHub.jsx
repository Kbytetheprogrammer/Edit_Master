import { useEffect, useMemo, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { openDialog } from './lab.js';
import { parseSrt } from './editing.js';
import { makeSrt } from './core/captions.js';
import { safeStorageGet, safeStorageSet } from './storage.js';
import { errorText } from './api.js';
import { Button, Chips, Row, Section, Select } from './ui/kit.jsx';
import { Feedback, KeyField } from './ui/HubParts.jsx';
import { Captioner, Models, Translator, Working } from './ui/Captioning.jsx';
import { whisperPaths } from './ui/tools.js';
import { getSettings } from './ui/settings.js';
import { getState } from './ui/store.js';
import { t } from './ui/text.js';

const PROVIDERS = [
  { id: 'gpt', name: 'GPT', brand: 'OpenAI', description: 'Transcreve na nuvem. Devolve só o texto, então os tempos são calculados pela duração.' },
  { id: 'gemini', name: 'Gemini', brand: 'Google', description: 'Transcreve na nuvem, com os tempos que o modelo informar.' },
  { id: 'claude', name: 'Claude', brand: 'Anthropic', description: 'Corrige ou traduz uma legenda que já existe. Recebe só o texto, nunca o áudio.' },
];
const PROVIDER_KEY = 'edit-master-ai-provider';

/** Paid or keyed services: an extra for who already has an account. */
function Services({ mediaItems = [], selectedMediaId, onSelectMedia, subtitles = [], onApplySrt, onSecond }) {
  const [provider, setProvider] = useState(() => (PROVIDERS.some(item => item.id === safeStorageGet(PROVIDER_KEY)) ? safeStorageGet(PROVIDER_KEY) : 'gemini'));
  const [task, setTask] = useState('generate');
  const [language, setLanguage] = useState('pt');
  const [targetLanguage, setTargetLanguage] = useState('English');
  const [keyStatuses, setKeyStatuses] = useState({ gpt: false, gemini: false, claude: false });
  const [keyBusy, setKeyBusy] = useState(false);
  const [busy, setBusy] = useState(false);
  const [second, setSecond] = useState(true);
  const [feedback, setFeedback] = useState(null);
  const good = (text, values) => setFeedback({ text: t(text, values) });
  const bad = (text, error) => setFeedback({ bad: true, text: `${t(text)}${error ? ` ${t(errorText(error))}` : ''}` });
  const [targetId, setTargetId] = useState(selectedMediaId || mediaItems.find(item => item.type === 'video' || item.type === 'audio')?.id || '');

  const availableMedia = useMemo(() => mediaItems.filter(item => item.type === 'video' || item.type === 'audio'), [mediaItems]);
  const targetMedia = availableMedia.find(item => item.id === targetId) || null;
  const selectedProvider = PROVIDERS.find(item => item.id === provider) || PROVIDERS[0];
  const existingCues = subtitles.filter(cue => cue.mediaId === targetMedia?.id && cue.kind !== 'title');
  const hasCloudKey = Boolean(keyStatuses[provider]);

  useEffect(() => {
    if (!availableMedia.some(item => item.id === targetId) && availableMedia.length) setTargetId(availableMedia[0].id);
  }, [availableMedia, targetId]);
  useEffect(() => {
    safeStorageSet(PROVIDER_KEY, provider);
    setTask(provider === 'claude' ? 'correct' : 'generate');
    setFeedback(null);
  }, [provider]);

  useEffect(() => {
    let cancelled = false;
    invoke('ai_provider_key_status', { provider })
      .then(status => { if (!cancelled) setKeyStatuses(current => ({ ...current, [provider]: Boolean(status) })); })
      .catch(error => { if (!cancelled) bad('Não foi possível consultar a chave.', error); });
    return () => { cancelled = true; };
  }, [provider]);

  const saveKey = async apiKey => {
    setKeyBusy(true);
    try { await invoke('save_ai_provider_key', { provider, apiKey }); setKeyStatuses(current => ({ ...current, [provider]: true })); setFeedback(null); return true; }
    catch (error) { bad('Não foi possível salvar a chave.', error); return false; }
    finally { setKeyBusy(false); }
  };
  const removeKey = async () => {
    setKeyBusy(true);
    try { await invoke('remove_ai_provider_key', { provider }); setKeyStatuses(current => ({ ...current, [provider]: false })); good('Chave removida.'); }
    catch (error) { bad('Não foi possível remover a chave.', error); }
    finally { setKeyBusy(false); }
  };

  const runTask = async () => {
    if (!targetMedia) { bad('Importe primeiro um vídeo ou áudio.'); return; }
    setBusy(true);
    good('Trabalhando. Pode levar alguns minutos.');
    try {
      let srtText = '';
      if (provider === 'claude') {
        if (!existingCues.length) throw new Error('Esta mídia ainda não tem legenda. Crie ou abra uma primeiro.');
        srtText = makeSrt(existingCues);
        srtText = await invoke('refine_subtitles_with_claude', {
          srtText,
          operation: task === 'translate' ? 'translate' : 'correct',
          targetLanguage,
        });
      } else {
        if (!hasCloudKey) throw new Error(t('Salve primeiro a chave da {brand}.', { brand: selectedProvider.brand }));
        srtText = await invoke('transcribe_media_with_ai', {
          provider,
          mediaPath: targetMedia.sourcePath,
          mediaType: targetMedia.type,
          duration: Number(targetMedia.duration) || 0,
          language: language || 'auto',
          ffmpegPath: getSettings().video.ffmpeg || getState().tools.ffmpegPath || null,
        });
      }
      const cues = parseSrt(srtText, targetMedia.id, () => crypto.randomUUID());
      if (!cues.length) throw new Error('A resposta não trouxe uma legenda válida. A que já existia foi mantida.');
      const translated = provider === 'claude' && task === 'translate' && second;
      (translated ? onSecond : onApplySrt)(targetMedia.id, cues);
      good(translated ? '{n} legenda(s) traduzidas, embaixo das originais.' : '{n} legenda(s) na linha do tempo.', { n: cues.length });
    } catch (error) {
      bad('Não deu certo.', error);
    } finally { setBusy(false); }
  };

  const action = provider === 'claude' ? (task === 'translate' ? t('Traduzir legenda') : t('Corrigir legenda')) : t('Criar legenda');
  return <>
    <p className="hint">{t('Só para quem já tem conta em um destes serviços. Legendar e traduzir funcionam sem nada disto.')}</p>
    <Chips label={t('Serviço')} value={provider} onChange={setProvider} options={PROVIDERS.map(item => [item.id, item.name])}/>
    <p className="hint">{t(selectedProvider.description)}</p>
    <KeyField key={provider} brand={selectedProvider.brand} ready={hasCloudKey} busy={keyBusy} onSave={saveKey} onRemove={removeKey}/>
    <Row label={t('Vídeo ou áudio')}><Select label={t('Vídeo ou áudio')} value={targetId} onChange={value => { setTargetId(value); onSelectMedia?.(value); }} options={availableMedia.length ? availableMedia.map(item => [item.id, item.name]) : [['', t('Nenhum importado')]]}/></Row>
    {provider === 'claude' ? <>
      <Row label={t('O que fazer')}><Chips label={t('O que fazer')} value={task} onChange={setTask} options={[['correct', t('Corrigir')], ['translate', t('Traduzir')]]}/></Row>
      {task === 'translate' && <><Row label={t('Traduzir para')}><input value={targetLanguage} aria-label={t('Traduzir para')} onChange={event => setTargetLanguage(event.target.value)}/></Row>
        <Row label={t('Onde colocar')}><Chips label={t('Onde colocar')} value={second} onChange={setSecond} options={[[true, t('Embaixo da original')], [false, t('No lugar dela')]]}/></Row></>}
    </> : <Row label={t('Idioma da fala')} hint={t('Código do idioma, como pt, en ou es. Use auto para detectar.')}><input value={language} aria-label={t('Idioma da fala')} onChange={event => setLanguage(event.target.value)}/></Row>}
    <Feedback value={feedback}/>
    <div className="export-go"><span>{provider === 'claude' ? t('O texto da legenda vai para a Anthropic. O uso pode ser cobrado.') : t('O áudio vai para a {brand}. O uso pode ser cobrado.', { brand: selectedProvider.brand })}</span>
      <Button kind="primary" disabled={busy || !targetMedia || !hasCloudKey} onClick={runTask}>{busy ? t('Trabalhando…') : action}</Button></div>
  </>;
}

/** Whisper files chosen by hand, for who has another build or model. */
function WhisperFiles() {
  const [paths, setPaths] = useState(whisperPaths);
  const pick = async (kind, title, extension) => {
    const path = await openDialog({ multiple: false, title, filters: [{ name: title, extensions: [extension] }] });
    if (path) { safeStorageSet(`edit-master-whisper-${kind}`, path); setPaths(whisperPaths()); }
  };
  return <Section title={t('Arquivos do Whisper')} open={!paths.whisper || !paths.model}>
    <Row label={t('Programa')} hint={paths.whisper || t('Não encontrado')}><Button onClick={() => pick('executable', t('Escolher whisper-cli.exe'), 'exe')}>{t('Escolher')}</Button></Row>
    <Row label={t('Modelo')} hint={paths.model || t('Não encontrado')}><Button onClick={() => pick('model', t('Escolher um modelo do Whisper'), 'bin')}>{t('Escolher')}</Button></Row></Section>;
}

const PARTS = [['caption', 'Legendar'], ['translate', 'Traduzir'], ['models', 'Modelos'], ['keys', 'Com chave própria']];
export default function AiHub(props) {
  const [part, setPart] = useState('caption');
  const [language, setLanguage] = useState('auto');
  return <div className="hub"><Chips label={t('AI Hub')} value={part} onChange={setPart} options={PARTS.map(([id, name]) => [id, t(name)])}/>
    {part === 'caption' && <Captioner language={language} onLanguage={setLanguage}/>}
    {part === 'translate' && <Translator/>}
    {part === 'models' && <><Models/><WhisperFiles/></>}
    {part === 'keys' && <Services {...props}/>}<Working/></div>;
}
