// Captions in another language. A sentence often spans several captions; translating each piece
// alone gives nonsense. The whole sentence goes to the translator with a mark around each
// piece, and the answer is cut again where the marks moved to.

const escape = text => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const unescape = text => text.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&');
const flat = text => String(text || '').replace(/\s+/g, ' ').trim();

/** Group captions in sentences: lists of indexes. */
export function sentences(cues, { pause = 0.8, pieces = 6, letters = 320 } = {}) {
  const groups = [];
  cues.forEach((cue, index) => {
    const text = flat(cue.text);
    if (!text) return;
    const group = groups.at(-1); const last = group && cues[group.at(-1)];
    const follows = last && !/[.!?…。！？]["”»)]*$/.test(flat(last.text)) && cue.start - last.end < pause && group.length < pieces && group.reduce((sum, item) => sum + flat(cues[item].text).length, text.length) < letters;
    if (follows) group.push(index); else groups.push([index]);
  });
  return groups;
}

export const markUp = texts => texts.map((text, index) => `<i id="${index}">${escape(flat(text))}</i>`).join(' ');

/** Cut a marked translation in `count` pieces, keeping the order of the words. */
export function cutMarked(html, count) {
  const words = []; let open = 0;
  for (const part of html.match(/<[^>]*>|[^<]+/g) || []) {
    const mark = /^<i id="(\d+)"/.exec(part);
    if (mark) open = Math.min(count - 1, Number(mark[1]));
    else if (part[0] !== '<') for (const word of unescape(part).split(/(?<=\s)/)) { if (word) words.push([word, open]); }
  }
  // Spaces belong to the word before them; pieces of one word stay together.
  const units = [];
  for (const [word, mark] of words) { const last = units.at(-1); if (last && !/\s$/.test(last[0])) last[0] += word; else if (word.trim()) units.push([word, mark]); else if (last) last[0] += word; }
  if (count === 1 || units.length < count) return count === 1 ? [flat(units.map(unit => unit[0]).join(''))] : units.map(unit => flat(unit[0])).concat(Array(Math.max(0, count - units.length)).fill(''));
  // best[k][n]: most words in the right piece when the first n words fill k + 1 pieces.
  const best = Array.from({ length: count }, () => Array(units.length + 1).fill(-Infinity)); const from = best.map(row => row.map(() => 0));
  const hits = Array.from({ length: count }, (_, piece) => { const sums = [0]; units.forEach(unit => sums.push(sums.at(-1) + (unit[1] === piece ? 1 : 0))); return sums; });
  for (let n = 1; n <= units.length; n += 1) best[0][n] = hits[0][n];
  for (let piece = 1; piece < count; piece += 1) for (let n = piece + 1; n <= units.length; n += 1) for (let cut = piece; cut < n; cut += 1) {
    const value = best[piece - 1][cut] + hits[piece][n] - hits[piece][cut];
    if (value > best[piece][n]) { best[piece][n] = value; from[piece][n] = cut; }
  }
  const pieces = []; let end = units.length;
  for (let piece = count - 1; piece >= 0; piece -= 1) { const start = piece ? from[piece][end] : 0; pieces.unshift(flat(units.slice(start, end).map(unit => unit[0]).join(''))); end = start; }
  return pieces;
}

/** Translate captions with `translate(html)`. Returns one text for each caption. */
export async function translateCues(cues, translate, report) {
  const result = cues.map(() => ''); const groups = sentences(cues);
  for (const [done, group] of groups.entries()) {
    const pieces = cutMarked(await translate(markUp(group.map(index => cues[index].text))), group.length);
    group.forEach((index, place) => { result[index] = pieces[place]; });
    report?.((done + 1) / groups.length);
  }
  return result;
}
