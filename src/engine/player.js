// The monitor: plays the montage in real time with the browser's own decoders.
import { frameSize, projectEnd } from '../core/project.js';
import { gainAt, itemsOf, leaves, sceneAt } from '../core/scene.js';
import { clamp, durationOf, sourceAt, speedAt } from '../core/time.js';
import { fileUrl } from '../api.js';
import { Renderer } from './renderer.js';
import { DrawingCache } from './drawing.js';
import { stillPicture } from './stills.js';

const AHEAD = 1.2;
/** Centres of the equaliser; engine.rs uses the same ones. */
export const EQ_BANDS = [['low', 'lowshelf', 200], ['mid', 'peaking', 1000], ['high', 'highshelf', 4000]];

/** One media element following one clip. */
class Voice {
  constructor(player, media, url) {
    this.media = media; this.url = url; this.frames = 0; this.player = player;
    const element = document.createElement(media.type === 'audio' ? 'audio' : 'video');
    element.crossOrigin = 'anonymous'; element.preload = 'auto'; element.playsInline = true; element.preservesPitch = true;
    element.addEventListener('seeked', () => { this.frames += 1; this.settle(); player.invalidate(); });
    element.addEventListener('loadeddata', () => { this.frames += 1; player.invalidate(); });
    element.addEventListener('error', () => { this.failed = true; player.onMediaError?.(media); player.invalidate(); });
    if (element.requestVideoFrameCallback) {
      const count = () => { this.frames += 1; if (!player.playing) player.invalidate(); if (!this.gone) element.requestVideoFrameCallback(count); };
      element.requestVideoFrameCallback(count);
    }
    element.src = url;
    this.element = element;
    // Pictures without sound do not need a place in the mixer.
    if (media.hasAudio === false) element.muted = true;
  }

  wire(context, output) {
    if (this.gain || this.media.hasAudio === false) return;
    this.gain = context.createGain(); this.gain.gain.value = 0;
    this.bands = EQ_BANDS.map(([, type, frequency]) => Object.assign(context.createBiquadFilter(), { type })).map((filter, index) => { filter.frequency.value = EQ_BANDS[index][2]; filter.Q.value = 0.9; return filter; });
    context.createMediaElementSource(this.element).connect(this.bands[0]);
    this.bands[0].connect(this.bands[1]).connect(this.bands[2]).connect(this.gain).connect(output);
  }

  /** Go to a position. While one jump is under way only the last request counts. */
  jump(time) {
    this.wanted = time;
    if (!this.element.seeking) this.settle();
  }
  settle() {
    if (this.wanted === undefined || this.element.seeking) return;
    const { wanted } = this;
    this.wanted = undefined;
    if (Math.abs(this.element.currentTime - wanted) > 0.004) this.element.currentTime = wanted;
  }

  dispose() { this.gone = true; this.element.pause(); this.gain?.disconnect(); this.element.removeAttribute('src'); this.element.load(); }
}

export class Player {
  constructor(canvas) {
    this.renderer = new Renderer(canvas);
    this.renderer.onRestored = () => this.invalidate();
    this.drawings = new DrawingCache({ onReady: () => this.invalidate(), onProblem: (clip, error) => this.onCodeProblem?.(clip, error) });
    this.voices = new Map();
    this.time = 0; this.playing = false; this.dirty = true; this.scale = 1; this.rate = 1; this.back = 0; this.volume = 1; this.watchers = new Set();
    this.settings = { quality: 'auto', fps: 0, effects: true, cutout: true };
    this.loop = this.loop.bind(this);
    this.frame = requestAnimationFrame(this.loop);
  }

  dispose() { cancelAnimationFrame(this.frame); this.disposed = true; for (const voice of this.voices.values()) voice.dispose(); this.context?.close(); this.renderer.dispose(); }

