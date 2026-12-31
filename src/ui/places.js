// Where the videos and the working files are kept, and the change of place while the program is open.
import { command, engine, longJob } from '../api.js';
import * as S from './store.js';
import { recordingBusy } from './recording.js';
import { lineBusy } from './exportJobs.js';
import { t } from './text.js';

export const loadPlaces = async () => { const places = await engine('places'); S.setState({ places }); return places; };
/** At the opening: a drive that is not connected is said once, before something is saved elsewhere. */
export async function checkPlaces() {
  const places = await loadPlaces().catch(() => null);
  const away = places && [places.videos.away, places.work.away].filter(Boolean);
  if (away?.length) S.notify(t('A pasta {name} não foi encontrada. Conecte o disco e abra o programa de novo. Até lá, vale a pasta padrão.', { name: away[0] }), 'error', { label: t('Ver'), run: () => S.ask('settings', { page: 'storage' }) });
}

let last = ''; // where the person exported to since the program opened
const folderOf = path => path.replace(/[\\/][^\\/]*$/, '');
const join = (folder, name) => `${folder.replace(/[\\/]$/, '')}${folder.includes('\\') ? '\\' : '/'}${name}`;
/** What the window of saving starts with: the last place of this session, or the folder of the videos. */
export async function suggested(name) {
  if (last) return join(last, name);
  try { return join(await engine('free_folder'), name); } catch { return name; }
}
export const savedAt = path => { last = folderOf(path); };
export async function changeVideos(path) {
  try { S.setState({ places: await engine('place_videos', { path }) }); last = ''; S.notify(t('Pronto. Os próximos vídeos vão para a pasta nova.'), 'ok'); } catch (error) { S.fail(t('Não foi possível mudar a pasta.'), error); }
}

/** Something that reads or writes the files right now. */
export const busyNow = () => S.getState().tasks.length > 0 || recordingBusy() || lineBusy() || Object.keys(S.getState().installing).length > 0;
export async function changeWork(path) {
  if (busyNow()) { S.notify(t('Espere terminar o que está em andamento e tente de novo.'), 'error'); return; }
  S.getPlayer()?.pause();
  try {
    const places = await S.runTask(t('Mudando os arquivos de disco'), (report, watch) => longJob('place_work', { path }, report, watch));
    S.setState({ places, media: await S.admit(S.getState().media) });
    await S.refresh(); S.loadModels();
    S.notify(t('Pronto. Os arquivos de trabalho estão na pasta nova.'), 'ok');
  } catch (error) { S.fail(t('Não foi possível mudar a pasta.'), error); }
}

/** The program closes and the assistant of the setup does the move, with the permission of Windows. */
export async function moveProgram(folder) {
  if (busyNow()) { S.notify(t('Espere terminar o que está em andamento e tente de novo.'), 'error'); return; }
  if (!(await S.leave())) return;
  try { await command('launch_move', { folder }); S.notify(t('O Edit Master vai fechar para mudar de disco. Depois ele abre de novo.')); } catch (error) { S.fail(t('Não foi possível mudar o programa de disco.'), error); }
}

export const openPlace = which => engine('place_open', { which }).catch(error => S.fail(t('Não foi possível abrir a pasta.'), error));
