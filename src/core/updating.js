// When to look for a new version and what to do with the answer. No clock, no network: easy to test.
const HOUR = 3_600_000;
/** While the program stays open, one question to GitHub in this time is enough. */
export const EVERY = 12 * HOUR;

/** `when`: "open" (the program opened or came back from beside the clock), "page" (Atualizações) or "hour". */
export const mayLook = ({ when, now, last, check, busy }) => Boolean(check) && !busy && (when !== 'hour' || !(now - last < EVERY && now >= last));

/** At the opening, with nothing on the screen yet. A version that was refused or failed once waits for a click. */
export const mayInstall = ({ id, check, atOpen, skipped, stopped, free }) => Boolean(id && check && atOpen && free) && skipped !== id && stopped?.id !== id;

const recent = (mark, id, now) => mark?.id === id && now >= mark.at && now - mark.at < EVERY;
/**
 * The notice and the download after a look that nobody asked for.
 * `later`: the last "Mais tarde". `tried`: the last download that started by itself: with a slow internet and
 * short visits, starting 230 MB again at every opening would never end.
 */
export function afterLook({ info, id, when, now, auto, skipped, later, tried }) {
  if (!info.available || skipped === id) return { shown: false, download: false };
  const download = Boolean(auto && info.installs && !info.ready) && !recent(tried, id, now);
  return { shown: when !== 'page' && !download && !recent(later, id, now), download };
}
