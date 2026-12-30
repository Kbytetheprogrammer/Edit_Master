// New versions from GitHub. The desktop side (updates.rs) asks, downloads and checks the signature;
// here is when to ask, what to say and how to leave without losing anything.
import { listen } from '@tauri-apps/api/event';
import { command, desktop, engine, isCancelled, longJob } from '../api.js';
import { lab } from '../lab.js';
import { finite } from '../core/time.js';
import { afterLook, mayLook } from '../core/updating.js';
import { safeStorageGet, safeStorageSet } from '../storage.js';
import * as S from './store.js';
import { getSettings, setSettings } from './settings.js';
import { recordingBusy } from './recording.js';
import { lineBusy } from './exportJobs.js';
import { t } from './text.js';

const LAST = 'edit-master-update-checked'; const AFTER = 'edit-master-update-after';
const LATER = 'edit-master-update-later'; const TRIED = 'edit-master-update-tried';
const read = name => { try { return JSON.parse(safeStorageGet(name, 'null')); } catch { return null; } };
/** Remember that this version was put off, or that its download started by itself. */
const mark = (name, info) => safeStorageSet(name, JSON.stringify({ id: idOf(info), at: Date.now() }));
const patch = values => S.setState(s => ({ update: { ...s.update, ...values } }));
export const nameOf = info => `${info.version}${info.build ? ` (${t('compilação {n}', { n: info.build })})` : ''}`;
const idOf = info => `${info.version}+${info.build}`;

/** `stage`: idle, checking, current, found, downloading, ready, installing. `shown`: the notice is on the screen. */
/** Without `when` the person asked: they get the answer, whatever it is. */
export async function checkUpdate({ when = '' } = {}) {
  if (['checking', 'downloading', 'installing'].includes(S.getState().update.stage)) return;
  const before = S.getState().update;
  patch({ stage: 'checking', problem: '' });
  try {
    const info = await engine('update_check');
    safeStorageSet(LAST, String(Date.now()));
    const { skipped, auto } = getSettings().updates;
    const next = when ? afterLook({ info, id: idOf(info), when, now: Date.now(), auto, skipped, later: read(LATER), tried: read(TRIED) }) : { shown: false, download: false };
    patch({ info, stage: !info.available ? 'current' : info.ready ? 'ready' : 'found', shown: next.shown });
    if (next.download) { mark(TRIED, info); downloadUpdate({ quiet: true }); }
  } catch (error) {
    patch({ ...before, stage: before.stage === 'checking' ? 'idle' : before.stage });
    // Without internet nobody needs to know, unless they asked.
    if (!when) S.fail(t('Não foi possível procurar uma versão nova.'), error);
  }
}

/** `quiet`: it started by itself, so a lost connection is not a message on the screen. */
export async function downloadUpdate({ quiet = false } = {}) {
  const { info, stage } = S.getState().update;
  if (!info?.installs) { command('open_page', { address: info?.page }).catch(error => S.fail('', error)); patch({ shown: false }); return; }
  if (stage === 'downloading') return;
  const watch = {};
  patch({ stage: 'downloading', share: 0, cancel: () => watch.cancel?.() });
  try { const found = await longJob('update_download', {}, share => patch({ share: finite(share) }), watch); patch({ info: { ...found, ready: true }, stage: 'ready', shown: true }); }
  catch (error) { patch({ stage: 'found', shown: false }); if (!quiet && !isCancelled(error)) S.fail(t('Não foi possível baixar a atualização.'), error); }
}

/** Why the program cannot close now, or an empty text. */
export function busyWith() {
  if (recordingBusy()) return t('Termine a gravação antes de atualizar.');
  if (lineBusy() || S.getState().dialog?.name === 'export') return t('Espere o vídeo terminar de exportar para atualizar.');
  if (S.getState().tasks.length) return t('Espere a tarefa em andamento terminar para atualizar.');
  return '';
}

export async function installUpdate() {
  const busy = busyWith();
  if (busy) { S.notify(busy); return; }
  // The project is always saved first, whatever the settings say about closing.
  if (S.isDirty() && !(S.getState().filePath ? await S.saveProject({ quiet: true }) : await S.leave())) return;
  const path = S.getState().filePath;
  safeStorageSet(AFTER, JSON.stringify({ path, from: idOf(await engine('about').catch(() => ({}))) }));
  patch({ stage: 'installing' });
  try { await command('install_update'); }
  catch (error) { safeStorageSet(AFTER, ''); patch({ stage: 'ready' }); S.fail(t('Não foi possível atualizar.'), error); }
}

export function later() { mark(LATER, S.getState().update.info); patch({ shown: false }); }
export function skip() { setSettings('updates', { skipped: idOf(S.getState().update.info) }); patch({ shown: false }); }

/** The first start after an update opens the project again and says what happened. */
async function welcomeBack() {
  let after = null;
  try { after = JSON.parse(safeStorageGet(AFTER, 'null') || 'null'); } catch { /* damaged */ }
  if (!after) return;
  safeStorageSet(AFTER, '');
  const about = await engine('about').catch(() => null);
  if (!about || idOf(about) === after.from) return;
  if (after.path && S.getState().screen === 'home') await S.openProject(after.path);
  S.notify(t('O Edit Master foi atualizado para a versão {name}.', { name: nameOf(about) }), 'ok');
}

/** Look without being asked. A recording or an export never shares the computer with a download. */
export function look(when) {
  if (!desktop || lab.on || S.getState().testing) return;
  if (mayLook({ when, now: Date.now(), last: Number(safeStorageGet(LAST, '0')), check: getSettings().updates.check, busy: recordingBusy() || lineBusy() })) checkUpdate({ when });
}

/** Ask GitHub a little after each opening, when the window comes back from beside the clock, and now and then while it stays open. */
export function startUpdates() {
  if (!desktop) return () => {};
  welcomeBack();
  const first = setTimeout(look, 9000, 'open'); const timer = setInterval(look, 3_600_000, 'hour');
  const back = listen('janela-de-volta', () => look('open'));
  return () => { clearTimeout(first); clearInterval(timer); back.then(stop => stop()).catch(() => {}); };
}
