// The person's own transitions, effects and texts: bring from a file, keep, take to another computer.
import * as P from '../core/project.js';
import { CODE_LIMIT, clean, forgetOwn, isOwn, ownItem, registerOwn } from '../core/own.js';
import { LOOK_PARAMS } from '../core/catalog.js';
import { durationOf } from '../core/time.js';
import { command, engine, errorText, fileUrl } from '../api.js';
import { openDialog, saveDialog } from '../lab.js';
import { kindOfCode } from '../engine/ownShaders.js';
import * as S from './store.js';
import { t } from './text.js';

const BUCKET = 'meus-estilos';
export const changed = () => S.setState(s => ({ own: s.own + 1 }));

let loaded = null;
/** What was kept in other days. */
export const loadOwn = () => (loaded ||= (async () => {
  for (const { name } of await engine('store_list', { bucket: BUCKET }) || []) {
    try { registerOwn(JSON.parse(await engine('store_read', { bucket: BUCKET, name }))); } catch { /* a damaged file does not hide the others */ }
  }
  for (const font of (await engine('own_fonts')) || []) await useFont(font).catch(() => {});
  changed();
})().catch(() => { loaded = null; }));

export async function keepOwn(raw) {
  const item = clean(raw);
  if (!item) throw new Error('Este arquivo não tem um estilo que o Edit Master entenda.');
  if (item.code) (await import('./ownTest.js')).tryShader(item);
  if (item.kind === 'animation') Object.assign(item, clean({ ...item, animation: { ...(await (await import('./codeLab.js')).tryCode(item.animation.src, { values: item.animation.values, seconds: item.seconds })).code } }));
  await engine('store_write', { bucket: BUCKET, name: item.id, text: JSON.stringify(item), keep: 0 });
  registerOwn(item);
  return item;
}
export async function dropOwn(id) {
  await engine('store_delete', { bucket: BUCKET, name: id }).catch(() => {});
  const item = ownItem(id);
  forgetOwn(id);
  // A project that is open may still be using it.
  if (item) registerOwn(item, { visiting: true });
  changed();
}

async function useFont({ name, path }) {
  const face = new FontFace(name, `url("${fileUrl(path)}")`);
  await face.load(); document.fonts.add(face);
  S.setState(s => ({ ownFonts: s.ownFonts.includes(name) ? s.ownFonts : [...s.ownFonts, name] }));
}

const baseName = path => path.split(/[\\/]/).pop().replace(/\.[^.]+$/, '');
const pretty = name => name.replace(/([a-zà-ú])([A-Z])/g, '$1 $2').replace(/[-_]+/g, ' ').replace(/^./, letter => letter.toUpperCase());
const credit = (code, name) => new RegExp(`^\\s*(?://|\\*)?\\s*${name}\\s*:\\s*(.+)$`, 'im').exec(code.slice(0, 2000))?.[1];

/** Bring .emestilo, .glsl and font files. Returns what entered. */
export async function importOwn(paths) {
  const items = []; let fonts = 0;
  for (const path of paths) {
    try {
      if (/\.(ttf|otf|woff2?)$/i.test(path)) {
        const font = await engine('own_font_add', { path: await command('allow_font', { path }) });
        await useFont(font); fonts += 1; continue;
      }
      const text = await engine('read_text', { path });
      if (/\.emestilo$/i.test(path)) {
        let list; try { list = JSON.parse(text).items; } catch { /* handled below */ }
        if (!Array.isArray(list) || !list.length) throw new Error('Este arquivo não tem um estilo que o Edit Master entenda.');
        for (const raw of list.slice(0, 200)) items.push(await keepOwn(raw));
      } else if (/\.m?js$/i.test(path)) {
        items.push(await keepOwn({ kind: 'animation', name: pretty(baseName(path)), animation: { src: text } }));
      } else {
        if (text.length > CODE_LIMIT) throw new Error('Este arquivo é grande demais para uma transição ou um efeito.');
        items.push(await keepOwn({ kind: kindOfCode(text), name: pretty(baseName(path)), code: text, author: credit(text, 'author'), license: credit(text, 'license') }));
      }
    } catch (error) { S.notify(`${path.split(/[\\/]/).pop()}: ${t(errorText(error))}`, 'error'); }
  }
  if (items.length) changed();
  if (items.length + fonts) S.notify(t('{n} item(ns) importado(s).', { n: items.length + fonts }), 'ok');
  return items;
}
const FILES = { text: ['emestilo', 'ttf', 'otf', 'woff', 'woff2'], transition: ['emestilo', 'glsl', 'frag'], effect: ['emestilo', 'glsl', 'frag'], animation: ['emestilo', 'js'] };
export async function chooseOwn(kind) {
  const chosen = await openDialog({ multiple: true, title: t('Importar'), filters: [{ name: t('Estilos do Edit Master'), extensions: FILES[kind] }] });
  return chosen ? importOwn([chosen].flat()) : [];
}
export async function saveOwn(id) {
  const { visiting, ...item } = ownItem(id);
  const path = await saveDialog({ title: t('Salvar em arquivo'), defaultPath: `${item.name.replace(/[\\/:*?"<>|]/g, '')}.emestilo`, filters: [{ name: t('Estilos do Edit Master'), extensions: ['emestilo'] }] });
  if (!path) return;
  try { await engine('write_text', { path: /\.emestilo$/i.test(path) ? path : `${path}.emestilo`, text: JSON.stringify({ app: 'Edit Master', version: 1, items: [item] }, null, 2) }); S.notify(t('Estilo salvo. Ele abre em qualquer Edit Master.'), 'ok'); } catch (error) { S.fail(t('Não foi possível salvar o arquivo.'), error); }
}

/** Keep the look of the selected clip to use again. */
export async function keepClip(clip, kind) {
  try {
    if (kind === 'animation') await keepOwn({ kind, name: clip.name, animation: clip.code, seconds: durationOf(clip) });
    else if (kind === 'text') { const { content, words, second, ...text } = clip.text; await keepOwn({ kind, name: content.split('\n')[0].slice(0, 40), text, animIn: clip.animIn, animOut: clip.animOut, loop: clip.loop }); }
    else await keepOwn({ kind: 'look', name: clip.name.replace(/\.[^.]+$/, ''), p: Object.fromEntries(Object.entries(clip.p || {}).filter(([name]) => [...LOOK_PARAMS, 'sharpen', 'blur', 'vignette', 'grain'].includes(name))), filter: clip.filter, fx: clip.fx, hsl: clip.hsl, wheels: clip.wheels, curves: clip.curves });
    changed(); S.notify(t('Guardado. Fica em todos os projetos.'), 'ok');
  } catch (error) { S.notify(t(errorText(error)), 'error'); }
}
/** Put a kept look on clips. */
export function applyLook(id, clips) {
  const item = ownItem(id);
  if (!item || !isOwn(id)) return;
  S.edit(project => P.updateClips(project, clips.map(clip => clip.id), clip => ({ p: { ...clip.p, ...item.p }, filter: item.filter, fx: item.fx.length ? item.fx : undefined, hsl: item.hsl, wheels: item.wheels, curves: item.curves })));
  S.select(clips.map(clip => clip.id));
}
