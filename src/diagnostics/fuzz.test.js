import assert from 'node:assert/strict';
import test from 'node:test';
import { session } from './fuzz.js';

test('random editing sessions keep the project sound', () => {
  for (let seed = 1; seed <= 120; seed += 1) assert.equal(session(seed), null);
});
