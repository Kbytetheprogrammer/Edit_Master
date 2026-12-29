import assert from 'node:assert/strict';
import test from 'node:test';
import { carry, clean, forgetOwn, isOwn, receive, registerOwn } from './own.js';
import { kindOfCode, ownShader, settle } from '../engine/ownShaders.js';

const WIPE = 'uniform float smoothness; // = 0.5\nuniform vec2 center /* = vec2(0.5, 0.5) */;\nvec4 transition(vec2 uv){ return mix(getFromColor(uv), getToColor(uv), progress); }';

test('an imported file keeps only known values inside their limits', () => {
  const text = clean({ kind: 'text', name: '  Neon\u0000 ', extra: 'fora', text: { font: 'Impact', size: 900, color: '#ff00aa', secondColor: 'javascript:alert(1)', onclick: 'x', shadow: { blur: -5, color: 'red' } }, animIn: { id: 'pop', d: 99 } });
  assert.equal(text.name, 'Neon'); assert.equal(text.extra, undefined);
  assert.equal(text.text.size, 40); assert.equal(text.text.secondColor, undefined); assert.equal(text.text.onclick, undefined);
  assert.deepEqual(text.text.shadow, { blur: 0 }); assert.equal(text.animIn.d, 10);
  for (const wrong of [null, 'texto', {}, { kind: 'script', code: 'x' }, { kind: 'transition', code: '' }, { kind: 'transition', code: 'x'.repeat(70_000) }, { kind: 'look', name: 'vazio', fx: [{ id: 'nao-existe' }] }]) assert.equal(clean(wrong), null);
});

test('the same content has the same name, so it is not repeated', () => {
  const [a, b, c] = [clean({ kind: 'transition', name: 'A', code: WIPE }), clean({ kind: 'transition', name: 'B', code: WIPE }), clean({ kind: 'transition', name: 'A', code: `${WIPE} ` })];
  assert.equal(a.id, b.id); assert.notEqual(a.id, c.id);
});

test('a project carries the drawing code it uses', () => {
  const item = registerOwn({ kind: 'transition', name: 'Minha', code: WIPE });
  const project = carry({ clips: [] }, item.id);
  assert.equal(project.own[item.id].code, WIPE);
  forgetOwn(item.id); assert.equal(isOwn(item.id), false);
  receive(JSON.parse(JSON.stringify(project))); assert.equal(isOwn(item.id), true);
  const shader = ownShader(item.id);
  assert.match(shader, /const float smoothness = float\(0\.5\)/); assert.match(shader, /const vec2 center = vec2\(vec2\(0\.5, 0\.5\)\)/); assert.equal(shader.match(/#version/g).length, 1);
  forgetOwn(item.id);
});

test('files that need what the program does not give are refused', () => {
  assert.equal(kindOfCode(WIPE), 'transition'); assert.equal(kindOfCode('void mainImage( out vec4 c, in vec2 p ){}'), 'effect');
  assert.throws(() => kindOfCode('void main(){}')); assert.throws(() => kindOfCode('void mainImage(out vec4 c, in vec2 p){ c = texture(iChannel1, p); }'));
  assert.throws(() => settle('uniform sampler2D luma;'));
});
