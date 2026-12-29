// Graphs of light and colour of what the monitor shows, and the same colour in two clips.
import { useEffect, useRef, useState } from 'react';
import { SCOPE, clipped, colorOf, drawScope, matchWheels } from '../engine/scopes.js';
import * as P from '../core/project.js';
import { clamp, durationOf, endOf, formatTime } from '../core/time.js';
import * as S from './store.js';
import { Button, Chips, Select } from './kit.jsx';
import { t } from './text.js';

const KINDS = [['wave', 'Luz'], ['parade', 'RGB'], ['histogram', 'Histograma'], ['vector', 'Cores']];
const HINTS = { wave: 'De baixo para cima vai do preto ao branco; da esquerda para a direita, a imagem.', parade: 'Vermelho, verde e azul lado a lado. Alturas parecidas indicam um branco sem cor.', histogram: 'À esquerda ficam os tons escuros, à direita os claros.', vector: 'Quanto mais longe do centro, mais forte é a cor. A linha marca o tom de pele.' };

export function Scopes() {
  const [kind, setKind] = useState('wave'); const [lost, setLost] = useState(null);
  const canvas = useRef(null);
  useEffect(() => {
    const player = S.getPlayer(); if (!player) return undefined;
    const small = new OffscreenCanvas(192, 108).getContext('2d', { willReadFrequently: true });
    const target = canvas.current.getContext('2d'); let last = 0; let later = null;
    const read = source => {
      clearTimeout(later);
      // Ten times a second is enough for the eye and cheap for a weak computer.
      if (performance.now() - last < 100) { later = setTimeout(() => player.invalidate(), 110); return; }
      last = performance.now();
      small.drawImage(source, 0, 0, 192, 108);
      const { data } = small.getImageData(0, 0, 192, 108);
      target.putImageData(new ImageData(drawScope(kind, data, 192, 108), SCOPE.width, SCOPE.height), 0, 0);
      const now = clipped(data); setLost(old => (old && Math.abs(old.dark - now.dark) < 0.005 && Math.abs(old.bright - now.bright) < 0.005 ? old : now));
    };
    player.watchers.add(read); player.invalidate();
    return () => { clearTimeout(later); player.watchers.delete(read); };
  }, [kind]);
  const share = value => `${(value * 100).toFixed(value < 0.1 ? 1 : 0)}%`;
  return <><Chips label={t('Medidor')} value={kind} onChange={setKind} options={KINDS.map(([id, name]) => [id, t(name)])}/>
    <div className={`scope ${kind}`}><canvas ref={canvas} width={SCOPE.width} height={SCOPE.height}/>{kind === 'vector' && <svg viewBox="0 0 256 128" aria-hidden><circle cx="128" cy="64" r="60"/><circle cx="128" cy="64" r="30"/><path d="M128 64L98 12"/></svg>}</div>
    <p className="hint">{t(HINTS[kind])}</p>
    {lost && (lost.dark > 0.02 || lost.bright > 0.02) && <p className="hint">{t('Sem detalhe: {a} em preto puro, {b} em branco puro.', { a: share(lost.dark), b: share(lost.bright) })}</p>}</>;
}

const PLACE = ['x', 'y', 'scale', 'rotation', 'pitch', 'yaw', 'opacity', 'cropL', 'cropR', 'cropT', 'cropB'];
const without = (values, names) => values && Object.fromEntries(Object.entries(values).filter(([name]) => !names.includes(name)));
/** One clip alone, filling a small frame, with the colours it has now. */
async function pictureOf(clip, local) {
  const { FrameMaker } = await import('../engine/exporter.js');
  const { project, media } = S.getState();
  const alone = { ...clip, track: 'só', start: 0, p: without(clip.p, PLACE), kf: without(clip.kf, PLACE), transition: undefined, animIn: undefined, animOut: undefined, loop: undefined, mask: undefined, blend: undefined, cutout: undefined, chroma: undefined };
  const canvas = { ...project.canvas, ratio: '16:9', background: '#000000', blurBackground: false };
  const maker = new FrameMaker({ ...project, canvas, tracks: [{ id: 'só', kind: 'visual', main: true }], clips: [alone] }, media, 256, 144);
  try { return await maker.pixels(clamp(local, 0, durationOf(clip) - 0.02)); } finally { maker.close(); }
}

export async function matchColor(id, otherId) {
  const { project } = S.getState(); const [clip, other] = [P.clipById(project, id), P.clipById(project, otherId)];
  if (!clip || !other) return;
  const time = S.now(); const local = time >= clip.start && time < endOf(clip) ? time - clip.start : durationOf(clip) / 2;
  try {
    const result = await S.runTask(t('Igualando a cor'), async report => {
      const goal = colorOf(await pictureOf(other, durationOf(other) / 2));
      const kept = clip.wheels?.gamma ? { gamma: clip.wheels.gamma } : {};
      let wheels = kept; let past = null; const p = { ...clip.p }; const { saturation: moving, ...kf } = clip.kf || {};
      if (moving) p.saturation = P.paramAt(clip, 'saturation', clip.in);
      // Measured, corrected and measured again, because the other settings also change the result.
      for (let round = 0; round < 4; round += 1) {
        const now = colorOf(await pictureOf({ ...clip, p, kf, wheels: Object.keys(wheels).length ? wheels : undefined }, local));
        if (!goal || !now) return null;
        if (round === 1) p.saturation = clamp((p.saturation || 0) + (clamp(goal.strength / Math.max(0.01, now.strength), 0.5, 1.8) - 1) * 70, -80, 80);
        const next = matchWheels(now, goal, past);
        past = next.straight; wheels = { ...kept, ...next.wheels };
        report((round + 1) / 4);
      }
      return { wheels, p, kf: Object.keys(kf).length ? kf : undefined };
    });
    if (!result) { S.notify(t('Uma das imagens é escura ou clara demais para comparar.')); return; }
    S.edit(current => P.updateClips(current, [id], result));
    S.notify(t('Cor igualada. Ajuste o resto nas rodas de cor.'), 'ok');
  } catch (error) { S.fail(t('Não foi possível comparar as cores.'), error); }
}

export function MatchColor({ clip }) {
  const project = S.useStore(s => s.project); const busy = S.useStore(s => s.tasks.length > 0);
  const others = project.clips.filter(item => P.PICTURE.has(item.type) && item.id !== clip.id).sort((a, b) => a.start - b.start);
  const [chosen, setChosen] = useState('');
  const target = others.some(item => item.id === chosen) ? chosen : others.filter(item => item.start < clip.start).at(-1)?.id || others[0]?.id || '';
  if (!others.length) return <p className="hint">{t('Coloque outro vídeo ou foto na linha do tempo para comparar.')}</p>;
  return <><p className="hint">{t('A luz e as cores deste clipe passam a combinar com as do clipe escolhido.')}</p>
    <Select label={t('Igualar com')} value={target} onChange={setChosen} options={others.map(item => [item.id, `${formatTime(item.start)} · ${item.name || t('Clipe')}`])}/>
    <Button kind="primary" disabled={busy} onClick={() => matchColor(clip.id, target)}>{t('Igualar a cor')}</Button></>;
}