  setProject(project, media) {
    if (project === this.project && media === this.mediaList) return;
    this.project = project; this.mediaList = media;
    this.media = new Map(media.map(item => [item.id, item]));
    this.limits = new Map(media.map(item => [item.id, item.duration]));
    this.end = projectEnd(project);
    if (!this.playing) this.time = clamp(this.time, 0, this.end);
    this.invalidate();
  }
  setSettings(settings) { this.settings = { ...this.settings, ...settings }; this.scale = 1; this.invalidate(); }
  invalidate() { this.dirty = true; }

  sound() {
    if (!this.context) {
      this.context = new AudioContext({ latencyHint: 'playback' });
      this.master = this.context.createGain();
      this.meter = this.context.createAnalyser(); this.meter.fftSize = 1024;
      this.master.connect(this.meter).connect(this.context.destination);
    }
    this.master.gain.value = this.volume;
    return this.context;
  }
  setVolume(volume) { this.volume = volume; if (this.master) this.master.gain.value = volume; }
  /** Loudest sample now (0–1), for the level bar. */
  level() {
    if (!this.playing || !this.meter) return 0;
    this.samples ||= new Float32Array(this.meter.fftSize);
    this.meter.getFloatTimeDomainData(this.samples);
    return this.samples.reduce((peak, value) => Math.max(peak, Math.abs(value)), 0);
  }

  play(until = null) {
    if (!this.project || !this.end) return;
    if (this.time >= this.end - 0.02) this.time = 0;
    this.sound().resume();
    this.back = 0; this.until = until; this.playing = true; this.last = null; this.waited = 0; this.slow = 0;
    this.onState?.(true);
  }
  pause() {
    this.rate = 1;
    if (!this.playing && !this.back) return;
    this.playing = false; this.back = 0; this.scale = 1;
    for (const voice of this.voices.values()) voice.element.pause();
    this.invalidate(); this.onState?.(false); this.onTime?.(this.time);
  }
  toggle() { if (this.playing || this.back) this.pause(); else this.play(); }
  /** J and L: play forwards or backwards, twice as fast at each press. */
  shuttle(direction) {
    if (!this.project || !this.end) return;
    if (direction > 0) { if (this.playing) { this.rate = Math.min(8, this.rate * 2); return; } this.pause(); this.play(); return; }
    if (this.back) { this.back = Math.min(8, this.back * 2); return; }
    this.pause(); this.back = 1; this.last = null; this.onState?.(true);
  }
  seek(time) { this.time = clamp(time, 0, this.end || 0); this.last = null; this.jumped = true; this.invalidate(); this.onTime?.(this.time); }

  urlOf(media) { return fileUrl(media.proxyPath && this.settings.proxies !== false ? media.proxyPath : media.path); }

