// Where the brand of the person is kept and how it reaches the montage.
import { useSyncExternalStore } from 'react';
import { command, engine } from '../api.js';
import { EMPTY_BRAND, cleanBrand, dress } from '../core/brand.js';
import { openDialog } from '../lab.js';
import * as S from './store.js';
import { t } from './text.js';

let brand = EMPTY_BRAND; let loaded = null;
const listeners = new Set();
const tell = next => { brand = next; listeners.forEach(listener => listener()); };
export const getBrand = () => brand;
export const useBrand = () => useSyncExternalStore(listener => { listeners.add(listener); return () => listeners.delete(listener); }, getBrand);
export const loadBrand = () => (loaded ||= engine('store_read', { bucket: 'marca', name: 'marca' }).then(text => { if (text) tell(cleanBrand(JSON.parse(text))); }).catch(() => { loaded = null; }));

let waiting = 0;
export function setBrand(values) {
  tell(cleanBrand({ ...brand, ...values }));
  // A slider changes many times in a second; the disk only needs the last one.
  clearTimeout(waiting); waiting = setTimeout(() => engine('store_write', { bucket: 'marca', name: 'marca', text: JSON.stringify(brand), keep: 0 }).catch(error => S.fail(t('Não foi possível guardar a sua marca.'), error)), 300);
}

const NAMES = { logo: 'Logo', opening: 'Abertura', closing: 'Encerramento' };
const PARTS = { logo: 'logo', opening: 'abertura', closing: 'encerramento' };
export async function choosePart(part) {
  const extensions = part === 'logo' ? ['png', 'webp', 'jpg', 'jpeg', 'gif'] : ['mp4', 'mov', 'webm', 'mkv', 'm4v', 'png', 'jpg', 'jpeg', 'webp', 'gif'];
  const path = await openDialog({ multiple: false, title: t('Importar'), filters: [{ name: part === 'logo' ? t('Imagem') : t('Vídeo ou imagem'), extensions }] });
  if (!path) return;
  try { await command('register_media_paths', { paths: [path] }); setBrand({ [part]: await engine('brand_keep', { part: PARTS[part], path }) }); }
  catch (error) { S.fail(t('Não foi possível guardar o arquivo.'), error); }
}
export async function dropPart(part) {
  // A montage that is open may still show it: then only the brand forgets the file.
  if (!S.getState().media.some(item => item.path === brand[part])) await engine('brand_keep', { part: PARTS[part], path: '' }).catch(() => {});
  setBrand({ [part]: '' });
}

/** Put the brand on the montage that is open. */
export async function wearBrand(what) {
  const wanted = [what.logo && brand.logo && 'logo', what.ends && brand.opening && 'opening', what.ends && brand.closing && 'closing'].filter(Boolean);
  const files = {};
  for (const part of wanted) { const [media] = await S.importPaths([brand[part]]); if (media) { files[part] = { ...media, name: t(NAMES[part]) }; S.setState(s => ({ media: s.media.map(item => (item.id === media.id ? files[part] : item)) })); } }
  if (!wanted.length && !(what.texts && (brand.font || brand.colors.length))) { S.notify(t('Escolha primeiro o que faz parte da sua marca.')); return; }
  S.edit(project => dress(project, brand, files, what));
  S.notify(t('Sua marca está no vídeo. Ctrl+Z desfaz.'), 'ok');
}
