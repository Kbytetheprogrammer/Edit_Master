// Draws the montage with the graphics card. The monitor and the export share this class.
import { BLENDS, EFFECTS, MASKS, TRANSITIONS } from '../core/catalog.js';
import { isOwn } from '../core/own.js';
import { ease } from '../core/time.js';
import { planeOf } from '../core/plane.js';
import { BLUR, COPY, FROM_YUV, LOOK, NEEDS_BLUR, TO_YUV, VERTEX, VERTEX_PLACE, effectShader, placeShader, transitionShader } from './shaders.js';
import { curveTable } from './color.js';
import { ownShader } from './ownShaders.js';

const BLEND_NUMBER = new Map(BLENDS.map(([id], index) => [id, index]));
const MASK_NUMBER = new Map(MASKS.map(([id], index) => [id, index + 1]));
const LOOK_UNIFORMS = ['brightness', 'contrast', 'saturation', 'temperature', 'tint', 'highlights', 'shadows', 'fade', 'sharpen', 'vignette', 'grain'];

export const isPlain = look => !look.effects.length && !look.hsl && !look.wheels && !look.curves && !look.lut && !look.chroma && !look.cutout && !look.blur && !look.hue && LOOK_UNIFORMS.every(name => !look[name]);

const wheelColor = ([x = 0, y = 0, level = 0] = []) => {
  const angle = Math.atan2(y, x);
  const strength = Math.min(1, Math.hypot(x, y));
  const rgb = [0, -2.0944, 2.0944].map(shift => Math.cos(angle + shift) * strength * 0.6);
  return rgb.map(value => value + level);
};

