// Drawing of the cover of a video. The same function paints the preview and the file.
import { drawShape, drawSticker, drawText } from '../engine/drawing.js';

export const SHAPES_OF_COVER = [['16:9', 'YouTube', 1280, 720], ['9:16', 'Reels e Shorts', 1080, 1920], ['1:1', 'Quadrado', 1080, 1080], ['4:5', 'Retrato', 1080, 1350]];
const outline = (color, width) => ({ color, width }); const title = (style, place) => ({ kind: 'text', text: { bold: true, line: 104, width: 60, align: 'center', ...style }, rotation: 0, ...place });
/** Ready covers: how the picture is treated and where the title goes. */
export const RECIPES = [
  ['clean', 'Limpa', { blur: 0, light: 100, colour: 105, shade: 0, person: false }, title({ size: 15, color: '#ffffff', stroke: outline('#000000', 12), font: 'Impact', upper: true }, { x: 0.5, y: 0.8, width: 94 })],
  ['person', 'Pessoa em destaque', { blur: 35, light: 60, colour: 90, shade: 40, person: true, rim: 10, rimColor: '#ffffff' }, title({ size: 17, color: '#ffd60a', stroke: outline('#000000', 14), font: 'Impact', upper: true }, { x: 0.29, y: 0.3, aside: true })],
  ['vivid', 'Cores vivas', { blur: 0, light: 108, colour: 150, shade: 0, person: false }, title({ size: 13, color: '#111111', box: { color: '#ffd60a', opacity: 100, pad: 30, radius: 10 }, upper: true }, { x: 0.5, y: 0.82, rotation: -3 })],
  ['mystery', 'Suspense', { blur: 0, light: 62, colour: 45, shade: 85, person: false }, title({ size: 16, color: '#ffffff', box: { color: '#c81e1e', opacity: 100, pad: 24, radius: 0 }, font: 'Impact', upper: true }, { x: 0.5, y: 0.5, rotation: -2 })],
  ['neon', 'Neon', { blur: 12, light: 55, colour: 130, shade: 50, person: true, rim: 8, rimColor: '#ff2bd6' }, title({ size: 16, color: '#ffffff', shadow: { color: '#ff2bd6', blur: 70, x: 0, y: 0, opacity: 100 }, upper: true }, { x: 0.29, y: 0.28, aside: true })],
];

/** The silhouette of the person, from the mask (256×256, one byte in four), at the size of the picture. */
export function silhouette(mask, width, height) {
  const small = new OffscreenCanvas(mask.width, mask.height); const data = new ImageData(mask.width, mask.height);
  for (let at = 0; at < mask.pixels.length; at += 4) { const value = Math.min(1, Math.max(0, (mask.pixels[at] / 255 - 0.45) / 0.25)); data.data[at + 3] = value * value * (3 - 2 * value) * 255; }
  small.getContext('2d').putImageData(data, 0, 0);
  const full = new OffscreenCanvas(width, height); const context = full.getContext('2d'); context.imageSmoothingQuality = 'high'; context.drawImage(small, 0, 0, width, height);
  return full;
}
const tinted = (shape, color) => { const canvas = new OffscreenCanvas(shape.width, shape.height); const context = canvas.getContext('2d'); context.drawImage(shape, 0, 0); context.globalCompositeOperation = 'source-in'; context.fillStyle = color; context.fillRect(0, 0, shape.width, shape.height); return canvas; };

/**
 * Paint everything. `picture`: the frame of the video; `cut`: silhouette of the person or null;
 * `look`: { blur, light, colour, shade, person, rim, rimColor, zoom, x, y }; `items`: texts, stickers, arrows and images.
 * Returns the box of each item, in pixels, to know what was clicked.
 */
export function paintCover(context, { picture, cut, look, items }) {
  const { width, height } = context.canvas; const unit = Math.min(width, height) / 100;
  context.setTransform(1, 0, 0, 1, 0, 0); context.filter = 'none'; context.globalAlpha = 1; context.imageSmoothingQuality = 'high';
  context.fillStyle = '#101010'; context.fillRect(0, 0, width, height);
  if (picture) {
    const scale = Math.max(width / picture.width, height / picture.height) * (look.zoom || 100) / 100; const [w, h] = [picture.width * scale, picture.height * scale];
    const [left, top] = [(width - w) / 2 + (look.x || 0) / 100 * Math.max(0, w - width) / 2, (height - h) / 2 + (look.y || 0) / 100 * Math.max(0, h - height) / 2];
    // Blurring brings the border in, so the picture passes a little beyond it.
    const spare = look.blur / 100 * 8 * unit; context.filter = `${spare ? `blur(${spare / 2}px) ` : ''}brightness(${look.light}%) saturate(${look.colour}%)`;
    context.drawImage(picture, left - spare, top - spare, w + spare * 2, h + spare * 2); context.filter = 'none';
    if (look.shade) { const veil = context.createRadialGradient(width / 2, height / 2, Math.min(width, height) * 0.25, width / 2, height / 2, Math.hypot(width, height) / 2); veil.addColorStop(0, 'rgba(0,0,0,0)'); veil.addColorStop(1, `rgba(0,0,0,${look.shade / 100})`); context.fillStyle = veil; context.fillRect(0, 0, width, height); }
    if (look.person && cut) {
      if (look.rim) { const rim = tinted(cut, look.rimColor || '#ffffff'); const reach = look.rim / 100 * 8 * unit; for (let step = 0; step < 32; step += 1) { const angle = step / 32 * Math.PI * 2; context.drawImage(rim, left + Math.cos(angle) * reach, top + Math.sin(angle) * reach, w, h); } }
      const person = new OffscreenCanvas(cut.width, cut.height); const own = person.getContext('2d'); own.drawImage(cut, 0, 0); own.globalCompositeOperation = 'source-in'; own.drawImage(picture, 0, 0, cut.width, cut.height);
      context.filter = 'contrast(106%) saturate(112%)'; context.drawImage(person, left, top, w, h); context.filter = 'none';
    }
  }
  const frame = { width, height: Math.min(width, height) };
  return items.map(item => {
    // Letters are measured by the shorter side, so a tall cover does not get giant ones.
    const drawn = item.kind === 'text' ? drawText({ ...item.text, width: item.width || item.text.width }, frame, 1, { active: -1, letters: Infinity, words: Infinity }) : item.kind === 'sticker' ? drawSticker(item.symbol, frame, item.size / 24)
      : item.kind === 'shape' ? drawShape({ kind: item.shape, color: item.color, stroke: { color: '#ffffff', width: 6 }, w: item.size * 1.8, h: item.size }, frame, 1) : { canvas: item.image, width: item.image.width * item.size / 100 * frame.height / item.image.height, height: item.size / 100 * frame.height };
    context.save(); context.translate(item.x * width, item.y * height); context.rotate((item.rotation || 0) * Math.PI / 180); context.drawImage(drawn.canvas, -drawn.width / 2, -drawn.height / 2, drawn.width, drawn.height); context.restore();
    return { id: item.id, x: item.x * width, y: item.y * height, w: drawn.width, h: drawn.height, rotation: item.rotation || 0 };
  });
}

/** JPG as good as possible under a limit: YouTube refuses covers above 2 MB. */
export async function pack(canvas, type, limit = 2_000_000) {
  if (type === 'png') return canvas.convertToBlob({ type: 'image/png' });
  let blob;
  for (const quality of [0.95, 0.9, 0.82, 0.72, 0.6]) { blob = await canvas.convertToBlob({ type: 'image/jpeg', quality }); if (blob.size < limit) break; }
  return blob;
}
