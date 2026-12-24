import test from 'node:test';
import assert from 'node:assert/strict';
import { detect, readDie, prepare, classify, decode, safeGroup, isBack, encode, countSabers, nameCard } from '../docs/js/vision.js';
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
  // weinig tussenruimte, of een steen die wat verder weg ligt: wel een voorstel
  assert.deepEqual(safeGroup(at([...rest, [2.9, 0], [4.2, 0], [2.9, 1.3], [4.2, 1.3]]), skulls)?.safe, [0, 0, 0, 0, 1, 1, 1, 1].map(Boolean));
  assert.deepEqual(safeGroup(at([[0, 0], [1.1, 0], [0, 1.1], [1.3, 2.9], [5, 0], [6.1, 0], [5, 1.1], [6.1, 1.1]]), skulls)?.safe, [0, 0, 0, 0, 1, 1, 1, 1].map(Boolean));
  // alleen de doodskoppen apart: wel een voorstel, niet zeker
  assert.equal(safeGroup(at([[0, 0], [1.3, 0], [0, 1.3], [6, 0], [7.3, 0], [6, 1.3], [7.3, 1.3], [6, 2.6]]), skulls).sure, false);
});

test('de beige achterkant en egale vlakken zijn geen kaart, en geen voorbeeld', () => {
  const card = (f) => { const b = new Uint8Array(32 * 48 * 3); for (let i = 0; i < 32 * 48; i++) b.set(f(i % 32, Math.floor(i / 32)), i * 3); return b; };
  const sky = card(() => [225, 230, 240]), art = card((x, y) => ((x >> 3) + (y >> 3)) % 2 ? [30, 60, 160] : [230, 90, 60]);
  assert.equal(isBack(sky), true);
  assert.equal(isBack(card((x, y) => (Math.hypot(x - 16, y - 24) < 8 ? [70, 45, 30] : [222, 203, 168]))), true);
  assert.equal(isBack(art), false);
  assert.equal(prepare([{ kind: 'card', label: 'chest', data: encode(sky) }], 'card').length, 0);
  assert.equal(prepare([{ kind: 'card', label: 'chest', data: encode(art) }], 'card').length, 1);
});

// Nagetekende zeeslagkaart: lucht, donkere zeilen, lichte horizon, zee en bovenaan n witte sabels.
function shipCard(n, { flip = false, shift = 0 } = {}) {
  const b = new Uint8Array(32 * 48 * 3);
  for (let y = 0; y < 48; y++) for (let x = 0; x < 32; x++) {
    let c = y < 27 ? [70, 130, 215] : y < 36 ? [205, 215, 225] : [50, 90, 160];
    if (y > 12 && y < 28 && x > 3 && x < 28) c = [60, 50, 45];
    if (y > 8 && (x >> 2) % 2 && (y >> 2) % 2) c = c.map((v) => v * 0.6);
    for (let i = 0; i < n; i++) if (y < 6 && Math.abs(x - shift - 15.5 - (i - (n - 1) / 2) * 6.3) < 2.3) c = [215, 210, 205];
    b.set(c, ((flip ? 47 - y : y) * 32 + (flip ? 31 - x : x)) * 3);
  }
  return b;
}
test('zeeslagkaart: het aantal sabels wordt geteld', () => {
  for (const n of [2, 3, 4]) for (const flip of [false, true]) for (const shift of [-1, 0, 1]) {
    const r = countSabers(shipCard(n, { flip, shift }));
    assert.deepEqual([r.count, r.sure], [n, true]);
  }
  assert.equal(countSabers(shipCard(0)).sure, false); // sabels niet te zien
  // één voorbeeld van een zeeslagkaart is genoeg om ze alle drie te benoemen
  const known = prepare([{ kind: 'card', label: 'ship2', data: encode(shipCard(2)) }], 'card');
  assert.equal(nameCard(shipCard(4), known).label, 'ship4');
  // sabels onzichtbaar: wel een zeeslagkaart, maar het aantal wordt gevraagd
  const hidden = nameCard(shipCard(0), prepare([{ kind: 'card', label: 'ship2', data: encode(shipCard(0)) }], 'card'));
  assert.deepEqual([hidden.label, hidden.ship], [null, true]);
});
