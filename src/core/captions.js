// Captions: SRT files, words from the transcription and their place in the montage.
import * as P from './project.js';
import { TEXT_STYLES } from './catalog.js';
import { clamp, durationOf, endOf, localAt, sourceAt } from './time.js';

const stamp = seconds => { const ms = Math.max(0, Math.round(seconds * 1000)); const pad = (value, size = 2) => String(value).padStart(size, '0'); return `${pad(Math.floor(ms / 3_600_000))}:${pad(Math.floor(ms / 60_000) % 60)}:${pad(Math.floor(ms / 1000) % 60)},${pad(ms % 1000, 3)}`; };
export const makeSrt = cues => cues.map((cue, index) => `${index + 1}\n${stamp(cue.start)} --> ${stamp(cue.end)}\n${cue.text.trim()}`).join('\n\n');

export const captionsOf = project => project.clips.filter(clip => clip.caption).sort((a, b) => a.start - b.start);
export const captionCues = (project, second = false) => captionsOf(project).map(clip => ({ id: clip.id, start: clip.start, end: endOf(clip), text: (second ? clip.text.second : clip.text.content) || '' })).filter(cue => cue.text);

/** Join words [{ w, s, e }] in comfortable captions. */
export function groupWords(words, { letters = 38, seconds = 3.5, pause = 0.55 } = {}) {
  const groups = [];
  for (const word of words) {
    const last = groups.at(-1);
    const text = last?.map(item => item.w).join(' ') || '';
    const breaks = !last || text.length + word.w.length + 1 > letters || word.e - last[0].s > seconds || word.s - last.at(-1).e > pause || /[.!?…]$/.test(last.at(-1).w);
    if (breaks) groups.push([word]); else last.push(word);
  }
  return groups.map((group, index) => ({ start: group[0].s, end: Math.max(group[0].s + 0.3, Math.min(group.at(-1).e + 0.15, groups[index + 1]?.[0].s ?? Infinity)), text: group.map(item => item.w).join(' '), words: group }));
}

/** Words of an SRT that has one word in each cue. */
export const wordsFromSrt = cues => cues.flatMap(cue => { const parts = cue.text.split(/\s+/).filter(Boolean); const step = (cue.end - cue.start) / parts.length; return parts.map((w, index) => ({ w, s: cue.start + index * step, e: cue.start + (index + 1) * step })); })
  .reduce((list, word) => { if (/^[.,!?…:;%]+$/.test(word.w) && list.length) { list.at(-1).w += word.w; list.at(-1).e = word.e; } else list.push(word); return list; }, []);

/** Without what Whisper writes for sounds, such as "[Music]" or "(upbeat music)", also when it comes one word at a time. */
export function onlySpeech(words) {
  const result = []; let closing = null; let held = [];
  for (const word of words) {
    if (/^♪/.test(word.w)) continue;
    if (!closing) { const mark = { '[': ']', '(': ')' }[word.w[0]]; if (!mark) { result.push(word); continue; } closing = mark; held = []; }
    held.push(word);
    if (word.w.replace(/[.,!?…]+$/, '').endsWith(closing)) closing = null;
    // A mark that never closes is speech.
    else if (held.length > 8) { result.push(...held); closing = null; }
  }
  return closing ? [...result, ...held] : result;
}

/** The clip's clock in the time of the original file, also for treated copies. */
export function originalClock(clip, mediaId) {
  if (clip.mediaId === mediaId) return { to: time => time, from: time => time };
  if (clip.original?.mediaId !== mediaId) return null;
  const { in: start, out: end, steps } = clip.original;
  return steps.reverse ? { to: time => end - time, from: time => end - time } : { to: time => start + time, from: time => time - start };
}

/** Caption clips for cues in the time of a file, in every place where the file appears. */
export function placeCues(project, mediaId, cues, style, place = { y: 36 }) {
  const result = [];
  for (const clip of project.clips) {
    const clock = clip.mediaId && !clip.muted ? originalClock(clip, mediaId) : null;
    if (!clock || clip.original?.steps.reverse) continue;
    const video = P.VISUAL.has(clip.type);
    if (!video && project.clips.some(other => P.VISUAL.has(other.type) && !other.muted && originalClock(other, mediaId))) continue;
    for (const cue of cues) {
      const [from, to] = [clamp(clock.from(cue.start), clip.in, clip.out), clamp(clock.from(cue.end), clip.in, clip.out)];
      if (to - from < 0.08) continue;
      const [start, end] = [clip.start + localAt(clip, from), clip.start + localAt(clip, to)];
      const at = time => clip.start + localAt(clip, clamp(clock.from(time), clip.in, clip.out)) - start;
      const base = P.textClip(cue.text, TEXT_STYLES[0]);
      result.push({ ...base, caption: true, start, out: end - start, p: { ...place }, text: { ...base.text, ...style, content: cue.text, second: cue.second, words: cue.words?.map(word => ({ s: at(word.s), e: at(word.e) })) } });
    }
  }
  return result.sort((a, b) => a.start - b.start);
}

