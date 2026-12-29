/**
 * Defensive wrappers around WebView localStorage. A storage/profile problem
 * must not prevent the editor from opening or working for the current session.
 */
function getStorage() {
  try { return typeof globalThis !== 'undefined' ? globalThis.localStorage || null : null; }
  catch { return null; }
}
export function safeStorageGet(key, fallback = null) {
  try { return getStorage()?.getItem(String(key)) ?? fallback; }
  catch { return fallback; }
}
export function safeStorageSet(key, value) {
  try {
    const storage = getStorage();
    if (!storage) return false;
    storage.setItem(String(key), String(value));
    return true;
  } catch { return false; }
}
export function safeStorageRemove(key) {
  try {
    const storage = getStorage();
    if (!storage) return false;
    storage.removeItem(String(key));
    return true;
  } catch { return false; }
}

const COPY = 'edit-master-antes-do-diagnostico';
/** The diagnostic changes settings to test them. The copy survives if the program closes in the middle. */
export function keepStorage() {
  const storage = getStorage(); const kept = {};
  for (let index = 0; index < storage.length; index += 1) { const key = storage.key(index); if (key !== COPY) kept[key] = storage.getItem(key); }
  storage.setItem(COPY, JSON.stringify(kept));
}
/** Put everything back as it was. Does nothing when there is no copy. */
export function restoreStorage() {
  const storage = getStorage();
  try {
    const kept = JSON.parse(storage?.getItem(COPY) || 'null');
    if (!kept) return false;
    for (const key of Array.from({ length: storage.length }, (_, index) => storage.key(index))) if (!(key in kept)) storage.removeItem(key);
    for (const [key, value] of Object.entries(kept)) storage.setItem(key, value);
    storage.removeItem(COPY);
    return true;
  } catch { return false; }
}
