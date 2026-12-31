// The developer mode: opens with the key that exists only on this computer, and only takes pictures of the screens.
import { useEffect, useState } from 'react';
import { Camera, FolderOpen, Images, KeyRound, Lock } from 'lucide-react';
import { engine } from '../api.js';
import { allThemes, useSettings } from '../ui/settings.js';
import * as S from '../ui/store.js';
import { Button, Dialog, Row, Select, Toggle } from '../ui/kit.jsx';
import { t } from '../ui/text.js';
import { SIZES, coverRecents, takeAll, takeOne } from './prints.js';

/** Make the key of this computer the first time; from then on, ask for it. */
export function DeveloperDoor({ onClose }) {
  const [state, setState] = useState(null); const [key, setKey] = useState(''); const [error, setError] = useState('');
  useEffect(() => { engine('dev_state').then(setState).catch(problem => setError(String(problem.message || problem))); }, []);
  const make = async () => { try { const { path } = await engine('dev_make_key'); setState({ key: true, path }); } catch (problem) { setError(t(String(problem.message || problem))); } };
  const open = async event => {
    event.preventDefault(); setError('');
    try { await engine('dev_open', { key: key.trim() }); S.setState({ developer: true }); S.openPanel('settings', { page: 'developer' }); } catch (problem) { setError(t(String(problem.message || problem))); setKey(''); }
  };
  return <Dialog title={t('Modo desenvolvedor')} size="small" onClose={onClose} footer={state && (state.key ? <Button kind="primary" icon={KeyRound} disabled={!key.trim()} onClick={open}>{t('Abrir')}</Button> : <Button kind="primary" icon={KeyRound} onClick={make}>{t('Criar a chave deste computador')}</Button>)}>
    <p className="hint">{t('Serve para tirar prints do programa em alta resolução. Não muda projetos nem dá acesso a nada além disso.')}</p>
    {state && !state.key && <p className="hint">{t('A chave é criada neste computador e fica só nele, em um arquivo ao lado dos seus ajustes.')}</p>}
    {state?.path && <p className="hint">{t('Chave criada em {path}. Abra o arquivo, copie e cole aqui.', { path: state.path })}</p>}
    {state?.key && <form onSubmit={open}><Row label={t('Chave')} stacked><input type="password" autoFocus autoComplete="off" value={key} onChange={event => setKey(event.target.value)} aria-label={t('Chave')}/></Row></form>}
    {error && <p className="warning" role="alert">{error}</p>}
  </Dialog>;
}

const choice = { size: '1600x900', scale: 2, language: '', theme: '' };
/** Settings › Desenvolvedor. Exists only while the mode is open. */
export function DeveloperPage() {
  const { showcase, busy } = S.useStore(s => ({ showcase: s.showcase, busy: s.tasks.length > 0 }));
  useSettings();
  const [options, setOptions] = useState(choice); const [done, setDone] = useState(null);
  const set = change => { Object.assign(choice, change); setOptions({ ...choice }); };
  const all = async () => {
    const stop = new AbortController(); const escape = event => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); stop.abort(); } };
    window.addEventListener('keydown', escape, true);
    const { files, problems } = await takeAll({ ...options, language: options.language || undefined, signal: stop.signal });
    window.removeEventListener('keydown', escape, true);
    Object.assign(last, { files, problems }); setDone({ ...last });
    S.openPanel('settings', { page: 'developer' });
  };
  const result = done || (last.files && last);
  return <div className="developer">
    <Row label={t('Tamanho')} hint={t('A tela é desenhada neste tamanho, mesmo que o monitor seja menor.')}><Select label={t('Tamanho')} value={options.size} onChange={size => set({ size })} options={SIZES.map(([id, name]) => [id, t(name)])}/></Row>
    <Row label={t('Nitidez')} hint={t('Pontos da imagem para cada ponto da tela.')}><Select label={t('Nitidez')} value={options.scale} onChange={scale => set({ scale: Number(scale) })} options={[[1, '1x'], [1.5, '1,5x'], [2, '2x'], [3, '3x']]}/></Row>
    <Row label={t('Exemplos no lugar dos seus projetos')} hint={t('O menu principal mostra projetos inventados até você desligar ou fechar o programa.')}><Toggle label={t('Exemplos no lugar dos seus projetos')} value={Boolean(showcase)} onChange={on => coverRecents(on)}/></Row>
    <Row label={t('Print de uma tela')} hint={t('Ctrl+Shift+F9 em qualquer lugar do programa.')}><Button icon={Camera} onClick={() => { S.setState({ dialog: null }); S.notify(t('Vá até a tela e aperte Ctrl+Shift+F9.')); }}>{t('Escolher a tela')}</Button></Row>
    <Row label={t('Idioma das prints')}><Select label={t('Idioma das prints')} value={options.language} onChange={language => set({ language })} options={[['', t('O que está em uso')], ['pt-BR', 'Português'], ['en', 'English'], ['es', 'Español']]}/></Row>
    <Row label={t('Tema das prints')}><Select label={t('Tema das prints')} value={options.theme} onChange={theme => set({ theme })} options={[['', t('O que está em uso')], ...allThemes().map(item => [item.id, item.name])]}/></Row>
    <Row label={t('Todas as telas')} hint={t('Monta um projeto de demonstração, passa por cada tela e volta para onde você estava. Esc para.')}><Button kind="primary" icon={Images} disabled={busy} onClick={all}>{t('Tirar todas')}</Button></Row>
    {result && <p className={result.problems.length ? 'warning' : 'hint'}>{result.problems.length ? t('{n} prints prontas. Não deu certo: {list}', { n: result.files.length, list: result.problems.join('; ') }) : t('{n} prints prontas.', { n: result.files.length })}</p>}
    <div className="buttons"><Button icon={FolderOpen} onClick={() => engine('dev_folder').catch(error => S.fail(t('Não foi possível abrir a pasta.'), error))}>{t('Abrir a pasta das prints')}</Button>
      <Button icon={Lock} onClick={async () => { await engine('dev_close'); S.setState({ developer: false, showcase: null }); S.openPanel('settings', { page: 'about' }); }}>{t('Fechar o modo')}</Button></div>
  </div>;
}
const last = {};

let taking = false;
/** Ctrl+Shift+F9, with the mode open: a picture of what is on the screen. */
export async function pictureNow() {
  if (taking) return;
  taking = true;
  try { const path = await takeOne(choice); S.notify(t('Print guardada em {path}', { path }), 'ok'); } catch (error) { S.fail(t('A print não foi feita.'), error); }
  taking = false;
}
