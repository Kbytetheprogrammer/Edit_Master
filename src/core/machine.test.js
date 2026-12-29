import assert from 'node:assert/strict';
import test from 'node:test';
import { graphicsName, recommend } from './machine.js';

test('each kind of computer gets its profile', () => {
  const cases = [
    ['light', { threads: 2, memory: 4, graphics: 'Intel(R) HD Graphics 4000' }],
    ['light', { threads: 4, memory: 7.9, graphics: 'Intel(R) UHD Graphics 600' }],
    ['light', { threads: 4, memory: 15.9, graphics: 'Intel(R) HD Graphics 520' }],
    ['light', { threads: 16, memory: 31.9, graphics: 'Microsoft Basic Render Driver' }],
    ['balanced', { threads: 4, memory: 7.9, graphics: 'NVIDIA GeForce GTX 1050 Ti' }],
    ['balanced', { threads: 8, memory: 7.9, graphics: 'Intel(R) Iris(R) Xe Graphics' }],
    ['balanced', { threads: 12, memory: 15.9, graphics: 'AMD Radeon(TM) Graphics' }],
    ['full', { threads: 12, memory: 15.9, graphics: 'NVIDIA GeForce RTX 3060' }],
    ['full', { threads: 16, memory: 31.9, graphics: 'AMD Radeon RX 6700 XT' }],
    ['balanced', {}],
  ];
  for (const [profile, machine] of cases) assert.equal(recommend(machine), profile, JSON.stringify(machine));
});

test('the name of the graphics card comes clean', () => {
  assert.equal(graphicsName('ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 (0x00002504) Direct3D11 vs_5_0 ps_5_0, D3D11)'), 'NVIDIA GeForce RTX 3060');
  assert.equal(graphicsName('ANGLE (Intel, Intel(R) UHD Graphics 600 (0x00003185) Direct3D11 vs_5_0 ps_5_0, D3D11)'), 'Intel UHD Graphics 600');
  assert.equal(graphicsName(''), '');
});
