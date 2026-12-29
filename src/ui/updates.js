// New versions from GitHub. The desktop side (updates.rs) asks, downloads and checks the signature;
// here is when to ask, what to say and how to leave without losing anything.
import { command, desktop, engine, isCancelled, longJob } from '../api.js';
import { lab } from '../lab.js';
import { finite } from '../core/time.js';
import { safeStorageGet, safeStorageSet } from '../storage.js';
import * as S from './store.js';
import { getSettings, setSettings } from './settings.js';
import { recordingBusy } from './recording.js';
import { lineBusy } from './exportJobs.js';
import { t } from './text.js';

const LAST = 'edit-master-update-checked'; const AFTER = 'edit-master-update-after';
const HOURS = 12;
const patch = values => S.setState(s => ({ update: { ...s.update, ...values } }));
export const nameOf = info => `${info.version}${info.build ? ` (${t('compilação {n}', { n: info.build })})` : ''}`;
const idOf = info => `${info.version}+${info.build}`;

/** `stage`: idle, checking, current, found, downloading, ready, installing. `shown`: the notice is on the screen. */
export async function checkUpdate({ quiet = false } = {}) {
  if (['checking', 'downloading', 'installing'].includes(S.getState().update.stage)) return;
  const before = S.getState().update;
  patch({ stage: 'checking', problem: '' });
  try {
    const info = await engine('update_check');
    safeStorageSet(LAST, String(Date.now()));
    const { skipped, download } = getSettings().updates;
    const asked = !quiet || skipped !== idOf(info);
    patch({ info, stage: !info.available ? 'current' : info.ready ? 'ready' : 'found', shown: quiet && info.available && asked });
    if (quiet && info.available && asked && info.installs && !info.ready && download) downloadUpdate();
  } catch (error) {
    patch({ ...before, stage: before.stage === 'checking' ? 'idle' : before.stage });
    // Without internet nobody needs to know, unless they asked.
    if (!quiet) S.fail(t('Não foi possível procurar uma versão nova.'), error);
  }
}

export async function downloadUpdate() {
  const { info, stage } = S.getState().update;
  if (!info?.installs) { command('open_page', { address: info?.page }).catch(error => S.fail('', error)); patch({ shown: false }); return; }
  if (stage === 'downloading') return;
  const watch = {};
  patch({ stage: 'downloading', share: 0, cancel: () => watch.cancel?.() });
  try { const found = await longJob('update_download', {}, share => patch({ share: finite(share) }), watch); patch({ info: { ...found, ready: true }, stage: 'ready', shown: true }); }
  catch (error) { patch({ stage: 'found', shown: false }); if (!isCancelled(error)) S.fail(t('Não foi possível baixar a atualização.'), error); }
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

export const later = () => patch({ shown: false });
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

/** Ask GitHub a little after the opening, at most twice a day, and again if the program stays open. */
export function startUpdates() {
  if (!desktop) return () => {};
  let stopped = false;
  welcomeBack();
  const look = () => { if (stopped || lab.on || S.getState().testing || !getSettings().updates.check || Date.now() - Number(safeStorageGet(LAST, '0')) < HOURS * 3_600_000) return; checkUpdate({ quiet: true }); };
  const first = setTimeout(look, 9000); const timer = setInterval(look, 3_600_000);
  return () => { stopped = true; clearTimeout(first); clearInterval(timer); };
}
