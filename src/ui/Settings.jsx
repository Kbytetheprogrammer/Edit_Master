// Settings window: categories on the left, one short page at a time, and a search over all of them.
import { useEffect, useRef, useState } from 'react';
import { AppWindow, Copy, Cpu, Download, FolderOpen, Gauge, HardDrive, Image as ImageIcon, Info, Keyboard, Languages, Monitor, Palette, PanelsTopLeft, RefreshCw, RotateCcw, Search, ShieldCheck, SlidersHorizontal, Trash2, Type, Upload } from 'lucide-react';
import { openDialog, saveDialog } from '../lab.js';
import { FORMATS } from '../core/catalog.js';
import { uid } from '../core/project.js';
import { command, engine, fileUrl } from '../api.js';
import { clearRuntimeDiagnostics } from '../runtimeDiagnostics.js';
import * as S from './store.js';
import { COMMANDS, comboOf, keysOf, showKeys } from './commands.js';
import { PROFILES, PROFILE_NAMES, SHAPES, allThemes, currentTheme, getSettings, loadFontFile, resetSettings, setSettings, useSettings } from './settings.js';
import { contrast } from './themes.js';
import { Button, Chips, Color, Dialog, Row, Select, Slider, Toggle, Tool, cx } from './kit.jsx';
import { t } from './text.js';

const pickFile = (title, name, extensions) => openDialog({ multiple: false, title, filters: [{ name, extensions }] });

// --- Themes ------------------------------------------------------------------------------

const ThemeCard = ({ theme, active, onClick }) => <button type="button" className={cx('theme-card', active && 'active')} aria-pressed={active} onClick={onClick}>
  <span className="theme-sample" style={{ background: theme.frame }}><svg viewBox="0 0 96 54" aria-hidden><rect y="6" width="26" height="25" fill={theme.panel}/><rect x="27" y="6" width="44" height="25" fill={theme.panel}/><rect x="72" y="6" width="24" height="25" fill={theme.panel}/><rect y="32" width="96" height="22" fill={theme.panel}/><rect x="31" y="9" width="36" height="17" fill={theme.text} opacity=".16"/><path d="M3 11h14M3 15h10M3 19h16M75 11h9M75 15h15M75 19h12" stroke={theme.text} strokeWidth="1.4" opacity=".7"/><rect x="6" y="37" width="34" height="5" fill={theme.accent2} opacity=".75"/><rect x="14" y="44" width="58" height="6" fill={theme.accent}/><path d="M46 33v21" stroke={theme.text}/></svg></span><span>{t(theme.name)}</span></button>;

