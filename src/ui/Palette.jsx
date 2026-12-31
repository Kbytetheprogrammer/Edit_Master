// Type what you want to do: every command, panel, tool, effect and setting answers here.
import { useMemo, useRef, useState } from 'react';
import { Search } from 'lucide-react';
import { EFFECTS, FILTERS, TRANSITIONS } from '../core/catalog.js';
import { LESSONS } from '../core/lessons.js';
import * as S from './store.js';
import * as Tools from './tools.js';
import { COMMANDS, available, run, showKeys } from './commands.js';
import { zoomOnClicks } from './recording.js';
import { applyFilter, applyTransition, toggleEffect } from './payload.js';
import { setSettings, getSettings } from './settings.js';
import { Dialog, cx } from './kit.jsx';
import { getLanguage, t } from './text.js';

const page = id => () => S.openPanel('settings', { page: id });
/** [name, where it is, other words people use, action, only with a project open] */
const PLACES = [
  ['Mídia', 'Painel', 'video foto arquivo importar biblioteca', () => S.goTo('media'), 1], ['Texto', 'Painel', 'titulo letra escrever nome', () => S.goTo('text', ''), 1], ['Memes', 'Texto', 'imagem engraçada figura', () => S.goTo('text', 'memes'), 1],
  ['Músicas', 'Áudio', 'som trilha fundo', () => S.goTo('audio', 'music'), 1], ['Efeitos sonoros', 'Áudio', 'som barulho meme', () => S.goTo('audio', 'effects'), 1], ['Gravar narração', 'Áudio', 'voz microfone gravador', () => S.goTo('audio', 'voice'), 1], ['Texto para fala', 'Áudio', 'voz robô narrador ler', () => S.goTo('audio', 'speech'), 1],
  ['Criar legendas', 'Legendas', 'transcrever whisper fala texto subtitle', () => S.goTo('captions', 'make'), 1], ['Estilo das legendas', 'Legendas', 'cor fonte tamanho', () => S.goTo('captions', 'style'), 1], ['Traduzir legendas', 'Legendas', 'idioma ingles espanhol', () => S.goTo('captions', 'second'), 1], ['Cortar pela fala', 'Legendas', 'texto palavras hesitações', () => S.goTo('captions', 'words'), 1],
  ['Figurinhas', 'Elementos', 'emoji sticker', () => S.goTo('elements', 'stickers'), 1], ['GIFs', 'Elementos', 'gif animado emoji figurinha meme giphy tenor', () => S.goTo('elements', 'gifs'), 1], ['Formas', 'Elementos', 'seta circulo retangulo barra de progresso', () => S.goTo('elements', 'shapes'), 1], ['Animações', 'Elementos', 'codigo javascript titulo contador confete claude code motion graphics', () => S.goTo('elements', 'code'), 1], ['Telas divididas', 'Elementos', 'lado a lado layout pip', () => S.goTo('elements', 'layouts'), 1],
  ['Transições', 'Painel', 'passagem corte', () => S.goTo('transitions', ''), 1], ['Efeitos', 'Painel', 'visual', () => S.goTo('effects', ''), 1], ['Filtros', 'Painel', 'cor visual', () => S.goTo('filters'), 1],
  ['Cortar silêncios', 'Ferramenta', 'pausa jumpcut', () => Tools.silences().then(found => found && S.notify(t('{n} trechos cortados.', { n: found.count }), 'ok')), 1], ['Marcar batidas da música', 'Ferramenta', 'ritmo beat', () => Tools.beats(), 1], ['Cortar nas trocas de cena', 'Ferramenta', 'dividir separar', () => Tools.cutScenes(), 1],
  ['Seguir um objeto', 'Ferramenta', 'rastrear tracking movimento', () => Tools.follow(), 1], ['Separar voz e música', 'Ferramenta', 'karaoke vocal instrumental', () => Tools.splitVoice(), 1], ['Reenquadrar para vertical', 'Ferramenta', '9:16 tiktok shorts reels', () => Tools.reframe('9:16'), 1],
  ['Esconder rostos', 'Efeitos', 'desfocar borrar censurar privacidade pessoa pixelizar', () => S.goTo('effects', 'hide'), 1], ['Esconder uma placa ou outra coisa', 'Efeitos', 'carro tela nome desfocar borrar censurar', () => S.goTo('effects', 'hide'), 1], ['Cortes curtos', 'Legendas', 'shorts reels tiktok live podcast melhores momentos', () => S.goTo('captions', 'shorts'), 1], ['Minha marca', 'Elementos', 'logo cores fonte abertura encerramento kit vinheta marca dagua', () => S.goTo('elements', 'brand'), 1],
  ['Zoom nos cliques da gravação', 'Ferramenta', 'automatico aproximar tutorial tela', () => zoomOnClicks(), 1], ['Webcam e teleprompter', 'Gravar tela', 'camera roteiro gravador obs captura', () => S.openPanel('recorder')],
  ['Media Hub', 'Internet', 'baixar procurar video imagem gratis', () => S.openPanel('stock'), 1], ['AI Hub', 'Internet', 'inteligencia artificial gpt', () => S.openPanel('ai'), 1], ['Publicar no YouTube', 'Internet', 'enviar postar', () => S.openPanel('youtube'), 1], ['Fila de exportação', 'Exportar', 'salvar video', () => S.openPanel('queue'), 1], ['Relatar um problema', 'Ajuda', 'erro bug defeito', () => S.openPanel('report')],
  ['Tema e aparência', 'Configurações', 'cor escuro claro personalizar', page('look')], ['Fontes', 'Configurações', 'letra tamanho', page('fonts')], ['Papel de parede', 'Configurações', 'imagem fundo', page('wallpaper')], ['Atalhos', 'Configurações', 'teclado teclas', page('shortcuts')], ['Otimização', 'Configurações', 'lento travando desempenho placa de video leve', page('power')],
  ['Componentes', 'Configurações', 'instalar ffmpeg whisper aulas gravador', page('components')], ['Idioma', 'Configurações', 'lingua ingles portugues espanhol language', page('language')], ['Armazenamento', 'Configurações', 'espaço disco limpar', page('storage')], ['Sobre', 'Configurações', 'versão diagnóstico', page('about')],
];
const plain = text => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

