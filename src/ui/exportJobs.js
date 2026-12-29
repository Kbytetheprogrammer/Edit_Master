// Exports: one now, or several waiting in line while the person goes on editing.
import { useSyncExternalStore } from 'react';
import { engine, errorText, isCancelled } from '../api.js';
import * as P from '../core/project.js';
import * as S from './store.js';
import { t } from './text.js';

let known = null;
/** Every card and format of this computer, with the reason of the ones that do not work. Tested once. */
export const encoders = () => (known ||= engine('encoders').catch(error => { known = null; throw error; }));

/** Do one export. `job`: { kind, path, project, media, from, to, at, shorter, fps, codec, device, quality, rate }. */
export async function doExport(job, report, signal) {
  const { project, media, kind, path } = job;
  const { exportSound, exportStill, exportVideo } = await import('../engine/exporter.js');
  const wantsCutout = kind !== 'audio' && project.clips.some(clip => clip.cutout || clip.inner?.clips.some(inner => inner.cutout));
  const cutout = wantsCutout ? await (await import('../engine/vision.js')).exactCutout() : null;
  if (kind === 'audio') return exportSound(project, media, { path, from: job.from, to: job.to }, report, signal);
  if (kind === 'still') return exportStill(project, media, path, job.at, job.shorter, { cutout });
  return exportVideo(project, media, { path, format: kind, codec: job.codec, device: job.device, quality: job.quality, rate: job.rate, shorter: job.shorter, fps: job.fps, from: job.from, to: job.to, cutout }, report, signal);
}

// --- The line ----------------------------------------------------------------------------

let line = []; let working = false;
const listeners = new Set();
const tell = next => { line = next; listeners.forEach(listener => listener()); };
const patch = (id, values) => tell(line.map(job => (job.id === id ? { ...job, ...values } : job)));
export const useLine = () => useSyncExternalStore(listener => { listeners.add(listener); return () => listeners.delete(listener); }, () => line);
export const getLine = () => line;
export const lineBusy = () => line.some(job => job.state === 'working' || job.state === 'waiting');

/** The montage goes as it is now: what is edited later does not change what waits. */
export function addToLine(job) { tell([...line, { ...job, id: P.uid(), state: 'waiting', share: 0 }]); work(); }
export function leaveLine(id) { const job = line.find(item => item.id === id); job?.stop?.abort(); if (job?.state !== 'working') tell(line.filter(item => item.id !== id)); }
export const clearLine = () => tell(line.filter(job => job.state === 'waiting' || job.state === 'working'));
export function stopLine() { tell(line.filter(job => job.state !== 'waiting')); line.find(job => job.state === 'working')?.stop.abort(); }

async function work() {
  if (working) return;
  working = true;
  for (let job = line.find(item => item.state === 'waiting'); job; job = line.find(item => item.state === 'waiting')) {
    const stop = new AbortController(); const { id } = job;
    patch(id, { state: 'working', stop });
    try {
      const result = await doExport(job, step => patch(id, { share: step.stage === 'finish' ? 1 : step.stage === 'audio' ? 0 : step.share, seconds: step.seconds }), stop.signal);
      patch(id, { state: 'done', share: 1, bytes: result?.bytes });
      S.notify(t('“{name}” foi exportado.', { name: job.name }), 'ok');
    } catch (error) {
      if (isCancelled(error)) tell(line.filter(item => item.id !== id));
      else { patch(id, { state: 'failed', problem: errorText(error) }); S.fail(t('A exportação de “{name}” falhou.', { name: job.name }), error); }
    }
    // The montage and its files are not needed any more.
    patch(id, { project: null, media: null, stop: null });
  }
  working = false;
}
