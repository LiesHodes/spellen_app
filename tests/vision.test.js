import test from 'node:test';
import assert from 'node:assert/strict';
import { detect, readDie, prepare, classify, decode, safeGroup } from '../docs/js/vision.js';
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

test('schateiland: veilige stenen als groepje apart van de doodskoppen', () => {
  const at = (l) => l.map(([x, y]) => [[x, y], [x + 1, y], [x + 1, y + 1], [x, y + 1]]);
  const skulls = [1, 1, 1, 0, 0, 0, 0, 0].map(Boolean);
  const rest = [[0, 0], [1.3, 0], [0, 1.3], [1.3, 1.3]];
  const far = safeGroup(at([...rest, [6, 0], [7.3, 0], [6, 1.3], [7.3, 1.3]]), skulls);
  assert.deepEqual(far, { safe: [0, 0, 0, 0, 1, 1, 1, 1].map(Boolean), sure: true });
  // alles door elkaar, of doodskoppen in beide groepjes: geen uitspraak
  assert.equal(safeGroup(at([...rest, [2.6, 0], [3.9, 0], [2.6, 1.3], [3.9, 1.3]]), skulls), null);
  assert.equal(safeGroup(at([...rest, [6, 0], [7.3, 0], [6, 1.3], [7.3, 1.3]]), [1, 1, 0, 0, 1, 0, 0, 0].map(Boolean)), null);
  // alleen de doodskoppen apart: wel een voorstel, niet zeker
  assert.equal(safeGroup(at([[0, 0], [1.3, 0], [0, 1.3], [6, 0], [7.3, 0], [6, 1.3], [7.3, 1.3], [6, 2.6]]), skulls).sure, false);
});
