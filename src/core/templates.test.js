import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { TEMPLATES, TEMPLATE_GROUPS, assemble, fillSlot, lengthOf, slotsOf, soundsOf, swapSlot } from './templates.js';
import { WORDS } from '../ui/words.js';
import { ANIMATIONS, EFFECTS, FILTERS, LOOPS, TEXT_ANIMATIONS, TRANSITIONS } from './catalog.js';
import * as P from './project.js';
import { durationOf, endOf, keyValue } from './time.js';

const image = (id, width = 1600, height = 1600) => ({ id, name: id, type: 'image', width, height, duration: 0 });
const film = (id, width, height, duration) => ({ id, name: id, type: 'video', width, height, duration });
const make = (template, media) => assemble(template, { name: 'x', pictures: Object.fromEntries(template.scenes.map((scene, index) => [index + 1, media(index)])), sounds: Object.fromEntries(soundsOf(template).map(file => [file, { id: file, name: file }])) });
const near = (a, b, what) => assert.ok(Math.abs(a - b) < 0.02, `${what}: ${a} e ${b}`);

test('every template has its files, its words in three languages and names that exist', () => {
  const root = new URL('../../src-tauri/', import.meta.url); const files = new Set(readdirSync(new URL('modelos/', root))); const words = new Set(WORDS.map(row => row[0]));
  const ids = list => new Set(list.map(item => item[0]));
  const [moves, loops, joins, filters, effects] = [ids([...ANIMATIONS, ...TEXT_ANIMATIONS]), ids(LOOPS), ids(TRANSITIONS), ids(FILTERS), ids(EFFECTS)];
  for (const template of TEMPLATES) {
    for (const name of [`${template.id}.mp4`, `${template.id}-capa.jpg`, ...template.scenes.map(scene => `${scene}.jpg`)]) assert.ok(files.has(name), `${template.id}: falta ${name}`);
    for (const file of soundsOf(template)) assert.ok(readdirSync(new URL(`sons/${file.split('/')[0]}/`, root)).includes(`${file.split('/')[1]}.ogg`), file);
    for (const text of [template.name, template.about, template.hint, ...template.words.flatMap(([, label, example]) => [label, example]), ...(template.options || []).map(item => item[1])].filter(Boolean)) assert.ok(words.has(text), `sem tradução: ${text}`);
    assert.ok(TEMPLATE_GROUPS.some(group => group[0] === template.group));
    for (const clip of make(template, index => image(`m${index}`)).clips) {
      for (const move of [clip.animIn, clip.animOut]) assert.ok(!move || moves.has(move.id), `${template.id}: ${move?.id}`);
      assert.ok(!clip.loop || loops.has(clip.loop)); assert.ok(!clip.transition || joins.has(clip.transition.id), clip.transition?.id);
      assert.ok(!clip.filter || filters.has(clip.filter.id)); for (const effect of clip.fx || []) assert.ok(effects.has(effect.id));
    }
  }
});

test('a template has no holes, no clips on top of each other and stays the same after an edit', () => {
  for (const template of TEMPLATES) for (const media of [index => image(`m${index}`), index => film(`m${index}`, 1920, 1080, 40), index => film(`m${index}`, 1080, 1920, 1.2)]) {
    const project = make(template, media); const end = lengthOf(template);
    near(P.projectEnd(project), end, template.id);
    for (const track of project.tracks) {
      let last = track.main ? 0 : null;
      for (const clip of P.clipsOn(project, track.id)) {
        if (track.main) near(clip.start, last, `${template.id}, faixa principal`);
        assert.ok(last === null || clip.start >= last - 0.002, `${template.id}: ${clip.name} em cima do outro`);
        last = endOf(clip);
      }
    }
    const again = P.updateClips(project, [project.clips[0].id], { note: 1 });
    for (const clip of again.clips) near(clip.start, P.clipById(project, clip.id).start, `${template.id} mudou de lugar`);
  }
});

