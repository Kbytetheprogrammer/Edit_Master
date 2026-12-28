const VISUAL_TYPES = new Set(['video', 'image']);
const CLIP_TYPES = new Set(['video', 'image', 'audio']);

/** Build a validated native MP4 render request without temporary drag/drop files. */
export function createExportRequest(media = [], clips = [], ffmpegPath, outputPath, options = {}, subtitles = []) {
  if (!String(ffmpegPath || '').trim()) return { ok: false, reason: 'Selecione um ffmpeg.exe antes de exportar.' };
  if (!String(outputPath || '').toLowerCase().endsWith('.mp4')) return { ok: false, reason: 'Escolha um destino com extensão .mp4.' };
  if (!Array.isArray(clips) || !clips.length) return { ok: false, reason: 'A timeline está vazia.' };

  const mediaById = new Map((Array.isArray(media) ? media : []).map(item => [item.id, item]));
  const usedIds = [...new Set(clips.map(clip => clip.mediaId))];
  const usedMedia = [];
  for (const id of usedIds) {
    const item = mediaById.get(id);
    if (!item) return { ok: false, reason: `A mídia ${id || '(sem ID)'} não está na biblioteca do projeto.` };
    if (!item.sourcePath) return { ok: false, reason: `A mídia “${item.name}” não tem caminho permanente. Reimporte pelo seletor nativo do Windows.` };
    if (item.missing) return { ok: false, reason: `O arquivo da mídia “${item.name}” não foi encontrado. Use Localizar arquivo na biblioteca antes de exportar.` };
    usedMedia.push({ id: item.id, sourcePath: item.sourcePath });
  }

  // Only cues that are visible inside a rendered segment reach the MP4.
  const cueIsVisible = cue => clips.some(clip => VISUAL_TYPES.has(clip.type) && clip.mediaId === cue.mediaId
    && Number(cue.start) < Number(clip.end) && Number(cue.end) > Number(clip.start));
  const visualMediaIds = new Set(clips.filter(clip => VISUAL_TYPES.has(clip.type)).map(clip => clip.mediaId));
  const exportSubtitles = [];
  for (const cue of Array.isArray(subtitles) ? subtitles : []) {
    if (!cue || !visualMediaIds.has(cue.mediaId)) continue;
    const start = Number(cue.start);
    const end = Number(cue.end);
    if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end <= start || !String(cue.text || '').trim()) {
      return { ok: false, reason: 'Uma das legendas ou títulos tem texto ou intervalo de tempo inválido.' };
    }
    if (cueIsVisible(cue)) exportSubtitles.push(cue);
  }

  const visualClips = clips.filter(clip => VISUAL_TYPES.has(clip.type));
  if (!visualClips.length) return { ok: false, reason: 'Adicione pelo menos um vídeo ou uma imagem à timeline antes de exportar.' };
  for (const clip of clips) {
    if (!CLIP_TYPES.has(clip.type)) return { ok: false, reason: `O tipo de mídia “${clip.type}” ainda não pode ser exportado.` };
    const duration = Number(clip.duration) || 0;
    const start = Number(clip.start) || 0;
    const end = Number(clip.end) || 0;
    if (clip.durationPending) {
      return { ok: false, reason: `A duração de “${clip.name || 'sem nome'}” ainda não foi identificada. Aguarde alguns segundos e tente exportar novamente.` };
    }
    // start/end are positions in the original file. After a split, duration is
    // the length of the segment, so the second half legitimately ends past it.
    const mediaDuration = clip.type === 'image' ? 0 : Number(mediaById.get(clip.mediaId)?.duration) || 0;
    if (!Number.isFinite(duration) || !Number.isFinite(start) || !Number.isFinite(end) || duration <= 0 || start < 0
      || end - start <= 0.05 || end - start > duration + 0.05 || (mediaDuration > 0 && end > mediaDuration + 0.05)) {
      return { ok: false, reason: `O segmento “${clip.name || 'sem nome'}” tem duração inválida.` };
    }
  }

  return {
    ok: true,
    request: {
      ffmpegPath: String(ffmpegPath),
      outputPath: String(outputPath),
      media: usedMedia,
      subtitles: exportSubtitles.map((cue, index) => ({
        id: String(cue.id || `cue-${index + 1}`),
        mediaId: String(cue.mediaId),
        start: Number(cue.start),
        end: Number(cue.end),
        text: String(cue.text).slice(0, 5000),
        kind: cue.kind === 'title' ? 'title' : 'subtitle',
      })),
      clips: clips.map(clip => ({
        mediaId: clip.mediaId,
        type: clip.type,
        duration: Number(clip.duration) || 0,
        start: Number(clip.start) || 0,
        end: Number(clip.end) || 0,
        audioGain: clip.audioGain,
        audioFadeIn: clip.audioFadeIn,
        audioFadeOut: clip.audioFadeOut,
        audioMuted: clip.audioMuted,
        playbackSpeed: clip.playbackSpeed,
        colorBrightness: clip.colorBrightness,
        colorContrast: clip.colorContrast,
        colorSaturation: clip.colorSaturation,
        colorWarmth: clip.colorWarmth,
        overlayX: clip.overlayX,
        overlayY: clip.overlayY,
        overlayScale: clip.overlayScale,
        overlayOpacity: clip.overlayOpacity,
        overlayRotation: clip.overlayRotation,
        keyframes: VISUAL_TYPES.has(clip.type) && Array.isArray(clip.keyframes) ? clip.keyframes : [],
      })),
      width: Number(options.width) || 1920,
      height: Number(options.height) || 1080,
      fps: Number(options.fps) || 60,
      crf: Number(options.crf) || 20,
    },
  };
}
