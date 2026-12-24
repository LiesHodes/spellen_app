import test from 'node:test';
import assert from 'node:assert/strict';
import { detect, readDie, prepare, classify, decode } from '../docs/js/vision.js';
import { DICE } from '../docs/js/samples.js';
import { SYMBOL_KEYS } from '../docs/js/rules.js';

test('elk steensymbool wordt herkend aan de andere voorbeelden', () => {
  assert.deepEqual([...new Set(DICE.map((d) => d.label))].sort(), [...SYMBOL_KEYS].sort());
  for (const d of DICE) {
    const r = classify(decode(d.data), prepare(DICE.filter((x) => x !== d), 'die'), 'die');
    assert.equal(r.label, d.label);
    assert.ok(r.sure);
  }
});

test('een onbekend symbool wordt gevraagd in plaats van geraden', () => {
  const skull = DICE.find((d) => d.label === 'skull');
  assert.equal(classify(decode(skull.data), prepare(DICE.filter((d) => d.label !== 'skull'), 'die'), 'die').label, null);
});

test('stenen worden gevonden; witte vlekken zonder symbool niet', () => {
  const width = 600, height = 800, data = new Uint8ClampedArray(width * height * 4);
  const box = (x, y, w, h, c) => { for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) data.set([...c, 255], (j * width + i) * 4); };
  box(0, 0, width, height, [30, 90, 60]);
  const at = [[80, 90], [300, 120], [200, 400], [255, 400]]; // de laatste twee raken elkaar
  for (const [x, y] of at) { box(x, y, 55, 55, [235, 232, 225]); box(x + 17, y + 24, 22, 7, [40, 40, 45]); }
  box(450, 600, 55, 55, [235, 232, 225]);
  const img = { data, width, height };
  const { dice, card } = detect(img);
  assert.equal(dice.length, 4);
  assert.equal(card, null);
  assert.ok(dice.every((q) => readDie(img, q)));
});
