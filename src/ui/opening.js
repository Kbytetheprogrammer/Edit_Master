// The opening of the program: clips of a timeline fly in, the playhead cuts the name out of them
// and the logo goes to its place in the main menu. Only transform and opacity move, so the
// graphics card does it alone while the interface gets ready underneath.
import { command, desktop } from '../api.js';
import { lab } from '../lab.js';
import { getSettings } from './settings.js';
import { t } from './text.js';
import './opening.css';

const GLIDE = 'cubic-bezier(.16, .84, .24, 1)';
const SPRING = 'linear(0, .009, .035 2.1%, .141, .281 6.7%, .723 12.9%, .938 16.7%, 1.017, 1.077, 1.121, 1.149 24.3%, 1.159, 1.163, 1.161, 1.154 29.9%, 1.129 32.8%, 1.051 39.6%, 1.017 43.1%, .991, .977 51%, .974 53.8%, .975 57.1%, .997 69.8%, 1.003 76.9%, 1.004 83.8%, 1)';
/** Seconds of each moment, before the pace. */
const AT = { cut: 0.95, name: 1.6, slam: 1.62, shine: 2.2, leave: 2.75, end: 3.35 };

/** `full`, `short` or `off`, from the setting and the profile. */
export function openingKind({ look, power }, calm = matchMedia('(prefers-reduced-motion: reduce)').matches) {
  if (power.opening !== 'auto') return power.opening;
  if (calm || !look.animations) return 'off';
  return { full: 'full', normal: 'short' }[power.motion] || 'off';
}

const part = (name, inside = [], tag = 'div') => { const node = document.createElement(tag); node.className = name; node.append(...inside); return node; };
const letters = word => [...word].map(letter => { const node = part('op-letter', [], 'i'); node.textContent = letter; return node; });

/** A short sound made here, note by note. Silent unless the person turned it on. */
function sound(pace) {
  const audio = new AudioContext(); const out = audio.createGain(); out.gain.value = 0.22; out.connect(audio.destination);
  const start = audio.currentTime + 0.05; const when = seconds => start + seconds / pace;
  const noise = audio.createBuffer(1, audio.sampleRate, audio.sampleRate); const data = noise.getChannelData(0); for (let i = 0; i < data.length; i += 1) data[i] = Math.random() * 2 - 1;
  const voice = (source, at, length, loud) => { const gain = audio.createGain(); gain.gain.setValueAtTime(0.0001, when(at)); gain.gain.exponentialRampToValueAtTime(loud, when(at + length * 0.12)); gain.gain.exponentialRampToValueAtTime(0.0001, when(at + length)); source.connect(gain).connect(out); };
  const air = (at, length, from, to, loud) => { const source = audio.createBufferSource(); source.buffer = noise; source.loop = true; const filter = audio.createBiquadFilter(); filter.type = 'bandpass'; filter.Q.value = 1.2; filter.frequency.setValueAtTime(from, when(at)); filter.frequency.exponentialRampToValueAtTime(to, when(at + length)); source.connect(filter); voice(filter, at, length, loud); source.start(when(at)); source.stop(when(at + length)); };
  const note = (at, length, from, to, loud, type = 'sine') => { const source = audio.createOscillator(); source.type = type; source.frequency.setValueAtTime(from, when(at)); source.frequency.exponentialRampToValueAtTime(to, when(at + length)); voice(source, at, length, loud); source.start(when(at)); source.stop(when(at + length)); };
  air(0.05, 0.9, 300, 2400, 0.5);
  [0, 1, 2, 3].forEach(i => note(AT.cut + 0.1 + i * 0.12, 0.16, 520 + i * 130, 500 + i * 130, 0.35, 'triangle'));
  note(AT.slam, 0.7, 150, 38, 1.4); air(AT.slam, 0.35, 1800, 200, 0.6);
  [220, 330, 440, 660].forEach((pitch, i) => note(AT.slam + 0.12 + i * 0.05, 1.3, pitch, pitch, 0.22));
  return audio;
}

