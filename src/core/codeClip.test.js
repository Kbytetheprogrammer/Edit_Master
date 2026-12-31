import test from 'node:test';
import assert from 'node:assert/strict';
import { checkCode, cleanCode, cleanParams, cleanValues, drawingSpace } from './codeClip.js';
import * as P from './project.js';

test('os ajustes do código são entendidos e conferidos', () => {
  const params = cleanParams({ size: { label: 'Tamanho', value: 120, min: 20, max: 400 }, cor: '#f80', texto: { value: 'Oi\nvocê' }, liga: true, lado: { options: ['a', ['b', 'B']], value: 'b' }, 'nome ruim': 1, constructor: 2, solto: 7 });
  assert.deepEqual(params.map(param => [param.id, param.type, param.value]), [['size', 'number', 120], ['cor', 'color', '#ff8800'], ['texto', 'text', 'Oi\nvocê'], ['liga', 'toggle', true], ['lado', 'choice', 'b'], ['solto', 'number', 7]]);
  assert.deepEqual(cleanValues(params, { size: 9999, cor: 'url(x)', liga: 'sim', lado: 'c', texto: 5, estranho: 1 }), { size: 400, cor: '#ff8800', texto: 'Oi\nvocê', liga: true, lado: 'b', solto: 7 });
  assert.deepEqual(cleanParams(null), []); assert.equal(cleanParams(Object.fromEntries(Array.from({ length: 60 }, (_, at) => [`p${at}`, at]))).length, 24);
  for (const strange of [{ a: { value: NaN, min: Infinity, max: 'x' } }, { a: { value: 5, min: 5, max: 5 } }, { a: { value: 3, min: 10, max: 1 } }]) { const [param] = cleanParams(strange); assert.ok(param.max > param.min && param.value >= param.min && param.value <= param.max && param.step > 0, JSON.stringify(param)); }
});

test('um projeto com código estragado abre sem ele', () => {
  const good = P.newClip('code', { code: cleanCode({ src: 'function draw(){}', params: { n: 5 } }) });
  const list = checkCode([good, { ...good, code: { src: 5 } }, { ...good, code: undefined }, { id: 'c', type: 'compound', inner: { clips: [good, { type: 'code' }] } }, { type: 'text' }]);
  assert.deepEqual(list.map(clip => clip.type), ['code', 'compound', 'text']); assert.equal(list[1].inner.clips.length, 1);
  assert.equal(cleanCode({ src: 'x'.repeat(60_001) }), null);
});

test('números do código aceitam quadros-chave dentro dos limites', () => {
  let project = P.createProject(); const clip = { ...P.newClip('code', { code: cleanCode({ src: 'x', params: { raio: { value: 10, min: 0, max: 50 }, cor: '#fff' } }) }), track: project.tracks[0].id }; project = { ...project, clips: [clip] };
  assert.equal(P.setParams(project, [clip.id], { 'code.values.raio': 900 }).clips[0].code.values.raio, 50);
  assert.equal(P.setParams(project, [clip.id], { 'code.values.nada': 900 }).clips[0].code.values.nada, undefined);
  assert.equal(P.hasSetting(clip, 'code.values.cor'), false);
  project = P.updateClips(project, [clip.id], { kf: { 'code.values.raio': [{ t: 0, v: 0, e: 'linear' }, { t: 5, v: 50, e: 'linear' }] } });
  assert.equal(P.clipAt(project.clips[0], 2.5).code.values.raio, 25);
  // Cut in two, the first part still knows the length of the whole.
  const [left, right] = P.splitClip(project, clip.id, 2).clips; assert.equal(left.code.length, 5); assert.equal(right.code.length, undefined); assert.equal(right.out, 5); assert.equal(right.in, 2);
});

test('o espaço do desenho é o mesmo em qualquer resolução', () => {
  assert.deepEqual([drawingSpace(3840, 2160), drawingSpace(640, 360), drawingSpace(1080, 1920), drawingSpace(540, 540)], [[1920, 1080], [1920, 1080], [1080, 1920], [1080, 1080]]);
});
