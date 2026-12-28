import { useEffect, useMemo, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { openDialog as open } from './lab.js';
import { parseSrt } from './editing.js';
import { safeStorageGet, safeStorageSet } from './storage.js';
import { errorText } from './api.js';
import { Button, Chips, Row, Section, Select } from './ui/kit.jsx';
import { Feedback, KeyField } from './ui/HubParts.jsx';
import { t } from './ui/text.js';

const PROVIDERS = [
  { id: 'local', name: 'Whisper', brand: 'Whisper', description: 'Ouve o áudio neste computador e cria a legenda. Nada é enviado para a internet.' },
  { id: 'gpt', name: 'GPT', brand: 'OpenAI', description: 'Transcreve na nuvem. Devolve só o texto, então os tempos são calculados pela duração.' },
  { id: 'gemini', name: 'Gemini', brand: 'Google', description: 'Transcreve na nuvem, com os tempos que o modelo informar.' },
  { id: 'claude', name: 'Claude', brand: 'Anthropic', description: 'Corrige ou traduz uma legenda que já existe. Recebe só o texto, nunca o áudio.' },
];
const PROVIDER_KEY = 'edit-master-ai-provider';
const WHISPER_EXE_KEY = 'edit-master-whisper-executable';
const WHISPER_MODEL_KEY = 'edit-master-whisper-model';
const FFMPEG_KEY = 'edit-master-ffmpeg-path';
/** A path inside our own install folder is refreshed; only a manual choice is kept. */
const isManualChoice = (path) => Boolean(path) && !/[\\/]resources[\\/](ffmpeg|whisper)[\\/]/i.test(path);

function makeSrt(cues) {
  const stamp = (seconds) => {
    const ms = Math.max(0, Math.round((Number(seconds) || 0) * 1000));
    const h = Math.floor(ms / 3600000);
    const m = Math.floor((ms % 3600000) / 60000);
    const s = Math.floor((ms % 60000) / 1000);
    const milli = ms % 1000;
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')},${String(milli).padStart(3, '0')}`;
  };
  return cues.map((cue, index) => `${index + 1}\n${stamp(cue.start)} --> ${stamp(cue.end)}\n${String(cue.text || '').trim()}`).join('\n\n');
}

export default function AiHub({ mediaItems = [], selectedMediaId, onSelectMedia, subtitles = [], onApplySrt, onSecond }) {
  const [provider, setProvider] = useState(() => safeStorageGet(PROVIDER_KEY) || 'local');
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
  const [whisperExecutable, setWhisperExecutable] = useState(() => safeStorageGet(WHISPER_EXE_KEY) || '');
  const [whisperModel, setWhisperModel] = useState(() => safeStorageGet(WHISPER_MODEL_KEY) || '');
  const [ffmpegPath, setFfmpegPath] = useState(() => safeStorageGet(FFMPEG_KEY) || '');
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
    let cancelled = false;
    invoke('get_bundled_media_tools').then(tools => {
      if (cancelled || !tools) return;
      if (tools.whisperExecutable && !isManualChoice(safeStorageGet(WHISPER_EXE_KEY))) setWhisperExecutable(tools.whisperExecutable);
      if (tools.whisperModelPath && !isManualChoice(safeStorageGet(WHISPER_MODEL_KEY))) setWhisperModel(tools.whisperModelPath);
      if (tools.ffmpegPath && !isManualChoice(safeStorageGet(FFMPEG_KEY))) setFfmpegPath(tools.ffmpegPath);
    }).catch(() => {});
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    safeStorageSet(PROVIDER_KEY, provider);
    setTask(provider === 'claude' ? 'correct' : 'generate');
    setFeedback(null);
  }, [provider]);

  useEffect(() => {
    if (provider === 'local') return;
    let cancelled = false;
    invoke('ai_provider_key_status', { provider })
      .then(status => { if (!cancelled) setKeyStatuses(current => ({ ...current, [provider]: Boolean(status) })); })
      .catch(error => { if (!cancelled) bad('Não foi possível consultar a chave.', error); });
    return () => { cancelled = true; };
  }, [provider]);

  const selectPath = async (kind) => {
    try {
      const config = kind === 'whisper'
        ? { title: t('Selecionar whisper-cli.exe'), filters: [{ name: t('Executável Whisper'), extensions: ['exe'] }] }
        : kind === 'model'
          ? { title: t('Selecionar modelo Whisper'), filters: [{ name: t('Modelo Whisper'), extensions: ['bin'] }] }
          : { title: t('Selecionar ffmpeg.exe'), filters: [{ name: 'FFmpeg', extensions: ['exe'] }] };
      const selected = await open({ multiple: false, directory: false, ...config });
      if (!selected || Array.isArray(selected)) return;
      if (kind === 'whisper') { setWhisperExecutable(selected); safeStorageSet(WHISPER_EXE_KEY, selected); }
      if (kind === 'model') { setWhisperModel(selected); safeStorageSet(WHISPER_MODEL_KEY, selected); }
      if (kind === 'ffmpeg') { setFfmpegPath(selected); safeStorageSet(FFMPEG_KEY, selected); }
      good('Caminho salvo neste computador.');
    } catch (error) {
      bad('Não foi possível abrir o seletor.', error);
    }
  };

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
      } else if (provider === 'local') {
        if (!whisperExecutable || !whisperModel) throw new Error('O Whisper não está instalado. Abra o setup do Edit Master e marque essa parte, ou escolha os arquivos abaixo.');
        srtText = await invoke('transcribe_local_whisper', {
          mediaPath: targetMedia.sourcePath,
          mediaType: targetMedia.type,
          whisperExecutable,
          modelPath: whisperModel,
          ffmpegPath: ffmpegPath || null,
          language: language || 'auto',
        });
      } else {
        if (!hasCloudKey) throw new Error(t('Salve primeiro a chave da {brand}.', { brand: selectedProvider.brand }));
        srtText = await invoke('transcribe_media_with_ai', {
          provider,
          mediaPath: targetMedia.sourcePath,
          mediaType: targetMedia.type,
          duration: Number(targetMedia.duration) || 0,
          language: language || 'auto',
          ffmpegPath: ffmpegPath || null,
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

  const cloud = provider !== 'local';
  const action = provider === 'claude' ? (task === 'translate' ? t('Traduzir legenda') : t('Corrigir legenda')) : t('Criar legenda');
  return <div className="hub">
    <Chips label={t('Serviço')} value={provider} onChange={setProvider} options={PROVIDERS.map(item => [item.id, item.name])}/>
    <p className="hint">{t(selectedProvider.description)}</p>
    {cloud && <KeyField key={provider} brand={selectedProvider.brand} ready={hasCloudKey} busy={keyBusy} onSave={saveKey} onRemove={removeKey}/>}
    <Row label={t('Vídeo ou áudio')}><Select label={t('Vídeo ou áudio')} value={targetId} onChange={value => { setTargetId(value); onSelectMedia?.(value); }} options={availableMedia.length ? availableMedia.map(item => [item.id, item.name]) : [['', t('Nenhum importado')]]}/></Row>
    {provider === 'claude' ? <>
      <Row label={t('O que fazer')}><Chips label={t('O que fazer')} value={task} onChange={setTask} options={[['correct', t('Corrigir')], ['translate', t('Traduzir')]]}/></Row>
      {task === 'translate' && <><Row label={t('Traduzir para')}><input value={targetLanguage} aria-label={t('Traduzir para')} onChange={event => setTargetLanguage(event.target.value)}/></Row>
        <Row label={t('Onde colocar')}><Chips label={t('Onde colocar')} value={second} onChange={setSecond} options={[[true, t('Embaixo da original')], [false, t('No lugar dela')]]}/></Row></>}
    </> : <Row label={t('Idioma da fala')} hint={t('Código do idioma, como pt, en ou es. Use auto para detectar.')}><input value={language} aria-label={t('Idioma da fala')} onChange={event => setLanguage(event.target.value)}/></Row>}
    {!cloud && <Section title={t('Arquivos do Whisper')} open={!whisperExecutable || !whisperModel}>
      {[['whisper', t('Programa'), whisperExecutable], ['model', t('Modelo'), whisperModel], ['ffmpeg', 'FFmpeg', ffmpegPath]].map(([kind, name, path]) => <Row key={kind} label={name} hint={path || t('Não encontrado')}><Button onClick={() => selectPath(kind)}>{t('Escolher')}</Button></Row>)}</Section>}
    <Feedback value={feedback}/>
    <div className="export-go"><span>{provider === 'claude' ? t('O texto da legenda vai para a Anthropic. O uso pode ser cobrado.') : cloud ? t('O áudio vai para a {brand}. O uso pode ser cobrado.', { brand: selectedProvider.brand }) : ''}</span>
      <Button kind="primary" disabled={busy || !targetMedia || (cloud && !hasCloudKey)} onClick={runTask}>{busy ? t('Trabalhando…') : action}</Button></div>
  </div>;
}
