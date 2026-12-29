// Stretches of a long video that work alone as a short one. Only counts on what was said: no
// model and no internet, so it suggests and the person chooses. Pure functions.
import { originalClock } from './captions.js';
import { trackOf } from './project.js';
import { clamp, localAt } from './time.js';

export const LENGTHS = { short: [10, 30], medium: [20, 60], long: [45, 90] };

/** The words of the montage in the time of the timeline: [{ w, s, e, mediaId, at (in the file) }]. */
export function spokenWords(project) {
  const seen = new Set();
  return project.clips.filter(clip => (clip.type === 'video' || clip.type === 'audio') && !clip.muted && !trackOf(project, clip)?.muted && !clip.original?.steps.reverse && clip.freeze === undefined)
    .flatMap(clip => {
      const id = clip.original?.mediaId || clip.mediaId; const clock = originalClock(clip, id); const at = time => clip.start + localAt(clip, clamp(clock.from(time), clip.in, clip.out));
      return (project.words[id] || []).filter(word => { const middle = clock.from((word.s + word.e) / 2); return middle > clip.in && middle < clip.out; }).map(word => ({ w: word.w, s: at(word.s), e: at(word.e), mediaId: clip.mediaId, at: clock.from(word.s) }));
    })
    // The sound taken out of a video says the same words at the same time.
    .filter(word => { const key = `${word.w}:${word.s.toFixed(1)}`; if (seen.has(key)) return false; seen.add(key); return true; }).sort((a, b) => a.s - b.s);
}

/** Sentences: they end at a full stop, or where the person stopped to breathe. */
export function sentences(words) {
  const list = [];
  for (const word of words) {
    const last = list.at(-1);
    if (!last || word.s - last.at(-1).e > 0.7 || /[.!?…]["”']?$/.test(last.at(-1).w) || word.e - last[0].s > 14) list.push([word]); else last.push(word);
  }
  return list.map(group => ({ from: group[0].s, to: group.at(-1).e, words: group, text: group.map(word => word.w).join(' ') }));
}

const plain = text => text.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');
const HOOK = new RegExp(`\\b(?:${[
  'segredo', 'nunca', 'ninguem', 'erro', 'errado', 'errada', 'melhor', 'pior', 'verdade', 'mentira', 'descobri', 'dica', 'truque', 'incrivel', 'absurdo', 'cuidado', 'atencao', 'imagina', 'imagine', 'voce sabia', 'sabia que', 'por que', 'como fazer', 'aprendi', 'dinheiro', 'medo', 'surpresa', 'olha isso', 'na hora', 'mudou', 'importante',
  'secret', 'never', 'nobody', 'mistake', 'wrong', 'best', 'worst', 'truth', 'lie', 'tip', 'trick', 'amazing', 'crazy', 'careful', 'did you know', 'how to', 'learned', 'money', 'afraid', 'surprise', 'changed', 'important',
  'secreto', 'nunca', 'nadie', 'mejor', 'peor', 'verdad', 'mentira', 'descubri', 'consejo', 'truco', 'increible', 'sabias que', 'por que', 'aprendi', 'dinero', 'miedo', 'sorpresa', 'cambio',
].join('|')})\\b`, 'g');
const LOOSE_START = /^(?:e|mas|entao|ai|porque|dai|tambem|ou|and|but|so|because|also|or|y|pero|entonces|porque|tambien|o)\b/;
const LAUGH = /\b(?:k{3,}|(?:ha){2,}|risos|laughs|jaja\w*)\b/;

/**
 * The best stretches, from the most to the least promising: [{ from, to, title, reasons, score }].
 * `loud(from, to)` answers how loud the speech is compared with the whole video (1 = the same).
 */
export function suggestCuts(words, { range = LENGTHS.medium, count = 8, loud = () => 1 } = {}) {
  const list = sentences(words); const [low, high] = range;
  if (!list.length) return [];
  const pace = words.length / Math.max(1, list.reduce((sum, item) => sum + item.to - item.from, 0));
  const found = [];
  for (let first = 0; first < list.length; first += 1) {
    const opening = plain(list[first].text); const asks = /\?/.test(list[first].text); const hooks = (opening.match(HOOK) || []).length; const number = /\d/.test(opening);
    let best = null;
    for (let last = first; last < list.length && list[last].to - list[first].from <= high; last += 1) {
      const [from, to] = [list[first].from, list[last].to]; const length = to - from;
      if (length < low) continue;
      const part = list.slice(first, last + 1); const said = part.reduce((sum, item) => sum + item.words.length, 0); const speaking = part.reduce((sum, item) => sum + item.to - item.from, 0);
      const inside = part.slice(1).reduce((sum, item) => sum + (plain(item.text).match(HOOK) || []).length + (/[?!]/.test(item.text) ? 0.5 : 0), 0) / length * 20;
      const quick = said / speaking / pace; const quiet = 1 - speaking / length; const force = loud(from, to);
      const closes = /[.!?…]["”']?$/.test(list[last].text) || !list[last + 1] || list[last + 1].from - to > 0.9;
      const laughs = LAUGH.test(plain(part.map(item => item.text).join(' ')));
      const score = (asks ? 1.6 : 0) + Math.min(2, hooks) * 1.1 + (number ? 0.5 : 0) - (LOOSE_START.test(opening) ? 1 : 0) + Math.min(1.6, inside * 0.6) + clamp((quick - 1) * 2, -0.8, 0.8) - quiet * 3 + clamp((force - 1) * 2, -0.6, 1) + (closes ? 0.7 : -0.7) + (laughs ? 0.8 : 0) + (list[first].words.length < 3 ? -0.4 : 0) - Math.abs(length - (low + high) / 2) / (high - low) * 0.5;
      if (!best || score > best.score) {
        const reasons = [asks && 'question', hooks && 'hook', number && 'number', laughs && 'laugh', inside > 1 && 'rich', force > 1.15 && 'loud', quick > 1.12 && 'quick', closes && 'closes'].filter(Boolean);
        best = { from, to, score, reasons: reasons.slice(0, 3), title: list[first].text.length > 90 ? `${list[first].text.slice(0, 88).trimEnd()}…` : list[first].text };
      }
    }
    if (best) found.push(best);
  }
  const chosen = [];
  for (const item of found.sort((a, b) => b.score - a.score)) {
    // Two suggestions with much in common would be the same video twice.
    if (chosen.every(other => Math.min(item.to, other.to) - Math.max(item.from, other.from) < 0.25 * Math.min(item.to - item.from, other.to - other.from))) chosen.push(item);
    if (chosen.length === count) break;
  }
  const end = words.at(-1).e + 0.3;
  return chosen.map(item => {
    // Never eats a neighbour word, but leaves the air of the first and the last one.
    const before = words.filter(word => word.e <= item.from + 1e-6).at(-1)?.e ?? 0; const after = words.find(word => word.s >= item.to - 1e-6)?.s ?? end;
    return { ...item, from: Math.max(0, item.from - Math.min(0.15, (item.from - before) / 2)), to: item.to + Math.min(0.3, Math.max(0, after - item.to) / 2) };
  });
}
