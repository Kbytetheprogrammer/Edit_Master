// Before an imported shader enters the library it draws a few small pictures apart from the
// monitor. A mistake or an endless loop is found here.
import { registerOwn, forgetOwn, isOwn } from '../core/own.js';
import { Renderer } from '../engine/renderer.js';
import { ownShader } from '../engine/ownShaders.js';

export function tryShader(item) {
  const known = isOwn(item.id);
  if (!known) registerOwn(item, { visiting: true });
  const renderer = new Renderer(new OffscreenCanvas(16, 16));
  const { gl } = renderer;
  try {
    let program;
    try { program = renderer.program('teste', () => ownShader(item.id)); }
    catch (error) { throw new Error(/ERROR/.test(error.message) ? `O código deste arquivo tem um erro: ${error.message.replace(/^[^]*?ERROR:\s*/, '').split('\n')[0]}` : error.message); }
    const pixel = new Uint8Array(4);
    for (const [size, limit] of [[8, 1500], [160, 1500]]) {
      const target = renderer.take(size, size);
      const began = performance.now();
      for (const share of [0.1, 0.5, 0.9]) { renderer.use(program, { ta: renderer.empty, tb: renderer.empty, t: renderer.empty, iChannel0: renderer.empty, size: [size, size], p: share, a: 1, time: share }); renderer.draw(target); }
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
      if (gl.isContextLost() || performance.now() - began > limit) throw new Error('Este arquivo é pesado demais para usar em um vídeo.');
      renderer.release(target);
    }
  } finally { renderer.dispose(); if (!known) forgetOwn(item.id); }
}