export class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.gl = canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false, stencil: false, desynchronized: false, preserveDrawingBuffer: true, powerPreference: 'high-performance', premultipliedAlpha: true });
    if (!this.gl) throw new Error('A placa de vídeo deste computador não oferece WebGL 2, necessário para o monitor. Atualize o driver de vídeo.');
    this.maxTexture = Math.min(8192, this.gl.getParameter(this.gl.MAX_TEXTURE_SIZE));
    this.bounds = new Map();
    this.reset();
    canvas.addEventListener?.('webglcontextlost', event => { event.preventDefault(); this.lost = true; });
    canvas.addEventListener?.('webglcontextrestored', () => { this.lost = false; this.reset(); this.onRestored?.(); });
  }

  reset() {
    const { gl } = this;
    this.programs = new Map(); this.textures = new Map(); this.pool = []; this.small = new Map();
    const quad = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, quad);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.BROWSER_DEFAULT_WEBGL);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    this.empty = this.texture2D(); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
    this.emptyLut = gl.createTexture(); gl.bindTexture(gl.TEXTURE_3D, this.emptyLut);
    gl.texImage3D(gl.TEXTURE_3D, 0, gl.RGB8, 1, 1, 1, 0, gl.RGB, gl.UNSIGNED_BYTE, new Uint8Array(4));
  }

  dispose() { this.gl.getExtension('WEBGL_lose_context')?.loseContext(); }

  // --- Building blocks -------------------------------------------------------------------

  program(name, fragment, vertex = VERTEX) {
    let entry = this.programs.get(name);
    if (entry) return entry;
    const { gl } = this;
    const program = gl.createProgram();
    for (const [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment()]]) {
      const shader = gl.createShader(type);
      gl.shaderSource(shader, source); gl.compileShader(shader); gl.attachShader(program, shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(`Efeito ${name}: ${gl.getShaderInfoLog(shader)}`);
    }
    gl.bindAttribLocation(program, 0, 'p');
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error(`Efeito ${name}: ${gl.getProgramInfoLog(program)}`);
    entry = { program, at: new Map() };
    this.programs.set(name, entry);
    return entry;
  }

  /** Code brought by the person: a mistake in it leaves the picture as it was, never the monitor broken. */
  ownProgram(id) {
    const name = `own:${id}`;
    if (this.programs.has(name)) return this.programs.get(name);
    try { return this.program(name, () => ownShader(id)); } catch (error) { console.warn(error.message); if (!this.gl.isContextLost()) this.programs.set(name, null); return null; }
  }

  use(entry, uniforms = {}) {
    const { gl } = this;
    gl.useProgram(entry.program);
    let unit = 0;
    for (const [name, value] of Object.entries(uniforms)) {
      let at = entry.at.get(name);
      if (at === undefined) { at = gl.getUniformLocation(entry.program, name); entry.at.set(name, at); }
      if (at === null) continue;
      if (typeof value === 'number') gl.uniform1f(at, value);
      else if (value.int !== undefined) gl.uniform1i(at, value.int);
      else if (value.lut) { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_3D, value.lut); gl.uniform1i(at, unit); unit += 1; }
      else if (value.vec3s) gl.uniform3fv(at, value.vec3s);
      else if (Array.isArray(value)) {
        if (value.length === 9) gl.uniformMatrix3fv(at, false, value); else gl[`uniform${value.length}f`](at, ...value);
      } else { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, value); gl.uniform1i(at, unit); unit += 1; }
    }
  }

  draw(target, width = target?.width, height = target?.height) {
    const { gl } = this;
    gl.bindFramebuffer(gl.FRAMEBUFFER, target?.buffer || null);
    gl.viewport(0, 0, width, height);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  texture2D(filter = this.gl.LINEAR) {
    const { gl } = this;
    const texture = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    for (const [name, value] of [[gl.TEXTURE_MIN_FILTER, filter], [gl.TEXTURE_MAG_FILTER, filter], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, name, value);
    return texture;
  }

  /** Borrow a drawing surface. Everything borrowed in a frame goes back at its end. */
  take(width, height) {
    width = Math.max(1, Math.min(this.maxTexture, Math.round(width))); height = Math.max(1, Math.min(this.maxTexture, Math.round(height)));
    let target = this.pool.find(item => !item.busy && item.width === width && item.height === height);
    if (!target) {
      const { gl } = this;
      const texture = this.texture2D();
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      const buffer = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, buffer);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
      target = { texture, buffer, width, height };
      this.pool.push(target);
    }
    target.busy = true; target.idle = 0;
    return target;
  }

  release(target) { if (target) target.busy = false; }

  sweep() {
    const { gl } = this;
    this.pool = this.pool.filter(item => {
      if (!item.busy) item.idle += 1;
      item.busy = false;
      if (item.idle < 45) return true;
      gl.deleteTexture(item.texture); gl.deleteFramebuffer(item.buffer);
      return false;
    });
    for (const [key, item] of this.textures) {
      item.idle += 1;
      if (item.idle > 240) { gl.deleteTexture(item.texture); item.planes?.forEach(plane => gl.deleteTexture(plane)); if (item.target) { gl.deleteTexture(item.target.texture); gl.deleteFramebuffer(item.target.buffer); } this.textures.delete(key); }
    }
  }

  clear(target, color = [0, 0, 0, 0]) {
    const { gl } = this;
    gl.bindFramebuffer(gl.FRAMEBUFFER, target.buffer);
    gl.clearColor(...color); gl.clear(gl.COLOR_BUFFER_BIT);
  }

  // --- Pictures coming in ----------------------------------------------------------------

  /**
   * `picture`: { key, version, width, height } plus one of `image` (anything the browser can
   * draw), `planes` (I420 bytes) or `pixels` (RGBA bytes). Uploads only when `version` changes.
   */
  upload(picture) {
    const { gl } = this;
    let entry = this.textures.get(picture.key);
    if (!entry) { entry = { texture: this.texture2D(), version: null }; this.textures.set(picture.key, entry); }
    entry.idle = 0;
    if (entry.version === picture.version && entry.version !== null) return entry;
    const { width, height } = picture;
    gl.activeTexture(gl.TEXTURE0);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    if (picture.planes) {
      entry.planes ||= [0, 1, 2].map(() => this.texture2D());
      const area = width * height;
      const parts = [[0, width, height], [area, width / 2, height / 2], [area * 1.25, width / 2, height / 2]];
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      parts.forEach(([from, w, h], index) => {
        gl.bindTexture(gl.TEXTURE_2D, entry.planes[index]);
        const bytes = picture.planes.subarray(from, from + w * h);
        if (entry.width === width && entry.height === height) gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, w, h, gl.RED, gl.UNSIGNED_BYTE, bytes);
        else gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, w, h, 0, gl.RED, gl.UNSIGNED_BYTE, bytes);
      });
      if (!entry.target || entry.width !== width || entry.height !== height) {
        gl.bindTexture(gl.TEXTURE_2D, entry.texture);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
        const buffer = entry.target?.buffer || gl.createFramebuffer();
        gl.bindFramebuffer(gl.FRAMEBUFFER, buffer);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, entry.texture, 0);
        entry.target = { texture: entry.texture, buffer, width, height };
      }
      gl.disable(gl.BLEND);
      this.use(this.program('yuv', () => FROM_YUV), { ty: entry.planes[0], tu: entry.planes[1], tv: entry.planes[2] });
      this.draw(entry.target);
    } else {
      gl.bindTexture(gl.TEXTURE_2D, entry.texture);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, !picture.premultiplied && !picture.opaque);
      if (picture.pixels) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, picture.pixels);
      else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, picture.image);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    }
    Object.assign(entry, { version: picture.version, width, height, mips: false });
    return entry;
  }

  /** Smooth reduction: averages the picture before shrinking it a lot. */
  minify(entry, shrinking) {
    const { gl } = this;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, entry.texture);
    if (shrinking && !entry.mips) { gl.generateMipmap(gl.TEXTURE_2D); entry.mips = true; }
    const wanted = shrinking ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR;
    if (entry.filter !== wanted) { gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, wanted); entry.filter = wanted; }
  }

  lutTexture(lut) {
    const key = `lut:${lut.id}`;
    let texture = this.small.get(key);
    if (!texture) {
      const { gl } = this;
      texture = gl.createTexture();
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_3D, texture);
      for (const [name, value] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_R, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_3D, name, value);
      gl.texImage3D(gl.TEXTURE_3D, 0, gl.RGB8, lut.size, lut.size, lut.size, 0, gl.RGB, gl.UNSIGNED_BYTE, Uint8Array.from(atob(lut.data), char => char.charCodeAt(0)));
      this.small.set(key, texture);
    }
    return texture;
  }

  curveTexture(curves) {
    const key = `curves:${JSON.stringify(curves)}`;
    let texture = this.small.get(key);
    if (!texture) {
      const { gl } = this;
      if (this.small.size > 60) for (const [name, old] of this.small) if (name.startsWith('curves:')) { gl.deleteTexture(old); this.small.delete(name); }
      texture = this.texture2D();
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 256, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, curveTable(curves));
      this.small.set(key, texture);
    }
    return texture;
  }

  // --- Treatment -------------------------------------------------------------------------

  blur(texture, width, height, radius) {
    const { gl } = this;
    gl.disable(gl.BLEND);
    const shrink = Math.max(1, radius / 5);
    let source = this.take(width / shrink, height / shrink);
    this.use(this.program('copy', () => COPY), { t: texture, up: 0 });
    this.draw(source);
    const passes = Math.max(1, Math.min(3, Math.round((radius / shrink) / 2.5)));
    const spread = Math.max(0.35, (radius / shrink) / (2.4 * Math.sqrt(passes)));
    for (let pass = 0; pass < passes; pass += 1) for (const direction of [[spread / source.width, 0], [0, spread / source.height]]) {
      const next = this.take(source.width, source.height);
      this.use(this.program('blur', () => BLUR), { t: source.texture, step_: direction });
      this.draw(next);
      this.release(source);
      source = next;
    }
    return source;
  }

  /** Colour and effects over a picture. Returns { texture, width, height, borrowed }. */
  treat(input, item, width, height, resources) {
    const { gl } = this;
    const { look } = item;
    gl.disable(gl.BLEND);
    let current = input;
    const step = (name, fragment, uniforms) => {
      const target = this.take(width, height);
      this.use(typeof fragment === 'function' ? this.program(name, fragment) : fragment, uniforms);
      this.draw(target);
      if (current.borrowed) this.release(current.borrowed);
      current = { texture: target.texture, width, height, borrowed: target };
    };
    const lut = look.lut && resources.luts?.[look.lut.id];
    const cut = look.cutout ? resources.cutout?.(item) : null;
    const colour = LOOK_UNIFORMS.some(name => look[name]) || look.hue || look.hsl || look.wheels || look.curves || lut || look.chroma || cut;
    if (colour) {
      const uniforms = { t: current.texture, size: [width, height], source: [current.width, current.height], seed: Math.floor(item.local * 24) % 997, hue: look.hue, useBands: look.hsl ? 1 : 0, useCurves: look.curves ? 1 : 0,
        useWheels: look.wheels ? 1 : 0, lutAmount: lut ? look.lut.amount / 100 : 0, useKey: look.chroma ? 1 : 0, useCut: cut ? 1 : 0 };
      for (const name of LOOK_UNIFORMS) uniforms[name] = look[name] / 100;
      if (look.hsl) uniforms.band = { vec3s: new Float32Array(look.hsl.flat().map(value => value / 100)) };
      if (look.wheels) { uniforms.lift = wheelColor(look.wheels.lift); uniforms.gam = wheelColor(look.wheels.gamma); uniforms.gain = wheelColor(look.wheels.gain); }
      if (look.chroma) { uniforms.key = hexColor(look.chroma.color); uniforms.keyRange = [look.chroma.similarity / 100 * 0.6, look.chroma.smooth / 100 * 0.4, look.chroma.spill / 100]; }
      // Every sampler needs a texture of its own kind, even when unused.
      uniforms.curveMap = look.curves ? this.curveTexture(look.curves) : this.empty;
      uniforms.cutMap = cut ? this.upload(cut).texture : this.empty;
      uniforms.lutMap = { lut: lut ? this.lutTexture({ ...lut, id: look.lut.id }) : this.emptyLut };
      step('look', () => LOOK, uniforms);
    }
    const soften = radius => { const target = this.blur(current.texture, width, height, radius); if (current.borrowed) this.release(current.borrowed); current = { texture: target.texture, width: target.width, height: target.height, borrowed: target }; };
    if (look.blur > 0) soften((look.blur / 100) ** 1.5 * height * 0.09);
    if (!resources.noEffects) for (const effect of look.effects) {
      const { id } = effect;
      if (isOwn(id)) {
        const program = this.ownProgram(id);
        if (!program) continue;
        // Those shaders count the rows from below.
        const upright = this.take(width, height);
        this.use(this.program('copy', () => COPY), { t: current.texture, up: 1 }); this.draw(upright);
        step('', program, { t: current.texture, iChannel0: upright.texture, size: [width, height], a: effect.amount, time: item.local });
        this.release(upright);
        continue;
      }
      const soft = NEEDS_BLUR.has(id) ? this.blur(current.texture, width, height, height * 0.022) : null;
      step(`fx:${id}`, () => effectShader(id), { t: current.texture, b: soft?.texture || this.empty, size: [width, height], a: effect.amount, time: item.local });
      this.release(soft);
    }
    return current;
  }

  /** Put a picture on the accumulator. `place` = { cx, cy, w, h } in frame pixels. */
  put(accumulator, texture, item, place) {
    const { gl } = this;
    const mode = BLEND_NUMBER.get(item.blend) || 0;
    const [fw, fh] = [accumulator.width, accumulator.height];
    // Frame pixels grow downwards and so do the rows of every texture here.
    const deep = Boolean(item.pitch || item.yaw);
    const plane = planeOf({ ...place, rotation: item.rotation, pitch: item.pitch, yaw: item.yaw });
    const m = plane.map((value, index) => (index % 3 === 2 ? value : value * 2 / (index % 3 ? fh : fw) - plane[index - index % 3 + 2]));
    // Seen from the side the picture gets thin, so the smooth border needs more room.
    const room = deep ? 2 / Math.max(0.05, Math.abs(Math.cos(item.yaw * Math.PI / 180) * Math.cos(item.pitch * Math.PI / 180))) : 1;
    const uniforms = { m, deep: deep ? 1 : 0, grow: [2 * room / Math.max(1, place.w), 2 * room / Math.max(1, place.h)], t: texture, px: [place.w, place.h], frame: [fw, fh], flip: [item.flipH ? 1 : 0, item.flipV ? 1 : 0],
      crop: item.crop || [0, 0, 0, 0], opacity: item.opacity, mask: { int: 0 } };
    if (item.mask) {
      const { mask } = item;
      const pic = [place.w / item.scale, place.h / item.scale];
      Object.assign(uniforms, { mask: { int: MASK_NUMBER.get(mask.type) || 0 }, box: [mask.x / 100, mask.y / 100, mask.w / 100, mask.h / 100], shape: [mask.rotation * Math.PI / 180, mask.feather / 100 * Math.min(...pic) * 0.5, mask.invert ? 1 : 0], pic });
    }
    let backdrop = null;
    if (mode) {
      backdrop = this.take(fw, fh);
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, accumulator.buffer); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, backdrop.buffer);
      gl.blitFramebuffer(0, 0, fw, fh, 0, 0, fw, fh, gl.COLOR_BUFFER_BIT, gl.NEAREST);
      gl.disable(gl.BLEND);
      Object.assign(uniforms, { back: backdrop.texture, mode: { int: mode } });
    } else { gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); }
    this.use(this.program(mode ? 'place:blend' : 'place', () => placeShader(Boolean(mode)), VERTEX_PLACE), uniforms);
    this.draw(accumulator);
    gl.disable(gl.BLEND);
    this.release(backdrop);
  }

  drawItem(accumulator, item, resources, top) {
    const { width: fw, height: fh } = accumulator;
    if (item.type === 'adjust') {
      const copy = this.take(fw, fh);
      this.use(this.program('copy', () => COPY), { t: accumulator.texture, up: 0 });
      this.gl.disable(this.gl.BLEND);
      this.draw(copy);
      const treated = this.treat({ texture: copy.texture, width: fw, height: fh }, item, fw, fh, resources);
      // A layer with a mask can walk over the picture: position and size are of the mask.
      const mask = item.mask && { ...item.mask, x: item.mask.x + item.x, y: item.mask.y + item.y, w: item.mask.w * item.scale, h: item.mask.h * item.scale };
      if (top && mask) this.bounds.set(item.id, { cx: 0.5 + mask.x / 100, cy: 0.5 + mask.y / 100, w: mask.w / 100, h: mask.h / 100, rotation: mask.rotation, crop: [0, 0, 0, 0] });
      this.put(accumulator, treated.texture, { ...item, mask, scale: 1, rotation: 0, pitch: 0, yaw: 0, flipH: false, flipV: false }, { cx: fw / 2, cy: fh / 2, w: fw, h: fh });
      this.release(copy); this.release(treated.borrowed);
      return;
    }
    let entry; let natural;
    let inner = null;
    if (item.inner) {
      inner = this.take(fw, fh);
      this.clear(inner);
      this.drawLayers(inner, item.inner, resources, false);
      entry = { texture: inner.texture, width: fw, height: fh, mips: true, filter: this.gl.LINEAR };
      natural = [fw, fh];
    } else {
      const picture = resources.picture(item, fw, fh);
      if (!picture) return;
      entry = this.upload(picture);
      if (picture.natural) natural = picture.natural;
      else { const fit = Math.min(fw / picture.width, fh / picture.height); natural = [picture.width * fit, picture.height * fit];
        // Sizes are rounded: a difference under 1% would show as a dark line at the border.
        if (Math.abs(natural[0] / fw - 1) < 0.01 && Math.abs(natural[1] / fh - 1) < 0.01) natural = [fw, fh]; }
    }
    const place = { cx: fw / 2 + item.x / 100 * fw, cy: fh / 2 + item.y / 100 * fh, w: natural[0] * item.scale, h: natural[1] * item.scale };
    if (top) this.bounds.set(item.id, { cx: place.cx / fw, cy: place.cy / fh, w: place.w / fw, h: place.h / fh, rotation: item.rotation, pitch: item.pitch, yaw: item.yaw, crop: item.crop });
    if (!inner) this.minify(entry, place.w * Math.min(Math.abs(Math.cos(item.yaw * Math.PI / 180)), Math.abs(Math.cos(item.pitch * Math.PI / 180))) < entry.width * 0.55);
    let texture = entry.texture;
    let treated = null;
    if (!isPlain(item.look)) {
      // Work at the size it will be seen, never above the original.
      const step = Math.min(1, Math.max(0.1, Math.ceil(place.w / entry.width * 8) / 8));
      const cap = Math.min(1, 1.5 * Math.max(fw, fh) / Math.max(entry.width, entry.height) / step);
      treated = this.treat(entry, item, Math.max(2, Math.round(entry.width * step * cap)), Math.max(2, Math.round(entry.height * step * cap)), resources);
      texture = treated.texture;
    }
    if (item.main && top && resources.blurBackground && !item.rotation && !item.pitch && !item.yaw && (place.w < fw - 2 || place.h < fh - 2) && (item.type === 'video' || item.type === 'image')) {
      const cover = Math.max(fw / natural[0], fh / natural[1]) * 1.08;
      const soft = this.blur(texture, 320, Math.max(2, 320 * natural[1] / natural[0]), 14);
      this.put(accumulator, soft.texture, { rotation: 0, opacity: item.opacity * 0.85, flipH: item.flipH, flipV: item.flipV, blend: 'normal' }, { cx: fw / 2, cy: fh / 2, w: natural[0] * cover, h: natural[1] * cover });
      this.release(soft);
    }
    this.put(accumulator, texture, item, place);
    this.release(treated?.borrowed); this.release(inner);
  }

  drawLayers(accumulator, layers, resources, top) {
    for (const layer of layers) {
      if (!layer.transition) { this.drawItem(accumulator, layer, resources, top); continue; }
      const sides = [layer.from, layer.to].map(item => {
        const side = this.take(accumulator.width, accumulator.height);
        this.clear(side);
        this.drawItem(side, { ...item, blend: 'normal' }, resources, top);
        return side;
      });
      this.mixSides(accumulator, sides[0].texture, sides[1].texture, layer.transition, layer.share);
      sides.forEach(side => this.release(side));
    }
  }

  mixSides(target, from, to, id, share) {
    const { gl } = this;
    const mine = isOwn(id) && this.ownProgram(id);
    const known = TRANSITIONS.some(item => item[0] === id) ? id : 'fade';
    this.use(mine || this.program(`tr:${known}`, () => transitionShader(known)), { ta: from, tb: to, size: [target.width, target.height], p: share, e: ease('inout', share) });
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    this.draw(target);
    gl.disable(gl.BLEND);
  }

  /**
   * Compose one frame. `resources`: { picture(item, w, h), cutout(item), luts, background,
   * blurBackground, noEffects }. Returns the surface with the finished frame.
   */
  compose(layers, width, height, resources) {
    this.bounds.clear();
    const accumulator = this.take(width, height);
    this.clear(accumulator, [...hexColor(resources.background || '#000000'), 1]);
    this.drawLayers(accumulator, layers, resources, true);
    return accumulator;
  }

  /** Frame on the canvas. */
  show(layers, width, height, resources) {
    if (this.lost) return;
    if (this.canvas.width !== width || this.canvas.height !== height) { this.canvas.width = width; this.canvas.height = height; }
    const frame = this.compose(layers, width, height, resources);
    this.use(this.program('copy', () => COPY), { t: frame.texture, up: 1 });
    this.draw(null, width, height);
    this.sweep();
  }

  /** Frame as I420 bytes, ready for the encoder. `width` must be a multiple of 4. */
  read(layers, width, height, resources, bytes) {
    const { gl } = this;
    if (this.lost || gl.isContextLost()) throw new Error('A placa de vídeo parou de responder durante a exportação. Feche outros programas pesados e tente de novo.');
    const frame = this.compose(layers, width, height, resources);
    const packed = this.take(width / 4, height * 1.5);
    this.use(this.program('pack', () => TO_YUV), { t: frame.texture, size: [width, height] });
    gl.disable(gl.BLEND);
    this.draw(packed);
    gl.readPixels(0, 0, packed.width, packed.height, gl.RGBA, gl.UNSIGNED_BYTE, bytes);
    this.sweep();
    return bytes;
  }

  /** Frame as RGBA bytes, from the top row to the bottom one. */
  readPixels(layers, width, height, resources) {
    const { gl } = this;
    const frame = this.compose(layers, width, height, resources);
    gl.bindFramebuffer(gl.FRAMEBUFFER, frame.buffer);
    const bytes = new Uint8Array(width * height * 4);
    gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, bytes);
    this.sweep();
    return bytes;
  }

  /** Compile ahead of time, so playback does not stop when an effect appears. */
  warm(project) {
    const visit = clip => {
      clip.fx?.forEach(({ id }) => (isOwn(id) ? this.ownProgram(id) : EFFECTS.some(effect => effect[0] === id) && this.program(`fx:${id}`, () => effectShader(id))));
      if (clip.transition && isOwn(clip.transition.id)) this.ownProgram(clip.transition.id);
      else if (TRANSITIONS.some(item => item[0] === clip.transition?.id)) this.program(`tr:${clip.transition.id}`, () => transitionShader(clip.transition.id));
      clip.inner?.clips.forEach(visit);
    };
    project.clips.forEach(visit);
  }
}

export function hexColor(hex) {
  const value = parseInt(String(hex || '#000000').slice(1, 7), 16) || 0;
  return [(value >> 16) / 255, ((value >> 8) & 255) / 255, (value & 255) / 255];
}
