// Hesitations in what was said: “é…”, “hum”, and a small word said twice.

const SOUNDS = /^(?:h+[uú]+m+|h*m{2,}|hm+|ã+h*n*|a+h+n+|an{2,}|h+[ãa]+n*|e+h+n*|u+h+m*|[aã]+h{2,})$/;
const OWN = { en: /^(?:u+m+|e+r+m*|u+h+)$/, es: /^(?:e+h*m+|e{2,})$/, pt: /^$/ };
const SHORT = Object.fromEntries(Object.entries({
  pt: 'eu ele ela a o as os um uma e é que se de do da em no na pra para por com mas como meu minha', en: 'the i he she it we you and to of in is my so a but', es: 'el la los las un una y en es yo mi lo le al del que de se con pero como',
}).map(([language, words]) => [language, new Set(words.split(' '))]));
const bare = text => text.toLowerCase().normalize('NFC').replace(/[^\p{L}\p{N}]/gu, '');

/** Positions of the words that can go. `language`: 'pt', 'en' or 'es'. The person decides afterwards. */
export function findFillers(words, language = 'pt') {
  const found = [];
  words.forEach((word, index) => {
    const text = bare(word.w); const next = words[index + 1];
    const stretched = /^([aeéêouá])\1+h*$/.test(text) || (/^(?:é|e|a|o|eh|ah|este)$/.test(text) && /(?:\.{2,}|…)$/.test(word.w.trim()));
    // The first of the two goes: the second is the one that begins the sentence for real.
    const twice = next && (SHORT[language] || SHORT.pt).has(text) && bare(next.w) === text && next.s - word.e < 0.6;
    if (text && (SOUNDS.test(text) || OWN[language]?.test(text) || stretched || twice)) found.push(index);
  });
  return found;
}
/** Asked to write down what it usually leaves out, Whisper keeps many of the hesitations. */
export const FILLER_PROMPT = { pt: 'Hum, é... ééé, ahn, então, é, eu... eu acho que, hã, uhm, tipo assim, né.', en: 'Um, uh, erm, hmm, so, I... I mean, uh, like, you know.', es: 'Eh, em, este... ehh, mmm, yo... yo creo que, hum, o sea.' };