test('a picture of any shape covers its place during the whole clip', () => {
  for (const template of TEMPLATES) for (const [w, h] of [[1920, 1080], [1080, 1920], [1000, 1000], [4000, 900]]) {
    const project = make(template, index => film(`m${index}`, w, h, 60)); const frame = P.frameSize(project.canvas);
    for (const clip of project.clips.filter(item => item.slot && item.mask?.type !== 'linear' && template.id !== 'incursao')) {
      const fit = Math.min(frame.width / w, frame.height / h); const [cx, cy, cw, ch] = clip.slot.cell || [0, 0, 1, 1];
      for (let i = 0; i <= 8; i += 1) {
        const clock = clip.in + (clip.out - clip.in) * i / 8; const at = (name, fallback) => (clip.kf?.[name] ? keyValue(clip.kf[name], clock, fallback) : clip.p[name] ?? fallback);
        const scale = at('scale', 100) / 100; const x = cx + cw / 2; const y = cy + ch / 2; const walk = [at('x', 0) / 100 + 0.5 - x, at('y', 0) / 100 + 0.5 - y];
        const share = [w * fit * scale / frame.width * (1 - at('cropL', 0) / 50), h * fit * scale / frame.height * (1 - at('cropT', 0) / 50)];
        const still = clip.slot.keys?.x || clip.slot.keys?.y ? 0 : 1;
        if (template.id === 'album') continue;
        assert.ok(share[0] / 2 >= cw / 2 + Math.abs(walk[0]) * (1 - still) - 0.012 && share[1] / 2 >= ch / 2 + Math.abs(walk[1]) * (1 - still) - 0.012, `${template.id}, lugar ${clip.slot.n}, ${w}x${h}, ${i}/8: ${share} para ${[cw, ch]}, andou ${walk}`);
      }
    }
  }
});

test('the two cities of the incursion always leave no gap', () => {
  const template = TEMPLATES[0];
  for (const horizonte of [0.2, 0.42, 0.75]) for (const [w, h] of [[1920, 1080], [1080, 1920], [1600, 1600]]) {
    const project = assemble(template, { name: 'x', options: { horizonte }, pictures: { 1: film('m', w, h, 30) } }); const frame = P.frameSize(project.canvas); const fit = Math.min(frame.width / w, frame.height / h);
    const [low, high] = project.clips.filter(clip => clip.slot);
    for (let i = 0; i <= 6; i += 1) {
      const at = (clip, name) => keyValue(clip.kf[name], clip.in + (clip.out - clip.in) * i / 6, 0); const tall = h * fit * low.p.scale / 100 / frame.height;
      const y = at(low, 'y') / 100 + 0.5; assert.ok(y - tall / 2 < 0.45 && y + tall / 2 > 0.995, `${horizonte} ${w}x${h} ${i}: a cidade de baixo vai de ${y - tall / 2} a ${y + tall / 2}`);
      const up = at(high, 'y') / 100 + 0.5; near(up + at(high, 'mask.y') / 100 * tall, 0.5, 'a borda da máscara fica no meio');
    }
  }
});

test('swapping changes every clip of the place, keeps the length and starts a long video inside it', () => {
  const template = TEMPLATES.find(item => item.id === 'dicas'); const project = make(template, index => image(`m${index}`));
  const first = project.clips.find(clip => clip.slot?.n === 1); const next = swapSlot(project, first.id, film('novo', 1920, 1080, 90));
  const changed = next.clips.filter(clip => clip.slot?.n === 1); assert.equal(changed.length, 2);
  for (const clip of changed) { assert.equal(clip.mediaId, 'novo'); assert.equal(clip.type, 'video'); assert.ok(clip.in > 10 && clip.out <= 90); assert.ok(clip.slot.own); near(durationOf(clip), durationOf(P.clipById(project, clip.id)), 'duração'); }
  assert.ok(next.clips.filter(clip => clip.slot && clip.slot.n !== 1).every(clip => clip.type === 'image'));
  const fast = TEMPLATES.find(item => item.id === 'ritmo'); assert.ok(slotsOf(fast)[0].seconds > 2 && slotsOf(fast).length === 6);
  const short = fillSlot({ ...first, slot: { ...first.slot, curve: [[0, 3], [0.5, 0.5], [1, 3]] } }, film('curto', 640, 480, 0.9), { width: 1080, height: 1920 });
  near(durationOf(short), durationOf(first), 'um vídeo curto fica mais lento'); assert.ok(short.out <= 0.9);
});
