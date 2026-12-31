// Animations written in code, from the notes of the little JavaScript (codeWorld.js) to a picture.
import { cleanValues, drawingSpace } from '../core/codeClip.js';

let tools = null; let loading = null;
/** Open the little JavaScript once. It is only fetched when a project has such an animation. */
export const codeReady = () => (loading ||= (async () => {
  const [{ World, openWorlds, replay }, { default: file }] = await Promise.all([import('./codeWorld.js'), import('@jitl/quickjs-ng-wasmfile-release-sync/wasm?url')]);
  const answer = await fetch(file); if (!answer.ok) throw new Error('A parte que desenha as animações em código não abriu.');
  tools = { World, replay, module: await openWorlds(await answer.arrayBuffer()) };
})().catch(error => { loading = null; throw error; }));

let pen = null;
function measure(font, spacing, text) {
  pen ||= new OffscreenCanvas(1, 1).getContext('2d');
  pen.font = '10px sans-serif'; pen.font = font; pen.letterSpacing = spacing;
  const size = pen.measureText(text);
  return Object.fromEntries(['width', 'actualBoundingBoxAscent', 'actualBoundingBoxDescent', 'actualBoundingBoxLeft', 'actualBoundingBoxRight', 'fontBoundingBoxAscent', 'fontBoundingBoxDescent'].map(name => [name, size[name]]));
}

/** Loaded animations, by their code. The oldest ones leave. */
const worlds = new Map();
function worldOf(src, limit) {
  let slot = worlds.get(src);
  if (slot) { worlds.delete(src); worlds.set(src, slot); } else {
    slot = {};
    try { slot.world = new tools.World(tools.module, src, { measure, limit }); } catch (error) { slot.error = error; }
    worlds.set(src, slot);
    while (worlds.size > 12) { const [old, gone] = worlds.entries().next().value; gone.world?.close(); worlds.delete(old); }
  }
  if (slot.error) throw slot.error;
  return slot;
}
/** The settings that a piece of code declares, as they were written. */
export function declaredBy(src) { return worldOf(src, 1500).world.declared; }
export function logsOf(src) { return worlds.get(src)?.world?.logs.splice(0) || []; }
/** Forget one: the next time it starts from nothing. */
export function forgetWorld(src) { worlds.get(src)?.world?.close(); worlds.delete(src); }

const fitted = new WeakMap();
const valuesOf = code => { let list = fitted.get(code.values); if (!list) { list = cleanValues(code.params, code.values); fitted.set(code.values, list); } return list; };

/** The paper of one clip: used again on every frame. */
export class CodeSheet {
  constructor() { this.canvas = null; this.layers = []; }

  clean(slot, width, height) {
    let canvas = slot;
    if (!canvas || canvas.width !== width || canvas.height !== height) canvas = new OffscreenCanvas(width, height);
    const context = canvas.getContext('2d');
    context.reset();
    return [canvas, context];
  }

  /** Draw `code` as it is at `time`. Throws when the code has a problem. */
  draw(code, width, height, time, duration, limit = 1500) {
    const slot = worldOf(code.src, limit);
    if (slot.stopped) throw slot.stopped;
    const [w, h] = drawingSpace(width, height);
    let notes;
    try { notes = slot.world.frame({ width: w, height: h, time: Math.max(0, time), duration, values: valuesOf(code) }, limit); }
    // After running out of time or memory, asking again on every frame would freeze the program.
    catch (error) { slot.stopped = error; throw error; }
    const [canvas, context] = this.clean(this.canvas, width, height);
    this.canvas = canvas;
    tools.replay(notes, context, width / w, id => { const index = -2 - id; const [layer, pencil] = this.clean(this.layers[index], width, height); this.layers[index] = layer; return pencil; });
    return canvas;
  }
}
export const codeOpen = () => Boolean(tools);
