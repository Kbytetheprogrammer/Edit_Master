import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { ANIMATIONS_IN_CODE } from '../core/animations.js';
import { cleanParams, cleanValues } from '../core/codeClip.js';
import { World, openWorlds, replay } from './codeWorld.js';

const file = readFileSync(fileURLToPath(import.meta.resolve('@jitl/quickjs-ng-wasmfile-release-sync/wasm')));
const module = await openWorlds(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength));
const at = { width: 1920, height: 1080, time: 1, duration: 5, values: {} };

/** A canvas that only writes down what is asked of it. */
function paper() {
  const done = [];
  const context = new Proxy({ canvas: { width: 1920, height: 1080 } }, {
    get: (own, name) => (name in own ? own[name] : /^create/.test(name) ? (...list) => ({ made: name, list, addColorStop: (...stop) => done.push(['stop', ...stop]) }) : (...list) => { done.push([name, ...list]); }),
    set: (own, name, value) => { done.push([`${String(name)}=`, value]); return true; },
  });
  return { context, done };
}
function notesOf(src, moment = at) { const world = new World(module, src, { measure: () => ({ width: 40 }) }); try { return world.frame(moment); } finally { world.close(); } }
function drawn(src, unit = 1) { const main = paper(); const sheets = []; replay(notesOf(src), main.context, unit, () => { const sheet = paper(); sheets.push(sheet); return sheet.context; }, svg => ({ svg, steps: [], arc(...list) { this.steps.push(list); } })); return { done: main.done, sheets }; }

test('o que o código pede ao lápis chega à tela', () => {
  const { done } = drawn(`export const PARAMS = {}; export default function draw(ctx, { time }) { ctx.save(); ctx.fillStyle = '#ff0000'; ctx.font = '700 80px Anton'; ctx.fillText('Olá ' + time, 10, 20); ctx.restore(); ctx.roundRect(1, 2, 3, 4, [5, 6]); ctx.setLineDash([4, 2]); ctx.fill('evenodd'); }`, 0.5);
  assert.deepEqual(done, [['setTransform', 0.5, 0, 0, 0.5, 0, 0], ['save'], ['fillStyle=', '#ff0000'], ['font=', '700 80px Anton'], ['fillText', 'Olá 1', 10, 20], ['restore'], ['roundRect', 1, 2, 3, 4, [5, 6]], ['setLineDash', [4, 2]], ['fill', 'evenodd']]);
});

test('degradês, caminhos e folhas valem em todos os quadros, mesmo criados fora do draw', () => {
  const src = `const p = new Path2D('M0 0L9 9'); p.arc(1, 2, 3, 0, 6); let g; const layer = createLayer();
    function draw(ctx) { g = g || (() => { const made = ctx.createLinearGradient(0, 0, 9, 9); made.addColorStop(0, '#fff'); return made; })(); ctx.fillStyle = g; ctx.fill(p); layer.ctx.fillRect(1, 1, 2, 2); ctx.drawImage(layer, 5, 6); }`;
  const world = new World(module, src);
  for (const time of [0, 1, 0.5]) {
    const main = paper(); const sheets = []; replay(world.frame({ ...at, time }), main.context, 1, () => { const sheet = paper(); sheets.push(sheet); return sheet.context; }, svg => ({ svg, steps: [], arc(...list) { this.steps.push(list); } }));
    assert.equal(main.done.find(item => item[0] === 'fillStyle=')[1].made, 'createLinearGradient'); assert.deepEqual(main.done.find(item => item[0] === 'fill')[1].steps, [[1, 2, 3, 0, 6]]); assert.equal(main.done.find(item => item[0] === 'fill')[1].svg, 'M0 0L9 9');
    assert.deepEqual(sheets[0].done.at(-1), ['fillRect', 1, 1, 2, 2]); assert.deepEqual(main.done.at(-1).slice(2), [5, 6, 1920, 1080]);
  }
  world.close();
});

