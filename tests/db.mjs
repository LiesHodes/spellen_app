// Test de databasefuncties tegen een lege, lokale Postgres (nooit tegen productie).
// Gebruik: PGHOST=... PGPORT=... PGUSER=... node tests/db.mjs   (vereist: npm i pg)
import assert from 'node:assert/strict';
import { randomUUID as uuid } from 'node:crypto';
import pg from 'pg';

const c = new pg.Client();
await c.connect();
await c.query('set role anon');
const val = async (sql, params) => (await c.query(sql, params)).rows[0].v;
const push = (code, kind, row) => val('select public.bg_push($1, $2, $3) v', [code, kind, JSON.stringify(row)]);
const load = (code, since = 0) => val('select public.bg_load($1, $2) v', [code, since]);
const fails = (promise, message) => assert.rejects(promise, (e) => e.message.includes(message));

const A = (await val("select public.bg_create_group('A') v")).code;
const B = (await val("select public.bg_create_group('B') v")).code;
assert.match(A, /^[A-HJ-NP-Z2-9]{12}$/);

// Tabellen en interne functies zijn dicht voor bezoekers.
for (const t of ['groups', 'players', 'games', 'turns', 'competitions', 'scan_usage'])
  await fails(c.query(`select * from public.bg_${t}`), 'permission denied');
await fails(c.query("select public.bg_claim_scan('x', 1, 1)"), 'permission denied');
await fails(c.query('select public.bg_new_code()'), 'permission denied');
assert.equal(await load('NOPE'), null);
await fails(push('NOPE', 'player', { id: uuid(), name: 'x' }), 'UNKNOWN_CODE');

// Groepen kunnen niet bij elkaars gegevens.
const [p1, p2, other] = [uuid(), uuid(), uuid()];
await push(A, 'player', { id: p1, name: 'Anna' });
await push(A, 'player', { id: p2, name: 'Bo', color: 1 });
await push(B, 'player', { id: other, name: 'Vreemd' });
await fails(push(B, 'player', { id: p1, name: 'Gekaapt' }), 'INVALID');
const game = { id: uuid(), variant: 'old', rules: { target: 6000 }, player_ids: [p1, p2] };
await fails(push(A, 'game', { ...game, player_ids: [p1, other] }), 'INVALID');
await fails(push(A, 'game', { ...game, player_ids: [p1, p1] }), 'INVALID');
await push(A, 'game', game);

// Beurten: geldige stenen, en elke beurt maar één keer.
const dice = { coin: 4, skull: 4, saber: 0, monkey: 0, parrot: 0, diamond: 0 };
const turn = { id: uuid(), game_id: game.id, seq: 0, player_id: p1, card: 'coin', dice, island: true };
await push(A, 'turn', turn);
await fails(push(A, 'turn', { ...turn, id: uuid() }), 'TURN_TAKEN');
await fails(push(A, 'turn', { ...turn, id: uuid(), seq: 1, dice: { ...dice, coin: 3 } }), 'INVALID');
await fails(push(A, 'turn', { ...turn, id: uuid(), seq: 1, dice: { coin: 'a' } }), 'INVALID');
await fails(push(A, 'turn', { ...turn, id: uuid(), seq: 1, player_id: other }), 'INVALID');
await fails(push(B, 'turn', { ...turn, island: false }), 'INVALID');

// Alleen wijzigingen ophalen; na wissen is de plek weer vrij.
let s = await load(A);
assert.equal(s.turns.length, 1);
assert.ok(!('group_id' in s.turns[0]));
const since = s.version;
await push(A, 'turn', { ...turn, deleted: true });
s = await load(A, since);
assert.equal(s.turns[0].deleted, true);
assert.equal(s.players.length, 0);
await push(A, 'turn', { ...turn, id: uuid() });

const fresh = await val('select public.bg_rotate_code($1) v', [A]);
assert.equal(await load(A), null);
assert.ok(await load(fresh));

// Scanlimieten.
await c.query('reset role');
await c.query('set role service_role');
const claim = (code, perGroup, total) => val('select public.bg_claim_scan($1, $2, $3) v', [code, perGroup, total]);
assert.equal(await claim(fresh, 2, 1000), 'ok');
assert.equal(await claim(fresh, 2, 1000), 'ok');
assert.equal(await claim(fresh, 2, 1000), 'limit');
assert.equal(await claim(fresh, 9, 2), 'limit');
assert.equal(await claim('NOPE', 9, 1000), 'unknown_code');

await c.end();
console.log('Databasetests geslaagd');
