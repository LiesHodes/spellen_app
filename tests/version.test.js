import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { currentVersion } from '../scripts/version.mjs';
import { VERSION } from '../docs/js/version.js';
import { readVersion, wantsUpdate } from '../docs/js/update.js';

const read = (f) => readFileSync(new URL(`../docs/${f}`, import.meta.url), 'utf8');

test('het versiekenmerk is bijgewerkt (draai anders: npm run version)', () => {
  assert.equal(VERSION, currentVersion());
  assert.equal(readVersion(read('js/version.js')), VERSION);
});

test('elk bestand van de app is ook zonder internet beschikbaar', () => {
  const sw = read('sw.js');
  for (const f of readdirSync(new URL('../docs/js/', import.meta.url))) assert.ok(sw.includes(`'${f.replace('.js', '')}'`), f);
});

test('alleen herladen voor een echt nieuwe versie, en maar één keer', () => {
  assert.ok(wantsUpdate('a', 'b', null));
  assert.ok(!wantsUpdate('a', 'a', null));
  assert.ok(!wantsUpdate('a', 'b', 'b'));
  assert.ok(!wantsUpdate('a', null, null));
  assert.equal(readVersion('<html>niet gevonden</html>'), null);
});
