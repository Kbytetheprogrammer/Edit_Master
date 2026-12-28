/**
 * Convert a pointer position inside a timeline clip into an absolute timestamp
 * in the original media file. Clip start/end values are source-media times.
 */
export function mapClipPointerToSourceTime(clip, clientX, rectLeft, rectWidth) {
  if (!clip || !Number.isFinite(Number(clip.start))) return 0;
  const start = Math.max(0, Number(clip.start) || 0);
  const duration = Number(clip.duration);
  const end = Number.isFinite(Number(clip.end))
    ? Number(clip.end)
    : start + (Number.isFinite(duration) ? duration : 0);
  if (!Number.isFinite(clientX) || !Number.isFinite(rectLeft) || !Number.isFinite(rectWidth) || rectWidth <= 0 || end <= start) {
    return start;
  }
  const ratio = Math.min(1, Math.max(0, (clientX - rectLeft) / rectWidth));
  return start + (end - start) * ratio;
}

export function getClipPlaybackRange(clip, fallbackDuration = 0) {
  const start = Math.max(0, Number.isFinite(Number(clip?.start)) ? Number(clip.start) : 0);
  const rawEnd = Number(clip?.end);
  const duration = Number(clip?.duration);
  const end = Number.isFinite(rawEnd) && rawEnd > start
    ? rawEnd
    : start + (Number.isFinite(duration) && duration > 0 ? duration : Math.max(0, Number(fallbackDuration) || 0));
  return { start, end: Math.max(start, end) };
}

export function clampTimeToClip(time, clip, fallbackDuration = 0) {
  const value = Math.max(0, Number(time) || 0);
  const range = getClipPlaybackRange(clip, fallbackDuration);
  return Math.max(range.start, Math.min(range.end, value));
}

export function hasReachedClipEnd(time, clip, tolerance = 0.025, fallbackDuration = 0) {
  if (!clip) return false;
  const range = getClipPlaybackRange(clip, fallbackDuration);
  return range.end > range.start && Number(time) >= range.end - Math.max(0, tolerance);
}

/**
 * Split a media segment at an absolute source-media timestamp.
 * A clip's start/end values refer to the original media, not its timeline offset.
 */
export function splitTimelineClip(clip, sourceTime, createId) {
  if (!clip) {
    return { ok: false, reason: 'Selecione um clipe na timeline antes de dividir.' };
  }

  if (clip.durationPending) {
    return { ok: false, reason: 'Aguarde o Edit Master identificar a duração completa do arquivo antes de cortar.' };
  }

  const start = Number.isFinite(Number(clip.start)) ? Math.max(0, Number(clip.start)) : 0;
  const fallbackDuration = Number(clip.duration);
  const end = Number.isFinite(Number(clip.end))
    ? Number(clip.end)
    : start + (Number.isFinite(fallbackDuration) ? fallbackDuration : 0);
  const position = Number(sourceTime);
  const segmentDuration = end - start;
  const edgeTolerance = 0.05;

  if (!Number.isFinite(start) || !Number.isFinite(end) || segmentDuration <= 0) {
    return { ok: false, reason: 'A duração deste segmento não é válida.' };
  }

  if (!Number.isFinite(position) || position <= start + edgeTolerance || position >= end - edgeTolerance) {
    return {
      ok: false,
      reason: `Posicione o cursor dentro do segmento (${start.toFixed(2)}s–${end.toFixed(2)}s) para dividir. Clique no ponto desejado do clipe para posicionar o cursor.`,
    };
  }

  const leftDuration = position - start;
  const rightDuration = end - position;
  const left = {
    ...clip,
    clipId: createId(),
    duration: leftDuration,
    start,
    end: position,
    durationPending: false,
  };
  const right = {
    ...clip,
    clipId: createId(),
    duration: rightDuration,
    start: position,
    end,
    durationPending: false,
  };

  return { ok: true, left, right };
}

/** Playback speed that is really applied to a clip. Still images have none. */
export function getClipSpeed(clip) {
  if (!clip || clip.type === 'image') return 1;
  const speed = Number(clip.playbackSpeed ?? 1);
  return Number.isFinite(speed) ? Math.max(0.25, Math.min(2, speed)) : 1;
}

/** Seconds a clip occupies on the timeline (and in the MP4) after its speed. */
export function getRenderedDuration(clip) {
  const { start, end } = getClipPlaybackRange(clip);
  return (end - start) / getClipSpeed(clip);
}

/** Final length of the montage: the visual sequence rules, audio only fills in. */
export function getTimelineDuration(clips) {
  const list = Array.isArray(clips) ? clips : [];
  const sum = items => items.reduce((total, clip) => total + getRenderedDuration(clip), 0);
  const visual = list.filter(clip => clip.type !== 'audio');
  return visual.length ? sum(visual) : sum(list);
}

/** Give their real length to clips added before the media duration was known. */
export function resolvePendingClips(clips, durationByMediaId) {
  return (Array.isArray(clips) ? clips : []).map(clip => {
    const duration = Number(durationByMediaId.get(clip.mediaId)) || 0;
    if (!clip.durationPending || !Number.isFinite(duration) || duration <= 0) return clip;
    return { ...clip, duration, start: 0, end: duration, durationPending: false };
  });
}

const RULER_STEPS = [1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600];

/** Ruler marks drawn on the same pixel scale as the clips below them. */
export function getRulerTicks(totalSeconds, pixelsPerSecond, minGap = 64, maxTicks = 400) {
  const total = Math.max(0, Number(totalSeconds) || 0);
  const scale = Math.max(0.01, Number(pixelsPerSecond) || 0);
  const step = RULER_STEPS.find(value => value * scale >= minGap && total / value <= maxTicks) || RULER_STEPS.at(-1);
  return Array.from({ length: Math.floor(total / step) + 1 }, (_, index) => index * step);
}