let playing = null;
/** Plays once. Resolves when the screen is free; a key or a click ends it early. */
export function playOpening({ kind = openingKind(getSettings()), loud = getSettings().power.openingSound, allowed = true } = {}) {
  if (!playing && kind !== 'off') playing = perform(kind, loud, allowed).finally(() => { playing = null; });
  return playing || Promise.resolve();
}
async function perform(kind, loud, allowed) {
  const pace = kind === 'short' ? 1.45 : 1; const many = kind === 'full';
  const root = document.documentElement;
  const edit = part('', letters('EDIT'), 'span'); const shine = part('op-shine', [], 'i'); const master = part('', [...letters('MASTER'), shine], 'strong');
  const word = part('wordmark op-word', [edit, master]); const tagline = part('tagline op-tagline'); tagline.textContent = 'CREATE WITHOUT LIMITS.';
  const lanes = part('op-lanes'); const head = part('op-head'); const ring = part('op-ring'); const sparks = part('op-sparks');
  const camera = part('op-camera', [lanes, sparks, ring, word, tagline, head]);
  const skip = part('op-skip', [], 'small'); skip.textContent = t('Qualquer tecla pula');
  const back = part('op-back'); const box = part('opening', [back, camera, skip]); box.setAttribute('aria-hidden', 'true');
  document.body.append(box); root.dataset.opening = '';
  // The curtain is already closed. Only now ask what takes a moment: if it may play, and the letters.
  const font = document.fonts.load(`${getComputedStyle(word).fontSize} Anton`, 'EDITMASTER').catch(() => {});
  if (!await allowed) { box.remove(); delete root.dataset.opening; return undefined; }
  await Promise.race([font, new Promise(done => { setTimeout(done, 300); })]);

  const moves = [];
  const move = (node, frames, at, length, easing = GLIDE) => { const made = node.animate(frames, { delay: at * 1000 / pace, duration: length * 1000 / pace, easing, fill: 'both' }); moves.push(made); return made; };

  const width = word.offsetWidth; const height = word.offsetHeight; const wide = innerWidth;
  camera.style.setProperty('--w', `${width}px`); camera.style.setProperty('--h', `${height}px`);

  // Clips come from both sides, far away, and land on their tracks.
  const rows = many ? 6 : 4; const perRow = many ? 4 : 3; const span = Math.max(width * 1.5, wide * 0.8);
  for (let row = 0; row < rows; row += 1) for (let i = 0; i < perRow; i += 1) {
    const n = row * perRow + i; const chance = k => (Math.sin(n * 91.7 + k * 47.3) + 1) / 2;
    const clip = part(`op-clip k${(i + row) % 4}`); const size = span / perRow * (0.62 + chance(1) * 0.32); const x = (i + 0.5) * span / perRow - span / 2 + (row % 2 ? 24 : -24); const y = (row - (rows - 1) / 2) * height * 0.56;
    clip.style.width = `${size}px`; clip.style.height = `${height * 0.46}px`; clip.style.margin = `${-height * 0.23}px ${-size / 2}px`; lanes.append(clip);
    const side = row % 2 ? 1 : -1; const land = `translate3d(${x}px, ${y}px, 0) rotateY(0deg) scale(1)`; const at = 0.02 + chance(2) * 0.3;
    move(clip, [
      { transform: `translate3d(${x + side * wide * (0.9 + chance(3) * 0.5)}px, ${y * 1.7}px, ${-900 + chance(4) * 1300}px) rotateY(${side * -70}deg) rotateZ(${(chance(5) - 0.5) * 30}deg)`, opacity: 0, easing: GLIDE },
      { opacity: 1, offset: 0.2 }, { transform: land, opacity: 1, offset: 0.62, easing: 'cubic-bezier(.6, 0, .9, .4)' },
      { transform: `translate3d(${x * 0.55}px, ${y * 0.1}px, 60px) rotateY(0deg) scale(.5, .16)`, opacity: 0 },
    ], at, AT.name - at + 0.05 + (x / span) * 0.3, 'linear');
  }
  move(lanes, [{ transform: 'rotateX(52deg) rotateZ(-8deg) translateY(4%)' }, { transform: 'rotateX(18deg) rotateZ(0deg)' }], 0, AT.name);

  // The playhead runs over them and leaves the letters behind.
  move(head, [{ transform: `translateX(${-width * 0.62}px) scaleY(0)`, opacity: 0 }, { transform: `translateX(${-width * 0.62}px) scaleY(1)`, opacity: 1 }], 0.25, 0.45);
  move(head, [{ transform: `translateX(${-width * 0.62}px) scaleY(1)`, opacity: 1 }, { opacity: 1, offset: 0.85 }, { transform: `translateX(${width * 0.62}px) scaleY(1)`, opacity: 0 }], AT.cut, 0.8, 'cubic-bezier(.5, 0, .4, 1)').effect.updateTiming({ fill: 'forwards' });
  [...edit.children].forEach((letter, i) => move(letter, [{ transform: 'translateY(.55em) rotateX(-95deg) scale(.7)', opacity: 0 }, { opacity: 1, offset: 0.2 }, { transform: 'none', opacity: 1 }], AT.cut + 0.12 + i * 0.09, 0.8, SPRING));

  // The block falls in front of the camera and everything shakes.
  move(master, [{ transform: 'translateZ(520px) scale(2.1) rotate(-9deg)', opacity: 0 }, { opacity: 1, offset: 0.45 }, { transform: 'none', opacity: 1 }], AT.slam - 0.3, 0.3, 'cubic-bezier(.6, 0, 1, .6)');
  move(word, [0, 7, -5, 3, -1.5, 0].map((y, i) => ({ transform: `translate(${i % 2 ? -y * 0.5 : y * 0.4}px, ${y}px) rotate(${y * 0.08}deg)` })), AT.slam, 0.42, 'linear');
  [...master.children].slice(0, 6).forEach((letter, i) => move(letter, [{ transform: 'none' }, { transform: 'translateY(-.13em) scale(1.06)', offset: 0.3 }, { transform: 'none' }], AT.slam + 0.08 + i * 0.045, 0.45, 'ease-in-out'));
  move(ring, [{ transform: 'scale(.4)', opacity: 0 }, { opacity: 0.8, offset: 0.08 }, { transform: 'scale(2.5)', opacity: 0 }], AT.slam, 0.75);
  for (let i = 0; i < (many ? 26 : 12); i += 1) {
    const chance = k => (Math.sin(i * 53.1 + k * 21.9) + 1) / 2; const spark = part(`op-spark k${i % 3}`); sparks.append(spark);
    const angle = i / (many ? 26 : 12) * Math.PI * 2 + chance(1); const far = width * (0.34 + chance(2) * 0.42); const x = Math.cos(angle) * far; const y = Math.sin(angle) * far * 0.55;
    const from = `translate(${width * 0.18 + Math.cos(angle) * width * 0.16}px, ${Math.sin(angle) * height * 0.4}px)`;
    move(spark, [{ transform: `${from} scale(0)`, opacity: 0, easing: GLIDE }, { transform: `${from} scale(1)`, opacity: 1, offset: 0.06, easing: GLIDE }, { transform: `translate(${width * 0.18 + x}px, ${y}px) rotate(${chance(3) * 400 - 200}deg) scale(${0.5 + chance(4)})`, opacity: 1, offset: 0.6, easing: 'ease-in' }, { transform: `translate(${width * 0.18 + x * 1.1}px, ${y + height * (0.7 + chance(5))}px) rotate(${chance(3) * 600 - 300}deg) scale(0)`, opacity: 0 }], AT.slam, 0.9 + chance(6) * 0.35, 'linear');
  }
  move(shine, [{ transform: 'translateX(-160%) skewX(-20deg)' }, { transform: 'translateX(720%) skewX(-20deg)' }], AT.shine, 0.55, 'ease-in-out');
  move(tagline, [{ transform: 'translateY(10px) scaleX(1.12)', opacity: 0 }, { transform: 'none', opacity: 1 }], AT.slam + 0.28, 0.6);
  move(skip, [{ opacity: 0 }, { opacity: 0.7 }], 0.7, 0.4);
  const grown = Math.min(1.28, wide * 0.86 / width);
  move(camera, [{ transform: `scale(${grown * 0.9})` }, { transform: `scale(${grown})` }], 0, AT.leave, 'cubic-bezier(.3, .6, .4, 1)');

  let audio = null; if (loud) try { audio = sound(pace); } catch { /* without a sound card it opens in silence */ }

  return new Promise(done => {
    let leaving = false; let timer = 0;
    const finish = () => {
      clearTimeout(timer); removeEventListener('keydown', press, true); removeEventListener('pointerdown', press, true);
      moves.forEach(item => item.cancel()); box.remove(); delete root.dataset.opening; root.dataset.opened = '';
      audio?.close().catch(() => {}); done();
    };
    /** The logo goes to where the main menu draws it; anywhere else it only fades. */
    const leave = soon => {
      if (leaving) return; leaving = true; clearTimeout(timer);
      const length = soon ? 0.22 : (AT.end - AT.leave) / pace; const options = { duration: length * 1000, easing: 'cubic-bezier(.5, 0, .15, 1)', fill: 'forwards' };
      const target = !soon && !document.querySelector('.dialog') && document.querySelector('.home .start .wordmark')?.getBoundingClientRect();
      if (target?.width) {
        const from = word.getBoundingClientRect(); const now = new DOMMatrix(getComputedStyle(camera).transform);
        const x = target.x + target.width / 2 - from.x - from.width / 2; const y = target.y + target.height / 2 - from.y - from.height / 2;
        // Its line goes along, so both end where the menu has them.
        moves.push(camera.animate([{ transform: `translate(0px, 0px) scale(${now.a})` }, { transform: `translate(${x}px, ${y}px) scale(${target.width / word.offsetWidth})` }], options));
        moves.push(back.animate([{ opacity: 1 }, { opacity: 0 }], { ...options, easing: 'ease-in' })); moves.push(skip.animate([{ opacity: 0 }], options));
      } else moves.push(box.animate([{ opacity: 1 }, { opacity: 0 }], options));
      if (audio && soon) audio.close().catch(() => {});
      timer = setTimeout(finish, length * 1000 + 20);
    };
    const press = event => { event.preventDefault(); event.stopPropagation(); leave(true); };
    addEventListener('keydown', press, true); addEventListener('pointerdown', press, true);
    timer = setTimeout(() => leave(false), AT.leave * 1000 / pace);
  });
}

/** When the program starts. The test that runs alone never waits for it. */
export async function openWithAnimation() {
  if (lab.on || openingKind(getSettings()) === 'off') return;
  await playOpening({ allowed: desktop ? command('self_test').then(testing => !testing).catch(() => true) : true });
}
