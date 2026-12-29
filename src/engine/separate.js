// Two sounds out of one: the voice, and everything else. All on this computer.
import { engine } from '../api.js';
import { RATE } from './separation.js';

const PIECE = 45; const CONTEXT = 1;

/** `sound`: { path, start, duration }. Returns { voice, music }, each { path, duration, bytes }. */
export async function separateSound({ path, start, duration }, report, signal) {
  const [voice, music] = [await engine('model_part', { name: 'separacao', part: 'voice' }), await engine('model_part', { name: 'separacao', part: 'music' })];
  const worker = new Worker(new URL('./separation.worker.js', import.meta.url), { type: 'module' });
  const names = { voice: crypto.randomUUID(), music: crypto.randomUUID() };
  let waiting = null; let id = 0;
  const abort = () => { waiting?.reject(new Error('CANCELADO')); worker.terminate(); };
  const ask = (message, transfer, follow) => new Promise((resolve, reject) => {
    if (signal?.aborted) { reject(new Error('CANCELADO')); return; }
    id += 1; const own = id;
    waiting = { reject };
    worker.onmessage = ({ data }) => { if (data.id !== own) return; if (data.share !== undefined) follow?.(data.share); else if (data.error) reject(new Error(data.error)); else resolve(data.result); };
    worker.onerror = event => { event.preventDefault(); reject(new Error(event.message || 'A separação parou.')); };
    worker.postMessage({ id: own, ...message }, transfer);
  });
  signal?.addEventListener('abort', abort);
  let kept = false;
  try {
    await ask({ start: { voice, music } }, [voice, music]);
    for (let at = 0; at < duration - 0.001; at += PIECE) {
      const length = Math.min(PIECE, duration - at);
      const before = Math.min(CONTEXT, start + at);
      const sound = await engine('sound_read', { path, start: start + at - before, duration: before + length + CONTEXT, rate: RATE });
      const total = sound.byteLength / 4; const from = Math.round(before * RATE);
      // The last piece of a file may end a little before what its header says.
      const to = Math.min(total, from + Math.round(length * RATE));
      if (to <= from) break;
      const parts = await ask({ sound, from, to }, [sound], share => report?.((at + length * share) / duration));
      await engine('sound_piece', { name: names.voice }, new Uint8Array(parts.voice)); await engine('sound_piece', { name: names.music }, new Uint8Array(parts.music));
    }
    if (signal?.aborted) throw new Error('CANCELADO');
    const result = { voice: await engine('sound_done', { name: names.voice, rate: RATE, keep: true }), music: await engine('sound_done', { name: names.music, rate: RATE, keep: true }) };
    kept = true;
    return result;
  } finally {
    signal?.removeEventListener('abort', abort); worker.terminate();
    if (!kept) for (const name of Object.values(names)) engine('sound_done', { name, rate: RATE, keep: false }).catch(() => {});
  }
}
