import test from 'node:test';
import assert from 'node:assert/strict';
import { EYE, planeOf, toFrame, toPicture } from './plane.js';
import * as P from './project.js';
import { itemAt } from './scene.js';
import { keyValue } from './time.js';

const place = { cx: 960, cy: 540, w: 800, h: 400 };

test('sem giro 3D a figura fica exatamente no lugar', () => {
  const m = planeOf(place);
  assert.deepEqual([toFrame(m, -1, -1), toFrame(m, 1, 1)], [[560, 340], [1360, 740]]);
  const turned = toFrame(planeOf({ ...place, rotation: 90 }), 1, 0);
  assert.ok(Math.abs(turned[0] - 960) < 1e-9 && Math.abs(turned[1] - 940) < 1e-9);
});

test('virar para o lado afasta a direita; inclinar afasta o topo', () => {
  const yaw = planeOf({ ...place, yaw: 40 });
  const height = side => toFrame(yaw, side, 1)[1] - toFrame(yaw, side, -1)[1];
  assert.ok(height(1) < 400 && height(-1) > 400);
  const pitch = planeOf({ ...place, pitch: 40 });
  const width = side => toFrame(pitch, 1, side)[0] - toFrame(pitch, -1, side)[0];
  assert.ok(width(-1) < 800 && width(1) > 800);
  assert.deepEqual(toFrame(yaw, 0, 0), [960, 540]);
});

test('é a mesma conta do CSS usado nas alças: rotate, perspective, rotateX, rotateY', () => {
  const [pitch, yaw, rotation] = [25, -50, 15].map(value => value * Math.PI / 180);
  const eye = EYE * 800; const [x0, y0] = [400 * 0.7, 200 * -0.4];
  const [x1, z1] = [x0 * Math.cos(yaw), -x0 * Math.sin(yaw)];
  const [y2, z2] = [y0 * Math.cos(pitch) - z1 * Math.sin(pitch), y0 * Math.sin(pitch) + z1 * Math.cos(pitch)];
  const k = eye / (eye - z2); const [x, y] = [x1 * k, y2 * k];
  const wanted = [960 + x * Math.cos(rotation) - y * Math.sin(rotation), 540 + x * Math.sin(rotation) + y * Math.cos(rotation)];
  const got = toFrame(planeOf({ ...place, pitch: 25, yaw: -50, rotation: 15 }), 0.7, -0.4);
  got.forEach((value, index) => assert.ok(Math.abs(value - wanted[index]) < 1e-6, `${got} ${wanted}`));
});

test('do quadro de volta para a figura', () => {
  for (const turn of [{}, { yaw: 60 }, { pitch: -45, yaw: 130, rotation: 80 }]) {
    const m = planeOf({ ...place, ...turn }); const back = toPicture(m, ...toFrame(m, 0.3, -0.8));
    assert.ok(Math.abs(back[0] - 0.3) < 1e-6 && Math.abs(back[1] + 0.8) < 1e-6);
  }
  // Vista de lado ela é só um risco: um clique perto dela cai fora.
  const thin = toPicture(planeOf({ ...place, yaw: 90 }), 900, 500);
  assert.ok(!thin || Math.abs(thin[0]) > 1);
});

test('giro 3D e ajustes de texto, máscara e efeito aceitam quadros-chave', () => {
  let project = P.createProject();
  const clip = { ...P.textClip('Olá'), out: 4, mask: { type: 'circle', x: 0, y: 0, w: 60, h: 60, rotation: 0, feather: 8, invert: false }, fx: [{ id: 'glitch', amount: 20 }] };
  project = P.addClips(project, [clip], { time: 0 });
  const { id } = project.clips[0];
  for (const [name, from, to] of [['yaw', 0, 90], ['text.size', 10, 20], ['mask.x', 0, 40], ['fx.glitch', 20, 80]]) {
    project = P.setParams(project, [id], { [name]: from }, 0);
    project = P.toggleKey(project, id, [name], 0);
    project = P.setParams(project, [id], { [name]: to }, 2);
    const now = P.clipById(project, id);
    assert.equal(now.kf[name].length, 2, name);
    assert.equal(P.paramAt(now, name, 2), to);
  }
  const at = time => itemAt(P.clipById(project, id), time);
  const half = keyValue(P.clipById(project, id).kf['text.size'], 1, 0);
  assert.ok(half > 10 && half < 20);
  assert.equal(at(1).clip.text.size, half);
  assert.deepEqual([at(2).yaw, at(2).mask.x, at(2).look.effects[0].amount], [90, 40, 0.8]);
  // Tirar a máscara leva os quadros-chave dela.
  project = P.updateClips(project, [id], { mask: undefined });
  assert.equal(P.clipById(project, id).kf['mask.x'], undefined);
  project = P.dropKeys(project, id, 'text.size');
  assert.equal(P.clipById(project, id).text.size, 10);
  assert.equal(P.clipById(project, id).kf['text.size'], undefined);
  // Um ajuste que o clipe não tem é ignorado.
  assert.deepEqual(P.setParams(project, [id], { 'shape.w': 50 }, 0).clips, project.clips);
});
