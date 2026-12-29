// The same montage in another shape of frame, for publishing in several places at once.
import { frameSize } from './project.js';

/** How the pictures enter the new frame. */
export const FITS = [['fill', 'Encher a tela'], ['follow', 'Acompanhar a pessoa'], ['blur', 'Inteiro, com fundo desfocado']];

const cover = (frame, media) => Math.max(frame.width / media.width, frame.height / media.height) / Math.min(frame.width / media.width, frame.height / media.height);
const scaled = (clip, factor) => (Math.abs(factor - 1) < 0.001 ? clip : { ...clip, p: { ...clip.p, scale: (clip.p?.scale ?? 100) * factor }, ...(clip.kf?.scale && { kf: { ...clip.kf, scale: clip.kf.scale.map(key => ({ ...key, v: key.v * factor })) } }) });

/** `fill`: enlarge what filled the old frame until it fills the new one. Small pictures on top stay as they are.
    `blur`: the whole picture over a blurred copy. `follow`: only the letters; who follows the person places the pictures. */
export function shaped(project, media, ratio, fit = 'fill') {
  const canvas = { ...project.canvas, ratio, ...(fit === 'blur' && { blurBackground: true }) };
  const [before, after] = [frameSize(project.canvas), frameSize(canvas)];
  const adapt = clip => {
    if (clip.inner) return { ...clip, inner: { ...clip.inner, clips: clip.inner.clips.map(adapt) } };
    // Letters keep the size in pixels: their measure is a share of the height, which changes with the shape.
    if (clip.text) return { ...clip, text: { ...clip.text, size: clip.text.size * before.height / after.height * (after.width < before.width ? Math.max(0.8, Math.min(1, after.width / before.height)) : 1) } };
    if (fit !== 'fill' || (clip.type !== 'video' && clip.type !== 'image')) return clip;
    const item = media.find(file => file.id === clip.mediaId);
    const scale = (clip.p?.scale ?? 100) / 100;
    if (!item?.width || scale < 0.75) return clip;
    const old = cover(before, item);
    return scaled(clip, cover(after, item) / (scale >= old * 0.98 ? old : 1));
  };
  return { ...project, canvas, clips: project.clips.map(adapt) };
}

/** `C:\\video.mp4` for 9:16 → `C:\\video 9x16.mp4` */
export const pathFor = (path, ratio) => path.replace(/(\.\w{2,4})?$/, extension => ` ${ratio.replace(':', 'x')}${extension}`);
