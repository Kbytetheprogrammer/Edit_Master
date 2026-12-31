// Animations written in code: trying them before they enter a project, and the clips they become.
import { cleanCode, cleanParams, cleanValues } from '../core/codeClip.js';
import * as P from '../core/project.js';
import { CodeSheet, codeReady, declaredBy, forgetWorld, logsOf } from '../engine/codeClips.js';
import { bundledFonts } from '../engine/fonts.js';

const SIZE = [960, 540];
/** Over this, in milliseconds for each frame, the monitor starts to skip frames. */
const HEAVY = 25;
const light = picture => { const small = new OffscreenCanvas(64, 36); const pen = small.getContext('2d', { willReadFrequently: true }); pen.drawImage(picture, 0, 0, 64, 36); return pen.getImageData(0, 0, 64, 36).data; };

/**
 * Draw a few moments apart from the monitor. Gives the checked code with its settings, how long a
 * frame takes, what the code printed and what deserves a warning. Throws when it does not work.
 */
export async function tryCode(src, { values = {}, seconds = 5, frame = SIZE } = {}) {
  await Promise.all([codeReady(), bundledFonts()]);
  forgetWorld(src);
  try {
    const params = cleanParams(declaredBy(src));
    const code = cleanCode({ src, params, values });
    if (!code) throw new Error('O código está vazio ou é grande demais.');
    const [width, height] = frame; const sheet = new CodeSheet(); const pictures = []; let spent = 0;
    for (const share of [0, 0.06, 0.3, 0.5, 0.75, 0.97]) {
      const began = performance.now(); const picture = light(sheet.draw(code, width, height, share * seconds, seconds)); const took = performance.now() - began;
      // The first one also loads fonts and compiles.
      if (pictures.length) spent = Math.max(spent, took);
      pictures.push(picture);
    }
    const again = light(sheet.draw(code, width, height, 0.5 * seconds, seconds));
    const warnings = [];
    if (pictures.every(picture => !picture.some((value, index) => index % 4 === 3 && value > 0))) warnings.push('blank');
    else if (pictures.every(picture => picture.every((value, index) => Math.abs(value - pictures[0][index]) < 3))) warnings.push('still');
    // Going back on the timeline must show the same picture, or the export would differ from the monitor.
    if (again.some((value, index) => Math.abs(value - pictures[3][index]) > 40)) warnings.push('memory');
    if (spent > HEAVY) warnings.push('heavy');
    return { code, milliseconds: Math.round(spent * 10) / 10, warnings, logs: logsOf(src) };
  } finally { forgetWorld(src); }
}

/** The same animation with other code: the settings that still exist keep what was chosen. */
export const withCode = (clip, code) => ({ code: { ...code, ...(clip.code.length && { length: clip.code.length }), values: cleanValues(code.params, { ...code.values, ...clip.code.values }) } });
export const newAnimation = ({ name, animation, seconds = 5 }) => P.newClip('code', { name, out: seconds, code: cleanCode(animation) });

let sheet = null;
/** One moment of an animation on a small canvas, for the library. Returns false while the engine opens. */
export async function sketch(canvas, animation, seconds, share = 0.55) {
  await codeReady();
  sheet ||= new CodeSheet();
  const picture = sheet.draw(animation, 160, 90, share * seconds, seconds);
  if (canvas.width !== 160) { canvas.width = 160; canvas.height = 90; }
  const pen = canvas.getContext('2d'); pen.clearRect(0, 0, 160, 90); pen.drawImage(picture, 0, 0);
}