  /** Give a media element to every clip near the playhead and keep each one in place. */
  tend() {
    const { time, playing } = this;
    const near = leaves(this.project, 0, [Math.max(0, time - 1), time + AHEAD]).filter(leaf => {
      const media = this.media.get(leaf.clip.mediaId);
      if (!media || media.missing || media.type === 'image') return false;
      const reach = leaf.clip.transition ? leaf.clip.transition.d / 2 : 0;
      const tail = 0.6; // the outgoing side of a transition
      if (media.type === 'audio' ? leaf.muted : leaf.hidden && leaf.muted) return false;
      return time < leaf.to + (playing ? 0.05 : tail) + tail && time > leaf.from - (playing ? AHEAD : 0.05) - reach;
    });
    this.wantedKeys = new Set(near.map(leaf => leaf.key));
    let waiting = false;
    for (const leaf of near) {
      const { clip } = leaf;
      const media = this.media.get(clip.mediaId);
      const url = this.urlOf(media);
      let voice = this.voices.get(leaf.key);
      if (voice && voice.url !== url) { voice.dispose(); this.voices.delete(leaf.key); voice = null; }
      const local = time - leaf.start;
      const inside = time >= leaf.from - 1e-3 && time < leaf.to;
      if (!voice) {
        // A cut in the same file: the element that was playing just carries on.
        const previous = [...this.voices].find(([key, item]) => item.url === url && !this.visible?.has(key) && !(this.wantedKeys.has(key) && near.some(other => other.key === key && time < other.to)));
        const continuous = near.find(other => other.clip.mediaId === clip.mediaId && other.key !== leaf.key && Math.abs(other.to - leaf.from) < 0.02 && Math.abs(other.clip.out - clip.in) < 0.05);
        if (!inside && playing && continuous && time < leaf.from) continue;
        if (previous) { [, voice] = previous; this.voices.delete(previous[0]); }
        else voice = new Voice(this, media, url);
        this.voices.set(leaf.key, voice);
      }
      if (voice.failed) continue;
      const { element } = voice;
      const limit = Math.max(0, (media.duration || Infinity) - 0.02);
      const visible = this.visible?.has(leaf.key);
      const target = clip.freeze !== undefined ? clip.freeze : clamp(sourceAt(clip, inside || visible ? local : Math.max(local, leaf.from - leaf.start)), 0, limit);
      const rolling = playing && (inside || visible) && clip.freeze === undefined && target < limit;
      if (this.context) {
        voice.wire(this.context, this.master);
        if (voice.gain) {
          const audible = playing && inside && !leaf.muted && clip.freeze === undefined;
          voice.gain.gain.setTargetAtTime(audible ? gainAt(clip, local, durationOf(clip)) * leaf.volume : 0, this.context.currentTime, 0.012);
          EQ_BANDS.forEach(([name], index) => { const value = clip.eq?.[name] || 0; if (voice.bands[index].gain.value !== value) voice.bands[index].gain.value = value; });
        }
      }
      if (!rolling) {
        if (!element.paused) element.pause();
        if (Math.abs((voice.wanted ?? element.currentTime) - target) > 0.01) voice.jump(target);
        if (playing && inside && clip.freeze === undefined && element.seeking) waiting = true;
        continue;
      }
      const speed = clamp(speedAt(clip, local) * this.rate, 0.0625, 16);
      const drift = target - element.currentTime;
      if (Math.abs(drift) > 0.25 * Math.max(1, speed) || this.jumped) { voice.jump(target); }
      const pace = Math.abs(drift) > 0.03 && Math.abs(drift) < 0.5 ? speed * (1 + clamp(drift * 1.5, -0.12, 0.12)) : speed;
      if (Math.abs(element.playbackRate - pace) > 0.01) element.playbackRate = clamp(pace, 0.0625, 16);
      if (element.paused) element.play().catch(() => {});
      if (element.seeking || element.readyState < 3) waiting = true;
    }
    this.jumped = false;
    for (const [key, voice] of this.voices) {
      if (this.wantedKeys.has(key) || this.visible?.has(key)) { voice.idle = 0; continue; }
      if (!voice.element.paused) voice.element.pause();
      voice.idle = (voice.idle || 0) + 1;
      if (voice.idle > 90 || this.voices.size > 10) { voice.dispose(); this.voices.delete(key); }
    }
    return waiting;
  }

  picture(item, width, height) {
    if (item.clip.text || item.clip.shape || item.clip.symbol || item.clip.code) return this.drawings.picture(item, width, height);
    const media = this.media.get(item.clip.mediaId);
    if (!media || media.missing) return null;
    if (media.type === 'image') return stillPicture(media, item.source, () => this.invalidate());
    const voice = this.voices.get(item.key);
    if (!voice) return this.renderer.textures.has(`v:${item.key}`) ? item.last : null;
    const { element } = voice;
    if (element.readyState < 2 || !element.videoWidth) return voice.picture || null;
    // Alpha and rotation are already applied by the browser.
    if (voice.picture?.version !== voice.frames) voice.picture = { key: `v:${item.key}`, version: voice.frames, image: element, width: element.videoWidth, height: element.videoHeight, opaque: !media.alpha };
    voice.picture.key = `v:${item.key}`;
    return voice.picture;
  }

