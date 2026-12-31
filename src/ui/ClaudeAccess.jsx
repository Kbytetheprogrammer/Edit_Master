// The page "Claude e ChatGPT" of the settings, Claude Code included, and the sign that shows when they can edit.
import { useEffect, useState } from 'react';
import { Copy, RefreshCw } from 'lucide-react';
import { engine } from '../api.js';
import { toolTitle } from './claude.js';
import { Button, Tool, cx, openMenu } from './kit.jsx';
import { safeStorageGet, safeStorageSet } from '../storage.js';
import { getLanguage, t } from './text.js';
import { getSettings, setSettings, useSettings } from './settings.js';
import * as S from './store.js';

const NAMES = { claude: 'Claude', code: 'Claude Code', chatgpt: 'ChatGPT' };
export async function lookForAssistants() { try { S.setState({ assistants: await engine('assistants') }); } catch { /* the list stays unknown */ } return S.getState().assistants; }
const connectedNames = found => Object.keys(NAMES).filter(id => found?.[id]?.connected).map(id => NAMES[id]);

/** Once: an assistant that is already here is only recognised, nobody is asked to install anything. */
export async function offerAssistants() {
  if (safeStorageGet('edit-master-assistants-offered')) return;
  const found = await lookForAssistants();
  if (!found || S.getState().testing || S.getState().dialog || getSettings().claude.on) return;
  const here = Object.keys(NAMES).filter(id => found[id]?.installed && !found[id].connected).map(id => NAMES[id]);
  if (!here.length) return;
  safeStorageSet('edit-master-assistants-offered', 'sim');
  S.notify(here.length > 1 ? t('{names} estão neste computador e podem editar com você.', { names: new Intl.ListFormat(getLanguage(), { type: 'conjunction' }).format(here) }) : t('{name} está neste computador e pode editar com você.', { name: here[0] }), 'info', { label: t('Conectar'), run: () => S.openPanel('settings', { page: 'claude' }) });
}

/** In the top bar while the connection is on. A click offers to turn it off. */
export function ClaudeSign() {
  const { on } = useSettings().claude; const { doing, who } = S.useStore(s => ({ doing: s.claude?.doing, who: s.claude?.who })); const found = S.useStore(s => s.assistants);
  useEffect(() => { if (on && !found) lookForAssistants(); }, [on]);
  if (!on) return null;
  const names = connectedNames(found);
  return <button type="button" className={cx('claude-sign', doing && 'busy')} aria-haspopup="menu" title={t('O assistente pode editar este projeto. Clique para desligar.')} onClick={event => openMenu(event, [
    [t('Desligar a integração'), () => setSettings('claude', { on: false })], [t('Claude e ChatGPT'), () => S.openPanel('settings', { page: 'claude' })]])}><i aria-hidden/><span>{doing ? `${who || t('Assistente')}: ${toolTitle(doing)}` : names.length === 1 ? names[0] : t('Assistente')}</span></button>;
}

function Assistant({ id, state, busy, onConnect, note, children }) {
  const { on } = useSettings().claude;
  const said = !state.installed ? t('Não encontrado neste computador. É opcional.') : !state.connected ? t('Encontrado neste computador.') : on ? t('Conectado.') : t('Conectado, com a integração desligada.');
  return <section className="assistant"><header><b>{NAMES[id]}</b><span className="value">{said}</span>
    {state.installed && !state.connected && <Button kind="primary" disabled={busy} onClick={onConnect}>{t('Conectar')}</Button>}
    {state.connected && !on && <Button onClick={() => setSettings('claude', { on: true })}>{t('Ligar')}</Button>}</header>
    {note && <p className="hint" role="status">{note}</p>}{children}</section>;
}

