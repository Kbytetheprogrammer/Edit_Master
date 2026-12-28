function parseSrtTimestamp(value) {
  const match = String(value || '').trim().match(/^(\d+):(\d{2}):(\d{2})[,.](\d{1,3})$/);
  if (!match) return null;
  const [, hours, minutes, seconds, fraction] = match;
  return Number(hours) * 3600 + Number(minutes) * 60 + Number(seconds) + Number(fraction.padEnd(3, '0')) / 1000;
}

export function parseSrt(content, mediaId, createId = (() => `subtitle-${Math.random().toString(36).slice(2)}`)) {
  const normalized = String(content || '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').trim();
  if (!normalized) return [];

  const cues = [];
  const blocks = normalized.split(/\n\s*\n/);
  for (const block of blocks) {
    const lines = block.split('\n').map((line) => line.trimEnd());
    const timingIndex = lines.findIndex((line) => line.includes('-->'));
    if (timingIndex < 0) continue;
    const timing = lines[timingIndex].match(/(\d+:\d{2}:\d{2}[,.]\d{1,3})\s*-->\s*(\d+:\d{2}:\d{2}[,.]\d{1,3})/);
    if (!timing) continue;
    const start = parseSrtTimestamp(timing[1]);
    const end = parseSrtTimestamp(timing[2]);
    const text = lines.slice(timingIndex + 1).join('\n').trim();
    if (start === null || end === null || end <= start || !text) continue;
    cues.push({ id: createId(), mediaId, start, end, text, kind: 'subtitle' });
  }
  return cues.sort((left, right) => left.start - right.start);
}
