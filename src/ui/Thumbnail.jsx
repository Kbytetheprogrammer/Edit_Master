// The cover of the video: a moment of it, a title and the person cut out from the background.
import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, ImagePlus, Sticker, Trash2, Type } from 'lucide-react';
import { command, engine, fileUrl } from '../api.js';
import * as P from '../core/project.js';
import { STICKERS, TEXT_STYLES } from '../core/catalog.js';
import { formatTime } from '../core/time.js';
import { openDialog, saveDialog } from '../lab.js';
import * as S from './store.js';
import { getBrand, loadBrand } from './brand.js';
import { useFonts } from './Inspector.jsx';
import { RECIPES, SHAPES_OF_COVER, pack, paintCover, silhouette } from './thumbnail.js';
import { useSettings } from './settings.js';
import { Button, Chips, Color, Dialog, Row, Section, Select, Slider, Toggle, Tool, cx, follow, openMenu } from './kit.jsx';
import { suggested } from './places.js';
import { t } from './text.js';

/** One finished frame of the montage. Without the letters, so the title of the cover does not fight with them. */
async function frameAt(project, media, time, letters) {
  const { FrameMaker } = await import('../engine/exporter.js');
  const { width, height } = P.frameSize(project.canvas, 1080);
  const wants = project.clips.some(clip => clip.cutout); const cutout = wants ? await (await import('../engine/vision.js')).exactCutout() : null;
  const maker = new FrameMaker(letters ? project : { ...project, clips: project.clips.filter(clip => !clip.text && clip.type !== 'sticker') }, media, width, height, { cutout });
  try {
    const pixels = await maker.pixels(Math.min(time, Math.max(0, P.projectEnd(project) - 0.05)));
    const canvas = new OffscreenCanvas(width, height); canvas.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(pixels), width, height), 0, 0); return canvas;
  } finally { maker.close(); }
}
const blank = { blur: 0, light: 100, colour: 100, shade: 0, person: false, rim: 10, rimColor: '#ffffff', zoom: 100, x: 0, y: 0 };

