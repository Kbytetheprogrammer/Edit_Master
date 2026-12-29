// The recordings of the same scene side by side, to choose one while watching.
import { useEffect, useRef } from 'react';
import { Volume2 } from 'lucide-react';
import { changeSound } from '../core/multicam.js';
import { sourceAt } from '../core/time.js';
import { fileUrl } from '../api.js';
import * as S from './store.js';
import { cameraClip, chooseCamera } from './cameras.js';
import { useSettings } from './settings.js';
import { cx } from './kit.jsx';
import { t } from './text.js';

/** One camera, following the cursor. Without sound: the sound comes from the timeline. */
function Angle({ clip, index, live }) {
  const angle = clip.multi.angles[index]; const media = S.useStore(s => s.media.find(item => item.id === angle.mediaId));
  const video = useRef(null); const group = clip.multi.id;
  const path = media && !media.missing ? fileUrl(media.proxyPath || media.path) : '';
  useEffect(() => {
    let last = 0;
    const place = time => {
      const element = video.current; const current = cameraClip(S.getState().project, time, group); if (!element || !current) return;
      const target = sourceAt(current, time - current.start) - current.multi.angles[current.angle].offset + angle.offset;
      const on = target >= 0 && target < angle.duration; element.classList.toggle('off', !on);
      const playing = S.getState().playing && live && on;
      if (playing && element.paused) element.play().catch(() => {}); else if (!playing && !element.paused) element.pause();
      if (!on || element.seeking || (S.getState().playing && !live && performance.now() - last < 1000)) return;
      if (Math.abs(element.currentTime - target) > (playing ? 0.35 : 0.04)) { element.currentTime = target; last = performance.now(); }
    };
    place(S.now());
    return S.onClock(place);
  }, [group, angle.offset, angle.duration, live, path]);
  return <button type="button" className={cx('angle', clip.angle === index && 'active')} aria-pressed={clip.angle === index} title={angle.name} onClick={() => chooseCamera(index, group)}><video ref={video} src={path} muted playsInline preload="auto"/><span>{index + 1}</span><small>{angle.name}</small></button>;
}
export function Cameras({ clip }) {
  const { profile } = useSettings().power;
  const { sound, angles, id } = clip.multi;
  return <><p className="hint">{t('Clique em uma câmera, com o vídeo tocando ou parado, para trocar a partir do cursor. As teclas 1 a 4 também trocam.')}</p>
    <div className="angles">{angles.map((angle, index) => <Angle key={angle.mediaId} clip={clip} index={index} live={profile !== 'light'}/>)}</div>
    <div className="row"><div className="row-label"><span>{t('Som')}</span></div><div className="row-control chips">{angles.map((angle, index) => <button type="button" key={angle.mediaId} className={cx(sound === index && 'active')} aria-pressed={sound === index} title={angle.name} onClick={() => S.edit(project => changeSound(project, id, index))}><Volume2 size="1em"/>{index + 1}</button>)}</div></div></>;
}
