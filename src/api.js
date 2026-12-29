// Bridge between the interface and the desktop side (Rust).
import { convertFileSrc, invoke } from '@tauri-apps/api/core';
import { heldCommand, heldOperation } from './lab.js';

export const desktop = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
// Only for development: `npm run dev` together with `cargo run --example bridge`.
const development = import.meta.env?.DEV && !desktop ? import('./devBridge.js') : null;

export const errorText = error => String(error?.message || error || 'Erro desconhecido').replace(/^Error:\s*/, '');
export const isCancelled = error => errorText(error).includes('CANCELADO');

/** One operation of the media engine (see engine.rs). `body` carries a picture. */
export async function engine(operation, input = {}, body = null) {
  if (heldOperation(operation)) { if (operation.startsWith('store_')) return null; throw new Error('CANCELADO'); }
  if (development) return (await development).engine(operation, input, body);
  if (!body) return invoke('engine_call', { operation, input });
  return invoke('engine_call', body, { headers: { 'x-operation': operation, 'x-input': encodeURIComponent(JSON.stringify(input)) } });
}

export async function command(name, args = {}) {
  if (heldCommand(name)) throw new Error('CANCELADO');
  if (development) return (await development).command(name, args);
  return invoke(name, args);
}

export const fileUrl = path => (desktop ? convertFileSrc(path) : import.meta.env?.DEV ? `${window.__PONTE__}/file/${encodeURIComponent(path)}` : path);

let jobs = 0;
/** Run a long operation following its progress (0–1). `watch.cancel` stops it. */
export async function longJob(operation, input, onProgress, watch = {}) {
  jobs += 1;
  const job = `tarefa-${Date.now()}-${jobs}`;
  watch.cancel = () => engine('job_cancel', { job });
  const timer = setInterval(async () => { try { onProgress?.(await engine('job', { job })); } catch { /* the operation itself reports the failure */ } }, 400);
  try { return await engine(operation, { ...input, job }); }
  finally { clearInterval(timer); engine('job_forget', { job }).catch(() => {}); }
}
