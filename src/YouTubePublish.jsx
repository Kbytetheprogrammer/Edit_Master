import { useEffect, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { openDialog as open } from './lab.js';
import { errorText } from './api.js';
import { Button, Row, Select } from './ui/kit.jsx';
import { Feedback } from './ui/HubParts.jsx';
import { t } from './ui/text.js';

export default function YouTubePublish({ initialVideoPath = '', initialTitle = '' }) {
  const [clientId, setClientId] = useState('');
  const [clientSecret, setClientSecret] = useState('');
  const [connected, setConnected] = useState(false);
  const [checking, setChecking] = useState(true);
  const [connecting, setConnecting] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [videoPath, setVideoPath] = useState(initialVideoPath);
  const [title, setTitle] = useState(initialTitle.slice(0, 100));
  const [description, setDescription] = useState('');
  const [tags, setTags] = useState('');
  const [privacy, setPrivacy] = useState('private');
  const [feedback, setFeedback] = useState(null);
  const good = (text, values) => setFeedback({ text: t(text, values) });
  const bad = (text, error) => setFeedback({ bad: true, text: `${t(text)}${error ? ` ${t(errorText(error))}` : ''}` });
  const [publishedUrl, setPublishedUrl] = useState('');

  useEffect(() => {
    let cancelled = false;
    invoke('youtube_connection_status').then(value => { if (!cancelled) setConnected(Boolean(value)); })
      .catch(error => { if (!cancelled) bad('Não foi possível consultar a conexão.', error); })
      .finally(() => { if (!cancelled) setChecking(false); });
    return () => { cancelled = true; };
  }, []);

  const connect = async () => {
    setConnecting(true); good('Autorize no navegador que acabou de abrir.');
    try {
      await invoke('youtube_connect', { clientId: clientId.trim(), clientSecret: clientSecret.trim() });
      setConnected(true); setFeedback(null); setClientSecret('');
    } catch (error) { bad('Não foi possível conectar.', error); }
    finally { setConnecting(false); }
  };

  const disconnect = async () => {
    try { await invoke('youtube_disconnect'); setConnected(false); good('Conta desconectada.'); }
    catch (error) { bad('Não foi possível desconectar.', error); }
  };

  const chooseVideo = async () => {
    try {
      const selected = await open({ multiple: false, directory: false, title: t('Selecionar MP4 exportado'), filters: [{ name: t('Vídeo MP4'), extensions: ['mp4'] }] });
      if (selected && !Array.isArray(selected)) setVideoPath(selected);
    } catch (error) { bad('Não foi possível abrir o seletor.', error); }
  };

  const upload = async () => {
    setUploading(true); good('Enviando. Não feche o Edit Master.'); setPublishedUrl('');
    try {
      const result = await invoke('upload_video_to_youtube', {
        filePath: videoPath,
        title: title.trim(),
        description,
        tags: tags.split(',').map(item => item.trim()).filter(Boolean),
        privacyStatus: privacy,
      });
      setPublishedUrl(result.videoUrl || '');
      good('Vídeo enviado. O YouTube ainda leva um tempo para processar.');
    } catch (error) { bad('O envio falhou.', error); }
    finally { setUploading(false); }
  };

  return <div className="hub">
    {connected ? <Row label={t('Conta conectada')}><Button onClick={disconnect}>{t('Desconectar')}</Button></Row> : <>
      <p className="hint">{t('Para enviar, crie no Google Cloud um cliente OAuth do tipo “App para computador”, com a YouTube Data API v3 ligada. Os dados ficam no Cofre de Credenciais do Windows.')}</p>
      <Row label="Client ID"><input className="long" value={clientId} aria-label="Client ID" onChange={event => setClientId(event.target.value)} autoComplete="off"/></Row>
      <Row label="Client Secret"><input className="long" type="password" value={clientSecret} aria-label="Client Secret" onChange={event => setClientSecret(event.target.value)} autoComplete="off"/></Row>
      <Row><Button disabled={connecting || checking || !clientId.trim() || !clientSecret.trim()} onClick={connect}>{connecting ? t('Esperando a autorização…') : t('Conectar conta')}</Button></Row></>}
    <hr/>
    <Row label={t('Vídeo')} hint={videoPath || t('Nenhum MP4 escolhido')}><Button onClick={chooseVideo}>{t('Escolher')}</Button></Row>
    <Row label={t('Título')}><input className="long" maxLength={100} value={title} aria-label={t('Título')} onChange={event => setTitle(event.target.value)}/></Row>
    <Row label={t('Descrição')} stacked><textarea maxLength={5000} rows={4} value={description} aria-label={t('Descrição')} onChange={event => setDescription(event.target.value)}/></Row>
    <Row label={t('Tags')} hint={t('Separadas por vírgula')}><input className="long" value={tags} aria-label={t('Tags')} onChange={event => setTags(event.target.value)}/></Row>
    <Row label={t('Quem pode ver')}><Select label={t('Quem pode ver')} value={privacy} onChange={setPrivacy} options={[['private', t('Só eu')], ['unlisted', t('Quem tiver o link')], ['public', t('Todo mundo')]]}/></Row>
    <Feedback value={feedback}/>
    <div className="export-go"><span>{publishedUrl && <a href={publishedUrl} target="_blank" rel="noreferrer">{t('Abrir no YouTube')}</a>}</span>
      <Button kind="primary" disabled={!connected || uploading || !videoPath || !title.trim()} onClick={upload}>{uploading ? t('Enviando…') : t('Enviar para o YouTube')}</Button></div>
  </div>;
}
