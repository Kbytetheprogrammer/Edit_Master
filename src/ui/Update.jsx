import { useEffect, useRef, useState } from 'react';
import { Download } from 'lucide-react';
import { command } from '../api.js';
import * as S from './store.js';
import { useRecording } from './recording.js';
import { checkUpdate, downloadUpdate, installUpdate, later, look, nameOf, skip } from './updates.js';
import { Button, useGoodbye } from './kit.jsx';
import { t } from './text.js';

const size = bytes => `${Math.round(bytes / 1e6)} MB`;
const readNotes = info => command('open_page', { address: info.page }).catch(error => S.fail(t('Não foi possível abrir a página.'), error));

function Card({ info, stage }) {
  const box = useRef(null); useGoodbye(box, 'toast');
  const ready = stage === 'ready';
  return <section ref={box} className="toast update-card" role="status" aria-label={t('Atualização')}>
    <div><b>{t('Edit Master {name}', { name: nameOf(info) })}</b><p>{ready ? t('A versão nova já foi baixada e conferida. O programa fecha, se atualiza e abre de novo com o seu projeto.') : info.installs ? t('Há uma versão nova. Ela é baixada em segundo plano, {size}.', { size: size(info.size) }) : t('Há uma versão nova na página do projeto.')} <button type="button" className="link" onClick={() => readNotes(info)}>{t('O que mudou')}</button></p></div>
    <footer><Button onClick={skip}>{t('Pular esta versão')}</Button><span className="grow"/><Button onClick={later}>{t('Mais tarde')}</Button><Button kind="primary" onClick={() => (ready ? installUpdate() : downloadUpdate())}>{ready ? t('Atualizar agora') : info.installs ? t('Atualizar') : t('Abrir a página')}</Button></footer>
  </section>;
}
/** Beside the messages, only when nothing is being recorded or played. */
export function UpdateNotice() {
  const { update, playing, dialog } = S.useStore(s => ({ update: s.update, playing: s.playing, dialog: s.dialog }));
  const { stage } = useRecording();
  if (!update.shown || !update.info || playing || dialog || stage !== 'idle' || !['found', 'ready'].includes(update.stage)) return null;
  return <Card info={update.info} stage={update.stage}/>;
}

/** The small window at the opening while a version already downloaded enters. */
export function UpdateCurtain() {
  const { stage, info, refuse } = S.useStore(s => s.update);
  const [leaving, setLeaving] = useState(false);
  useEffect(() => { if (stage !== 'opening') setLeaving(false); }, [stage]);
  if (!(stage === 'opening' || (stage === 'installing' && refuse)) || leaving || !info) return null;
  return <div className="update-curtain" role="alertdialog" aria-label={t('Atualização')}><div>
    <p className="wordmark" aria-hidden><span>EDIT</span><strong>MASTER</strong></p>
    <b role="status">{t('Atualizando para a versão {name}', { name: nameOf(info) })}</b><i className="update-run" aria-hidden/>
    <p>{t('Se o Windows pedir permissão, escolha Sim. O programa abre de novo sozinho.')}</p>
    {stage === 'opening' && <Button autoFocus onClick={() => { refuse(); setLeaving(true); }}>{t('Agora não')}</Button>}</div></div>;
}

/** The line of "Atualizações" in the settings. */
export function UpdateState() {
  const { stage, info, share, cancel } = S.useStore(s => s.update);
  useEffect(() => look('page'), []);
  if (stage === 'downloading') return <><span className="value">{t('Baixando, {n}%', { n: Math.round(share * 100) })}</span><Button onClick={cancel}>{t('Cancelar')}</Button></>;
  if (stage === 'ready' || stage === 'installing') return <><span className="value">{t('{name} pronta para instalar', { name: nameOf(info) })}</span><Button kind="primary" disabled={stage === 'installing'} onClick={installUpdate}>{t('Atualizar agora')}</Button></>;
  if (stage === 'found') return <><span className="value">{t('{name} disponível', { name: nameOf(info) })}</span><Button onClick={() => readNotes(info)}>{t('O que mudou')}</Button><Button kind="primary" icon={Download} onClick={() => downloadUpdate()}>{info.installs ? t('Atualizar') : t('Abrir a página')}</Button></>;
  return <>{stage === 'current' && <span className="value">{t('Você já tem a versão mais nova.')}</span>}<Button disabled={stage === 'checking'} onClick={() => checkUpdate()}>{stage === 'checking' ? t('Procurando…') : t('Procurar agora')}</Button></>;
}
