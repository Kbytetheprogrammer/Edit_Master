// Translation on this computer, with the models of Firefox. Nothing is sent anywhere.
import script from '@browsermt/bergamot-translator/worker/bergamot-translator-worker.js?url';
import wasm from '@browsermt/bergamot-translator/worker/bergamot-translator-worker.wasm?url';
import { engine, longJob } from '../api.js';

/** Every model goes to or from English, so other pairs pass through it. */
export const pairsOf = (from, to) => (from === to ? [] : from === 'en' || to === 'en' ? [`${from}-${to}`] : [`${from}-en`, `en-${to}`]);

/** Download what is missing. `report` goes from 0 to 1. */
export async function fetchPairs(pairs, report, watch = {}) {
  for (const [index, name] of pairs.entries()) await longJob('model_fetch', { kind: 'translation', name }, share => report?.((index + share) / pairs.length), watch);
}

/** A translator between two languages. Close it at the end: it holds a lot of memory. */
export async function openTranslator(from, to) {
  const parts = [];
  for (const name of pairsOf(from, to)) parts.push(Object.fromEntries(await Promise.all(['model', 'lexicalShortlist', 'vocab'].map(async part => [part, await engine('model_part', { name, part })]))));
  const worker = new Worker(new URL('./translator.worker.js', import.meta.url));
  const waiting = new Map(); let next = 0;
  const failAll = error => { waiting.forEach(({ reject }) => reject(error)); waiting.clear(); };
  worker.onmessage = ({ data }) => { const { resolve, reject } = waiting.get(data.id) || {}; waiting.delete(data.id); if (data.error) reject?.(new Error(data.error)); else resolve?.(data.result); };
  worker.onerror = event => { event.preventDefault(); failAll(new Error(event.message || 'O tradutor parou.')); };
  const send = (message, transfer = []) => new Promise((resolve, reject) => { next += 1; waiting.set(next, { resolve, reject }); worker.postMessage({ id: next, ...message }, transfer); });
  const close = () => { failAll(new Error('CANCELADO')); worker.terminate(); };
  const address = file => new URL(file, window.location.href).href;
  try { await send({ start: { script: address(script), wasm: address(wasm), parts } }, parts.flatMap(part => Object.values(part))); }
  catch (error) { close(); throw error; }
  return { translate: text => send({ text }), close };
}
