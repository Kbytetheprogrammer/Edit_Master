/** Ask the WebView for the length of a media file without showing it. */
function probeWithElement(item, timeoutMs) {
  return new Promise(resolve => {
    if (typeof document === 'undefined') { resolve(0); return; }
    const element = document.createElement(item.type === 'audio' ? 'audio' : 'video');
    let timer;
    const finish = seconds => {
      clearTimeout(timer);
      element.onloadedmetadata = null;
      element.ondurationchange = null;
      element.onerror = null;
      element.removeAttribute('src');
      element.load();
      resolve(seconds);
    };
    const read = () => { if (Number.isFinite(element.duration) && element.duration > 0) finish(element.duration); };
    timer = setTimeout(() => finish(0), timeoutMs);
    element.preload = 'metadata';
    element.muted = true;
    element.onloadedmetadata = () => {
      read();
      // Some recorded WebM files only reveal their length after seeking to the end.
      if (element.duration === Infinity) element.currentTime = 1e7;
    };
    element.ondurationchange = read;
    element.onerror = () => finish(0);
    element.src = item.url;
  });
}

/** Length in seconds, or 0 when neither the WebView nor FFprobe can tell. */
export async function detectMediaDuration(item, { probeNative, probeElement = probeWithElement, timeoutMs = 8000 } = {}) {
  const seconds = await probeElement(item, timeoutMs);
  if (Number.isFinite(seconds) && seconds > 0) return seconds;
  try {
    const native = Number(await probeNative?.(item.sourcePath));
    return Number.isFinite(native) && native > 0 ? native : 0;
  } catch { return 0; }
}
