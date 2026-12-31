// Preferences of this computer and how they reach the screen.
import { useSyncExternalStore } from 'react';
import { safeStorageGet, safeStorageSet, restoreStorage } from '../storage.js';
import { command, fileUrl } from '../api.js';
import { setLanguage } from './text.js';
import { THEMES, themeCss } from './themes.js';
import { lab } from '../lab.js';

const KEY = 'edit-master-settings';

export const DEFAULTS = {
  language: 'pt-BR',
  look: {
    theme: 'orange', customThemes: [], auto: 'off', lightTheme: 'white', darkTheme: 'orange', darkFrom: 18, darkTo: 6,
    accent: '', shape: 'square', radius: 4, paneGap: 3, density: 'normal', translucency: false, animations: true, logoTurn: 'follow',
    font: '', fontFile: '', textSize: 100, bold: false,
    wallpaper: '', wallpaperMode: 'cover', wallpaperPlace: 'home', wallpaperDim: 45, wallpaperBlur: 0,
    swapPanels: false, monitorTop: true, buttonLabels: true, clock: false, gear: 'left', window: 'full', scrollbars: 'normal', cursor: 'normal',
  },
  editor: {
    mode: '', stillSeconds: 5, transitionSeconds: 0.6, snap: true, guides: false, followPlayhead: true, autosaveMinutes: 3, versions: 15,
    ratio: '16:9', height: 1080, fps: 30, confirmClose: true, seekOnClick: true,
  },
  power: {
    profile: 'balanced', quality: 'auto', fps: 0, proxies: 'auto', effects: true, cutout: true, stabilize: true, smooth: true, tracking: true, waveforms: true, thumbnails: true, motion: 'normal', undo: 80, background: 'auto', opening: 'auto', openingSound: false,
  },
  video: { format: 'mp4', codec: 'h264', device: 'cpu', quality: 20, rate: 0, height: 1080, fps: 30, volume: 1, microphone: '' },
  recorder: { kind: 'screen', fps: 30, height: 1080, sound: true, cursor: true, camera: false, cameraId: '', voice: true, shape: 'circle', corner: 'br', zoom: true, small: true, countdown: 3, prompter: false, script: '', pace: 22, letters: 26, keyToggle: 'Ctrl+F9', keyPause: 'Ctrl+F10', anywhere: true, screen: '', area: '' },
  captions: { quality: 'tiny', from: 'pt', to: 'en', second: true },
  storage: { mediaFolder: '', freeFolder: '' },
  layout: { library: 420, inspector: 320, timeline: 280, step: 400 },
  claude: { on: false },
  // `auto` was `download`, off, in 1.0: a new name, so that the new default also reaches who already had the program.
  updates: { check: true, auto: true, atOpen: true, skipped: '' },
  lessons: { volume: 0.8, muted: false },
  shortcuts: {},
};

/** The two shapes of the interface. The sliders of the same tab adjust them. */
export const SHAPES = { square: { radius: 4, paneGap: 3 }, round: { radius: 14, paneGap: 8 } };

/** One tap for the whole "Otimização" tab. */
export const PROFILE_NAMES = { light: 'Ultra leve', balanced: 'Equilibrado', full: 'Completo' };
export const PROFILES = {
  light: { quality: 'half', fps: 30, proxies: 'auto', effects: false, cutout: false, stabilize: false, smooth: false, tracking: false, waveforms: false, thumbnails: false, motion: 'light', undo: 30 },
  balanced: { quality: 'auto', fps: 0, proxies: 'auto', effects: true, cutout: true, stabilize: true, smooth: true, tracking: true, waveforms: true, thumbnails: true, motion: 'normal', undo: 80 },
  full: { quality: 'full', fps: 0, proxies: 'off', effects: true, cutout: true, stabilize: true, smooth: true, tracking: true, waveforms: true, thumbnails: true, motion: 'full', undo: 200 },
};

const merge = (base, saved) => Object.fromEntries(Object.entries(base).map(([name, value]) => {
  const own = saved?.[name];
  if (value && typeof value === 'object' && !Array.isArray(value)) return [name, name === 'shortcuts' ? { ...own } : merge(value, own)];
  return [name, own === undefined || typeof own !== typeof value ? value : own];
}));

function load() {
  restoreStorage(); // the program closed during a diagnostic
  let saved = null;
  try { saved = JSON.parse(safeStorageGet(KEY, 'null')); } catch { /* damaged: start again */ }
  const settings = merge(DEFAULTS, saved);
  if (!saved) {
    // Choices made in 0.9.1.
    const theme = safeStorageGet('edit-master-theme');
    if (THEMES.some(item => item.id === theme)) settings.look.theme = theme;
    const language = safeStorageGet('edit-master-language');
    if (['pt-BR', 'en', 'es'].includes(language)) settings.language = language;
    settings.storage.mediaFolder = safeStorageGet('edit-master-media-storage-folder') || '';
  }
  return settings;
}