/** What was found and one button for each. Connecting also turns the integration on. */
export function ClaudeSetup() {
  const state = S.useStore(s => s.claude); const found = S.useStore(s => s.assistants);
  const [busy, setBusy] = useState(false); const [path, setPath] = useState(''); const [restart, setRestart] = useState(false); const [fresh, setFresh] = useState(false);
  useEffect(() => { lookForAssistants(); window.addEventListener('focus', lookForAssistants); return () => window.removeEventListener('focus', lookForAssistants); }, []);
  const turnOn = () => { if (!getSettings().claude.on) setSettings('claude', { on: true }); };
  const claude = async () => {
    setBusy(true); turnOn();
    try { setPath((await engine('claude_extension', { language: { en: 1, es: 2 }[getLanguage()] || 0, open: true })).path); } catch (error) { S.fail(t('Não foi possível abrir a conexão no Claude.'), error); }
    setBusy(false);
  };
  const chatgpt = async connect => {
    setBusy(true);
    try { S.setState({ assistants: await engine('chatgpt_connect', { connect }) }); if (connect) turnOn(); setRestart(true); } catch (error) { S.fail(t('Não foi possível conectar o ChatGPT.'), error); }
    setBusy(false);
  };
  const code = async connect => {
    setBusy(true);
    try { S.setState({ assistants: await engine('code_connect', { connect }) }); if (connect) turnOn(); setFresh(connect); } catch (error) { S.fail(t('Não foi possível conectar o Claude Code.'), error); }
    setBusy(false);
  };
  const line = `claude mcp add --scope user edit-master -- "${state?.program || 'edit-master.exe'}" --claude`;
  const copy = () => navigator.clipboard.writeText(line).then(() => S.notify(t('Comando copiado.'), 'ok')).catch(() => S.notify(t('Não foi possível copiar.')));
  if (!found) return null;
  return <div className="claude-setup">
    <Assistant id="claude" state={found.claude} busy={busy} onConnect={claude} note={path && !found.claude.connected ? t('Confirme na janela do Claude que abriu.') : ''}>
      {path && !found.claude.connected && <p className="hint">{t('Se nada abriu: no Claude, vá em Configurações, Extensões, Configurações avançadas, Instalar extensão, e escolha este arquivo:')} <code>{path}</code></p>}
    </Assistant>
    <Assistant id="code" state={found.code || { installed: false, connected: false }} busy={busy} onConnect={() => code(true)} note={busy ? t('Conectando…') : fresh && found.code?.connected ? t('Pronto. Abra uma conversa nova no Claude Code para ele ver o Edit Master.') : ''}>
      <p className="hint">{t('Além de montar o vídeo, ele escreve animações, efeitos e transições em código. O código só desenha no vídeo.')}</p>
      {found.code?.connected && <button type="button" className="link" disabled={busy} onClick={() => code(false)}>{t('Desconectar o Claude Code')}</button>}
      {!found.code?.connected && <details><summary>{t('Conectar pelo terminal')}</summary><p className="hint">{t('Cole este comando no terminal uma vez.')}</p><div className="claude-line"><code>{line}</code><Button icon={Copy} onClick={copy}>{t('Copiar')}</Button></div></details>}
    </Assistant>
    <Assistant id="chatgpt" state={found.chatgpt} busy={busy} onConnect={() => chatgpt(true)} note={restart && found.chatgpt.connected ? t('Feche o ChatGPT de vez e abra de novo para ele ver o Edit Master.') : ''}>
      {found.chatgpt.connected && <button type="button" className="link" disabled={busy} onClick={() => chatgpt(false)}>{t('Desconectar o ChatGPT')}</button>}
    </Assistant>
    <p className="hint" role="status">{state?.count ? t('{n} pedidos desde que o programa abriu. O último: {name}.', { n: state.count, name: toolTitle(state.last) }) : t('Depois de conectar, peça na conversa: “corte os silêncios e coloque legendas no meu vídeo” ou “crie uma abertura animada com o nome do canal”.')} <Tool icon={RefreshCw} label={t('Procurar de novo')} onClick={lookForAssistants}/></p>
  </div>;
}
