import test from 'node:test';
import assert from 'node:assert/strict';
import * as P from './project.js';
import { EMPTY_BRAND, cleanBrand, dress, logoPlace } from './brand.js';
import { endOf } from './time.js';

const file = (id, type, width, height, duration = 0) => ({ id, name: id, type, width, height, duration });
const films = { logo: file('logo', 'image', 400, 400), opening: file('abre', 'video', 1920, 1080, 2), closing: file('fecha', 'video', 1920, 1080, 4) };
const brand = { ...EMPTY_BRAND, colors: ['#112233', '#445566'], font: 'Barlow' };
const montage = () => P.addClips(P.addClips(P.createProject('x'), [P.clipFromMedia(file('v', 'video', 1920, 1080, 10))]), [P.textClip('oi')], { time: 1 });

test('opening, ending and logo take their places, and dressing twice changes nothing', () => {
  const once = dress(montage(), brand, films); const twice = dress(once, brand, films);
  for (const project of [once, twice]) {
    const part = name => project.clips.filter(clip => clip.brand === name);
    assert.deepEqual(['logo', 'opening', 'closing'].map(name => part(name).length), [1, 1, 1]);
    assert.equal(part('opening')[0].start, 0); assert.ok(Math.abs(part('closing')[0].start - 12) < 1e-6); assert.ok(Math.abs(part('logo')[0].start - 2) < 1e-6 && Math.abs(endOf(part('logo')[0]) - 12) < 1e-6);
    const title = project.clips.find(clip => clip.text); assert.ok(Math.abs(title.start - 3) < 1e-6); assert.equal(title.text.color, '#112233'); assert.equal(title.text.font, 'Barlow');
  }
});
test('the logo stays inside the frame in every shape and corner', () => {
  for (const ratio of ['16:9', '9:16', '1:1']) for (const corner of ['tl', 'tr', 'bl', 'br']) for (const [w, h] of [[400, 400], [1200, 200], [200, 900]]) {
    const canvas = { ...P.createProject().canvas, ratio }; const frame = P.frameSize(canvas); const place = logoPlace({ ...brand, corner, size: 20 }, { width: w, height: h }, canvas);
    const fit = Math.min(frame.width / w, frame.height / h) * place.scale / 100;
    assert.ok(Math.abs(place.x) + w * fit / frame.width * 50 < 50 && Math.abs(place.y) + h * fit / frame.height * 50 < 50, `${ratio} ${corner} ${w}x${h}`);
  }
});
test('a damaged brand becomes an empty one', () => { assert.deepEqual(cleanBrand({ size: 'x', colors: ['red', '#ABCDEF'], corner: 'meio', font: 4 }), { ...EMPTY_BRAND, colors: ['#ABCDEF'] }); assert.deepEqual(cleanBrand(null), EMPTY_BRAND); });
