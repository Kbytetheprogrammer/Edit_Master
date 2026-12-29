// The parts that can be left out of the setup and installed later: FFmpeg, Whisper and the lessons.
import { useEffect } from 'react';
import { Download, Trash2, X } from 'lucide-react';
import * as S from './store.js';
import { Button } from './kit.jsx';
import { t } from './text.js';

export const COMPONENTS = {
  ffmpeg: ['FFmpeg', 'Abre, mostra e exporta os vídeos.'],
  whisper: ['Whisper', 'Ouve a fala e cria as legendas.'],
  gravador: ['Gravador de tela', 'Grava a tela, a webcam e o som. Usa o FFmpeg.'],
  aulas: ['Aulas em vídeo', 'Mostram na Ajuda como usar cada parte do programa.'],
};
const megabytes = bytes => t('{n} MB', { n: Math.max(1, Math.round(bytes / 1e6)) });

export function useComponent(id) {
  const { list, busy } = S.useStore(s => ({ list: s.components, busy: s.installing }));
  useEffect(() => { if (!S.getState().components) S.loadComponents(); }, []);
  return { part: list?.find(item => item.id === id), share: busy[id] };
}

/** Situation of one part, with the button that installs or removes it. */
export function Component({ id, short }) {
  const { part, share } = useComponent(id);
  if (!part) return null;
  if (share !== undefined) return <span className="installing"><span className="bar"><i style={{ width: `${share * 100}%` }}/></span><span className="value">{Math.floor(share * 100)}%</span><Button icon={X} aria-label={t('Cancelar')} title={t('Cancelar')} onClick={() => S.stopInstalling(id)}/></span>;
  if (!part.installed) return <Button kind="primary" icon={Download} onClick={() => S.installComponent(id)}>{part.download ? t('Instalar ({n})', { n: megabytes(part.download) }) : t('Instalar')}</Button>;
  if (short) return null;
  return <><span className="value">{t('Instalado')}</span>{part.own || !part.download ? <Button icon={Trash2} onClick={() => S.removeComponent(id)}>{t('Remover')}</Button> : <Button icon={Download} title={t('Baixa de novo, para consertar um arquivo com defeito.')} onClick={() => S.installComponent(id)}>{t('Reinstalar')}</Button>}</>;
}
