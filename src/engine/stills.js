// Images and animated GIFs.
import { fileUrl } from '../api.js';

const MAX = 4096;
const cache = new Map();

async function open(item) {
  const blob = await (await fetch(fileUrl(item.path))).blob();
  if (/\.(gif|webp|png)$/i.test(item.path) && typeof ImageDecoder !== 'undefined') {
    const type = `image/${item.path.split('.').pop().toLowerCase()}`;
    const decoder = new ImageDecoder({ data: await blob.arrayBuffer(), type });
    await decoder.completed; await decoder.tracks.ready;
    const count = decoder.tracks.selectedTrack.frameCount;
    if (count > 1) {
      const ends = [];
      let total = 0;
      for (let index = 0; index < count; index += 1) { const { image } = await decoder.decode({ frameIndex: index }); total += (image.duration || 100000) / 1e6; ends.push(total); image.close(); }
      return { decoder, ends, total, current: -1 };
    }
    decoder.close();
  }
  const bitmap = await createImageBitmap(blob, { imageOrientation: 'from-image' });
  const shrink = Math.min(1, MAX / Math.max(bitmap.width, bitmap.height));
  if (shrink === 1) return { bitmap };
  const smaller = await createImageBitmap(bitmap, { resizeWidth: Math.round(bitmap.width * shrink), resizeHeight: Math.round(bitmap.height * shrink), resizeQuality: 'high' });
  bitmap.close();
  return { bitmap: smaller };
}

/** Length and size of an animated picture, for the format that the probe cannot read (WebP). `duration` 0 when it does not move. */
export async function animationOf(path) {
  try {
    const { decoder, bitmap, total } = await open({ path }); if (bitmap) { const size = { width: bitmap.width, height: bitmap.height, duration: 0 }; bitmap.close(); return size; }
    const { image } = await decoder.decode({ frameIndex: 0 }); const size = { width: image.displayWidth, height: image.displayHeight, duration: total }; image.close(); decoder.close(); return size;
  } catch { return { width: 0, height: 0, duration: 0 }; }
}

async function animate(entry, item, clock) {
  const at = clock % entry.total;
  const index = Math.max(0, entry.ends.findIndex(end => at < end));
  if (entry.current === index) return;
  const { image } = await entry.decoder.decode({ frameIndex: index });
  const bitmap = await createImageBitmap(image);
  image.close(); entry.bitmap?.close(); entry.bitmap = bitmap; entry.current = index;
}

/** The picture as it is now, or null while it loads. `onReady` is called when something new arrives. */
export function stillPicture(item, clock, onReady) {
  let slot = cache.get(item.path);
  if (!slot) {
    slot = {};
    cache.set(item.path, slot);
    slot.loading = open(item).then(entry => { slot.entry = entry; }).catch(error => { slot.error = error; }).finally(() => onReady?.());
    if (cache.size > 80) cache.delete(cache.keys().next().value);
  }
  const { entry } = slot;
  if (!entry) return null;
  if (entry.decoder && !slot.busy) {
    const before = entry.current;
    slot.busy = animate(entry, item, clock).catch(() => {}).finally(() => { slot.busy = null; if (entry.current !== before) onReady?.(); });
  }
  return entry.bitmap ? { key: `i:${item.path}`, version: entry.current ?? 0, image: entry.bitmap, width: entry.bitmap.width, height: entry.bitmap.height } : null;
}

/** Same, waiting until the exact frame is ready. For the export. */
export async function stillPictureReady(item, clock) {
  stillPicture(item, clock);
  const slot = cache.get(item.path);
  await slot.loading;
  if (slot.error) throw new Error(`Não foi possível abrir a imagem “${item.name}”.`);
  if (slot.busy) await slot.busy;
  if (slot.entry.decoder) await animate(slot.entry, item, clock);
  return stillPicture(item, clock);
}