test('o código não alcança nada fora do desenho', () => {
  const names = ['fetch', 'XMLHttpRequest', 'WebSocket', 'window', 'document', 'self', 'process', 'require', 'localStorage', 'navigator', 'setTimeout', 'Worker', 'importScripts', '__TAURI_INTERNALS__', 'std', 'os', 'WebAssembly', 'performance'];
  const world = new World(module, `const seen = ${JSON.stringify(names)}.filter(name => typeof globalThis[name] !== 'undefined'); function draw() { console.log(JSON.stringify(seen)); }`); world.frame(at); assert.deepEqual(world.logs, ['[]']); world.close();
  // Not even through the constructors of what it receives.
  const second = new World(module, `function draw(ctx) { const make = ctx.constructor.constructor; console.log(typeof make('return globalThis')().fetch, typeof make('return this')().document); }`); second.frame(at); assert.deepEqual(second.logs, ['undefined undefined']); second.close();
  assert.throws(() => notesOf('import("fs"); function draw() { throw new Error("chegou"); }'), /chegou/);
  // A filter that would look for a file is not used.
  assert.deepEqual(drawn(`function draw(ctx) { ctx.filter = 'url(http://a/b.svg#x)'; ctx.filter = 'blur(4px) drop-shadow(0 0 2px rgba(0, 0, 0, 0.5))'; }`, 2).done.slice(1), [['filter=', 'none'], ['filter=', 'blur(8px) drop-shadow(0 0 4px rgba(0, 0, 0, 0.5))']]);
});

test('código parado, guloso ou errado para com uma explicação', () => {
  const fails = (src, words) => assert.throws(() => { const world = new World(module, src, { limit: 250 }); try { world.frame(at, 250); } finally { world.close(); } }, words);
  fails('function draw() { while (true) {} }', /demora demais/); fails('for (;;) {}', /demora demais/); fails('function draw(ctx) { for (;;) ctx.beginPath(); }', /demora demais|Too much/);
  fails('function draw() { const all = []; for (;;) all.push(new Array(100000).fill(1.5)); }', /memory|demora/); fails('const x = 1;', /função chamada draw/); fails('function draw(ctx) {\n\n  ctx.nada();\n}', /linha 3: ctx\.nada/); fails('function draw( {', /linha 1/);
  fails('function draw() { Date.now(); }', /use time/); fails('function draw(ctx) { ctx.drawImage({}, 0, 0); }', /createLayer/);
});

test('notas estranhas não quebram quem desenha', () => {
  const { context } = paper(); const strange = [[1e9, -1, 0], [23, -1, 1, 1e9], [0, -1, 50, 1], [NaN, NaN, NaN], [100, -1, 1, NaN], [28, -1, 1, 77], [31, 3, 1, 4], [32, 9, 1, 8]];
  for (const numbers of strange) replay({ numbers: Float64Array.from(numbers), names: [] }, context, 1, () => context, () => ({}));
});

test('as animações do programa funcionam, em pé e deitado, e se repetem iguais', () => {
  for (const [id, , src, seconds] of ANIMATIONS_IN_CODE) for (const [width, height] of [[1920, 1080], [1080, 1920]]) {
    const world = new World(module, src, { width, height, measure: (font, space, text) => ({ width: text.length * 40 }) }); const params = cleanParams(world.declared); const values = cleanValues(params);
    assert.ok(params.length >= 5, id); assert.equal(params.length, Object.keys(world.declared).length, id);
    const frame = time => { const { numbers, names } = world.frame({ width, height, time, duration: seconds, values }); assert.ok((numbers.length > 20 || time > seconds * 0.9) && numbers.every(Number.isFinite), `${id} ${time}`); assert.ok(names.length); return JSON.stringify([...numbers].map(value => +value.toFixed(6))); };
    frame(0.4); const middle = frame(seconds / 2); frame(seconds * 0.97); assert.equal(frame(seconds / 2), middle, id); world.close();
  }
});