function everything() {
  const editing = S.getState().screen === 'editor';
  const tongue = ['pt-BR', 'en', 'es'].indexOf(getLanguage());
  return [
    ...Object.entries(COMMANDS).filter(([id]) => id !== 'search' && (editing ? available(id) : ['new', 'open', 'settings', 'help', 'window', 'record'].includes(id))).map(([id, [name]]) => [t(name), t('Comando'), '', () => run(id), showKeys(id)]),
    ...PLACES.filter(item => editing || !item[4]).map(([name, where, words, go]) => [t(name), t(where), words, go]),
    ...(editing ? [...TRANSITIONS.map(([id, name]) => [t(name), t('Transição'), 'transicao', () => applyTransition(id)]), ...EFFECTS.map(([id, name]) => [t(name), t('Efeito'), 'efeito', () => toggleEffect(id)]), ...FILTERS.map(([id, name]) => [t(name), t('Filtro'), 'filtro', () => applyFilter(id)])] : []),
    [getSettings().editor.mode === 'pro' ? t('Modo iniciante') : t('Modo profissional'), t('Comando'), 'simples abas completo', () => setSettings('editor', { mode: getSettings().editor.mode === 'pro' ? 'beginner' : 'pro' })],
    ...LESSONS.map(item => [item.name[Math.max(0, tongue)], t('Aula em vídeo'), 'ajuda como aprender tutorial', () => S.openPanel('help', { lesson: item.id })]),
  ].map(([name, where, words, go, keys]) => ({ name, where, go, keys, title: plain(name), all: plain(`${name} ${where} ${words}`) }));
}
/** Every word typed has to be there; the ones at the start of the name come first. */
export function find(list, typed) {
  const words = plain(typed).split(/\s+/).filter(Boolean);
  if (!words.length) return list;
  const rank = item => words.reduce((sum, word) => sum + (item.title.startsWith(word) ? 0 : item.title.includes(` ${word}`) ? 1 : item.title.includes(word) ? 2 : new RegExp(`(^|\\s)${word.replace(/[^\p{L}\d]/gu, '\\$&')}`, 'u').test(item.all) ? 3 : 5), 0);
  return list.filter(item => words.every(word => item.all.includes(word))).map(item => [rank(item), item]).sort((a, b) => a[0] - b[0] || a[1].name.length - b[1].name.length).map(pair => pair[1]);
}

export default function Palette({ onClose }) {
  const [typed, setTyped] = useState(''); const [at, setAt] = useState(0);
  const list = useRef(null);
  const all = useMemo(everything, []);
  const found = find(all, typed).slice(0, 60);
  const go = item => { onClose(); item.go(); };
  const move = next => { setAt(next); requestAnimationFrame(() => list.current?.children[next]?.scrollIntoView({ block: 'nearest' })); };
  const keys = event => {
    if (event.key === 'ArrowDown') { event.preventDefault(); move(Math.min(found.length - 1, at + 1)); }
    else if (event.key === 'ArrowUp') { event.preventDefault(); move(Math.max(0, at - 1)); }
    else if (event.key === 'Enter' && found[at]) { event.preventDefault(); go(found[at]); }
  };
  return <Dialog title={t('Buscar comandos')} onClose={onClose}>
    <label className="search palette-search"><Search size="1.2em" aria-hidden/><input autoFocus value={typed} onKeyDown={keys} onChange={event => { setTyped(event.target.value); setAt(0); }} placeholder={t('O que você quer fazer? Ex.: cortar, legenda, música')} aria-label={t('Buscar comandos')} role="combobox" aria-expanded="true" aria-controls="comandos" aria-activedescendant={found.length ? `comando-${at}` : undefined}/></label>
    {found.length ? <ul className="palette" id="comandos" role="listbox" ref={list}>{found.map((item, index) => <li key={`${item.where}:${item.name}:${index}`} id={`comando-${index}`} role="option" aria-selected={index === at} className={cx(index === at && 'active')} onPointerMove={() => at !== index && setAt(index)} onClick={() => go(item)}><b>{item.name}</b><small>{item.where}</small>{item.keys && <kbd>{item.keys}</kbd>}</li>)}</ul>
      : <p className="hint">{t('Nada com esse nome. Tente outra palavra.')}</p>}</Dialog>;
}
