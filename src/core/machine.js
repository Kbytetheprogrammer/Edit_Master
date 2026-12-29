// Which performance profile suits a computer.

const SOFTWARE = /swiftshader|basic render|llvmpipe|software/i;
const STRONG = /geforce\s*(gtx|rtx)|\brtx\b|quadro|radeon\s*(\(tm\)\s*)?(rx|pro)|\barc\b.*\b[ab]\d{3}/i;
const OLD = /geforce\s*(gt\s?\d|[2-7]\d{2}m?\b|gtx\s*[4-7]\d{2})|hd graphics|gma|radeon\s*(hd|r[2-5])\b/i;

/** `machine`: { threads, memory (GB), graphics (name given by the browser) }. */
export function recommend({ threads = 0, memory = 0, graphics = '' }) {
  if (SOFTWARE.test(graphics)) return 'light';
  if ((memory && memory < 5.5) || (threads && threads <= 2)) return 'light';
  if (threads && threads <= 4 && ((memory && memory < 8.5) || OLD.test(graphics)) && !(STRONG.test(graphics) && !OLD.test(graphics))) return 'light';
  if (threads >= 8 && memory > 15 && STRONG.test(graphics) && !OLD.test(graphics)) return 'full';
  return 'balanced';
}

/** The graphics card by its name, without what the browser adds around it. */
export const graphicsName = text => {
  const inside = /ANGLE \([^,]+,\s*(.+?)(?:\s+\(?0x[0-9a-f]+\)?)?(?:\s+Direct3D.*|,.*)?\)?$/i.exec(text || '');
  return (inside?.[1] || text || '').replace(/\((R|TM)\)/gi, '').replace(/\s+/g, ' ').trim();
};

/** Card that will draw the monitor. `list` comes from Windows; `drawing` is the one the browser answered. */
export function chosenCard(list, drawing) {
  const cards = list?.cards || [];
  const same = (a, b) => a && b && (a.toLowerCase().includes(b.toLowerCase()) || b.toLowerCase().includes(a.toLowerCase()));
  const dedicated = cards.find(card => card.dedicated);
  const integrated = cards.find(card => !card.dedicated);
  const usual = cards.find(card => same(card.name, drawing));
  if (!cards.length) return { graphics: drawing, dedicated: false };
  // The dedicated card is the one that counts, unless the person or the measurement left it aside.
  const slower = list.usual && list.strong && list.strong >= list.usual * 0.9;
  const aside = list.choice === 'integrated' || list.refused || (list.choice !== 'dedicated' && slower);
  const card = (dedicated && !aside ? dedicated : usual || integrated || cards[0]);
  return { graphics: card.name, dedicated: Boolean(dedicated) };
}

/** Computers that can keep the program waiting in the background without getting in the way. */
export const strongEnough = ({ memory = 0, threads = 0, dedicated = false }) => memory >= 7 && (dedicated || threads >= 8);
