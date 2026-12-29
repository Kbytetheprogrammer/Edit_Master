// Window of the complete diagnostic. Opens over everything because it uses the editor by itself.
import { useMemo, useRef, useState } from 'react';
import { ClipboardCopy, Download, LoaderCircle, Play, RotateCcw, Square } from 'lucide-react';
import { command, engine } from '../api.js';
import { saveDialog } from '../lab.js';
import { getRuntimeDiagnosticHistory } from '../runtimeDiagnostics.js';
import * as S from '../ui/store.js';
import { Button, Chips, Dialog, cx } from '../ui/kit.jsx';
import { t } from '../ui/text.js';
import { GROUPS, LIMITS, runSuite, writeReport } from './suite.js';

/** Put the editor away, run, and bring everything back. Used by the window and by the setup test. */
export async function diagnose(options, onResult, onStart) {
  const before = S.getState();
  S.getPlayer()?.pause();
  const saved = before.screen === 'editor' ? { project: before.project, media: before.media } : null;
  S.setState({ screen: 'home', dialog: null, menu: null, testing: true });
  await new Promise(resolve => setTimeout(resolve, 100));
  const began = performance.now();
  try {
    const results = await runSuite({ ...options, saved, tools: before.tools }, onResult, onStart);
    const version = await command('get_app_version').catch(() => '?');
    return { results, report: writeReport(results, { version, full: options.full, seed: options.seed, seconds: (performance.now() - began) / 1000, groups: options.groups, errors: getRuntimeDiagnosticHistory().slice(-5) }) };
  } finally { S.setState({ project: before.project, media: before.media, screen: before.screen, selection: before.selection, past: before.past, future: before.future, filePath: before.filePath }); }
}

export default function Diagnostics() {
  const [full, setFull] = useState(false); const [groups, setGroups] = useState(GROUPS.map(item => item[0]));
  const [seed, setSeed] = useState(1); const [results, setResults] = useState([]); const [current, setCurrent] = useState(null); const [report, setReport] = useState('');
  const stop = useRef(null);
  const running = Boolean(current);
  const failed = useMemo(() => results.filter(item => item.state === 'failed'), [results]);
  const begin = async only => {
    stop.current = new AbortController(); setResults([]); setReport(''); setCurrent({ name: t('Preparando') });
    try { const made = await diagnose({ full, seed, only, signal: stop.current.signal, groups: only ? GROUPS.map(item => item[0]).filter(id => [...only].some(key => key.startsWith(`${id}/`))) : groups }, result => setResults(old => [...old, result]), setCurrent); setReport(made.report); }
    catch (error) { S.fail(t('O diagnóstico parou.'), error); }
    setCurrent(null); stop.current = null;
  };
  const copy = async () => { try { await navigator.clipboard.writeText(report); S.notify(t('Relatório copiado.'), 'ok'); } catch (error) { S.fail(t('Não foi possível copiar.'), error); } };
  const store = async () => { const path = await saveDialog({ defaultPath: 'diagnostico-edit-master.txt', filters: [{ name: 'TXT', extensions: ['txt'] }] }); if (!path) return; try { await engine('write_text', { path: /\.txt$/i.test(path) ? path : `${path}.txt`, text: report }); S.notify(t('Relatório salvo.'), 'ok'); } catch (error) { S.fail(t('Não foi possível salvar.'), error); } };
  const close = () => S.setState({ testing: false });
  return <Dialog title={t('Diagnóstico completo')} size="large" onClose={running ? null : close} footer={running
    ? <Button icon={Square} onClick={() => stop.current?.abort()}>{t('Parar')}</Button>
    : <>{report && <><Button icon={ClipboardCopy} onClick={copy}>{t('Copiar relatório')}</Button><Button icon={Download} onClick={store}>{t('Salvar relatório')}</Button></>}{failed.length > 0 && <Button icon={RotateCcw} onClick={() => begin(new Set(failed.map(item => `${item.group}/${item.name}`)))}>{t('Repetir só as falhas')}</Button>}<Button kind="primary" icon={Play} disabled={!groups.length} onClick={() => begin(null)}>{results.length ? t('Rodar de novo') : t('Começar')}</Button></>}>
    {!running && !results.length && <>
      <p>{t('Testa o programa por dentro: o motor, cada efeito, combinações de recursos, edições ao acaso, exportações e todas as telas. No fim, sai um relatório com o lugar de cada defeito e como repetir.')}</p>
      <p className="hint">{t('Seus projetos, mídias e ajustes não são alterados. Não use o programa enquanto ele roda.')}</p>
      <Chips label={t('Profundidade')} value={full ? 'full' : 'fast'} onChange={value => setFull(value === 'full')} options={[['fast', t('Rápido (alguns minutos)')], ['full', t('Completo (pode passar de 30 minutos)')]]}/>
      <div className="lab-groups">{GROUPS.map(([id, name]) => <label key={id}><input type="checkbox" checked={groups.includes(id)} onChange={event => setGroups(event.target.checked ? [...groups, id] : groups.filter(item => item !== id))}/>{t(name)}</label>)}</div>
      <label className="lab-seed">{t('Número da sorte')}<input type="number" min={1} max={999999} value={seed} onChange={event => setSeed(Math.max(1, Math.round(Number(event.target.value) || 1)))}/><small>{t('Mude para testar outras combinações. O mesmo número repete o mesmo teste.')}</small></label>
      <details><summary>{t('O que ele não vê')}</summary><ul>{LIMITS.map(line => <li key={line}>{t(line)}</li>)}</ul></details></>}
    {running && <p className="lab-now" role="status"><LoaderCircle className="spin" size="1.2em"/>{GROUPS.find(item => item[0] === current.group)?.[1] && <b>{t(GROUPS.find(item => item[0] === current.group)[1])}</b>}<span>{current.name}</span></p>}
    {results.length > 0 && <>
      <p className={cx('lab-total', !running && (failed.length ? 'bad' : 'good'))}><b>{t('{a} passaram, {b} falharam', { a: results.filter(item => item.state === 'ok').length, b: failed.length })}</b></p>
      <ul className="lab-list">{GROUPS.map(([id, name]) => { const own = results.filter(item => item.group === id && item.state !== 'skipped'); const good = own.filter(item => item.state === 'ok').length; return own.length ? <li key={id}><span>{t(name)}</span><b className={good === own.length ? 'good' : 'bad'}>{good}/{own.length}</b></li> : null; })}</ul>
      {failed.map(item => <details key={`${item.group}/${item.name}`} className="lab-failure"><summary>{item.name}</summary><p>{item.detail}</p>{item.steps?.length > 0 && <ol>{item.steps.map((step, index) => <li key={index}>{step}</li>)}</ol>}{item.stack && <pre>{item.stack.split('\n').slice(0, 7).join('\n')}</pre>}</details>)}</>}
  </Dialog>;
}
