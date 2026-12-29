// Interface language. Texts are written in Portuguese in the code; `words.js` has the others.
import { MESSAGES, WORDS } from './words.js';

let language = 'pt-BR';
const column = { en: 1, es: 2 };
const table = { en: new Map(), es: new Map() };
for (const name of ['en', 'es']) for (const row of [...WORDS, ...MESSAGES]) table[name].set(row[0], row[column[name]]);

export const setLanguage = value => { language = value; };
export const getLanguage = () => language;

/** Engine messages carry names and details inside. */
let patterns = null;
function message(text) {
  patterns ||= MESSAGES.filter(row => row[0].includes('{')).map(row => [new RegExp(`^${row[0].replace(/[.*+?^$()|[\]\\]/g, '\\$&').replace(/\{\w\}/g, '([^]*?)')}$`), row]);
  for (const [pattern, row] of patterns) {
    const found = pattern.exec(text);
    if (found) return row[column[language]].replace(/\{(\w)\}/g, (_, letter) => found[letter.charCodeAt(0) - 96]);
  }
  return text;
}

/** Translate a text; `{name}` places receive the values. */
export function t(text, values) {
  let result = language === 'pt-BR' ? text : table[language]?.get(text) ?? message(String(text));
  if (values) for (const [name, value] of Object.entries(values)) result = result.replaceAll(`{${name}}`, String(value));
  return result;
}
