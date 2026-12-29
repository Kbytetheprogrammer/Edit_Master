// The person's brand on a montage: logo over everything, opening and ending, colours and font. Pure functions.
import { captionsOf } from './captions.js';
import { PICTURE, addClips, clipFromMedia, contentEnd, frameSize, removeClips, updateClips } from './project.js';
import { endOf } from './time.js';

export const EMPTY_BRAND = { logo: '', corner: 'tr', size: 12, opacity: 100, colors: [], font: '', opening: '', closing: '' };
export const CORNERS = [['tl', 'Em cima, à esquerda'], ['tr', 'Em cima, à direita'], ['bl', 'Embaixo, à esquerda'], ['br', 'Embaixo, à direita']];

/** A brand read from the disk, with only what makes sense. */
export function cleanBrand(raw) {
  const brand = { ...EMPTY_BRAND };
  for (const name of ['logo', 'font', 'opening', 'closing']) if (typeof raw?.[name] === 'string') brand[name] = raw[name].slice(0, 1000);
  if (CORNERS.some(([id]) => id === raw?.corner)) brand.corner = raw.corner;
  if (raw?.size >= 3 && raw.size <= 60) brand.size = raw.size;
  if (raw?.opacity >= 5 && raw.opacity <= 100) brand.opacity = raw.opacity;
  if (Array.isArray(raw?.colors)) brand.colors = raw.colors.filter(color => /^#[0-9a-f]{6}$/i.test(color)).slice(0, 6);
  return brand;
}

/** Size and place of the logo: `size` is its share of the longer side it touches, away from the border. */
export function logoPlace(brand, media, canvas) {
  const frame = frameSize(canvas); const fit = Math.min(frame.width / media.width, frame.height / media.height);
  // In a tall frame the same share of the width would be tiny.
  const wanted = brand.size / 100 * Math.max(frame.width, frame.height * 0.7) * Math.min(1, Math.sqrt(media.width / media.height));
  const scale = wanted / (media.width * fit); const [w, h] = [media.width * fit * scale / frame.width * 100, media.height * fit * scale / frame.height * 100];
  const gap = [0.035 * Math.min(frame.width, frame.height) / frame.width * 100, 0.035 * Math.min(frame.width, frame.height) / frame.height * 100];
  return { scale: scale * 100, x: (brand.corner.endsWith('l') ? -1 : 1) * (50 - w / 2 - gap[0]), y: (brand.corner.startsWith('t') ? -1 : 1) * (50 - h / 2 - gap[1]), opacity: brand.opacity };
}

/** `files`: the media of each part, already imported. What was there from the brand is replaced. */
export function dress(project, brand, files, { logo = false, ends = false, texts = false } = { logo: true, ends: true, texts: true }) {
  let next = project;
  const drop = part => { const ids = next.clips.filter(clip => clip.brand === part).map(clip => clip.id); if (ids.length) next = removeClips(next, ids, { ripple: part !== 'logo' }); };
  const put = (part, time) => {
    const clip = { ...clipFromMedia(files[part]), brand: part }; if (files[part].type === 'image') clip.out = 3;
    next = addClips(next, [clip], { time });
  };
  if (ends) {
    if (files.opening) { drop('opening'); put('opening', 0); }
    if (files.closing) { drop('closing'); put('closing', contentEnd(next)); }
  }
  if (texts) {
    const [first, second] = brand.colors; const captions = new Set(captionsOf(next).map(clip => clip.id));
    const dressed = (text, caption) => ({
      ...text, ...(brand.font && { font: brand.font }),
      // White letters inside a coloured box stay readable: the colour goes to the box.
      ...(first && !caption && (text.box ? { box: { ...text.box, color: first } } : { color: first })),
      ...(text.mark && (caption ? first : second) && { mark: { ...text.mark, color: caption ? first : second } }),
    });
    next = updateClips(next, next.clips.filter(clip => clip.text).map(clip => clip.id), clip => ({ text: dressed(clip.text, captions.has(clip.id)) }));
    if (next.captionLook) next = { ...next, captionLook: dressed(next.captionLook, true) };
  }
  if (logo && files.logo) {
    drop('logo');
    const inside = next.clips.filter(clip => PICTURE.has(clip.type)); const opening = inside.find(clip => clip.brand === 'opening'); const closing = inside.find(clip => clip.brand === 'closing');
    const from = opening ? endOf(opening) : 0; const to = closing ? closing.start : contentEnd(next);
    if (to - from > 0.1) next = addClips(next, [{ ...clipFromMedia(files.logo), brand: 'logo', out: to - from, p: logoPlace(brand, files.logo, next.canvas) }], { time: from, trackId: 'new' });
  }
  return next;
}
