// Animations written in code: the ones in the library and the settings of the one that is selected.
import { useEffect, useRef, useState } from 'react';
import { BookmarkPlus, Check, FolderInput } from 'lucide-react';
import { ANIMATIONS_IN_CODE } from '../core/animations.js';
import { cleanCode, cleanParams, cleanValues } from '../core/codeClip.js';
import { errorText } from '../api.js';
import { codeReady, declaredBy } from '../engine/codeClips.js';
import * as P from '../core/project.js';
import { sketch, tryCode, withCode } from './codeLab.js';
import { chooseOwn, keepClip } from './own.js';
import { insertPayload } from './payload.js';
import { useSettings } from './settings.js';
import { Button, Color, Row, Section, Select, Toggle, cx, dragOut } from './kit.jsx';
import { Param } from './Param.jsx';
import * as S from './store.js';
import { t } from './text.js';

const ready = new Map();
/** One animation of the program, with the words of its settings in the language of the interface. */
export async function builtIn(id) {
  const [, name, src, seconds] = ANIMATIONS_IN_CODE.find(item => item[0] === id);
  await codeReady();
  if (!ready.has(id)) ready.set(id, cleanParams(declaredBy(src)));
  const params = ready.get(id).map(param => ({ ...param, label: t(param.label), ...(param.type === 'text' && param.value && { value: t(param.value) }), ...(param.options && { options: param.options.map(([value, label]) => [value, t(label)]) }) }));
  return { name: t(name), animation: cleanCode({ src, params, values: cleanValues(params) }), seconds };
}

/** A small picture that moves while the pointer is over it. */
function AnimationTile({ id, name, item, menu }) {
  const canvas = useRef(null); const frame = useRef(0); const what = useRef(item); const { animations } = useSettings().look;
  useEffect(() => {
    let alive = true;
    (async () => { try { what.current = item || await builtIn(id); if (alive && canvas.current) await sketch(canvas.current, what.current.animation, what.current.seconds); } catch { /* the name stays, the picture does not */ } })();
    return () => { alive = false; cancelAnimationFrame(frame.current); };
  }, [id, item]);
  const enter = () => {
    if (!animations || !what.current) return;
    const began = performance.now(); const { animation, seconds } = what.current;
    const next = now => { if (!canvas.current) return; sketch(canvas.current, animation, seconds, ((now - began) / 1000 / seconds) % 1).catch(() => {}); frame.current = requestAnimationFrame(next); };
    frame.current = requestAnimationFrame(next);
  };
  const leave = () => { cancelAnimationFrame(frame.current); if (canvas.current && what.current) sketch(canvas.current, what.current.animation, what.current.seconds).catch(() => {}); };
  const payload = { kind: 'animation', id, own: Boolean(item) };
  return <div role="button" tabIndex={0} className="tile dark" title={name} onContextMenu={menu} onPointerEnter={enter} onPointerLeave={leave} onPointerDown={event => dragOut(event, payload, name, () => insertPayload(payload))} onKeyDown={event => { if (event.key === 'Enter') insertPayload(payload); }}><canvas ref={canvas} width="160" height="90"/><span>{name}</span></div>;
}

export function AnimationsPart({ mine, menuOf }) {
  return <><p className="hint">{t('Desenhos animados feitos por código. Clique para colocar no cursor e mude textos, cores e medidas em Ajustes.')}</p>
    <div className="tiles">{ANIMATIONS_IN_CODE.map(([id, name]) => <AnimationTile key={id} id={id} name={t(name)}/>)}</div>
    <h4 className="part-title">{t('Minhas animações')}</h4>
    <Button icon={FolderInput} onClick={() => chooseOwn('animation')}>{t('Importar')}</Button>
    <p className="hint">{t('O Claude Code escreve animações novas aqui no projeto quando você pede. Também aceita arquivos .js e estilos do Edit Master. O código só desenha: não abre arquivos, internet nem outros programas.')}</p>
    <div className="tiles">{mine.map(item => <AnimationTile key={item.id} id={item.id} name={item.name} item={item} menu={menuOf(item)}/>)}</div></>;
}

function Setting({ clip, param }) {
  const value = clip.code.values[param.id];
  const change = next => S.update(item => (item.code?.params.some(other => other.id === param.id) ? { code: { ...item.code, values: { ...item.code.values, [param.id]: next } } } : {}), { key: `code:${param.id}` });
  if (param.type === 'number') return <Param clip={clip} name={`code.values.${param.id}`} label={param.label}/>;
  if (param.type === 'color') return <Row label={param.label}><Color label={param.label} value={value} onChange={change}/></Row>;
  if (param.type === 'toggle') return <Row label={param.label}><Toggle label={param.label} value={value} onChange={change}/></Row>;
  if (param.type === 'choice') return <Row label={param.label}><Select label={param.label} value={value} onChange={change} options={param.options}/></Row>;
  return <Row label={param.label} stacked><textarea rows={value.includes('\n') ? 3 : 1} aria-label={param.label} value={value} onChange={event => change(event.target.value)}/></Row>;
}

/** The code itself, for whoever knows how to write it. */
function Source({ clip }) {
  const [text, setText] = useState(clip.code.src); const [said, setSaid] = useState(''); const [busy, setBusy] = useState(false);
  useEffect(() => { setText(clip.code.src); setSaid(''); }, [clip.code.src]);
  const use = async () => {
    setBusy(true); setSaid('');
    try { const { width, height } = P.frameSize(S.getState().project.canvas, 540); const { code } = await tryCode(text, { values: clip.code.values, seconds: clip.out, frame: [width, height] }); S.edit(project => P.updateClips(project, [clip.id], item => withCode(item, code))); }
    catch (error) { setSaid(t(errorText(error))); }
    setBusy(false);
  };
  return <><textarea className="source" rows={14} spellCheck={false} wrap="off" aria-label={t('Código')} value={text} onChange={event => setText(event.target.value)} onKeyDown={event => { if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) use(); }}/>
    {said && <p className="hint warn" role="alert">{said}</p>}
    <div className="buttons"><Button kind="primary" icon={Check} disabled={busy || text === clip.code.src} onClick={use}>{t('Usar este código')}</Button></div></>;
}

export function CodeStyle({ clip }) {
  const [open, setOpen] = useState(false); const problem = S.useStore(s => s.codeProblem);
  return <><Section title={t('Animação em código')}>
    {problem?.src === clip.code.src && <p className="hint warn" role="alert">{t('Esta animação parou: {problem}', { problem: problem.text })}</p>}
    {clip.code.params.map(param => <Setting key={param.id} clip={clip} param={param}/>)}
    {!clip.code.params.length && <p className="hint">{t('Este código não tem ajustes próprios.')}</p>}
    <div className="buttons"><Button icon={BookmarkPlus} onClick={() => keepClip(clip, 'animation')}>{t('Guardar em Minhas animações')}</Button><Button className={cx(open && 'active')} aria-expanded={open} onClick={() => setOpen(!open)}>{open ? t('Esconder o código') : t('Ver o código')}</Button></div>
    {open && <Source clip={clip}/>}</Section></>;
}
