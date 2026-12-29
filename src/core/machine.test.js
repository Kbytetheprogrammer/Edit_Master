import assert from 'node:assert/strict';
import test from 'node:test';
import { chosenCard, strongEnough, graphicsName, recommend } from './machine.js';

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

test('the dedicated card of a laptop counts', () => {
  const cards = [{ name: 'Intel HD Graphics 620', dedicated: false }, { name: 'NVIDIA GeForce 940MX', dedicated: true }];
  const drawing = 'Intel(R) HD Graphics 620'.replace('(R)', '');
  assert.deepEqual(chosenCard({ cards, choice: 'auto' }, drawing), { graphics: 'NVIDIA GeForce 940MX', dedicated: true });
  assert.equal(chosenCard({ cards, choice: 'integrated' }, drawing).graphics, 'Intel HD Graphics 620');
  assert.equal(chosenCard({ cards, choice: 'auto', usual: 10, strong: 11 }, drawing).graphics, 'Intel HD Graphics 620');
  assert.equal(chosenCard({ cards, choice: 'auto', refused: 'silent' }, drawing).graphics, 'Intel HD Graphics 620');
  assert.deepEqual(chosenCard({ cards: [] }, 'llvmpipe'), { graphics: 'llvmpipe', dedicated: false });
  assert.equal(recommend({ threads: 4, memory: 16, graphics: 'NVIDIA GeForce 940MX' }), 'balanced');
  assert.equal(strongEnough({ threads: 4, memory: 8, dedicated: true }), true);
  assert.equal(strongEnough({ threads: 4, memory: 4, dedicated: true }), false);
  assert.equal(strongEnough({ threads: 4, memory: 8 }), false);
});