export default function ThumbnailDialog({ onClose }) {
  const { project, media, name } = useMemo(() => { const s = S.getState(); return { project: S.wholeProject(s), media: s.media, name: (s.nest[0]?.project || s.project).name }; }, []);
  const { power } = useSettings(); const fonts = [...S.useStore(s => s.ownFonts), ...useFonts()];
  const board = useRef(null); const boxes = useRef([]);
  const [shape, setShape] = useState(SHAPES_OF_COVER.some(item => item[0] === project.canvas.ratio) ? project.canvas.ratio : '16:9');
  const [time, setTime] = useState(() => S.now()); const [letters, setLetters] = useState(false);
  const [picture, setPicture] = useState(null); const [cut, setCut] = useState(null); const [waiting, setWaiting] = useState(true); const [problem, setProblem] = useState('');
  const [look, setLook] = useState(blank); const [items, setItems] = useState(() => [{ id: P.uid(), ...RECIPES[0][3], text: { ...RECIPES[0][3].text, content: name && name !== t('Projeto sem título') ? name : t('Seu título aqui') } }]);
  const [picked, setPicked] = useState(null); const [type, setType] = useState('jpg'); const [busy, setBusy] = useState(false);
  const [, , width, height] = SHAPES_OF_COVER.find(item => item[0] === shape); const end = P.projectEnd(project);

  useEffect(() => { S.getPlayer()?.pause(); loadBrand(); }, []);
  useEffect(() => {
    let alive = true; setWaiting(true);
    const timer = setTimeout(async () => {
      try { const found = await frameAt(project, media, time, letters); if (alive) { setCut(null); setPicture(found); setProblem(''); } } catch (error) { if (alive) setProblem(String(error.message || error)); }
      if (alive) setWaiting(false);
    }, 220);
    return () => { alive = false; clearTimeout(timer); };
  }, [project, media, time, letters]);
  useEffect(() => {
    if (!look.person || !picture || cut) return undefined;
    let alive = true;
    (async () => { const { exactCutout } = await import('../engine/vision.js'); const mask = await (await exactCutout())({ key: 'capa' }, { version: P.uid(), image: picture }); if (!alive) return; setCut(silhouette(mask, picture.width, picture.height));
      // The title of a ready cover goes to the side where the person is not.
      let [sum, count] = [0, 0]; for (let at = 0; at < mask.pixels.length; at += 4) if (mask.pixels[at] > 140) { sum += (at / 4) % mask.width; count += 1; }
      const side = count > 600 ? sum / count / mask.width : 0.7; setItems(old => old.map(one => (one.aside && one.x !== 0.5 ? { ...one, x: side < 0.5 ? 0.71 : 0.29, aside: false } : one))); })()
      .catch(error => { if (alive) { S.fail(t('Não foi possível recortar a pessoa.'), error); setLook(old => ({ ...old, person: false })); } });
    return () => { alive = false; };
  }, [look.person, picture, cut]);
  useEffect(() => {
    const context = board.current?.getContext('2d'); if (!context) return;
    boxes.current = paintCover(context, { picture, cut, look, items });
    const box = boxes.current.find(item => item.id === picked);
    if (box) { context.save(); context.translate(box.x, box.y); context.rotate(box.rotation * Math.PI / 180); context.strokeStyle = '#ff7a00'; context.lineWidth = Math.min(width, height) / 220; context.setLineDash([context.lineWidth * 4, context.lineWidth * 3]); context.strokeRect(-box.w / 2, -box.h / 2, box.w, box.h); context.restore(); }
  }, [picture, cut, look, items, picked, width, height, fonts.length]);

  const item = items.find(one => one.id === picked) || null;
  const change = values => setItems(old => old.map(one => (one.id === picked ? { ...one, ...values } : one)));
  const write = values => change({ text: { ...item.text, ...values } });
  const add = fresh => { const made = { id: P.uid(), x: 0.5, y: 0.5, rotation: 0, ...fresh }; setItems(old => [...old, made]); setPicked(made.id); };
  const L = values => setLook(old => ({ ...old, ...values }));
  const recipe = ([, , values, words]) => { if (values.person) setCut(null); setLook({ ...blank, ...values, person: Boolean(values.person && power.cutout), zoom: look.zoom, x: look.x, y: look.y }); setItems(old => { const first = old.find(one => one.kind === 'text'); const made = { ...words, id: first?.id || P.uid(), text: { ...words.text, content: first?.text.content || t('Seu título aqui') } }; return first ? old.map(one => (one === first ? made : one)) : [...old, made]; }); };
  const addPicture = async path => {
    try { await command('register_media_paths', { paths: [path] }); const image = await createImageBitmap(await (await fetch(fileUrl(path))).blob()); add({ kind: 'image', image, size: 25, x: 0.86, y: 0.16 }); } catch (error) { S.fail(t('Não foi possível abrir a imagem.'), error); }
  };
  const choosePicture = async () => { const path = await openDialog({ multiple: false, title: t('Escolher imagem'), filters: [{ name: t('Imagem'), extensions: ['png', 'jpg', 'jpeg', 'webp'] }] }); if (path) addPicture(path); };
  const down = event => {
    const area = event.currentTarget.getBoundingClientRect(); const at = next => [(next.clientX - area.left) / area.width, (next.clientY - area.top) / area.height];
    const [x, y] = at(event);
    const hit = [...boxes.current].reverse().find(box => { const angle = -box.rotation * Math.PI / 180; const [dx, dy] = [x * width - box.x, y * height - box.y]; return Math.abs(dx * Math.cos(angle) - dy * Math.sin(angle)) < box.w / 2 && Math.abs(dx * Math.sin(angle) + dy * Math.cos(angle)) < box.h / 2; });
    setPicked(hit?.id || null); if (!hit) return;
    const first = items.find(one => one.id === hit.id);
    follow(event, next => { const [nx, ny] = at(next); const stick = value => (Math.abs(value - 0.5) < 0.012 ? 0.5 : value); setItems(old => old.map(one => (one.id === hit.id ? { ...one, x: stick(first.x + nx - x), y: stick(first.y + ny - y) } : one))); });
  };
  const save = async () => {
    const path = await saveDialog({ title: t('Salvar miniatura'), defaultPath: await suggested(`${name.replace(/[\\/:*?"<>|]/g, '') || 'video'} ${t('miniatura')}.${type}`), filters: [{ name: type.toUpperCase(), extensions: [type] }] });
    if (!path) return;
    setBusy(true);
    try {
      const canvas = new OffscreenCanvas(width, height); paintCover(canvas.getContext('2d'), { picture, cut, look, items });
      const blob = await pack(canvas, type); const right = new RegExp(`\\.${type === 'jpg' ? 'jpe?g' : 'png'}$`, 'i');
      await engine('save_picture', { path: right.test(path) ? path : `${path}.${type}` }, new Uint8Array(await blob.arrayBuffer()));
      S.notify(t('Miniatura salva ({w}×{h}, {n} KB).', { w: width, h: height, n: Math.round(blob.size / 1000) }), 'ok'); onClose();
    } catch (error) { S.fail(t('Não foi possível guardar a imagem.'), error); setBusy(false); }
  };
  const brand = getBrand();
  return <Dialog title={t('Criar miniatura')} size="large" onClose={onClose} footer={<><Chips label={t('Tipo de arquivo')} value={type} onChange={setType} options={[['jpg', 'JPG'], ['png', 'PNG']]}/><Button onClick={onClose}>{t('Cancelar')}</Button><Button kind="primary" disabled={busy || waiting || !picture} onClick={save}>{t('Salvar miniatura')}</Button></>}>
    <div className="thumbnail">
      <div className="thumbnail-view"><canvas ref={board} width={width} height={height} className={cx(waiting && 'waiting')} onPointerDown={down}/>{problem && <p className="problem" role="alert">{t(problem)}</p>}
        <Slider label={t('Momento')} value={Math.min(time, end)} base={0} min={0} max={Math.max(0.1, end - 0.05)} step={0.05} onChange={setTime} extra={<small>{formatTime(time)}</small>}/></div>
      <div className="thumbnail-tools">
        <Chips label={t('Formato')} value={shape} onChange={setShape} className="many" options={SHAPES_OF_COVER.map(([id, use]) => [id, <span key={id} title={t(use)}>{id}</span>])}/>
        <Section title={t('Modelos')}><div className="chips many">{RECIPES.map(entry => <button type="button" key={entry[0]} onClick={() => recipe(entry)}>{t(entry[1])}</button>)}</div></Section>
        <div className="buttons"><Button icon={Type} onClick={() => add({ kind: 'text', text: { ...TEXT_STYLES[6][2], bold: true, content: t('Outro texto'), width: 60, line: 104 } })}>{t('Texto')}</Button>
          <Button icon={Sticker} onClick={event => openMenu(event, STICKERS.slice(0, 40).filter((_, index) => index % 2 === 0).map(symbol => [symbol, () => add({ kind: 'sticker', symbol, size: 28, x: 0.8, y: 0.3 })]))}>{t('Figurinha')}</Button>
          <Button icon={ArrowRight} onClick={() => add({ kind: 'shape', shape: 'arrow', color: '#e5202b', size: 16, x: 0.6, y: 0.5 })}>{t('Seta')}</Button>
          <Button icon={ImagePlus} onClick={event => (brand.logo ? openMenu(event, [[t('Minha logo'), () => addPicture(brand.logo)], [t('Escolher imagem'), choosePicture]]) : choosePicture())}>{t('Imagem')}</Button></div>
        {item ? <Section title={item.kind === 'text' ? t('Texto') : t('Selecionado')} action={<Tool icon={Trash2} label={t('Excluir')} onClick={() => { setItems(old => old.filter(one => one !== item)); setPicked(null); }}/>}>
          {item.kind === 'text' ? <><textarea rows={2} value={item.text.content} aria-label={t('Texto')} onChange={event => write({ content: event.target.value })}/>
            <Slider label={t('Tamanho')} value={item.text.size} base={15} min={4} max={40} step={0.5} onChange={size => write({ size })}/><Slider label={t('Largura')} value={item.width || item.text.width} base={60} min={15} max={100} unit="%" onChange={value => change({ width: value })}/>
            <Select label={t('Fonte')} value={item.text.font || ''} onChange={font => write({ font })} options={[['', t('Padrão')], ...(item.text.font && !fonts.includes(item.text.font) ? [[item.text.font, item.text.font]] : []), ...fonts.map(font => [font, font])]}/>
            <Row label={t('Cor')}><Color label={t('Cor')} value={item.text.color} onChange={color => write({ color })}/></Row>
            <Row label={t('Contorno')}><Toggle label={t('Contorno')} value={Boolean(item.text.stroke)} onChange={on => write({ stroke: on ? { color: '#000000', width: 12 } : null })}/>{item.text.stroke && <Color label={t('Cor do contorno')} value={item.text.stroke.color} onChange={color => write({ stroke: { ...item.text.stroke, color } })}/>}</Row>
            <Row label={t('Caixa')}><Toggle label={t('Caixa')} value={Boolean(item.text.box)} onChange={on => write({ box: on ? { color: '#e5202b', opacity: 100, pad: 26, radius: 8 } : null })}/>{item.text.box && <Color label={t('Cor da caixa')} value={item.text.box.color} onChange={color => write({ box: { ...item.text.box, color } })}/>}</Row></>
            : <><Slider label={t('Tamanho')} value={item.size} base={25} min={4} max={100} onChange={size => change({ size })}/>{item.kind === 'shape' && <Row label={t('Cor')}><Color label={t('Cor')} value={item.color} onChange={color => change({ color })}/></Row>}</>}
          <Slider label={t('Giro')} value={item.rotation || 0} base={0} min={-180} max={180} unit="°" onChange={rotation => change({ rotation })}/></Section>
          : <p className="hint">{t('Clique no título ou em uma figura para mudar. Arraste para mover.')}</p>}
        <Section title={t('Imagem de fundo')}>
          {power.cutout && <Row label={t('Destacar a pessoa')} hint={look.person && !cut ? t('Recortando…') : undefined}><Toggle label={t('Destacar a pessoa')} value={look.person} onChange={person => L({ person })}/></Row>}
          {look.person && <><Slider label={t('Contorno')} value={look.rim} base={10} min={0} max={40} onChange={rim => L({ rim })}/><Row label={t('Cor do contorno')}><Color label={t('Cor do contorno')} value={look.rimColor} onChange={rimColor => L({ rimColor })}/></Row></>}
          <Slider label={t('Desfoque')} value={look.blur} min={0} max={100} onChange={blur => L({ blur })}/><Slider label={t('Brilho')} value={look.light} base={100} min={20} max={180} onChange={light => L({ light })}/><Slider label={t('Saturação')} value={look.colour} base={100} min={0} max={220} onChange={colour => L({ colour })}/><Slider label={t('Vinheta')} value={look.shade} min={0} max={100} onChange={shade => L({ shade })}/>
          <Slider label={t('Aproximar')} value={look.zoom} base={100} min={100} max={300} unit="%" onChange={zoom => L({ zoom })}/><Slider label={t('Posição X')} value={look.x} min={-100} max={100} onChange={x => L({ x })}/><Slider label={t('Posição Y')} value={look.y} min={-100} max={100} onChange={y => L({ y })}/>
          <Row label={t('Mostrar os textos do vídeo')}><Toggle label={t('Mostrar os textos do vídeo')} value={letters} onChange={setLetters}/></Row></Section>
      </div></div></Dialog>;
}
