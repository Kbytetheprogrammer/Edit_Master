// Joining several cameras by the sound, and changing from one to another.
import { alignSound, coversAngle, makeMulticam, switchAngle } from '../core/multicam.js';
import { endOf, sourceAt } from '../core/time.js';
import { levelsOf } from '../engine/analysis.js';
import * as S from './store.js';
import { t } from './text.js';

export async function joinCameras() {
  const clips = S.selectedClips().filter(clip => clip.type === 'video' && clip.freeze === undefined).sort((a, b) => a.start - b.start);
  const files = [...new Map(clips.map(clip => [clip.mediaId, clip])).values()];
  if (files.length < 2) { S.notify(t('Selecione duas ou mais gravações da mesma cena.')); return; }
  const media = files.map(clip => S.mediaOf(clip.mediaId));
  if (media.some(item => !item?.hasAudio || item.missing)) { S.notify(t('Todas as gravações precisam ter som, que é por onde elas são alinhadas.')); return; }
  try {
    let unsure = 0;
    const angles = await S.runTask(t('Alinhando as câmeras pelo som'), async report => {
      const base = await levelsOf(media[0].path); const list = [];
      for (const [index, item] of media.entries()) {
        const found = index ? alignSound(base, await levelsOf(item.path)) : { offset: 0, trust: 99 };
        if (found.trust < 6) unsure += 1;
        list.push({ mediaId: item.id, name: item.name, offset: found.offset, duration: item.duration });
        report((index + 1) / media.length);
        await new Promise(resolve => { setTimeout(resolve, 0); });
      }
      return list;
    });
    let id = null;
    S.edit(project => { const made = makeMulticam(project, clips.map(clip => clip.id), angles, 0); id = made.id; return made.project; });
    S.select([id]);
    if (unsure) S.notify(t('Os sons são pouco parecidos. Confira se as câmeras ficaram alinhadas.'), 'error');
    else S.notify(t('Câmeras alinhadas. Escolha uma em Ajustes, Básico, enquanto assiste.'), 'ok');
  } catch (error) { S.fail(t('Não foi possível alinhar as câmeras.'), error); }
}

/** The clip with cameras under the cursor, of the group given or of any. */
export const cameraClip = (project, time, id = null) => project.clips.find(clip => clip.multi && (!id || clip.multi.id === id) && time >= clip.start - 1e-6 && time < endOf(clip));
export function chooseCamera(index, group = null) {
  const time = S.now(); const clip = cameraClip(S.getState().project, time, group);
  if (!clip?.multi.angles[index] || clip.angle === index) return;
  if (!coversAngle(clip, index, sourceAt(clip, time - clip.start))) { S.notify(t('Esta câmera não estava gravando neste momento.')); return; }
  S.edit(project => switchAngle(project, clip.id, time, index));
  const now = cameraClip(S.getState().project, time + 0.001, clip.multi.id);
  if (now) S.select([now.id]);
}