/** Replace every caption over the clips of these files (or all of them) by the new ones. */
export function replaceCaptions(project, clips, mediaIds = null) {
  const files = mediaIds === null ? null : [mediaIds].flat();
  const areas = files && project.clips.filter(clip => clip.mediaId && files.some(id => originalClock(clip, id))).map(clip => [clip.start, endOf(clip)]);
  const old = captionsOf(project).filter(clip => { const middle = clip.start + durationOf(clip) / 2; return !areas || areas.some(([from, to]) => middle >= from && middle < to); });
  const gone = new Set(old.map(clip => clip.id));
  const track = old[0]?.track ?? captionsOf(project)[0]?.track ?? null;
  const next = { ...project, clips: project.clips.filter(clip => !gone.has(clip.id)) };
  if (!clips.length) return P.tidy(null, next);
  // One track of their own, above everything.
  const tracks = [...next.tracks];
  let id = track;
  if (!id || !tracks.some(item => item.id === id)) { id = P.uid(); const last = tracks.reduce((found, item, index) => (item.kind === 'visual' ? index : found), -1); tracks.splice(last + 1, 0, { id, kind: 'visual', locked: false, hidden: false, muted: false }); }
  return P.tidy(null, { ...next, tracks, clips: [...next.clips, ...clips.map(clip => ({ ...clip, track: id }))] });
}

/**
 * Captions of several files at once, { file: words }. File by file, a song would erase the captions of the
 * voice above it. The file with more words per second comes first, which is talk rather than singing; the
 * others only fill the time that is left.
 */
export function captionFiles(project, found, style, place) {
  const pace = (id, words) => words.length / Math.max(1, project.clips.reduce((sum, clip) => sum + (clip.mediaId && originalClock(clip, id) ? durationOf(clip) : 0), 0));
  const spoken = Object.entries(found).filter(([, words]) => words.length).sort((a, b) => pace(...b) - pace(...a));
  let made = [];
  for (const [id, words] of spoken) made = [...made, ...placeCues(project, id, groupWords(words), style, place).filter(clip => !made.some(other => Math.min(endOf(clip), endOf(other)) - Math.max(clip.start, other.start) > 0.02))];
  return { count: made.length, project: made.length ? replaceCaptions(project, made, spoken.map(([id]) => id)) : project };
}

/** Put a second language under the captions, matching by time. */
export function addSecondLanguage(project, cues) {
  return P.updateClips(project, captionsOf(project).map(clip => clip.id), clip => {
    const [start, end] = [clip.start, endOf(clip)];
    const found = cues.map(cue => ({ cue, shared: Math.min(end, cue.end) - Math.max(start, cue.start) })).filter(item => item.shared > 0.05 && item.shared >= Math.min(item.cue.end - item.cue.start, end - start) * 0.4);
    return found.length ? { text: { ...clip.text, second: found.map(item => item.cue.text.replace(/\s+/g, ' ')).join(' ') } } : {};
  });
}

/** Captions in the time of the files, as the AI Hub works with them. */
export function captionsBySource(project) {
  return captionsOf(project).flatMap(caption => {
    const middle = caption.start + durationOf(caption) / 2;
    const clip = project.clips.find(item => (item.type === 'video' || item.type === 'audio') && !item.original?.steps.reverse && middle >= item.start && middle < endOf(item));
    if (!clip) return [];
    const mediaId = clip.original?.mediaId || clip.mediaId;
    const clock = originalClock(clip, mediaId);
    const at = time => clock.to(sourceAt(clip, clamp(time - clip.start, 0, durationOf(clip))));
    return [{ id: caption.id, mediaId, start: at(caption.start), end: at(endOf(caption)), text: caption.text.content, kind: 'subtitle' }];
  });
}
