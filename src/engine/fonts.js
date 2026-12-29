// The fonts that come with the program are files: a drawing made before they arrive uses another
// letter. They are small and local, so all of them are asked for once, when the program opens.
const WANTED = ['700 20px Barlow', '400 20px Barlow', '400 20px Anton', '700 20px Caveat', '400 20px "DM Serif Display"'];
export const fontState = { loaded: 0 };
let asked = null;
export const bundledFonts = () => (asked ||= Promise.all(WANTED.map(font => document.fonts?.load(font, 'Aç').catch(() => {}))).then(() => { fontState.loaded = 1; }));
