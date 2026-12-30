// Films one lesson: a real browser with the real interface, a drawn mouse and the captions timed.
const fs = require('node:fs'); const path = require('node:path'); const { execFileSync } = require('node:child_process');
const { chromium } = require('playwright');

const MOUSE = `(() => {
  const start = () => {
    if (document.getElementById('aula-mouse')) return;
    const box = document.createElement('div'); box.id = 'aula-mouse';
    box.style.cssText = 'position:fixed;left:0;top:0;z-index:2147483647;pointer-events:none;will-change:transform;view-transition-name:aula-mouse';
    box.innerHTML = '<i style="position:absolute;left:-19px;top:-19px;width:38px;height:38px;border-radius:50%;background:rgb(255 255 255/.38);transform:scale(0);opacity:0"></i><svg width="26" height="30" viewBox="0 0 26 30" style="position:absolute;left:-3px;top:-2px;filter:drop-shadow(0 2px 3px rgb(0 0 0/.6))"><path d="M3 2v20.5l5.2-4.7 3.4 8 3.8-1.6-3.4-7.8h7z" fill="#fff" stroke="#000" stroke-width="1.6" stroke-linejoin="round"/></svg>';
    document.documentElement.append(box);
    const at = event => { box.style.transform = 'translate(' + event.clientX + 'px,' + event.clientY + 'px)'; };
    for (const name of ['pointermove', 'mousemove', 'dragover']) window.addEventListener(name, at, true);
    window.addEventListener('pointerdown', event => { at(event); box.firstChild.animate([{ transform: 'scale(.25)', opacity: 1 }, { transform: 'scale(1.25)', opacity: 0 }], { duration: 480, easing: 'ease-out' }); }, true);
  };
  if (document.documentElement) start(); document.addEventListener('DOMContentLoaded', start);
})()`;

/** The voices over quiet music. Portuguese goes in the video; the other languages in files of their own. */
function sound(spoken, length, music, { picture, folder, out, id }) {
  const run = args => execFileSync('ffmpeg', ['-y', '-v', 'error', ...args]);
  for (const language of ['pt', 'en', 'es']) {
    const files = spoken.flatMap(([, part]) => ['-i', part[language][0]]); const voice = path.join(folder, `voz-${language}.wav`);
    const filter = `${spoken.map(([at], index) => `[${index}]adelay=${Math.round(at * 1000)}:all=1[v${index}]`).join(';')};${spoken.map((_, index) => `[v${index}]`).join('')}amix=${spoken.length}:normalize=0,aresample=48000,highpass=f=70,acompressor=threshold=-20dB:ratio=2:attack=8:release=160,loudnorm=I=-17:TP=-2:LRA=7,aresample=48000,apad,atrim=0:${length.toFixed(2)}[v]`;
    run([...files, '-filter_complex', filter, '-map', '[v]', '-ac', '1', voice]);
    // The music rests 10 dB below the voice and steps back a little more while it speaks.
    const mix = `[1]aresample=48000,loudnorm=I=-27:TP=-8:LRA=7,aresample=48000,afade=t=in:d=1.2,afade=t=out:st=${(length - 1.8).toFixed(2)}:d=1.8[m];[0]aformat=channel_layouts=stereo,asplit[v][k];[m][k]sidechaincompress=threshold=0.02:ratio=2.2:attack=120:release=700[q];[v][q]amix=2:normalize=0:duration=first,alimiter=limit=0.84:level=0[a]`;
    const to = language === 'pt' ? ['-i', picture, '-filter_complex', mix, '-map', '2:v', '-map', '[a]', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '96k', '-movflags', '+faststart', '-t', length.toFixed(2), path.join(out, `${id}.mp4`)] : ['-filter_complex', mix, '-map', '[a]', '-c:a', 'libopus', '-b:a', '48k', '-t', length.toFixed(2), path.join(out, `${id}.${language}.ogg`)];
    run(['-i', voice, '-stream_loop', '-1', '-i', music, ...to]);
  }
}