  resources() {
    const { project, settings } = this;
    return { picture: (item, w, h) => this.picture(item, w, h), cutout: settings.cutout && this.cutout ? item => this.cutout(item, this.picture(item)) : null,
      luts: project.luts, background: project.canvas.background, blurBackground: project.canvas.blurBackground, noEffects: settings.effects === false };
  }

  /** Never draw more pixels than the monitor shows. */
  size() {
    const { canvas } = this.project;
    const full = frameSize(canvas);
    const box = this.renderer.canvas.parentElement?.getBoundingClientRect();
    const seen = box?.height ? Math.min(1, Math.min(box.width / full.width, box.height / full.height) * (globalThis.devicePixelRatio || 1)) : 1;
    const chosen = { full: 1, half: 0.5, quarter: 0.25 }[this.settings.quality];
    const share = this.settings.quality === 'full' ? 1 : chosen ? Math.min(seen, chosen) : seen * this.scale;
    return { width: Math.max(16, Math.round(full.width * share / 4) * 4), height: Math.max(16, Math.round(full.height * share / 4) * 4) };
  }

  /** Lower the drawing size when the computer cannot keep up. */
  adapt(elapsed) {
    if (this.settings.quality !== 'auto') return;
    const budget = 1000 / Math.min(this.settings.fps || 60, this.project.canvas.fps, 60);
    this.slow = clamp((this.slow || 0) + (elapsed > budget * 1.7 ? 1 : -0.35), 0, 40);
    if (this.slow > 14 && this.scale > 0.35) { this.scale = Math.max(0.35, this.scale * 0.75); this.slow = 0; }
  }

  loop(now) {
    if (this.disposed) return;
    this.frame = requestAnimationFrame(this.loop);
    if (!this.project || this.hold) return;
    const limit = this.settings.fps || 0;
    if (this.playing && limit && this.drawn && now - this.drawn < 1000 / limit - 3) return;
    try {
      if (this.playing) {
        const elapsed = this.last === null ? 0 : now - this.last;
        this.last = now;
        const waiting = this.tend();
        // The picture waits for the file, for at most two seconds each time.
        this.waited = waiting ? this.waited + elapsed : Math.max(0, this.waited - elapsed);
        if (!waiting || this.waited > 2000) { this.time += Math.min(elapsed, 250) / 1000 * this.rate; if (elapsed && !waiting) this.adapt(elapsed); }
        const stop = this.until ?? this.end;
        if (this.time >= stop) { this.time = Math.min(stop, this.end); this.pause(); }
        this.onTime?.(this.time);
        this.dirty = true;
      } else if (this.back) {
        // Files only play forwards: going back is a row of jumps, as fast as the computer answers.
        const elapsed = this.last === null ? 0 : now - this.last;
        this.last = now; this.time = Math.max(0, this.time - Math.min(elapsed, 250) / 1000 * this.back);
        this.tend(); this.onTime?.(this.time); this.dirty = true;
        if (this.time <= 0) this.pause();
      } else if (this.dirty) this.tend();
      if (!this.dirty) return;
      this.dirty = false; this.drawn = now;
      const at = this.time >= this.end - 1e-4 && this.end ? this.end - 0.002 : this.time;
      const layers = sceneAt(this.preview ? this.preview(this.project) : this.project, at, this.limits);
      this.visible = new Set([...itemsOf(layers)].map(item => item.key));
      if (!this.playing && [...itemsOf(layers)].some(item => item.type === 'video' && !this.voices.has(item.key))) this.tend();
      const { width, height } = this.size();
      this.renderer.show(layers, width, height, this.resources());
      this.failure = null;
      this.onDraw?.();
      this.watchers.forEach(watch => watch(this.renderer.canvas));
    } catch (error) {
      if (this.failure !== String(error)) { this.failure = String(error); this.onError?.(error); }
    }
  }
}
