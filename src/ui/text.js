// Interface language. Texts are written in Portuguese in the code; `words.js` has the others.
import { translateText } from '../i18n.js';
import { WORDS } from './words.js';

let language = 'pt-BR';
const table = { en: new Map(WORDS.map(row => [row[0], row[1]])), es: new Map(WORDS.map(row => [row[0], row[2]])) };

export const setLanguage = value => { language = value; };
export const getLanguage = () => language;

/** Translate a text; `{name}` places receive the values. */
export function t(text, values) {
  let result = language === 'pt-BR' ? text : table[language]?.get(text) ?? translateText(text, language);
  if (values) for (const [name, value] of Object.entries(values)) result = result.replaceAll(`{${name}}`, String(value));
  return result;
}
