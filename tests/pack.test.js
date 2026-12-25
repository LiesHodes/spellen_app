import test from 'node:test';
import assert from 'node:assert/strict';
import { pack, unpack, sameTurns, toLog, fromLog } from '../docs/js/pack.js';
import { CARD_KEYS } from '../docs/js/rules.js';
import { finishedGames, playerStats, records } from '../docs/js/stats.js';

const mem = new Map();
globalThis.localStorage = {
  getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k),
};
const { Store, joinGroup } = await import('../docs/js/store.js');

const uuid = () => crypto.randomUUID();
const dice = (skull = 2) => ({ coin: 8 - skull, saber: 0, skull, monkey: 0, parrot: 0, diamond: 0 });
const players = [uuid(), uuid(), uuid(), uuid()];
function fakeGame(n = 70) {
  const id = uuid();
  const start = Date.parse('2026-12-24T17:09:30.964Z');
  const turns = Array.from({ length: n }, (_, i) => ({
    id: uuid(), game_id: id, seq: i, player_id: players[i % 4], card: CARD_KEYS[i % CARD_KEYS.length], dice: dice(i % 9),
    saved: i % 5 ? null : dice(0), island: [null, true, false][i % 3], scanned: i % 2 === 0,
    created_at: new Date(start + i * 31_337).toISOString().replace('Z', i % 2 ? 'Z' : '+00:00'), ...(i % 2 ? {} : { deleted: false }),
  }));
  return { game: { id, player_ids: players, rules: {}, status: 'finished' }, turns };
}
const stateOf = (games, extra = []) => ({
  version: 7, group: { name: 'A', settings: {} }, players: [], competitions: [], samples: [],
  games: games.map((g) => g.game), turns: [...games.flatMap((g) => g.turns), ...extra],
});
const cycle = (s) => unpack(JSON.parse(JSON.stringify(pack(s))));

test('elke beurt komt precies terug en de opslag wordt veel kleiner', () => {
  const s = stateOf([fakeGame(), fakeGame()]);
  const back = cycle(s);
  assert.ok(sameTurns(s.turns, back.turns));
  assert.deepEqual({ ...back, turns: 0 }, { ...s, turns: 0 });
  assert.ok(JSON.stringify(pack(s)).length < JSON.stringify(s).length / 4);
});

test('afwijkende beurten blijven voluit bewaard', () => {
  const t = fakeGame(1).turns[0];
  const odd = [
    { ...t, id: uuid(), card: 'nieuw' }, { ...t, id: uuid(), extra: 1 }, { ...t, id: uuid(), dice: { coin: 8 } },
    { ...t, id: uuid(), created_at: '2026-12-24T17:09:30.964123+00:00' }, { ...t, id: uuid(), saved: undefined },
  ];
  const s = stateOf([], odd);
  assert.ok(sameTurns(JSON.parse(JSON.stringify(odd)), cycle(s).turns));
  assert.equal(pack(s).turns.length, 4);
});

test('de controle ziet verschillen', () => {
  const { turns } = fakeGame(3);
  assert.ok(!sameTurns(turns, turns.slice(1)));
  assert.ok(!sameTurns(turns, turns.map((t, i) => (i ? t : { ...t, island: true }))));
  assert.ok(!sameTurns(turns, turns.map((t, i) => (i ? t : { ...t, dice: dice(5) }))));
});

test('een groep in de oude vorm wordt bij openen omgezet en blijft gelijk', () => {
  const ref = { id: 'lokaal', name: 'A' };
  const s = stateOf([fakeGame()]);
  mem.set('bg.data.lokaal', JSON.stringify(s));
  const first = new Store(ref);
  assert.ok(JSON.parse(mem.get('bg.data.lokaal')).packed);
  assert.ok(sameTurns(s.turns, first.state.turns));
  assert.ok(sameTurns(s.turns, new Store(ref).state.turns));
});

test('past de korte vorm niet in de opslag, dan blijft de oude staan', () => {
  const s = JSON.stringify(stateOf([fakeGame(5)]));
  mem.set('bg.data.vol', s);
  const { setItem } = localStorage;
  localStorage.setItem = () => { throw new Error('vol'); };
  try { assert.equal(new Store({ id: 'vol', name: 'A' }).state.turns.length, 5); } finally { localStorage.setItem = setItem; }
  assert.equal(mem.get('bg.data.vol'), s);
});

test('een nieuwe beurt en wissen werken in de korte vorm', async () => {
  const ref = { id: 'spelen', name: 'A' };
  const { game, turns } = fakeGame(4);
  mem.set('bg.data.spelen', JSON.stringify(stateOf([{ game, turns: turns.slice(0, 3) }])));
  await new Store(ref).push('turn', turns[3]);
  assert.ok(sameTurns(turns, new Store(ref).state.turns));
  await new Store(ref).push('turn', { ...turns[3], deleted: true });
  assert.ok(sameTurns(turns.slice(0, 3), new Store(ref).state.turns));
});

test('meedoen met een gedeelde groep slaat kort op, zonder gewiste beurten', async () => {
  const { game, turns } = fakeGame(6);
  const rows = turns.map((t, i) => ({ ...t, deleted: i === 5 }));
  globalThis.fetch = async () => ({ ok: true, json: async () => stateOf([{ game, turns: rows }]) });
  const ref = await joinGroup('ABCD');
  assert.equal(JSON.parse(mem.get('bg.data.ABCD')).turns.length, 0);
  assert.ok(sameTurns(turns.slice(0, 5), new Store(ref).state.turns));
});

