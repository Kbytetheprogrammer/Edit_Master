// Draw and write over a picture. Everything stays as strokes until it is saved.
import { useEffect, useRef, useState } from 'react';
import { Eraser, Pencil, Type, Undo2 } from 'lucide-react';
import { engine } from '../api.js';
import { stillPictureReady } from '../engine/stills.js';
import * as S from './store.js';
import { Button, Chips, Color, Dialog, Slider } from './kit.jsx';
import { insertPayload } from './payload.js';
import { t } from './text.js';

const COLORS = ['#000000', '#ffffff', '#e5202b', '#ffd60a', '#1f8fff', '#22b455'];

/** One picture with everything drawn over it. `scale` is the side of the picture over 1000. */
export function drawMarks(context, base, marks) {
  const { width, height } = context.canvas; const scale = Math.max(width, height) / 1000;
  const layer = new OffscreenCanvas(width, height); const c = layer.getContext('2d');
  c.lineCap = 'round'; c.lineJoin = 'round';
  for (const mark of marks) {
    if (mark.kind === 'text') {
      c.font = `900 ${mark.size * 4 * scale}px Impact, "Arial Black", sans-serif`; c.textAlign = 'center'; c.textBaseline = 'middle';
      c.lineWidth = mark.size * 0.5 * scale; c.strokeStyle = mark.color.toLowerCase() === '#000000' ? '#ffffff' : '#000000'; c.fillStyle = mark.color;
      mark.text.split('\n').forEach((line, index, all) => { const y = mark.y * height + (index - (all.length - 1) / 2) * mark.size * 4.4 * scale; c.strokeText(line, mark.x * width, y, width * 0.98); c.fillText(line, mark.x * width, y, width * 0.98); });
    } else {
      // The eraser takes only what was drawn, never the picture.
      c.globalCompositeOperation = mark.kind === 'erase' ? 'destination-out' : 'source-over';
      c.strokeStyle = mark.color; c.lineWidth = mark.size * scale;
      c.beginPath(); mark.points.forEach(([x, y], index) => (index ? c.lineTo(x * width, y * height) : c.moveTo(x * width, y * height)));
      if (mark.points.length === 1) c.lineTo(mark.points[0][0] * width + 0.01, mark.points[0][1] * height);
      c.stroke(); c.globalCompositeOperation = 'source-over';
    }
  }
  if (base) context.drawImage(base, 0, 0, width, height); else { context.fillStyle = '#ffffff'; context.fillRect(0, 0, width, height); }
  context.drawImage(layer, 0, 0);
}

export default function DrawDialog({ path, name, onClose }) {
  const board = useRef(null); const base = useRef(null);
  const [size, setSize] = useState(null); const [tool, setTool] = useState('pen'); const [color, setColor] = useState('#e5202b'); const [thick, setThick] = useState(12);
  const [marks, setMarks] = useState([]); const [words, setWords] = useState(''); const [busy, setBusy] = useState(false);
  useEffect(() => {
    let alive = true;
    if (!path) { setSize({ width: 1280, height: 720 }); return undefined; }
    stillPictureReady({ path, name }, 0).then(picture => { if (!alive) return; const fit = Math.min(1, 2048 / Math.max(picture.width, picture.height)); base.current = picture.image; setSize({ width: Math.round(picture.width * fit), height: Math.round(picture.height * fit) }); })
      .catch(error => { S.fail(t('Não foi possível abrir a imagem.'), error); onClose(); });
    return () => { alive = false; };
  }, [path]);
  useEffect(() => { if (size) drawMarks(board.current.getContext('2d'), base.current, marks); }, [size, marks]);
  const spot = event => { const area = board.current.getBoundingClientRect(); return [(event.clientX - area.left) / area.width, (event.clientY - area.top) / area.height]; };
  const down = event => {
    if (event.button) return;
    const [x, y] = spot(event);
    if (tool === 'text') { if (words.trim()) setMarks(old => [...old, { kind: 'text', text: words.trim(), x, y, color, size: thick }]); return; }
    event.currentTarget.setPointerCapture(event.pointerId);
    setMarks(old => [...old, { kind: tool === 'erase' ? 'erase' : 'line', points: [[x, y]], color, size: thick }]);
  };
  const move = event => { if (tool === 'text' || !event.currentTarget.hasPointerCapture?.(event.pointerId)) return; const point = spot(event); setMarks(old => [...old.slice(0, -1), { ...old.at(-1), points: [...old.at(-1).points, point] }]); };
  const save = async insert => {
    setBusy(true);
    try {
      const canvas = new OffscreenCanvas(size.width, size.height); const context = canvas.getContext('2d');
      drawMarks(context, base.current, marks);
      const file = await engine('pictures_save', { name: name ? t('{name} desenhado', { name }) : t('Desenho'), ...size }, new Uint8Array(context.getImageData(0, 0, size.width, size.height).data.buffer));
      S.setState({ pictures: await engine('pictures') });
      if (insert) { const [media] = await S.importPaths([file.path]); if (media) insertPayload({ kind: 'media', ids: [media.id] }); } else S.notify(t('Guardado em Meus memes.'), 'ok');
      onClose();
    } catch (error) { S.fail(t('Não foi possível guardar a imagem.'), error); setBusy(false); }
  };
  return <Dialog title={t('Desenhar')} size="large" onClose={onClose} footer={<><Button disabled={busy || !size} onClick={() => save(false)}>{t('Só guardar')}</Button><Button kind="primary" disabled={busy || !size} onClick={() => save(true)}>{t('Colocar na linha do tempo')}</Button></>}>
    <div className="draw"><div className="draw-tools"><Chips label={t('Ferramenta')} value={tool} onChange={setTool} options={[['pen', <><Pencil size="1.1em"/> {t('Pincel')}</>], ['text', <><Type size="1.1em"/> {t('Escrever')}</>], ['erase', <><Eraser size="1.1em"/> {t('Borracha')}</>]]}/>
      <div className="draw-colors">{COLORS.map(value => <button type="button" key={value} aria-label={value} aria-pressed={color === value} style={{ background: value }} onClick={() => setColor(value)}/>)}<Color label={t('Cor')} value={color} onChange={setColor}/></div>
      <Slider label={t('Espessura')} value={thick} base={12} min={2} max={60} onChange={setThick}/>
      <Button icon={Undo2} disabled={!marks.length} onClick={() => setMarks(old => old.slice(0, -1))}>{t('Desfazer')}</Button></div>
      {tool === 'text' && <textarea rows={2} autoFocus value={words} onChange={event => setWords(event.target.value)} placeholder={t('Escreva aqui e clique na imagem')} aria-label={t('Escreva aqui e clique na imagem')}/>}
      <div className="draw-board">{size && <canvas ref={board} width={size.width} height={size.height} className={tool} onPointerDown={down} onPointerMove={move}/>}</div></div></Dialog>;
}