const COLORS = [['frame', 'Moldura'], ['panel', 'Painéis'], ['text', 'Texto'], ['accent', 'Destaque'], ['accent2', 'Segundo destaque']];
const validTheme = value => value && typeof value.name === 'string' && COLORS.every(([id]) => /^#[0-9a-f]{6}$/i.test(value[id]));

function ThemePicker({ look, set }) {
  return <div className="theme-grid">{allThemes().map(theme => <ThemeCard key={theme.id} theme={theme} active={look.auto === 'off' && look.theme === theme.id} onClick={() => set({ theme: theme.id, auto: 'off' })}/>)}</div>;
}
function ThemeEditor({ look, set }) {
  const own = look.customThemes.find(item => item.id === look.theme);
  const base = own || currentTheme();
  const create = (theme, name) => { const made = { ...theme, id: `meu-${uid()}`, name: name.slice(0, 40) }; set({ customThemes: [...look.customThemes, made], theme: made.id, auto: 'off' }); };
  const change = values => set({ customThemes: look.customThemes.map(item => (item.id === own.id ? { ...item, ...values } : item)) });
  const load = async () => {
    const path = await pickFile(t('Abrir tema'), t('Tema do Edit Master'), ['emtema']);
    if (!path) return;
    try { const theme = JSON.parse(await engine('read_text', { path })); if (!validTheme(theme)) throw new Error(t('O arquivo não é um tema do Edit Master.')); create(Object.fromEntries(COLORS.map(([id]) => [id, theme[id]])), theme.name); } catch (error) { S.fail(t('Não foi possível abrir o tema.'), error); }
  };
  const save = async () => {
    const path = await saveDialog({ title: t('Salvar tema'), defaultPath: `${base.name}.emtema`, filters: [{ name: t('Tema do Edit Master'), extensions: ['emtema'] }] });
    if (!path) return;
    try { await engine('write_text', { path: /\.emtema$/i.test(path) ? path : `${path}.emtema`, text: JSON.stringify(Object.fromEntries(['name', ...COLORS.map(item => item[0])].map(id => [id, base[id]])), null, 2) }); S.notify(t('Tema salvo.'), 'ok'); } catch (error) { S.fail(t('Não foi possível salvar o tema.'), error); }
  };
  return <div className="theme-editor">
    {own ? <><Row label={t('Nome')}><input value={own.name} maxLength={40} aria-label={t('Nome do tema')} onChange={event => change({ name: event.target.value })}/></Row>{COLORS.map(([id, name]) => <Row key={id} label={t(name)}><Color label={t(name)} value={own[id]} onChange={color => change({ [id]: color })}/></Row>)}
      {contrast(own.text, own.panel) < 4.5 && <p className="warning">{t('O texto está difícil de ler sobre os painéis. Aumente a diferença entre as duas cores.')}</p>}</>
      : <p className="hint">{t('Copie o tema atual para mudar as cores dele.')}</p>}
    <div className="buttons"><Button kind={own ? '' : 'primary'} icon={Copy} onClick={() => create(base, t('{name} (meu)', { name: t(base.name) }))}>{own ? t('Duplicar') : t('Criar meu tema')}</Button><Button icon={Upload} onClick={load}>{t('Abrir arquivo')}</Button><Button icon={Download} onClick={save}>{t('Salvar em arquivo')}</Button>
      {own && <Button icon={Trash2} onClick={() => set({ customThemes: look.customThemes.filter(item => item.id !== own.id), theme: 'orange' })}>{t('Excluir')}</Button>}</div>
  </div>;
}
const ShapePicker = ({ look, set }) => <div className="shapes" role="radiogroup" aria-label={t('Formato')}>{[['square', 'Quadrado', 1.5, 1], ['round', 'Arredondado', 7, 3]].map(([id, name, r, gap]) => <button type="button" role="radio" key={id} aria-checked={look.shape === id} className={cx(look.shape === id && 'active')} onClick={() => set({ shape: id, ...SHAPES[id] })}>
  <svg viewBox="0 0 150 78" aria-hidden><rect width={44 - gap} height={42 - gap} rx={r}/><rect x="44" width={62 - gap} height={42 - gap} rx={r}/><rect x="106" width="44" height={42 - gap} rx={r}/><rect y="42" width="150" height="36" rx={r}/><rect className="on" x="112" y="7" width="26" height="8" rx={Math.min(4, r)}/><rect className="clip" x="8" y="50" width="50" height="9" rx={Math.min(4, r)}/><rect className="clip" x="60" y="50" width="38" height="9" rx={Math.min(4, r)}/><rect className="clip" x="8" y="63" width="112" height="8" rx={Math.min(4, r)}/></svg><span>{t(name)}</span></button>)}</div>;
const ACCENTS = ['', '#ff7900', '#e5484d', '#e93d82', '#8e4ec6', '#3e63dd', '#0091ff', '#12a594', '#30a46c', '#f5d90a'];
const Accents = ({ value, onChange }) => <div className="accents">{ACCENTS.map(color => <button type="button" key={color} aria-label={color || t('Cor do tema')} title={color || t('Cor do tema')} aria-pressed={value === color} className={cx(!color && 'auto', value === color && 'active')} style={{ background: color || undefined }} onClick={() => onChange(color)}/>)}<Color label={t('Outra cor')} value={value || currentTheme().accent} onChange={onChange}/></div>;

// --- Fonts, wallpaper, shortcuts ----------------------------------------------------------

function FontList({ look, set }) {
  const [names, setNames] = useState([]); const [search, setSearch] = useState('');
  useEffect(() => { engine('fonts').then(setNames).catch(() => {}); }, []);
  const list = names.filter(name => name.toLowerCase().includes(search.toLowerCase()));
  return <div className="font-box"><label className="search"><Search size="1.1em" aria-hidden/><input value={search} placeholder={t('Procurar fonte')} aria-label={t('Procurar fonte')} onChange={event => setSearch(event.target.value)}/></label>
    <div className="font-list" role="listbox" aria-label={t('Fonte da interface')}><button type="button" role="option" aria-selected={!look.font && !look.fontFile} onClick={() => set({ font: '', fontFile: '' })}>{t('Padrão do sistema')}</button>{list.map(name => <button type="button" role="option" key={name} aria-selected={look.font === name && !look.fontFile} style={{ fontFamily: `"${name}"` }} onClick={() => set({ font: name, fontFile: '' })}>{name}</button>)}</div></div>;
}
const loadFont = async set => {
  const path = await pickFile(t('Escolher fonte'), t('Fontes'), ['ttf', 'otf', 'woff', 'woff2']);
  if (!path) return;
  try { await loadFontFile(path); set({ fontFile: path }); } catch (error) { S.fail(t('Não foi possível usar esta fonte.'), error); }
};
const choosePaper = async set => {
  const path = await pickFile(t('Papel de parede'), t('Imagens'), ['jpg', 'jpeg', 'png', 'webp', 'bmp', 'gif']);
  if (!path) return;
  try { const [file] = await command('register_media_paths', { paths: [path] }); set({ wallpaper: file.path }); } catch (error) { S.fail(t('Não foi possível usar esta imagem.'), error); }
};

function Shortcuts({ search }) {
  const { shortcuts } = useSettings();
  const [waiting, setWaiting] = useState(null);
  const list = Object.entries(COMMANDS).filter(([id, [name]]) => `${t(name)} ${showKeys(id)}`.toLowerCase().includes(search.toLowerCase()));
  const store = (id, keys) => {
    const next = { ...shortcuts };
    // The same keys cannot do two things: the older action stays without a shortcut.
    if (keys) for (const other of Object.keys(COMMANDS)) if (other !== id && keysOf(other) === keys) { next[other] = ''; S.notify(t('“{name}” ficou sem atalho.', { name: t(COMMANDS[other][0]) })); }
    if (keys === COMMANDS[id][1]) delete next[id]; else next[id] = keys;
    setSettings(null, { ...getSettings(), shortcuts: next });
  };
  const press = (event, id) => {
    if (waiting !== id) return;
    event.preventDefault(); event.stopPropagation();
    if (event.key === 'Escape') { setWaiting(null); return; }
    const keys = comboOf(event);
    if (keys) { store(id, keys); setWaiting(null); }
  };
  return <ul className="shortcut-list">{list.map(([id, [name]]) => <li key={id}><span>{t(name)}</span><button type="button" className={cx('keys', waiting === id && 'waiting')} aria-label={t('Mudar atalho de {name}', { name: t(name) })} onClick={() => setWaiting(id)} onBlur={() => setWaiting(null)} onKeyDown={event => press(event, id)}>{waiting === id ? t('Pressione as teclas') : showKeys(id) || t('Nenhum')}</button><Tool icon={RotateCcw} label={t('Voltar ao padrão')} disabled={shortcuts[id] === undefined} onClick={() => store(id, COMMANDS[id][1])}/></li>)}</ul>;
}

function Microphones({ value, onChange }) {
  const [list, setList] = useState([]);
  useEffect(() => { navigator.mediaDevices?.enumerateDevices().then(found => setList(found.filter(item => item.kind === 'audioinput' && item.deviceId))).catch(() => {}); }, []);
  return <Select label={t('Microfone')} value={value} onChange={onChange} options={[['', t('Padrão do Windows')], ...list.map((item, index) => [item.deviceId, item.label || t('Microfone {n}', { n: index + 1 })])]}/>;
}
const size = bytes => (bytes > 1e9 ? `${(bytes / 1e9).toFixed(1)} GB` : `${Math.round(bytes / 1e6)} MB`);
function Copies() {
  const [space, setSpace] = useState(null);
  useEffect(() => { engine('derived').then(setSpace).catch(() => {}); }, []);
  const clear = async () => {
    const { media } = S.getState();
    try { setSpace(await engine('derived', { keep: media.flatMap(item => [item.path, item.proxyPath]).filter(Boolean) })); S.notify(t('Cópias apagadas. As do projeto aberto ficaram.'), 'ok'); } catch (error) { S.fail(t('Não foi possível apagar.'), error); }
  };
  return <><span className="value">{space ? size(space.bytes) : '…'}</span><Button icon={Trash2} disabled={!space?.count} onClick={clear}>{t('Apagar')}</Button></>;
}
/** FFmpeg and Whisper come with the setup and are used by themselves. */
function Included({ tool }) {
  const tools = S.useStore(state => state.tools);
  return <span className="value">{tools[tool] ? t('Incluído, já em uso') : t('Não instalado. Abra o setup e marque esta parte.')}</span>;
}
function Computer() {
  const machine = S.useStore(state => state.machine); const { profile } = useSettings().power;
  useEffect(() => { S.lookAtMachine(); }, []);
  if (!machine) return null;
  const name = t(PROFILE_NAMES[machine.profile]);
  return <><span className="value">{t('Recomendado: {name}', { name })}</span>{profile !== machine.profile && <Button onClick={() => setSettings('power', { ...PROFILES[machine.profile], profile: machine.profile })}>{t('Usar')}</Button>}</>;
}
const machineText = () => { const machine = S.getState().machine; return machine ? S.describeMachine(machine) : ''; };
function Version() { const [version, setVersion] = useState(''); useEffect(() => { command('get_app_version').then(setVersion).catch(() => {}); }, []); return <span className="value">{version}</span>; }
const update = async () => {
  const path = await pickFile(t('Escolher o setup da nova versão'), t('Setup do Edit Master'), ['exe']);
  if (!path || !(await S.leave())) return;
  try { await command('launch_local_update', { installerPath: path, expectedSha256: null }); S.notify(t('O setup foi aberto. O Edit Master vai fechar.')); } catch (error) { S.fail(t('Não foi possível abrir o setup.'), error); }
};
const uninstall = async () => { if (!(await S.leave())) return; try { await command('launch_uninstaller'); } catch (error) { S.fail(t('Não foi possível abrir o desinstalador.'), error); } };

// --- Pages -------------------------------------------------------------------------------

/** Each page: [id, name, icon, what "voltar ao padrão" clears, sections]. A section is [title, rows]. */
function pages(settings, search) {
  const { look, editor, power, video, storage } = settings;
  const set = group => values => setSettings(group, values);
  const [L, E, V] = [set('look'), set('editor'), set('video')];
  const W = values => setSettings('power', { ...values, profile: 'custom' });
  const row = (label, hint, control, more) => ({ label: t(label), hint: hint && t(hint), control, ...more });
  const toggle = (label, hint, value, change, more) => row(label, hint, <Toggle label={t(label)} value={value} onChange={change}/>, more);
  const slide = (label, props, more) => ({ label: t(label), full: <Slider label={t(label)} {...props}/>, ...more });
  const choose = (label, hint, value, options, change, more) => row(label, hint, <Select label={t(label)} value={value} options={options.map(([id, name]) => [id, typeof name === 'string' ? t(name) : name])} onChange={change}/>, more);
  const themes = allThemes().map(item => [item.id, item.name]);
  const hours = Array.from({ length: 24 }, (_, hour) => [hour, `${String(hour).padStart(2, '0')}:00`]);
  return [
    ['look', 'Personalização', Palette, ['look', ['theme', 'auto', 'lightTheme', 'darkTheme', 'darkFrom', 'darkTo', 'accent', 'shape', 'radius', 'paneGap', 'animations', 'translucency']], [
      ['Formato', [{ label: t('Formato'), full: <ShapePicker look={look} set={L}/> }]],
      ['Tema', [{ label: t('Tema'), full: <ThemePicker look={look} set={L}/> },
        choose('Trocar sozinho', 'Usa um tema claro de dia e um escuro à noite.', look.auto, [['off', 'Não'], ['system', 'Junto com o Windows'], ['hours', 'Por horário']], auto => L({ auto })),
        look.auto !== 'off' && choose('Tema claro', '', look.lightTheme, themes, lightTheme => L({ lightTheme })), look.auto !== 'off' && choose('Tema escuro', '', look.darkTheme, themes, darkTheme => L({ darkTheme })),
        look.auto === 'hours' && choose('Escurecer às', '', look.darkFrom, hours, value => L({ darkFrom: Number(value) })), look.auto === 'hours' && choose('Clarear às', '', look.darkTo, hours, value => L({ darkTo: Number(value) }))]],
      ['Meu tema', [{ label: t('Meu tema'), full: <ThemeEditor look={look} set={L}/> }]],
      ['Detalhes', [{ label: t('Cor de destaque'), stacked: true, control: <Accents value={look.accent} onChange={accent => L({ accent })}/> }, slide('Espaço entre os painéis', { value: look.paneGap, base: SHAPES[look.shape].paneGap, min: 0, max: 14, unit: ' px', onChange: paneGap => L({ paneGap }) }), slide('Cantos arredondados', { value: look.radius, base: SHAPES[look.shape].radius, min: 0, max: 18, unit: ' px', onChange: radius => L({ radius }) }),
        toggle('Animações', 'Desligue para a interface responder mais rápido.', look.animations, animations => L({ animations })), toggle('Transparência nos painéis', 'Usa mais a placa de vídeo.', look.translucency, translucency => L({ translucency }))]],
    ]],
    ['fonts', 'Fontes', Type, ['look', ['font', 'fontFile', 'textSize', 'bold']], [
      ['Fonte da interface', [{ label: t('Fonte da interface'), full: <FontList look={look} set={L}/> }, row('Arquivo de fonte', 'TTF, OTF ou WOFF guardado no computador.', <><span className="value">{look.fontFile.split(/[\\/]/).pop()}</span><Button icon={FolderOpen} onClick={() => loadFont(L)}>{t('Escolher')}</Button></>)]],
      ['Leitura', [slide('Tamanho do texto', { value: look.textSize, base: 100, min: 85, max: 150, step: 5, unit: '%', onChange: textSize => L({ textSize }) }), toggle('Texto mais forte', '', look.bold, bold => L({ bold })), { label: t('Exemplo'), full: <p className="font-sample">{t('Um vídeo curto, cortado no tempo certo. 0123456789')}</p> }]],
    ]],
    ['wallpaper', 'Papel de parede', ImageIcon, ['look', ['wallpaper', 'wallpaperMode', 'wallpaperPlace', 'wallpaperDim', 'wallpaperBlur']], [
      ['Imagem', [{ label: t('Imagem'), full: <div className="paper"><div className="paper-view" style={{ backgroundImage: look.wallpaper ? `url("${fileUrl(look.wallpaper)}")` : undefined }}>{!look.wallpaper && t('Nenhuma imagem')}</div><div className="buttons"><Button kind="primary" icon={ImageIcon} onClick={() => choosePaper(L)}>{t('Escolher imagem')}</Button><Button disabled={!look.wallpaper} onClick={() => L({ wallpaper: '' })}>{t('Tirar')}</Button></div></div> },
        choose('Onde aparece', '', look.wallpaperPlace, [['home', 'Só na tela inicial'], ['all', 'Em todo o programa']], wallpaperPlace => L({ wallpaperPlace })), choose('Ajuste', '', look.wallpaperMode, [['cover', 'Preencher'], ['contain', 'Caber inteira'], ['tile', 'Lado a lado']], wallpaperMode => L({ wallpaperMode })),
        slide('Escurecer', { value: look.wallpaperDim, base: 45, min: 0, max: 90, unit: '%', onChange: wallpaperDim => L({ wallpaperDim }) }), slide('Desfoque', { value: look.wallpaperBlur, min: 0, max: 40, unit: ' px', onChange: wallpaperBlur => L({ wallpaperBlur }) })]],
    ]],
    ['panels', 'Painéis e janelas', PanelsTopLeft, ['look', ['window', 'gear', 'density', 'swapPanels', 'monitorTop', 'buttonLabels', 'clock', 'scrollbars', 'cursor']], [
      ['Disposição', [choose('Espaçamento', '', look.density, [['compact', 'Compacto'], ['normal', 'Normal'], ['wide', 'Espaçoso']], density => L({ density })), toggle('Ajustes à esquerda', 'Troca de lado a biblioteca e os ajustes.', look.swapPanels, swapPanels => L({ swapPanels })), toggle('Linha do tempo embaixo', 'Desligado, ela fica em cima do monitor.', look.monitorTop, monitorTop => L({ monitorTop })),
        row('Tamanho dos painéis', 'Arraste as divisórias no editor para mudar.', <Button icon={RotateCcw} onClick={() => resetSettings('layout')}>{t('Restaurar')}</Button>)]],
      ['Janela do programa', [choose('Modo de exibição', 'F11 alterna entre tela cheia e janela.', look.window, [['full', 'Tela cheia'], ['window', 'Janela'], ['borderless', 'Janela sem borda']], window => L({ window })), choose('Engrenagem das configurações', '', look.gear, [['left', 'À esquerda'], ['right', 'À direita']], gear => L({ gear }))]],
      ['Elementos', [toggle('Nomes embaixo dos ícones', '', look.buttonLabels, buttonLabels => L({ buttonLabels })), toggle('Relógio na barra de cima', '', look.clock, clock => L({ clock })), choose('Barras de rolagem', '', look.scrollbars, [['thin', 'Finas'], ['normal', 'Normais'], ['wide', 'Largas']], scrollbars => L({ scrollbars })), choose('Cursor do mouse', '', look.cursor, [['normal', 'Normal'], ['large', 'Grande']], cursor => L({ cursor }))]],
    ]],
    ['editor', 'Editor', SlidersHorizontal, ['editor'], [
      ['Modo de edição', [row('Modo', 'O projeto é o mesmo nos dois. Troque quando quiser.', <Chips label={t('Modo')} value={editor.mode} onChange={mode => E({ mode })} options={[['beginner', t('Iniciante')], ['pro', t('Profissional')]]}/>)]],
      ['Linha do tempo', [toggle('Encaixe automático', '', editor.snap, snap => E({ snap })), toggle('Seguir o cursor na reprodução', '', editor.followPlayhead, followPlayhead => E({ followPlayhead })), toggle('Clicar no clipe move o cursor', '', editor.seekOnClick, seekOnClick => E({ seekOnClick })), toggle('Guias e margens no monitor', '', editor.guides, guides => E({ guides })),
        slide('Duração de fotos e textos', { value: editor.stillSeconds, base: 5, min: 1, max: 30, step: 0.5, unit: ' s', onChange: stillSeconds => E({ stillSeconds }) }), slide('Duração das transições', { value: editor.transitionSeconds, base: 0.6, min: 0.1, max: 3, step: 0.1, unit: ' s', onChange: transitionSeconds => E({ transitionSeconds }) })]],
      ['Projetos novos', [choose('Formato', '', editor.ratio, FORMATS.map(([id, name]) => [id, `${t(name)} ${id}`]), ratio => E({ ratio })), choose('Resolução', '', editor.height, [[720, '720p'], [1080, '1080p'], [1440, '1440p'], [2160, '4K']], height => E({ height: Number(height) })), choose('Quadros por segundo', '', editor.fps, [24, 25, 30, 50, 60].map(value => [value, String(value)]), fps => E({ fps: Number(fps) }))]],
      ['Segurança do trabalho', [choose('Salvar sozinho', 'Vale depois do primeiro salvamento.', editor.autosaveMinutes, [[0, 'Não'], [1, 'A cada minuto'], [3, 'A cada 3 minutos'], [5, 'A cada 5 minutos'], [10, 'A cada 10 minutos']], value => E({ autosaveMinutes: Number(value) })), choose('Versões anteriores guardadas', '', editor.versions, [5, 15, 30, 60].map(value => [value, String(value)]), versions => E({ versions: Number(versions) })), toggle('Perguntar antes de fechar sem salvar', '', editor.confirmClose, confirmClose => E({ confirmClose }))]],
    ]],
    ['shortcuts', 'Atalhos', Keyboard, ['shortcuts'], [['Atalhos do teclado', [{ label: t('Atalhos do teclado'), full: <Shortcuts search={search}/>, always: true }]]]],
    ['power', 'Otimização', Gauge, ['power'], [
      ['Perfil', [{ label: t('Perfil'), full: <div className="profiles">{[['light', PROFILE_NAMES.light, 'Computador fraco. Desliga o que pesa.'], ['balanced', PROFILE_NAMES.balanced, 'Diminui a qualidade só quando precisa.'], ['full', PROFILE_NAMES.full, 'Computador forte. Prévia inteira e todas as animações.']].map(([id, name, about]) => <button type="button" key={id} aria-pressed={power.profile === id} className={cx(power.profile === id && 'active')} onClick={() => setSettings('power', { ...PROFILES[id], profile: id })}><b>{t(name)}</b><small>{t(about)}</small></button>)}</div> }, { label: t('Este computador'), hint: machineText(), control: <Computer/> }]],
      ['Interface', [choose('Animações', 'As completas são as mais fluidas e usam mais a placa de vídeo.', look.animations ? power.motion : 'off', [['full', 'Completas'], ['normal', 'Normais'], ['light', 'Só o essencial'], ['off', 'Desligadas']], motion => { if (motion === 'off') L({ animations: false }); else { L({ animations: true }); W({ motion }); } })]],
      ['Prévia', [choose('Qualidade da prévia', 'Só muda o monitor. A exportação sai sempre inteira.', power.quality, [['auto', 'Automática'], ['full', 'Total'], ['half', 'Metade'], ['quarter', 'Um quarto']], quality => W({ quality })), choose('Limite de quadros da prévia', '', power.fps, [[0, 'Igual ao projeto'], [30, '30'], [24, '24'], [15, '15']], fps => W({ fps: Number(fps) })), choose('Cópias leves de vídeos pesados', 'Usadas só na prévia, para 4K e formatos pesados.', power.proxies, [['auto', 'Quando precisar'], ['always', 'Sempre'], ['off', 'Nunca']], proxies => W({ proxies })), toggle('Efeitos na prévia', 'Desligados, eles aparecem só no arquivo exportado.', power.effects, effects => W({ effects }))]],
      ['Recursos pesados', [toggle('Remover fundo sem tela verde', 'Usa inteligência artificial neste computador.', power.cutout, cutout => W({ cutout })), toggle('Seguir objetos e reenquadrar', '', power.tracking, tracking => W({ tracking })), toggle('Estabilizar imagem', '', power.stabilize, stabilize => W({ stabilize })), toggle('Câmera lenta suave', '', power.smooth, smooth => W({ smooth }))]],
      ['Linha do tempo', [toggle('Imagens dentro dos clipes', '', power.thumbnails, thumbnails => W({ thumbnails })), toggle('Ondas sonoras', '', power.waveforms, waveforms => W({ waveforms })), choose('Passos do desfazer', 'Menos passos usam menos memória.', power.undo, [30, 80, 200].map(value => [value, String(value)]), undo => W({ undo: Number(undo) }))]],
    ]],
    ['video', 'Vídeo e som', Monitor, ['video'], [
      ['Exportação', [choose('Compressão', '', video.codec, [['h264', 'H.264'], ['h265', 'H.265']], codec => V({ codec })), choose('Qualidade', '', video.quality, [[17, 'Máxima'], [20, 'Alta'], [24, 'Equilibrada'], [29, 'Arquivo pequeno']], quality => V({ quality: Number(quality) }))]],
      ['Som', [row('Microfone', '', <Microphones value={video.microphone} onChange={microphone => V({ microphone })}/>), slide('Volume do monitor', { value: Math.round(video.volume * 100), base: 100, min: 0, max: 100, unit: '%', onChange: value => { V({ volume: value / 100 }); S.getPlayer()?.setVolume(value / 100); } })]],
      ['Conversão e legendas', [row('FFmpeg', 'Converte os vídeos.', <Included tool="ffmpegPath"/>), row('Whisper', 'Ouve a fala e cria as legendas.', <Included tool="whisperExecutable"/>)]],
    ]],
    ['storage', 'Armazenamento', HardDrive, ['storage'], [
      ['Arquivos', [row('Copiar mídias importadas para', storage.mediaFolder || 'Desligado: o projeto usa os arquivos onde eles estão.', <><Button icon={FolderOpen} onClick={async () => { const folder = await openDialog({ directory: true, multiple: false }); if (folder) setSettings('storage', { mediaFolder: folder }); }}>{t('Escolher pasta')}</Button>{storage.mediaFolder && <Button onClick={() => setSettings('storage', { mediaFolder: '' })}>{t('Desligar')}</Button>}</>), row('Cópias leves e tratadas', 'Apagar não mexe nos seus vídeos nem nos projetos salvos.', <Copies/>)]],
    ]],
    ['language', 'Idioma', Languages, null, [['Idioma', [row('Idioma do programa', '', <Chips label={t('Idioma')} value={settings.language} onChange={language => setSettings('language', language)} options={[['pt-BR', 'Português'], ['en', 'English'], ['es', 'Español']]}/>)]]]],
    ['updates', 'Atualizações', RefreshCw, null, [['Versão', [row('Versão instalada', '', <Version/>), row('Instalar uma versão nova', 'Escolha o setup que você baixou. Projetos e ajustes continuam.', <Button icon={Download} onClick={update}>{t('Escolher setup')}</Button>)]]]],
    ['privacy', 'Privacidade', ShieldCheck, null, [['Neste computador', [
      { label: t('Privacidade'), full: <p className="hint">{t('Edição, legendas, tradução, recorte de pessoas e rastreamento são feitos neste computador. O programa só usa a internet para baixar modelos, buscar no Media Hub, publicar no YouTube e nos serviços com chave que você ligar.')}</p> },
      row('Lista de projetos recentes', '', <Button onClick={() => { S.getState().recents.forEach(item => S.forget(item.path)); S.notify(t('Lista apagada.'), 'ok'); }}>{t('Apagar')}</Button>), row('Relatórios de falhas', 'Ficam só neste computador.', <><Button onClick={() => S.setState({ dialog: null, testing: true })}>{t('Ver')}</Button><Button onClick={() => { clearRuntimeDiagnostics(); S.notify(t('Relatórios apagados.'), 'ok'); }}>{t('Apagar')}</Button></>)]]]],
    ['about', 'Sobre', Info, null, [['Edit Master', [
      { label: t('Sobre'), full: <p className="hint">{t('Editor de vídeo livre e de código aberto, feito para computadores fracos e intermediários.')}</p> }, row('Versão instalada', '', <Version/>), row('Componentes', 'FFmpeg, Whisper.cpp, MediaPipe, Tauri, React e Lucide, cada um com sua licença.', null), row('Diagnóstico completo', 'Procura defeitos no programa inteiro e diz onde estão. Só roda quando você pede.', <Button icon={Cpu} onClick={() => S.setState({ dialog: null, testing: true })}>{t('Abrir')}</Button>), row('Remover do computador', '', <Button icon={AppWindow} onClick={uninstall}>{t('Desinstalar')}</Button>)]]]],
  ];
}

export default function Settings({ onClose, page = 'look' }) {
  const settings = useSettings();
  const [active, setActive] = useState(page); const [search, setSearch] = useState('');
  const body = useRef(null);
  const list = pages(settings, search);
  const words = search.trim().toLowerCase();
  const matches = (item, title, name) => `${item.label} ${item.hint || ''} ${t(title)} ${t(name)}`.toLowerCase().includes(words);
  const shown = words ? list.map(([id, name, icon, group, sections]) => [id, name, icon, group, sections.map(([title, rows]) => [title, rows.filter(item => item && (matches(item, title, name) || (item.always && Object.values(COMMANDS).some(([label]) => t(label).toLowerCase().includes(words)))))]).filter(item => item[1].length)]).filter(item => item[4].length) : list.filter(item => item[0] === active);
  useEffect(() => { body.current?.scrollTo(0, 0); }, [active, words]);
  const line = (item, index) => (item.full ? <div className="full" key={index}>{item.full}</div> : <Row key={index} label={item.label} hint={item.hint} stacked={item.stacked}>{item.control}</Row>);
  return <Dialog title={t('Configurações')} onClose={onClose} size="settings">
    <nav className="settings-nav"><label className="search"><Search size="1.1em" aria-hidden/><input value={search} placeholder={t('Procurar')} aria-label={t('Procurar nas configurações')} onChange={event => setSearch(event.target.value)}/></label>
      <div role="tablist" aria-orientation="vertical">{list.map(([id, name, Icon]) => <button type="button" role="tab" key={id} aria-selected={!words && active === id} className={cx(!words && active === id && 'active')} onClick={() => { setActive(id); setSearch(''); }}><Icon size="1.15em" aria-hidden/><span>{t(name)}</span></button>)}</div></nav>
    <div className="settings-page" ref={body}>
      {shown.map(([id, name, , group, sections]) => <div key={id}><h3>{t(name)}{!words && group && <Button icon={RotateCcw} onClick={() => resetSettings(...group)}>{t('Voltar ao padrão')}</Button>}</h3>{sections.map(([title, rows]) => <section key={title} className="settings-group"><h4>{t(title)}</h4><div>{rows.filter(Boolean).map(line)}</div></section>)}</div>)}
      {!shown.length && <p className="hint">{t('Nada encontrado.')}</p>}
    </div>
  </Dialog>;
}
