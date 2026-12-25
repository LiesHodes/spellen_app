// Test de databasefuncties tegen een lege, lokale Postgres (nooit tegen productie).
// Gebruik: PGHOST=... PGPORT=... PGUSER=... node tests/db.mjs   (vereist: npm i pg)
import assert from 'node:assert/strict';
import { randomUUID as uuid } from 'node:crypto';
import pg from 'pg';
import { toLog } from '../docs/js/pack.js';
import { CARD_KEYS } from '../docs/js/rules.js';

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
for (const t of ['groups', 'players', 'games', 'turns', 'competitions', 'samples'])
  await fails(c.query(`select * from public.bg_${t}`), 'permission denied');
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

// Scanvoorbeelden: delen, wissen en grenzen.
const teach = (code, add, remove = []) => val('select public.bg_push_samples($1, $2, $3) v', [code, JSON.stringify(add), remove]);
const sample = () => ({ id: uuid(), kind: 'die', label: 'coin', data: 'AAAA' });
const one = sample();
await teach(fresh, [one, sample()]);
assert.equal((await load(fresh)).samples.length, 2);
await teach(B, [one], [one.id]); // andere groep verandert niets
assert.equal((await load(fresh)).samples.filter((x) => !x.deleted).length, 2);
await teach(fresh, [], [one.id]);
assert.deepEqual((await load(fresh)).samples.filter((x) => x.deleted).map((x) => x.data), ['']);
await fails(teach('NOPE', []), 'UNKNOWN_CODE');
await fails(teach(fresh, [{ ...sample(), data: 'A'.repeat(7000) }]), 'check constraint');
await teach(fresh, Array.from({ length: 200 }, sample));
await fails(teach(fresh, Array.from({ length: 200 }, sample)), 'INVALID');

// Eerste keer laden: nieuwste potjes heel, oudere als verslag dat de app precies zo kan lezen.
const C = (await val("select public.bg_create_group('C') v")).code;
const [c1, c2] = [uuid(), uuid()];
await push(C, 'player', { id: c1, name: 'Anna' });
await push(C, 'player', { id: c2, name: 'Bo' });
const cards = CARD_KEYS;
const made = [];
for (let n = 0; n < 4; n++) {
  const g = { id: uuid(), variant: 'new', rules: { target: 6000 }, player_ids: [c2, c1], status: 'finished', started_at: `2026-12-2${n}T12:00:00.000Z` };
  await push(C, 'game', g);
  const turns = cards.map((card, i) => ({ id: uuid(), game_id: g.id, seq: i, player_id: g.player_ids[i % 2], card, scanned: true,
    dice: { coin: i % 4, diamond: 1, saber: 2, monkey: 0, parrot: 1, skull: 4 - (i % 4) }, island: [null, true, false][i % 3],
    saved: i % 5 ? null : { coin: 1, diamond: 1, saber: 0, monkey: 0, parrot: 0, skull: 0 }, created_at: new Date().toISOString() }));
  for (const t of turns) await push(C, 'turn', t);
  made.push({ g, turns });
}
await push(C, 'turn', { ...made[0].turns.at(-1), deleted: true });
await push(C, 'game', { ...made[1].g, deleted: true });
const start = await val('select public.bg_load_start($1, 2) v', [C]);
assert.equal(start.version, (await load(C)).version);
assert.equal(start.games.length, 3);
assert.deepEqual(new Set(start.turns.map((t) => t.game_id)), new Set([made[2].g.id, made[3].g.id]));
assert.deepEqual(start.logs, { [made[0].g.id]: toLog(made[0].g, made[0].turns.slice(0, -1)) });
assert.ok(!('nr' in start.games[0]) && !('group_id' in start.turns[0]));
assert.equal((await val('select public.bg_load_game($1, $2) v', [C, made[0].g.id])).length, cards.length - 1);
assert.deepEqual(await val('select public.bg_load_game($1, $2) v', [B, made[0].g.id]), []); // andere groep ziet niets
assert.equal(await val('select public.bg_load_start($1) v', ['NOPE']), null);
assert.equal(await val('select public.bg_load_game($1, $2) v', ['NOPE', made[0].g.id]), null);
await fails(c.query('select public.bg_log_turn(null, null)'), 'permission denied');

// De dagelijkse ping werkt voor bezoekers, de tabel zelf is dicht.
assert.ok(await val('select public.keep_alive() v'));
await fails(c.query('select * from public.app_heartbeat'), 'permission denied');

await c.end();
console.log('Databasetests geslaagd');