// ---------- oude potjes ----------
const RULES = { target: 6000, special: [], negative: true };
/** Een nagespeelde server met 14 potjes; potje 0 is het oudste. */
function server(count = 14) {
  const games = Array.from({ length: count }, (_, i) => {
    const f = fakeGame(24);
    Object.assign(f.game, { competition_id: null, variant: 'old', rules: RULES, started_at: new Date(Date.UTC(2026, 11, i + 1)).toISOString() });
    return f;
  });
  const calls = [];
  const srv = {
    games, calls, version: 5, changed: { games: [], turns: [] },
    all: () => ({ ...stateOf(games), version: srv.version }),
  };
  globalThis.fetch = async (url, { body }) => {
    const name = url.split('/').at(-1), args = JSON.parse(body);
    calls.push(name);
    let out;
    if (name === 'bg_load_start') {
      const s = srv.all(), recent = new Set(s.games.slice(-args.p_recent).map((g) => g.id));
      out = { ...s, turns: s.turns.filter((t) => recent.has(t.game_id)), logs: Object.fromEntries(games.filter((f) => !recent.has(f.game.id)).map((f) => [f.game.id, toLog(f.game, f.turns)])) };
    } else if (name === 'bg_load_game') out = games.find((f) => f.game.id === args.p_game).turns;
    else if (name === 'bg_load') out = { ...srv.all(), games: srv.changed.games, turns: srv.changed.turns, players: [] };
    else out = { version: srv.version };
    return { ok: true, json: async () => structuredClone(out) };
  };
  return srv;
}
const stats = (s) => { const r = finishedGames(s); return JSON.stringify([playerStats(r), records(r)]); };

test('een verslag geeft precies dezelfde statistieken', () => {
  const srv = server();
  const s = srv.all();
  const logs = Object.fromEntries(srv.games.map((f) => [f.game.id, toLog(f.game, f.turns)]));
  assert.equal(stats({ ...s, turns: [], logs }), stats(s));
  assert.equal(fromLog(srv.games[0].game, '1?234'), null);
  assert.equal(toLog(srv.games[0].game, [{ ...srv.games[0].turns[0], card: 'onbekend' }]), null);
});

test('na meedoen zijn 10 potjes heel, de rest is verslag', async () => {
  const srv = server();
  const store = new Store(await joinGroup('NIEUW'));
  await store.sync();
  assert.equal(Object.keys(store.state.logs).length, 4);
  assert.equal(new Set(store.state.turns.map((t) => t.game_id)).size, 10);
  assert.equal(stats(store.state), stats(srv.all()));
  assert.equal(stats(new Store({ code: 'NIEUW', name: 'A' }).state), stats(srv.all()));
  assert.ok(!srv.calls.includes('bg_load_game'));
});

test('een bestaand toestel ruimt oude potjes zelf op; een potje dat bezig is blijft heel', async () => {
  const srv = server();
  srv.games[1].game.status = 'active';
  srv.games[1].turns.length = 3;
  mem.set('bg.data.OUD', JSON.stringify({ ...srv.all(), version: 4 }));
  const store = new Store({ code: 'OUD', name: 'A' });
  await store.sync();
  assert.deepEqual(Object.keys(store.state.logs).sort(), [0, 2, 3].map((i) => srv.games[i].game.id).sort());
  assert.equal(stats(store.state), stats(srv.all()));
});

test('een groep op één toestel houdt alle beurten', () => {
  const s = server().all();
  mem.set('bg.data.alleen', JSON.stringify(s));
  const store = new Store({ id: 'alleen', name: 'A' });
  store.save();
  assert.equal(new Store({ id: 'alleen', name: 'A' }).state.turns.length, s.turns.length);
});

test('wissen van een nieuw potje maakt het volgende weer heel', async () => {
  const srv = server();
  const store = new Store(await joinGroup('WISSEN'));
  await store.sync();
  const gone = srv.games.pop();
  srv.version++;
  srv.changed.games = [{ ...gone.game, deleted: true }];
  await store.sync();
  const back = srv.games.at(-10);
  assert.equal(Object.keys(store.state.logs).length, 3);
  assert.ok(sameTurns(store.state.turns.filter((t) => t.game_id === back.game.id), back.turns));
  assert.equal(stats(store.state), stats(srv.all()));
});

test('een wijziging in een oud potje komt in het verslag', async () => {
  const srv = server();
  const store = new Store(await joinGroup('WIJZIG'));
  await store.sync();
  const old = srv.games[0];
  old.turns[0] = { ...old.turns[0], card: 'pirate', dice: dice(0), saved: null, island: null };
  srv.version++;
  srv.changed.turns = [old.turns[0]];
  await store.sync();
  assert.equal(store.state.logs[old.game.id], toLog(old.game, old.turns));
  assert.equal(stats(store.state), stats(srv.all()));
});

test('valt het internet weg bij het ophalen, dan gaat er niets verloren', async () => {
  const srv = server();
  const store = new Store(await joinGroup('WEG'));
  await store.sync();
  const before = JSON.stringify(store.state);
  srv.version++;
  srv.changed.turns = [srv.games[0].turns[0]];
  const online = globalThis.fetch;
  globalThis.fetch = async (url, o) => { if (url.endsWith('bg_load_game')) throw new Error('weg'); return online(url, o); };
  await assert.rejects(store.sync());
  assert.equal(JSON.stringify(store.state), before);
  globalThis.fetch = online;
  await store.sync();
  assert.equal(stats(store.state), stats(srv.all()));
});
