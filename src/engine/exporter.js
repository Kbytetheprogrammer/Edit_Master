// Export: the same drawing of the monitor, frame by frame, with exact frames from FFmpeg.
import { errorText, engine } from '../api.js';
import { audioPlan, itemsOf, sceneAt } from '../core/scene.js';
import { clamp } from '../core/time.js';
import { frameSize, projectEnd } from '../core/project.js';
import { Renderer } from './renderer.js';
import { DrawingCache } from './drawing.js';
import { codeReady } from './codeClips.js';
import { bundledFonts } from './fonts.js';
import { stillPictureReady } from './stills.js';

const stop = signal => { if (signal?.aborted) throw new Error('CANCELADO'); };

/** Frames of one clip, always moving forward, with the next one already on its way. */
class FrameSource {
  constructor(media, item, frame, start) {
    this.media = media; this.key = item.key;
    this.fps = Math.min(60, media.fps > 0 ? media.fps : 30);
    // Opened at the very end, as in the second half of a transition, a file has no picture left to give.
    start = media.duration > 0 ? Math.max(0, Math.min(start, media.duration - 3 / this.fps)) : start; this.start = start;
    // Reading more pixels than will be seen only wastes time.
    const fit = Math.min(frame.width / media.width, frame.height / media.height);
    const scales = [item.clip.p?.scale ?? 100, ...(item.clip.kf?.scale || []).map(point => point.v)];
    const zoom = Math.max(...scales) / 100 * (item.clip.animIn || item.clip.animOut || item.prefixed ? 1.5 : 1);
    const share = Math.min(1, fit * Math.max(0.1, zoom));
    const even = value => Math.max(2, Math.round(value * share / 2) * 2);
    this.width = even(media.width); this.height = even(media.height);
    this.opening = engine('decoder_open', { path: media.path, width: this.width, height: this.height, start, fps: this.fps, alpha: Boolean(media.alpha) });
    this.opening.catch(() => {});
    this.ahead = new Map();
  }

  read(index) {
    if (!this.ahead.has(index)) {
      const request = this.opening.then(id => engine('decoder_frame', { id, index })).then(bytes => new Uint8Array(bytes));
      request.catch(() => {});
      this.ahead.set(index, request);
    }
    return this.ahead.get(index);
  }

  async frame(source) {
    const index = Math.max(0, Math.floor((source - this.start) * this.fps + 0.002));
    const step = index - (this.index ?? index);
    if (index !== this.index) {
      const bytes = await this.read(index);
      if (!bytes.length) throw new Error(`Não foi possível ler os quadros de “${this.media.name}”.`);
      this.index = index;
      for (const old of this.ahead.keys()) if (old <= index) this.ahead.delete(old);
      this.picture = { key: `x:${this.key}`, version: index, width: this.width, height: this.height, opaque: !this.media.alpha, [this.media.alpha ? 'pixels' : 'planes']: bytes };
      if (step >= 0) this.read(index + Math.max(1, step));
    }
    return this.picture;
  }

  close() { this.opening.then(id => engine('decoder_close', { id })).catch(() => {}); }
}

/** Finished frames of a project at any size. Shared by the video, GIF and photo exports. */
export class FrameMaker {
  constructor(project, media, width, height, { cutout = null } = {}) {
    Object.assign(this, { project, width, height, cutout });
    this.media = new Map(media.map(item => [item.id, item]));
    this.limits = new Map(media.map(item => [item.id, item.duration]));
    this.renderer = new Renderer(new OffscreenCanvas(16, 16));
    this.drawings = new DrawingCache();
    this.sources = new Map();
    this.ready = new Map();
    this.resources = { picture: item => this.ready.get(item.key), cutout: item => this.masks?.get(item.key), luts: project.luts, background: project.canvas.background, blurBackground: project.canvas.blurBackground };
  }

  async prepare(time) {
    const layers = sceneAt(this.project, time, this.limits);
    const items = [...itemsOf(layers)];
    this.ready.clear();
    this.masks = new Map();
    await Promise.all(items.map(async item => {
      const { clip } = item;
      if (clip.type === 'adjust') return;
      if (clip.code) await codeReady();
      if (clip.text || clip.shape || clip.symbol || clip.code) { this.ready.set(item.key, this.drawings.picture(item, this.width, this.height, true)); return; }
      const media = this.media.get(clip.mediaId);
      if (!media || media.missing) throw new Error(`O arquivo “${clip.name}” não foi encontrado. Use “Localizar arquivo” na biblioteca antes de exportar.`);
      if (media.type === 'image') { this.ready.set(item.key, await stillPictureReady(media, item.source)); return; }
      let source = this.sources.get(item.key);
      if (!source || item.source < source.last - 0.001) { source?.close(); source = new FrameSource(media, item, this, item.source); this.sources.set(item.key, source); }
      source.last = item.source; source.used = time;
      this.ready.set(item.key, await source.frame(item.source));
    }));
    if (this.cutout) for (const item of items) if (item.look.cutout && this.ready.get(item.key)) this.masks.set(item.key, await this.cutout(item, this.ready.get(item.key)));
    for (const [key, source] of this.sources) if (time - source.used > 0.5) { source.close(); this.sources.delete(key); }
    return layers;
  }

