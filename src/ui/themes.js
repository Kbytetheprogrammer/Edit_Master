// Themes. Each one is a handful of colours; everything else is derived from them, so a theme
// made by the person is as complete as the ones that come with the program.

export const THEMES = [
  // name, frame, panel, text, accent, second accent
  ['orange', 'Laranja', '#101010', '#1b1b1b', '#eeeeee', '#ff7900', '#ff9a21'],
  ['blue', 'Azul', '#0e1116', '#181d25', '#eaf0f8', '#3b82f6', '#60a5fa'],
  ['green', 'Verde', '#0d120f', '#171f1a', '#e8f3ec', '#22c55e', '#facc15'],
  ['black', 'Preto', '#000000', '#080808', '#f2f2f2', '#f0f0f0', '#ffffff'],
  ['white', 'Branco', '#ececec', '#ffffff', '#151515', '#222222', '#555555'],
  ['mixed', 'Mesclado', '#0a0a0a', '#ffffff', '#151515', '#222222', '#555555'],
  ['nord', 'Nord', '#242933', '#2e3440', '#eceff4', '#88c0d0', '#81a1c1'],
  ['dracula', 'Dracula', '#21222c', '#282a36', '#f8f8f2', '#bd93f9', '#ff79c6'],
  ['gruvbox', 'Gruvbox', '#1d2021', '#282828', '#ebdbb2', '#fe8019', '#fabd2f'],
  ['catppuccin', 'Catppuccin', '#181825', '#1e1e2e', '#cdd6f4', '#cba6f7', '#f5c2e7'],
  ['tokyo', 'Tokyo Night', '#16161e', '#1a1b26', '#c0caf5', '#7aa2f7', '#bb9af7'],
  ['rose', 'Rosé Pine', '#191724', '#1f1d2e', '#e0def4', '#ebbcba', '#c4a7e7'],
  ['solarized', 'Solarized escuro', '#002b36', '#073642', '#eee8d5', '#2aa198', '#b58900'],
  ['solarized-light', 'Solarized claro', '#eee8d5', '#fdf6e3', '#073642', '#268bd2', '#2aa198'],
  ['ubuntu', 'Ubuntu', '#2c001e', '#3a1130', '#ffffff', '#e95420', '#f99b73'],
  ['mint', 'Mint', '#1f2320', '#2b302c', '#eef3ee', '#87c06a', '#a9d48f'],
  ['breeze', 'Breeze', '#1b1e20', '#232629', '#fcfcfc', '#3daee9', '#93cee9'],
  ['adwaita', 'Adwaita claro', '#ebebeb', '#fafafa', '#1e1e1e', '#3584e4', '#62a0ea'],
  ['contrast', 'Alto contraste', '#000000', '#000000', '#ffffff', '#ffe600', '#00e5ff'],
].map(([id, name, frame, panel, text, accent, accent2]) => ({ id, name, frame, panel, text, accent, accent2 }));

const parse = hex => [1, 3, 5].map(at => parseInt(String(hex).slice(at, at + 2), 16) || 0);
const hex = rgb => `#${rgb.map(value => Math.round(Math.max(0, Math.min(255, value))).toString(16).padStart(2, '0')).join('')}`;
export const mix = (a, b, share) => { const [x, y] = [parse(a), parse(b)]; return hex(x.map((value, index) => value + (y[index] - value) * share)); };
export const luminance = color => { const [r, g, b] = parse(color).map(value => { const c = value / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
export const contrast = (a, b) => { const [x, y] = [luminance(a), luminance(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };
const readable = background => (contrast('#ffffff', background) >= contrast('#101010', background) ? '#ffffff' : '#101010');
/** Bring a colour closer to `towards` until it can be read over `background`. */
const reach = (color, background, towards, ratio) => { let result = color; for (let step = 0; step < 12 && contrast(result, background) < ratio; step += 1) result = mix(result, towards, 0.18); return result; };

/** Every colour variable used by the interface, over one background. */
function palette(back, theme, text, frame) {
  const dark = luminance(back) < 0.3;
  const step = share => mix(back, text, share);
  const tone = (color, strength) => mix(back, color, strength);
  return {
    'color-scheme': dark ? 'dark' : 'light',
    '--bg': frame, '--chrome': back, '--inset': dark ? mix(back, '#000000', 0.3) : mix(back, '#000000', 0.03), '--sunken': step(0.03), '--surface': back, '--raised': step(0.07), '--hover': step(0.13),
    '--line-1': step(0.1), '--line-2': step(0.16), '--line-3': step(0.28),
    '--text': text, '--text-2': reach(mix(text, back, 0.25), back, text, 5.5), '--text-3': reach(mix(text, back, 0.4), back, text, 4.6), '--text-4': reach(mix(text, back, 0.45), back, text, 4.5),
    '--accent': theme.accent, '--accent-2': theme.accent2, '--accent-text': reach(theme.accent, back, text, 4.6), '--on-accent': readable(theme.accent), '--accent-soft': tone(theme.accent, 0.2),
    '--danger-bg': tone('#e5484d', 0.2), '--danger-bg-hover': tone('#e5484d', 0.3), '--danger-line': tone('#e5484d', 0.5), '--danger-text': reach('#ef6b6b', back, text, 4.6),
    '--ok-bg': tone('#30a46c', 0.2), '--ok-line': tone('#30a46c', 0.5), '--ok-text': reach('#3dbb7d', back, text, 4.6),
    '--info-bg': tone('#4a90d9', 0.14), '--info-line': tone('#4a90d9', 0.4), '--info-text': reach('#74aee6', back, text, 4.6),
    '--video-bg': tone(theme.accent, 0.3), '--video-border': tone(theme.accent, 0.65), '--video-text': reach(text, tone(theme.accent, 0.3), dark ? '#ffffff' : '#000000', 6),
    '--audio-bg': tone('#2f9e78', 0.32), '--audio-border': tone('#2f9e78', 0.7), '--audio-text': reach(text, tone('#2f9e78', 0.32), dark ? '#ffffff' : '#000000', 6),
    '--overlay-bg': tone('#7c5cd6', 0.36), '--overlay-border': tone('#7c5cd6', 0.75), '--overlay-text': reach(text, tone('#7c5cd6', 0.36), dark ? '#ffffff' : '#000000', 6),
    '--playhead': reach('#ff5247', back, text, 3), '--ring': back, '--shadow-strength': dark ? 1 : 0.3,
  };
}

const block = values => Object.entries(values).map(([name, value]) => `${name}:${value};`).join('');
export function themeCss(theme) {
  // In a mixed theme the frame has its own text colour.
  const frameText = contrast(theme.text, theme.frame) >= 4.5 ? theme.text : readable(theme.frame);
  const frameTheme = contrast(theme.accent, theme.frame) >= 2 ? theme : { ...theme, accent: mix(theme.accent, frameText, 0.8), accent2: frameText };
  return `:root{${block(palette(theme.frame, frameTheme, frameText, theme.frame))}}\n.panel,.dialog,.menu,.toast{${block(palette(theme.panel, theme, theme.text, theme.frame))}}`;
}
