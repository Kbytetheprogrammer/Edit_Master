// The Claude page of the settings and the sign that shows when Claude can edit.
import { useState } from 'react';
import { Copy, ExternalLink } from 'lucide-react';
import { engine } from '../api.js';
import { toolTitle } from './claude.js';
import { Button, cx, openMenu } from './kit.jsx';
import { getLanguage, t } from './text.js';
import { setSettings, useSettings } from './settings.js';
import * as S from './store.js';

/** In the top bar while the connection is on. A click offers to turn it off. */
export function ClaudeSign() {
  const { on } = useSettings().claude; const doing = S.useStore(s => s.claude?.doing);
  if (!on) return null;
  return <button type="button" className={cx('claude-sign', doing && 'busy')} aria-haspopup="menu" title={t('O Claude pode editar este projeto. Clique para desligar.')} onClick={event => openMenu(event, [
    [t('Desligar a integração'), () => setSettings('claude', { on: false })], [t('Configurações do Claude'), () => S.openPanel('settings', { page: 'claude' })]])}><i aria-hidden/><span>{doing ? `Claude: ${toolTitle(doing)}` : 'Claude'}</span></button>;
}

/** How to connect, in the settings. */
export function ClaudeSetup() {
  const { on } = useSettings().claude; const state = S.useStore(s => s.claude);
  const [busy, setBusy] = useState(false); const [path, setPath] = useState('');
  const install = async () => {
    setBusy(true);
    try { setPath((await engine('claude_extension', { language: { en: 1, es: 2 }[getLanguage()] || 0, open: true })).path); } catch (error) { S.fail(t('Não foi possível abrir a instalação no Claude.'), error); }
    setBusy(false);
  };
  const line = `claude mcp add --scope user edit-master -- "${state?.program || 'edit-master.exe'}" --claude`;
  const copy = () => navigator.clipboard.writeText(line).then(() => S.notify(t('Comando copiado.'), 'ok')).catch(() => S.notify(t('Não foi possível copiar.')));
  if (!on) return <p className="hint">{t('Ligue a integração para ver como conectar.')}</p>;
  return <div className="claude-setup">
    <section><h4>{t('Claude para Windows')}</h4><p className="hint">{t('Clique no botão e confirme a instalação na janela do Claude. Depois peça, por exemplo: “corte os silêncios e coloque legendas no meu vídeo”.')}</p>
      <Button kind="primary" icon={ExternalLink} disabled={busy} onClick={install}>{t('Instalar no Claude')}</Button>
      {path && <p className="hint">{t('Se nada abriu: no Claude, vá em Configurações, Extensões, Configurações avançadas, Instalar extensão, e escolha este arquivo:')} <code>{path}</code></p>}</section>
    <section><h4>Claude Code</h4><p className="hint">{t('Cole este comando no terminal uma vez.')}</p><div className="claude-line"><code>{line}</code><Button icon={Copy} onClick={copy}>{t('Copiar')}</Button></div></section>
    <p className="hint" role="status">{state?.count ? t('O Claude já fez {n} pedidos desde que o programa abriu. O último: {name}.', { n: state.count, name: toolTitle(state.last) }) : t('Pronto. Esperando o primeiro pedido do Claude.')}</p>
  </div>;
}