  async read(time, bytes) { return this.renderer.read(await this.prepare(time), this.width, this.height, this.resources, bytes); }
  async pixels(time) { return this.renderer.readPixels(await this.prepare(time), this.width, this.height, this.resources); }
  close() { for (const source of this.sources.values()) source.close(); this.sources.clear(); this.renderer.dispose(); }
}

/**
 * Export a video. `options`: { path, format, codec, device, quality, shorter, fps, from, to, cutout }.
 * `report({ stage, share, seconds })` follows the work; `signal` cancels it.
 */
export async function exportVideo(project, media, options, report = () => {}, signal = null) {
  await bundledFonts(); await document.fonts?.ready;
  const from = options.from ?? 0;
  const to = Math.min(options.to ?? projectEnd(project), projectEnd(project));
  const length = to - from;
  if (!(length > 0.02)) throw new Error('Não há nada para exportar no trecho escolhido.');
  const { width, height } = frameSize(project.canvas, options.shorter);
  const sources = media.map(item => item.path);
  let sound = null; let encoder = null; let maker = null;
  try {
    if (options.format !== 'gif') {
      const segments = cutPlan(audioPlan(project, media), from, to);
      if (segments.length) {
        report({ stage: 'audio', share: 0 });
        const job = `mixagem-${Date.now()}`;
        const abort = () => engine('job_cancel', { job }).catch(() => {});
        signal?.addEventListener('abort', abort);
        try { sound = (await engine('mix', { segments, duration: length, job, path: '', sources })).path; }
        finally { signal?.removeEventListener('abort', abort); engine('job_forget', { job }).catch(() => {}); }
      }
    }
    stop(signal);
    maker = new FrameMaker(project, media, width, height, options);
    encoder = await engine('encoder_open', { path: options.path, width, height, fps: options.fps, format: options.format, codec: options.codec || 'h264', device: options.device || 'cpu', quality: options.quality ?? 20, rate: options.rate || 0, audio: sound, sources });
    const total = Math.max(1, Math.round(length * options.fps));
    const buffers = [new Uint8Array(width * height * 1.5), new Uint8Array(width * height * 1.5)];
    let writing = Promise.resolve();
    const began = performance.now();
    for (let index = 0; index < total; index += 1) {
      stop(signal);
      const bytes = await maker.read(from + index / options.fps + 1e-5, buffers[index % 2]);
      await writing;
      writing = engine('encoder_write', { id: encoder }, bytes);
      writing.catch(() => {});
      if (index % 4 === 0 || index === total - 1) {
        const share = (index + 1) / total;
        report({ stage: 'video', share, seconds: (performance.now() - began) / 1000 * (1 - share) / share });
      }
    }
    await writing;
    report({ stage: 'finish', share: 1 });
    const result = await engine('encoder_finish', { id: encoder });
    encoder = null;
    return result;
  } catch (error) {
    if (encoder !== null) await engine('encoder_abort', { id: encoder }).catch(() => {});
    throw new Error(errorText(error));
  } finally {
    maker?.close();
    if (sound) engine('drop_temporary', { path: sound }).catch(() => {});
  }
}

/** Keep only the sound between two moments. */
export function cutPlan(segments, from, to) {
  return segments.flatMap(segment => {
    const length = segment.duration / segment.speed;
    const [head, tail] = [Math.max(0, from - segment.at), Math.max(0, segment.at + length - to)];
    if (head + tail >= length - 0.001) return [];
    const at = time => { const points = segment.volume; const next = points.findIndex(point => point[0] >= time); if (next <= 0) return points[next < 0 ? points.length - 1 : 0][1]; const [a, b] = [points[next - 1], points[next]]; return a[1] + (b[1] - a[1]) * (time - a[0]) / Math.max(1e-6, b[0] - a[0]); };
    const last = length - tail;
    const volume = [[0, at(head)], ...segment.volume.filter(point => point[0] > head && point[0] < last).map(point => [point[0] - head, point[1]]), [last - head, at(last)]];
    return [{ ...segment, start: segment.start + head * segment.speed, duration: (last - head) * segment.speed, at: Math.max(0, segment.at - from), volume }];
  });
}

export async function exportSound(project, media, options, report, signal) {
  const to = Math.min(options.to ?? projectEnd(project), projectEnd(project));
  const from = options.from ?? 0;
  const segments = cutPlan(audioPlan(project, media), from, to);
  if (!segments.length) throw new Error('A montagem não tem som para exportar.');
  const job = `audio-${Date.now()}`;
  const timer = setInterval(() => engine('job', { job }).then(share => report?.({ stage: 'audio', share })).catch(() => {}), 400);
  const abort = () => engine('job_cancel', { job }).catch(() => {});
  signal?.addEventListener('abort', abort);
  try { return await engine('mix', { segments, duration: to - from, job, path: options.path, sources: media.map(item => item.path) }); }
  finally { clearInterval(timer); signal?.removeEventListener('abort', abort); engine('job_forget', { job }).catch(() => {}); }
}

export async function exportStill(project, media, path, time, shorter, options) {
  const { width, height } = frameSize(project.canvas, shorter);
  const maker = new FrameMaker(project, media, width, height, options);
  try { return await engine('save_still', { path, width, height }, await maker.pixels(clamp(time, 0, Math.max(0, projectEnd(project) - 0.002)))); }
  finally { maker.close(); }
}

