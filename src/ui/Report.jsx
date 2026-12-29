// Tell a problem: the report is ready, the person reads it, and GitHub opens to send it.
import { useEffect, useState } from 'react';
import { Copy, ExternalLink } from 'lucide-react';
import { command, engine } from '../api.js';
import { makeReport, reportAddress } from '../core/report.js';
import { getRuntimeDiagnosticHistory } from '../runtimeDiagnostics.js';
import * as S from './store.js';
import { PROFILE_NAMES, getSettings } from './settings.js';
import { Button, Dialog } from './kit.jsx';
import { t } from './text.js';

async function facts() {
  const { power, editor } = getSettings();
  const [about, machine] = await Promise.all([engine('about').catch(() => null), S.lookAtMachine().catch(() => null)]);
  const { toasts } = S.getState();
  return {
    version: about?.version, build: about?.build, system: (navigator.userAgent.match(/\(([^)]*)\)/) || [])[1], machine: machine && S.describeMachine(machine), card: S.drawingCard(),
    profile: PROFILE_NAMES[power.profile] || 'Personalizado', mode: editor.mode === 'beginner' ? 'Iniciante' : 'Profissional',
    errors: [...getRuntimeDiagnosticHistory().slice(-2).map(item => item.report.slice(0, 1500)), ...toasts.filter(item => item.kind === 'error').map(item => item.text)],
  };
}

export default function ReportDialog({ onClose }) {
  const [known, setKnown] = useState(null); const [title, setTitle] = useState(''); const [said, setSaid] = useState('');
  useEffect(() => { facts().then(setKnown); }, []);
  const text = known ? makeReport(said, known) : '';
  const copy = async () => { try { await navigator.clipboard.writeText(text); return true; } catch (error) { S.fail(t('Não foi possível copiar.'), error); return false; } };
  const send = async () => {
    const { address, whole } = reportAddress(title.trim() || said.trim().split('\n')[0].slice(0, 80) || 'Problema no Edit Master', text);
    if (!whole && !(await copy())) return;
    try { await command('open_page', { address }); S.notify(whole ? t('Confira no navegador e clique em Submit new issue para enviar.') : t('O relatório foi copiado. Cole no navegador com Ctrl+V antes de enviar.')); onClose(); }
    catch (error) { S.fail(t('Não foi possível abrir o navegador.'), error); }
  };
  return <Dialog title={t('Relatar um problema')} onClose={onClose} footer={<><Button icon={Copy} disabled={!known} onClick={async () => { if (await copy()) S.notify(t('Relatório copiado.'), 'ok'); }}>{t('Copiar')}</Button><Button kind="primary" icon={ExternalLink} disabled={!known || !said.trim()} onClick={send}>{t('Abrir no GitHub')}</Button></>}>
    <div className="report"><input autoFocus value={title} maxLength={100} onChange={event => setTitle(event.target.value)} placeholder={t('Resumo, como “o vídeo exportado saiu sem som”')} aria-label={t('Resumo')}/>
      <textarea rows={5} value={said} onChange={event => setSaid(event.target.value)} placeholder={t('O que você fez, o que esperava e o que aconteceu')} aria-label={t('O que aconteceu')}/>
      <details><summary>{t('Ver tudo que vai no relatório')}</summary><pre>{text}</pre></details>
      <p className="hint">{t('Nada é enviado daqui. O GitHub abre no navegador com o texto pronto, você confere e envia com a sua conta. O relatório fica público, sem nomes de pastas nem e-mail.')}</p></div></Dialog>;
}
