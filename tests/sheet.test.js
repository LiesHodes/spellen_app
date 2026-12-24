import { test } from 'node:test';
import assert from 'node:assert/strict';
import { solve, solveExact, pack, unpackCols } from '../docs/js/sheet.js';
import { replay } from '../docs/js/rules.js';
import { finishedGames, playerStats, records, competition } from '../docs/js/stats.js';

// Drie echte blaadjes; het aantal regels per kolom verschilt van het aantal rondes.
const A = [[800, '-', 300, 1400, 2200, 3200, 4500, 5500, 5100, '-', 6100], ['-', '~', '-', 400, '-', 800, '-', 400, '-', 1300], [600, 100, 1500, 1700, '-', 2100, '-', '~', 4100, 3600]];
const B = [[1200, 200, '-', 1000, 1600, 600, '-', 1400, 3000, '-', '-'], [1000, 1800, '-', '-', 2100, 1100, 1900, 2800, 4800, '-', 4800], [800, 1600, 2500, '-', '~', 4200, 4700, 5700, 6700]];
const C = [[1200, '~', '-', 1800, '~', 4500, 5300, 5900, '~', 6200], [800, 400, 1000, 2000, 3300, 2900, 3400, 4200, '-', '-', 3700, 4900, 5700]];
const rounds = (r, n) => r.steps.length / n;

test('scoreblad: rondes volgen uit streepjes, golfjes en gedaalde standen', () => {
  for (const [cols, turns] of [[A, 27], [B, 29], [C, 20]]) {
    const r = solveExact(cols);
    assert.equal(r.steps.length, turns);
    assert.deepEqual(r.notes, []);
    assert.deepEqual(r.cols.map((c) => c.map((e) => e.value)), cols);
  }
  const waves = solveExact(C).steps.filter((s) => s.kind === '~').map((s) => s.deltas);
  assert.deepEqual(waves, [[0, -400], [0, -400], [0, -500]]);
  assert.equal(rounds(solveExact(A), 3), 9);
});

test('scoreblad: leesfouten worden hersteld als het potje anders niet klopt', () => {
  const read = (cols, change) => { const c = cols.map((x) => x.map((v) => ({ alts: [[v, 0]], drop: 99 }))); change(c); return solve(c); };
  // 6500 gelezen waar 5500 ook kon, en een dwarsstreep van de 5 die op een streepje lijkt
  const r = read(A, (c) => { c[0][7].alts = [[6500, 0], [5500, 1]]; c[0].splice(6, 0, { alts: [['-', 0]], drop: 1.5 }); });
  assert.deepEqual(r.cols[0].map((e) => e.value), A[0]);
  assert.equal(r.steps.length, 27);
});

test('scoreblad: een vergeten regel geeft een melding, geen fout', () => {
  const cols = C.map((c) => [...c]);
  cols[1].splice(5, 1); // Brigitte schreef het verlies van ronde 5 niet op
  assert.ok(solveExact(cols).notes.length);
});

const asGame = (cols, ids, id) => ({ id, player_ids: ids, variant: 'old', competition_id: null, status: 'finished', started_at: '2026-12-20T12:00:00Z', rules: { target: 6000, sheet: pack(cols, solveExact(cols)) } });

test('scoreblad als potje', () => {
  const game = asGame(B, ['lot', 'ben', 'mama'], 'g');
  const r = replay(game, []);
  assert.deepEqual(r.totals, { lot: 3000, ben: 4800, mama: 6700 });
  assert.deepEqual(r.winners, ['mama']);
  assert.equal(r.round, 10);
  assert.equal(r.steps[14].result.others, -1000);
  assert.deepEqual(unpackCols(game.rules.sheet), B);
});

test('scoreblad telt mee voor stand, minpunten, reeksen en verloop, niet voor kaarten en stenen', () => {
  const results = finishedGames({ games: [asGame(A, ['papa', 'lot', 'lies'], 'a'), asGame(B, ['lot', 'ben', 'mama'], 'b')], turns: [] });
  const st = Object.fromEntries(playerStats(results).map((s) => [s.id, s]));
  assert.equal(st.lot.games, 2);
  assert.equal(st.lot.full, 0);
  assert.equal(st.lot.points, 1300 + 3000);
  assert.equal(st.lot.minus, 400 + 1000 + 1000); // door Lies, eigen zeeslag, door Mama
  assert.equal(st.lies.minus, 500 + 500);
  assert.equal(st.papa.wins, 1);
  assert.equal(st.ben.bustStreak, 2);
  assert.deepEqual(st.mama.curves[0].slice(0, 6), [0, 800, 1600, 2500, 2500, 2500]);
  for (const k of ['turns', 'skulls', 'busts', 'islands', 'bestTurn', 'shipTries', 'damage']) assert.equal(st.lot[k], 0, k);
  const rec = records(results);
  assert.equal(rec.game.value, 6700);
  for (const k of ['turn', 'turnSkulls', 'gameSkulls', 'comeback', 'fastest']) assert.equal(rec[k], undefined, k);
  assert.equal(competition(Object.values(st))[0].id, 'mama');
});

test('scoreblad blijft klein genoeg voor de opslag, ook met tien spelers', () => {
  const cols = Array.from({ length: 10 }, (_, p) => Array.from({ length: 25 }, (_, i) => (i % 3 ? 200 * (i + 1) + 100 * p : '-')));
  assert.ok(JSON.stringify(asGame(cols, cols.map((_, i) => `p${i}`), 'x').rules).length < 4000);
});
