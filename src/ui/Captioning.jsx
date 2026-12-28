// Captions and translation made on this computer. The captions panel and the AI Hub show the same pieces.
import { useEffect, useState } from 'react';
import * as C from '../core/captions.js';
import * as S from './store.js';
import * as Tools from './tools.js';
import { getSettings, setSettings, useSettings } from './settings.js';
import { Button, Chips, Row, Select } from './kit.jsx';
import { t } from './text.js';

export const SPOKEN = [['auto', 'Detectar idioma'], ...Tools.TRANSLATED.slice(0, 6), ['ja', 'Japonês'], ['zh', 'Chinês'], ...Tools.TRANSLATED.slice(6)];
const names = list => list.map(([id, name]) => [id, t(name)]);
const useModels = () => { useEffect(() => { if (!S.getState().models) S.loadModels(); }, []); return S.useStore(s => s.models); };
const megabytes = bytes => `${Math.round(bytes / 1e6)} MB`;
const NOTES = { tiny: 'Vem no setup. A mais leve, erra mais.', base: 'Erra menos e continua leve.', small: 'Boa para fala com ruído. Pede uns 4 GB de memória.', medium: 'A mais precisa e lenta. Pede uns 8 GB de memória.' };

/** Language of the speech, precision and the button that makes the captions. */
export function Captioner({ language, onLanguage }) {
  const { captions } = useSettings(); const models = useModels();
  const busy = S.useStore(s => s.tasks.length > 0);
  const chosen = models?.whisper.find(model => model.id === captions.quality);
  return <><Row label={t('Idioma da fala')}><Select label={t('Idioma da fala')} value={language} onChange={onLanguage} options={names(SPOKEN)}/></Row>
    <Row label={t('Precisão')} hint={`${t(NOTES[captions.quality])}${chosen && !chosen.path ? ` ${t('Baixa {n} na primeira vez.', { n: megabytes(chosen.size) })}` : ''}`}><Select label={t('Precisão')} value={captions.quality} onChange={quality => setSettings('captions', { quality })} options={names(Tools.WHISPER)}/></Row>
    <Button kind="primary wide" disabled={busy} onClick={() => Tools.autoCaptions(language)}>{t('Legendar a fala')}</Button>
    <p className="hint">{t('O Whisper ouve a fala neste computador, sem internet e sem chave.')}</p></>;
}

/** Translate the captions that are in the timeline. */
export function Translator() {
  const { captions: { from, to, second } } = useSettings(); const models = useModels();
  const { busy, project } = S.useStore(s => ({ busy: s.tasks.length > 0, project: s.project }));
  const [missing, setMissing] = useState([]);
  useEffect(() => { let here = true; Tools.missingPairs(from, to).then(pairs => { if (here) setMissing(pairs); }); return () => { here = false; }; }, [from, to, models]);
  const count = C.captionsOf(project).length;
  const set = values => setSettings('captions', values);
  return <><Row label={t('Traduzir de')}><Select label={t('Traduzir de')} value={from} onChange={value => set({ from: value, ...(value === to ? { to: from } : {}) })} options={names(Tools.TRANSLATED)}/></Row>
    <Row label={t('Traduzir para')}><Select label={t('Traduzir para')} value={to} onChange={value => set({ to: value, ...(value === from ? { from: to } : {}) })} options={names(Tools.TRANSLATED)}/></Row>
    <Row label={t('Onde colocar')}><Chips label={t('Onde colocar')} value={second} onChange={value => set({ second: value })} options={[[true, t('Embaixo')], [false, t('No lugar')]]}/></Row>
    <Button kind="primary wide" disabled={busy || !count} onClick={() => Tools.translateCaptions(getSettings().captions)}>{t('Traduzir legendas')}</Button>
    <p className="hint">{count ? t('A tradução é feita neste computador, sem chave.') : t('Crie ou abra uma legenda primeiro.')}{missing.length > 0 && ` ${t('Baixa {n} na primeira vez.', { n: `${missing.length * 26} MB` })}`}</p></>;
}

/** The work that is running, for windows that cover the bar of the editor. */
export function Working() {
  const task = S.useStore(s => s.tasks[0]);
  return task ? <div className="hub-working" role="status"><span>{task.label}</span><i className="bar"><b style={{ width: `${task.share * 100}%` }}/></i><small>{Math.floor(task.share * 100)}%</small><Button onClick={task.cancel}>{t('Cancelar')}</Button></div> : null;
}

/** What is stored on this computer, to download before going offline or to free space. */
export function Models() {
  const models = useModels(); const busy = S.useStore(s => s.tasks.length > 0);
  if (!models) return <p className="hint">{t('Não foi possível ver os modelos deste computador.')}</p>;
  const language = code => t(Tools.TRANSLATED.find(([id]) => id === code)?.[1] || code);
  return <><p className="hint">{t('Os modelos são gratuitos, ficam neste computador e só são baixados uma vez.')}</p>
    {models.whisper.map(model => <Row key={model.id} label={t('Legendas: {name}', { name: t(Tools.WHISPER.find(([id]) => id === model.id)[1]) })} hint={`${megabytes(model.size)}. ${t(NOTES[model.id])}`}>
      {model.path ? <Button disabled={busy} onClick={() => Tools.removeModel('whisper', model.id)}>{t('Remover')}</Button> : <Button disabled={busy} onClick={() => Tools.fetchWhisper(model.id).catch(error => S.fail(t('O modelo não foi baixado.'), error))}>{t('Baixar')}</Button>}</Row>)}
    {models.translation.map(pair => { const [from, to] = pair.split('-'); return <Row key={pair} label={t('Tradução: {from} para {to}', { from: language(from), to: language(to) })} hint="37 MB"><Button disabled={busy} onClick={() => Tools.removeModel('translation', pair)}>{t('Remover')}</Button></Row>; })}</>;
}
