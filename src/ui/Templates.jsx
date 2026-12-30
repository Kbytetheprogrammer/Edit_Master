import { useEffect, useRef, useState } from 'react';
import { ImagePlus, X } from 'lucide-react';
import { TEMPLATES, TEMPLATE_GROUPS, lengthOf, slotsOf } from '../core/templates.js';
import { fileUrl } from '../api.js';
import * as S from './store.js';
import { useSettings } from './settings.js';
import { Button, Dialog, Slider, Tool, cx } from './kit.jsx';
import { onThumbnail, thumbnail } from '../engine/thumbs.js';
import { openTemplate, pickPictures, templateFile } from './templates.js';
import { t } from './text.js';

const isPicture = path => /\.(png|jpe?g|gif|webp|bmp|tiff?)$/i.test(path);
const seconds = value => t('{n} s', { n: value < 10 ? value.toFixed(1).replace('.', ',') : Math.round(value) });
const shapeOf = ratio => ratio.replace(':', ' / ');

/** The moving preview. On a weak computer, or without animations, it only plays under the mouse. */
function Preview({ template, folder, play }) {
  const video = useRef(null);
  useEffect(() => {
    const player = video.current; if (!player) return;
    if (play) player.play().catch(() => {}); else { player.pause(); player.currentTime = 0; player.load(); }
  }, [play]);
  if (!folder) return <span className="template-picture" style={{ aspectRatio: shapeOf(template.ratio) }}/>;
  return <video ref={video} className="template-picture" style={{ aspectRatio: shapeOf(template.ratio) }} poster={fileUrl(templateFile(folder, `${template.id}-capa.jpg`))} src={fileUrl(templateFile(folder, `${template.id}.mp4`))} muted loop playsInline preload="none" aria-hidden/>;
}

function Card({ template, folder, onOpen, lively }) {
  const [over, setOver] = useState(false); const [seen, setSeen] = useState(false); const box = useRef(null);
  // Only what is on the screen moves.
  useEffect(() => { if (!lively) return undefined; const watch = new IntersectionObserver(([entry]) => setSeen(entry.isIntersecting), { threshold: 0.4 }); watch.observe(box.current); return () => watch.disconnect(); }, [lively]);
  return <li ref={box}><button type="button" className="template-card" title={t(template.about)} onClick={onOpen} onPointerEnter={() => setOver(true)} onPointerLeave={() => setOver(false)} onFocus={() => setOver(true)} onBlur={() => setOver(false)}>
    <span className="template-stage"><Preview template={template} folder={folder} play={over || (lively && seen)}/></span><b>{t(template.name)}</b><small>{template.scenes.length === 1 ? t('1 vídeo') : t('{n} vídeos', { n: template.scenes.length })} · {seconds(lengthOf(template))}</small></button></li>;
}

function Chosen({ path }) {
  const canvas = useRef(null); const [, redraw] = useState(0);
  const still = isPicture(path);
  useEffect(() => (still ? undefined : onThumbnail(path, () => redraw(value => value + 1))), [path, still]);
  useEffect(() => {
    if (still || !canvas.current) return;
    const picture = thumbnail({ path, type: 'video' }, 1, 1); if (!picture) return;
    canvas.current.width = picture.width; canvas.current.height = picture.height; canvas.current.getContext('2d').drawImage(picture, 0, 0);
  });
  return <canvas ref={canvas}/>;
}

/** Before opening: the person's files in the places, and the texts. Everything can stay as it is. */
function Setup({ template, folder, onClose }) {
  const [files, setFiles] = useState({}); const [words, setWords] = useState({}); const [options, setOptions] = useState({}); const [busy, setBusy] = useState(false);
  const slots = slotsOf(template); const chosen = Object.keys(files).length;
  const fill = async from => {
    const paths = await pickPictures(from === undefined); if (!paths.length) return;
    setFiles(before => {
      const next = { ...before };
      if (from !== undefined) { [next[from]] = paths; return next; }
      // Fewer files than places: they come round again, except where the example says something else.
      slots.forEach(({ n }, index) => { if (paths[index]) next[n] = paths[index]; else if (!next[n]) next[n] = paths[index % paths.length]; });
      return next;
    });
  };
  const open = async () => { setBusy(true); try { await openTemplate(template, { files, words, options }); } catch (error) { setBusy(false); S.fail(t('Não foi possível abrir o modelo.'), error); } };
  return <Dialog title={t(template.name)} size="large" onClose={busy ? undefined : onClose} footer={<>
    <Button onClick={() => fill()} disabled={busy} icon={ImagePlus}>{template.scenes.length === 1 ? t('Escolher meu vídeo') : t('Escolher meus vídeos')}</Button><span className="grow"/>
    <Button kind="primary" disabled={busy} onClick={open}>{busy ? t('Montando…') : chosen ? t('Criar vídeo') : t('Abrir com os exemplos')}</Button></>}>
    <div className="template-setup"><div className={cx('template-show', template.ratio === '16:9' && 'wide')}><Preview template={template} folder={folder} play/></div>
      <div className="template-parts"><p>{t(template.about)}. {template.hint && t(template.hint)}</p>
        <h3>{t('Vídeos e fotos')}</h3>
        <ul className="template-slots">{slots.map(({ n, scene, seconds: length }) => <li key={n}><button type="button" className={cx(files[n] && 'filled')} disabled={busy} title={files[n] || t('Escolha um vídeo ou uma foto')} onClick={() => fill(n)}>
          {files[n] ? <Chosen path={files[n]}/> : folder && <img src={fileUrl(templateFile(folder, `${scene}.jpg`))} alt=""/>}<span>{files[n] ? files[n].split(/[\\/]/).pop() : t('Exemplo {n}', { n })}</span><small>{seconds(length)}</small></button>
          {files[n] && <Tool icon={X} label={t('Voltar ao exemplo')} onClick={() => setFiles(({ [n]: _, ...rest }) => rest)}/>}</li>)}</ul>
        <h3>{t('Textos')}</h3>
        <div className="template-words">{template.words.map(([id, label, example]) => <label key={id}><span>{t(label)}</span><input type="text" value={words[id] ?? t(example)} disabled={busy} onChange={event => setWords({ ...words, [id]: event.target.value })}/></label>)}</div>
        {(template.options || []).map(([id, label, value, min, max]) => <Slider key={id} label={t(label)} value={Math.round((options[id] ?? value) * 100)} base={Math.round(value * 100)} min={min * 100} max={max * 100} unit="%" onChange={next => setOptions({ ...options, [id]: next / 100 })}/>)}
      </div></div>
  </Dialog>;
}

export default function Templates() {
  const sounds = S.useStore(s => s.sounds); const { power, look } = useSettings(); const [chosen, setChosen] = useState(null);
  useEffect(() => { if (!sounds) S.loadSounds(); }, [sounds]);
  const lively = look.animations && power.motion === 'full';
  return <>{TEMPLATE_GROUPS.map(([group, name]) => <div key={group} className="template-group"><h3>{t(name)}</h3><ul>{TEMPLATES.filter(item => item.group === group).map(item => <Card key={item.id} template={item} folder={sounds?.folder} lively={lively} onOpen={() => setChosen(item)}/>)}</ul></div>)}
    {chosen && <Setup template={chosen} folder={sounds?.folder} onClose={() => setChosen(null)}/>}</>;
}