let settings = load();
setLanguage(settings.language);
const listeners = new Set();
export const getSettings = () => settings;
/** Be told of every change, outside the interface. */
export const onSettings = listener => { listeners.add(listener); return () => listeners.delete(listener); };
export const useSettings = () => useSyncExternalStore(callback => { listeners.add(callback); return () => listeners.delete(callback); }, getSettings);

/** Full screen, window or window without border: the desktop side does it. */
const showWindow = () => command('set_window_mode', { mode: settings.look.window }).catch(() => {});

export function setSettings(group, values) {
  const before = settings.look.window;
  settings = group === null ? values : typeof settings[group] === 'object' ? { ...settings, [group]: { ...settings[group], ...values } } : { ...settings, [group]: values };
  safeStorageSet(KEY, JSON.stringify(settings));
  setLanguage(settings.language);
  safeStorageSet('edit-master-language', settings.language);
  applyLook();
  if (settings.look.window !== before) showWindow();
  listeners.forEach(listener => listener());
}
/** Back to the defaults: a whole group, or only some of its settings. */
export const resetSettings = (group, names = null) => (group === 'shortcuts' ? setSettings(null, { ...settings, shortcuts: {} }) : setSettings(group, names ? Object.fromEntries(names.map(name => [name, DEFAULTS[group][name]])) : DEFAULTS[group]));

export const allThemes = () => [...THEMES, ...settings.look.customThemes];
const night = look => { const hour = new Date().getHours(); return look.darkFrom > look.darkTo ? hour >= look.darkFrom || hour < look.darkTo : hour >= look.darkFrom && hour < look.darkTo; };
export function currentTheme() {
  const { look } = settings;
  let id = look.theme;
  if (look.auto === 'system') id = window.matchMedia('(prefers-color-scheme: dark)').matches ? look.darkTheme : look.lightTheme;
  if (look.auto === 'hours') id = night(look) ? look.darkTheme : look.lightTheme;
  const theme = allThemes().find(item => item.id === id) || THEMES[0];
  return look.accent ? { ...theme, accent: look.accent, accent2: look.accent } : theme;
}

let sheet = null;
export function applyLook() {
  if (typeof document === 'undefined') return;
  const { look } = settings;
  const root = document.documentElement;
  if (!sheet) { sheet = document.createElement('style'); document.head.append(sheet); }
  const css = themeCss(currentTheme());
  if (sheet.textContent !== css) {
    const melt = sheet.textContent && look.animations && settings.power.motion === 'full' && !lab.on && !document.hidden && document.startViewTransition;
    if (melt) document.startViewTransition(() => { sheet.textContent = css; }).finished.catch(() => {}); else sheet.textContent = css;
  }
  root.lang = settings.language;
  root.dataset.density = look.density; root.dataset.motion = look.animations ? settings.power.motion : 'off'; root.dataset.window = look.window; root.dataset.gear = look.gear;
  root.dataset.translucency = look.translucency ? 'on' : 'off';
  root.dataset.shape = look.shape; root.dataset.scrollbars = look.scrollbars; root.dataset.cursor = look.cursor; root.dataset.wallpaper = look.wallpaper ? look.wallpaperPlace : 'off';
  root.style.setProperty('--fz', look.textSize / 100);
  root.style.setProperty('--radius', `${look.radius}px`);
  root.style.setProperty('--pane-gap', `${Math.max(1, look.paneGap)}px`);
  root.style.setProperty('--weight', look.bold ? 600 : 500);
  root.style.setProperty('--font', look.fontFile ? `"Fonte escolhida", ${look.font ? `"${look.font}",` : ''} "Segoe UI", system-ui, sans-serif` : look.font ? `"${look.font}", "Segoe UI", system-ui, sans-serif` : 'Barlow, "Segoe UI", system-ui, sans-serif');
  root.style.setProperty('--wallpaper', look.wallpaper ? `url("${fileUrl(look.wallpaper).replace(/"/g, '%22')}")` : 'none');
  root.style.setProperty('--wallpaper-size', look.wallpaperMode === 'tile' ? 'auto' : look.wallpaperMode === 'contain' ? 'contain' : 'cover');
  root.style.setProperty('--wallpaper-repeat', look.wallpaperMode === 'tile' ? 'repeat' : 'no-repeat');
  root.style.setProperty('--wallpaper-dim', look.wallpaperDim / 100);
  root.style.setProperty('--wallpaper-blur', `${look.wallpaperBlur}px`);
}

let loadedFont = '';
export async function loadFontFile(path) {
  if (!path || loadedFont === path) return;
  const allowed = await command('allow_font', { path });
  const face = new FontFace('Fonte escolhida', `url("${fileUrl(allowed)}")`);
  await face.load();
  document.fonts.add(face);
  loadedFont = path;
}

/** What has to run once when the program opens. */
export async function startSettings() {
  applyLook();
  window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyLook);
  setInterval(applyLook, 60_000);
  const { look } = settings;
  showWindow();
  if (look.fontFile) loadFontFile(look.fontFile).then(applyLook).catch(() => {});
  if (look.wallpaper) command('register_media_paths', { paths: [look.wallpaper] }).then(applyLook).catch(() => {});
}