async function film({ id, prepare, act, cover }, { address, media, out, lab, voices, music }) {
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-features=LocalNetworkAccessChecks,BlockInsecurePrivateNetworkRequests', '--autoplay-policy=no-user-gesture-required', '--mute-audio'] });
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, locale: 'pt-BR' });
    page.on('pageerror', error => console.log('[erro]', error.message));
    await page.addInitScript(MOUSE);
    // The file windows of the system do not exist in a browser: the answers are prepared.
    await page.addInitScript(() => { window.__escolher = []; });
    await page.route('**/src/lab.js*', async route => { const answer = await route.fetch(); const body = (await answer.text()).replace(/open\(options\)/, 'window.__escolher.shift() ?? null').replace(/save\(options\)/, 'window.__escolher.shift() ?? null'); await route.fulfill({ response: answer, body }); });
    let spot = [640, 380];
    const steps = []; let began = 0;
    // The voice: when each part of each line starts and until when it speaks (the longest of the languages).
    const spoken = []; let parts = []; let until = 0; const clock = () => (Date.now() - began) / 1000;
    const speak = at => { const part = parts.shift(); spoken.push([at, part]); until = at + Math.max(...Object.values(part).map(([, length]) => length)); };
    const pause = 0.32;
    const wait = seconds => page.waitForTimeout(seconds * 1000);
    const move = async (x, y, { hurry = 1 } = {}) => {
      const [fromX, fromY] = spot; const far = Math.hypot(x - fromX, y - fromY); const time = Math.min(1000, 280 + far * 0.75) * hurry; const start = Date.now();
      for (;;) { const s = Math.min(1, (Date.now() - start) / time); const e = s < 0.5 ? 4 * s ** 3 : 1 - (-2 * s + 2) ** 3 / 2; await page.mouse.move(fromX + (x - fromX) * e, fromY + (y - fromY) * e); if (s === 1) break; await wait(0.008); }
      spot = [x, y];
    };
    const middle = async (target, [across, down] = [0.5, 0.5]) => {
      const one = (typeof target === 'string' ? page.locator(target) : target).first();
      await one.waitFor({ state: 'visible', timeout: 15000 }); await one.scrollIntoViewIfNeeded();
      const box = await one.boundingBox(); return [box.x + box.width * across, box.y + box.height * down];
    };
    const kit = {
      page, media: name => path.join(media, name), wait,
      choose: (...answers) => page.evaluate(list => window.__escolher.push(...list), answers),
      /** A new caption. The one before stays long enough to be read. */
      say: async (...texts) => {
        while (parts.length) speak(until + pause);
        const rest = until + 0.5 - clock(); if (steps.length && rest > 0) await wait(rest);
        const at = Math.max(0, clock()); parts = [...voices[steps.length]]; steps.push([+at.toFixed(1), texts]); speak(at + (steps.length === 1 ? 0.5 : 0.1)); await wait(0.6);
      },
      /** Waits for the voice to reach the next part of its line; `early` moves the hand a little before it. */
      cue: async (early = 0) => { const at = Math.max(until + pause, clock() - early); const rest = at + early - clock(); if (rest > 0) await wait(rest); speak(at); await wait(0.15); },
      over: async (target, where) => { await move(...await middle(target, where)); },
      click: async (target, where) => { await move(...await middle(target, where)); await wait(0.16); await page.mouse.down(); await wait(0.07); await page.mouse.up(); await wait(0.5); },
      drag: async (from, to) => { await move(...from); await wait(0.25); await page.mouse.down(); await wait(0.15); await move(...to, { hurry: 1.6 }); await wait(0.25); await page.mouse.up(); await wait(0.5); },
      point: (...where) => move(...where), middle,
      type: async text => { for (const letter of text) { await page.keyboard.type(letter); await wait(0.055); } },
      /** Pull a slider to a share of its width. */
      slide: async (name, share) => { const track = page.getByRole('slider', { name, exact: true }).first(); const now = await track.evaluate(item => (item.value - item.min) / (item.max - item.min)); const [y, box] = [(await middle(track))[1], await track.boundingBox()]; const at = part => box.x + 6 + (box.width - 12) * part; await kit.drag([at(now), y], [at(share), y]); },
      /** The list of a native select is drawn by the system and does not show in the film: move there and change it. */
      animate: async (target, value) => { await move(...await middle(target)); await wait(0.3); await target.selectOption(value); await wait(0.5); },
      styleTab: name => page.locator('.split nav, .split [role=tablist], .step-panel').getByText(name, { exact: true }).first(),
      button: (name, options) => page.getByRole('button', { name, exact: true, ...options }), tab: (name, options) => page.getByRole('tab', { name, exact: true, ...options }),
    };
    const settings = { editor: { mode: 'beginner' }, look: { window: 'full' }, power: { motion: 'full', opening: 'off' } };
    await page.addInitScript(value => { if (!localStorage.getItem('edit-master-settings')) { localStorage.setItem('edit-master-settings', JSON.stringify(value)); localStorage.setItem('edit-master-advised', '1'); } }, settings);
    await page.goto(address); await page.waitForSelector('.home');
    await page.evaluate(async () => { window.S = await import('/src/ui/store.js'); window.P = await import('/src/core/project.js'); window.pay = await import('/src/ui/payload.js'); window.cfg = await import('/src/ui/settings.js'); });
    await page.waitForTimeout(800);
    await prepare?.(kit); await page.mouse.move(...spot); await wait(0.8);
    // The recorder of the browser only sends what changed, each picture with its time.
    const folder = path.join(lab, id); fs.rmSync(folder, { recursive: true, force: true }); fs.mkdirSync(folder, { recursive: true });
    const frames = []; const screen = await page.context().newCDPSession(page);
    screen.on('Page.screencastFrame', event => { const file = path.join(folder, `${String(frames.length).padStart(5, '0')}.jpg`); fs.writeFileSync(file, Buffer.from(event.data, 'base64')); frames.push([event.metadata.timestamp, file]); screen.send('Page.screencastFrameAck', { sessionId: event.sessionId }).catch(() => {}); });
    await screen.send('Page.startScreencast', { format: 'jpeg', quality: 92, maxWidth: 1280, maxHeight: 720, everyNthFrame: 1 });
    began = Date.now();
    await act(kit);
    while (parts.length) speak(until + pause);
    const rest = until - clock(); if (rest > 0) await wait(rest); await wait(1.6);
    const end = Date.now(); await screen.send('Page.stopScreencast');
    const length = (end - began) / 1000; const first = began / 1000;
    let list = 'ffconcat version 1.0\n';
    frames.forEach(([at, file], index) => { const from = index ? at : first; const to = index + 1 < frames.length ? frames[index + 1][0] : end / 1000; list += `file '${file}'\nduration ${Math.max(0.001, to - from).toFixed(4)}\n`; });
    fs.writeFileSync(path.join(folder, 'lista.txt'), `${list}file '${frames.at(-1)[1]}'\n`);
    const quiet = ['-y', '-v', 'error'];
    execFileSync('ffmpeg', [...quiet, '-f', 'concat', '-safe', '0', '-i', path.join(folder, 'lista.txt'), '-vf', 'fps=30,scale=1280:720', '-t', length.toFixed(2), '-c:v', 'libx264', '-profile:v', 'high', '-level', '4.0', '-pix_fmt', 'yuv420p', '-crf', '26', '-preset', 'slow', '-g', '90', '-movflags', '+faststart', path.join(folder, 'imagem.mp4')]);
    sound(spoken, length, music, { picture: path.join(folder, 'imagem.mp4'), folder, out, id });
    execFileSync('ffmpeg', [...quiet, '-ss', (length * (cover ?? 0.5)).toFixed(2), '-i', path.join(out, `${id}.mp4`), '-frames:v', '1', '-vf', 'scale=480:-1', '-q:v', '4', path.join(out, `${id}.jpg`)]);
    console.log(id, `${length.toFixed(1)} s`, `${frames.length} quadros`, `${(fs.statSync(path.join(out, `${id}.mp4`)).size / 1e6).toFixed(2)} MB`);
    return { steps, length: Math.round(length) };
  } finally { await browser.close(); }
}
module.exports = { film };
