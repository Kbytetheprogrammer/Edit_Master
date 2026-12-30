import test from 'node:test';
import assert from 'node:assert/strict';
import { EVERY, afterLook, mayInstall, mayLook } from './updating.js';

const now = 1_800_000_000_000;
const info = { available: true, installs: true, ready: false };
const look = values => afterLook({ info, id: '1.0.2+230', when: 'open', now, auto: true, skipped: '', later: null, tried: null, ...values });

test('procura a cada abertura e na página, e de vez em quando se ficar aberto', () => {
  const ask = values => mayLook({ when: 'open', now, last: now - 1000, check: true, busy: false, ...values });
  assert.ok(ask({}) && ask({ when: 'page' }));
  assert.ok(!ask({ when: 'hour' }) && ask({ when: 'hour', last: now - EVERY }) && ask({ when: 'hour', last: 0 }));
  assert.ok(ask({ when: 'hour', last: now + EVERY }), 'relógio do computador que andou para trás');
  for (const when of ['open', 'page', 'hour']) assert.ok(!ask({ when, check: false, last: 0 }) && !ask({ when, busy: true, last: 0 }));
});

test('baixa sozinha e só avisa quando está pronta', () => {
  assert.deepEqual(look({}), { shown: false, download: true });
  assert.deepEqual(look({ info: { ...info, ready: true } }), { shown: true, download: false });
  assert.deepEqual(look({ when: 'page' }), { shown: false, download: true });
  assert.deepEqual(look({ auto: false }), { shown: true, download: false });
  assert.deepEqual(look({ info: { ...info, installs: false } }), { shown: true, download: false }, 'sem arquivo assinado, só a página');
});

test('respeita quem pulou, adiou ou ficou sem internet no meio', () => {
  const mark = { id: '1.0.2+230', at: now - 1000 };
  assert.deepEqual(look({ skipped: '1.0.2+230' }), { shown: false, download: false });
  assert.deepEqual(look({ info: { ...info, available: false } }), { shown: false, download: false });
  assert.deepEqual(look({ info: { ...info, ready: true }, later: mark }), { shown: false, download: false });
  assert.deepEqual(look({ tried: mark }), { shown: true, download: false }, 'não recomeça o download a cada abertura');
  assert.deepEqual(look({ tried: { ...mark, at: now - EVERY } }), { shown: false, download: true });
  assert.deepEqual(look({ tried: { ...mark, id: '1.0.1+225' } }), { shown: false, download: true }, 'outra versão é outra conversa');
});

test('ao abrir, instala uma vez só e nunca por cima de um trabalho', () => {
  const ask = values => mayInstall({ id: '1.0.2+230', check: true, atOpen: true, skipped: '', stopped: null, free: true, ...values });
  assert.ok(ask({}) && ask({ stopped: { id: '1.0.1+225' } }));
  for (const no of [{ id: '' }, { check: false }, { atOpen: false }, { skipped: '1.0.2+230' }, { stopped: { id: '1.0.2+230' } }, { free: false }]) assert.ok(!ask(no), JSON.stringify(no));
});
