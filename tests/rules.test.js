import test from 'node:test';
import assert from 'node:assert/strict';
import { scoreTurn, replay, emptyDice, DEFAULT_SETTINGS, turnProblem, savedMatters, cardsFor } from '../docs/js/rules.js';
import { finishedGames, playerStats, competition, records, averageCurve } from '../docs/js/stats.js';

const OLD = DEFAULT_SETTINGS.rules.old;
const NEW = DEFAULT_SETTINGS.rules.new;
const d = (o) => ({ ...emptyDice(), ...o });
const s = (card, dice, extra = {}, rules = NEW, n = 3) => {
  const t = { card, dice: d(dice), ...extra };
  assert.equal(turnProblem(t), null, `ongeldige testbeurt: ${turnProblem(t)}`);
  return scoreTurn(t, rules, n);
};

test('combinaties en losse schatten', () => {
  assert.equal(s('guardian', { saber: 3, monkey: 3, skull: 2 }).own, 200);
  assert.equal(s('guardian', { coin: 2, diamond: 1, monkey: 2, parrot: 1, skull: 2 }).own, 300);
  assert.equal(s('guardian', { coin: 4, monkey: 2, skull: 2 }).own, 600);
  assert.equal(s('guardian', { saber: 8 }).own, 4500);
  assert.equal(s('guardian', { saber: 5, monkey: 2, skull: 1 }).own, 500);
});
test('volle schatkist vereist acht scorende stenen', () => {
  const r = s('guardian', { monkey: 3, parrot: 3, coin: 1, diamond: 1 });
  assert.equal(r.own, 900); assert.ok(r.fullChest);
  assert.ok(!s('guardian', { monkey: 3, parrot: 2, coin: 3 }).fullChest);
});
test('munt- en diamantkaart tellen als extra steen', () => {
  assert.equal(s('coin', { coin: 2, saber: 2, monkey: 2, parrot: 2 }).own, 400);
  assert.equal(s('diamond', { saber: 3, monkey: 3, skull: 2 }).own, 300);
});
test('negen gelijke is piratenmagie', () => {
  assert.ok(s('coin', { coin: 8 }).magic);
  assert.ok(!s('coin', { coin: 7, diamond: 1 }).magic);
});
test('dieren tellen samen', () => {
  assert.equal(s('animals', { monkey: 3, parrot: 2, saber: 1, skull: 2 }).own, 500);
  assert.equal(s('animals', { monkey: 4, parrot: 4 }).own, 4500);
});
test('piraat verdubbelt alles', () => assert.equal(s('pirate', { monkey: 3, parrot: 3, coin: 2 }).own, 1800));
test('drie doodskoppen is af, ook via de kaart', () => {
  assert.equal(s('guardian', { skull: 3, coin: 5 }).own, 0);
  assert.equal(s('skull1', { skull: 2, coin: 6 }).outcome, 'bust');
  assert.equal(s('skull2', { skull: 0, coin: 8 }).own, 5300);
});
test('schateiland redt bewaarde stenen', () => {
  assert.equal(s('chest', { skull: 3, coin: 4, saber: 1 }, { saved: d({ coin: 3 }) }).own, 400);
  assert.equal(s('chest', { skull: 3, coin: 5 }, { saved: d({}) }).own, 0);
  assert.equal(turnProblem({ card: 'chest', dice: d({ skull: 3, coin: 5 }), saved: d({ coin: 6 }) }) !== null, true);
  assert.equal(savedMatters({ card: 'chest', dice: d({ skull: 5, coin: 3 }), island: true }), false);
});
test('schateiland met 4 doodskoppen: veilige stenen sluiten Doodskopeiland uit', () => {
  const t = { card: 'chest', dice: d({ skull: 4, coin: 3, saber: 1 }), saved: d({ coin: 3 }) };
  assert.equal(turnProblem(t), null);
  assert.equal(scoreTurn({ ...t, island: true }, OLD, 3).own, 400);
  assert.match(turnProblem({ ...t, saved: d({}) }), /Doodskopeiland/);
});
test('zeeslag: met 4 doodskoppen bij de eerste worp naar Doodskopeiland', () => {
  const t = { card: 'ship3', dice: d({ skull: 4, coin: 4 }) };
  assert.match(turnProblem(t), /Doodskopeiland/);
  const yes = scoreTurn({ ...t, island: true }, OLD, 3);
  assert.deepEqual([yes.outcome, yes.own, yes.others], ['island', 0, -400]);
  // niet, of een oude beurt van voor deze vraag: zeeslag verloren
  for (const island of [false, null]) assert.equal(scoreTurn({ ...t, island }, OLD, 3).own, -500);
  assert.equal(turnProblem({ card: 'ship3', dice: d({ skull: 3, coin: 5 }) }), null);
});
test('doodskopeiland', () => {
  assert.equal(s('guardian', { skull: 5, coin: 3 }, { island: true }).others, -500);
  assert.equal(s('pirate', { skull: 5, coin: 3 }, { island: true }).others, -1000);
  assert.equal(s('skull2', { skull: 4, coin: 4 }, { island: true }).others, -600);
  assert.equal(s('guardian', { skull: 5, coin: 3 }, { island: false }).others, 0);
  assert.match(turnProblem({ card: 'coin', dice: d({ skull: 4, coin: 4 }) }), /Doodskopeiland/);
  assert.equal(s('peace', { skull: 5, saber: 3 }, { island: true }).others, 0);
});
test('piratenschip', () => {
  assert.equal(s('ship2', { saber: 2, coin: 1, monkey: 3, skull: 2 }).own, 500);
  assert.equal(s('ship3', { saber: 2, coin: 6 }).own, -500);
  assert.equal(s('ship4', { saber: 4, skull: 4 }, { island: false }).own, -1000);
  assert.equal(s('ship4', { saber: 4, monkey: 2, skull: 2 }).own, 1200);
  const full = s('ship2', { saber: 2, coin: 6 });
  assert.ok(full.fullChest); assert.equal(full.own, 300 + 1000 + 600 + 500);
  assert.ok(!s('ship2', { saber: 2, monkey: 2, coin: 4 }).fullChest);
});
test('nieuwe kaarten', () => {
  assert.equal(s('peace', { coin: 3, monkey: 3, skull: 2 }).own, 1000);
  assert.equal(s('peace', { coin: 6, saber: 2 }).own, -2000);
  assert.equal(s('shipwreck', { coin: 3, diamond: 1, skull: 4 }).own, 1000);
  assert.equal(s('shipwreck', { coin: 3, diamond: 1, skull: 4 }, {}, { ...NEW, shipwreckBust: true }).own, 0);
  assert.equal(s('zombie', { saber: 5, skull: 3 }).own, 1200);
  assert.equal(s('zombie', { saber: 4, skull: 4 }).others, 600);
  assert.ok(!cardsFor(OLD).includes('zombie'));
  assert.equal(cardsFor(OLD).length, 11); assert.equal(cardsFor(NEW).length, 14);
});

const game = (rules = OLD, extra = {}) => ({ id: 'g', player_ids: ['a', 'b'], rules, variant: 'old', status: 'active', started_at: '2026-01-01', ...extra });
const turn = (i, card, dice, extra = {}, id = 'g') => ({ id: `${id}${i}`, game_id: id, seq: i, player_id: 'ab'[i % 2], card, dice: d(dice), ...extra });
const BIG = ['guardian', { saber: 8 }]; // 4500
const NIL = ['guardian', { skull: 3, coin: 5 }];

test('laatste ronde: ieder ander krijgt nog één beurt', () => {
  const t = [turn(0, ...BIG), turn(1, ...BIG), turn(2, ...BIG)];
  let r = replay(game(), t);
  assert.equal(r.finished, false); assert.equal(r.finalRound.by, 'a'); assert.equal(r.nextPlayer, 'b');
  r = replay(game(), [...t, turn(3, 'pirate', { saber: 8 })]);
  assert.deepEqual(r.winners, ['b']);
});
test('wie als eerste het doel haalde en wordt ingehaald, gooit nog één keer', () => {
  const g = game({ ...OLD, target: 4500, lastThrow: true });
  const t = [turn(0, ...BIG), turn(1, 'pirate', { saber: 8 })];
  let r = replay(g, t);
  assert.equal(r.finished, false); assert.equal(r.nextPlayer, 'a'); assert.equal(r.finalRound.last, true);
  r = replay(g, [...t, turn(2, ...NIL)]);
  assert.equal(r.finished, true); assert.deepEqual(r.winners, ['b']);
  assert.deepEqual(replay(g, [...t, turn(2, 'pirate', { saber: 8 })]).winners, ['a']);
  // niet ingehaald, of een potje van voor deze regel: meteen klaar
  assert.equal(replay(g, [turn(0, ...BIG), turn(1, ...NIL)]).finished, true);
  assert.equal(replay(game({ ...OLD, target: 4500 }), t).finished, true);
});
test('zakt iedereen onder het doel, dan gaat het spel door', () => {
  const g = game({ ...OLD, target: 4500 });
  const r = replay(g, [turn(0, ...BIG), turn(1, 'guardian', { skull: 5, coin: 3 }, { island: true })]);
  assert.equal(r.finished, false); assert.equal(r.finalRound, null); assert.equal(r.nextPlayer, 'a');
});
test('minpunten kunnen op nul begrensd worden', () => {
  const t = [turn(0, 'ship4', { coin: 8 })];
  assert.equal(replay(game(), t).totals.a, -1000);
  assert.equal(replay(game({ ...OLD, negative: false }), t).totals.a, 0);
});
test('piratenmagie beëindigt het spel direct', () => {
  const r = replay(game(), [turn(0, ...NIL), turn(1, 'coin', { coin: 8 })]);
  assert.deepEqual(r.winners, ['b']);
});

test('statistieken en competitie', () => {
  const turns = [];
  const games = [];
  for (let k = 0; k < 6; k++) {
    const id = `g${k}`;
    games.push(game(OLD, { id, started_at: `2026-01-0${k + 1}` }));
    turns.push(turn(0, ...BIG, {}, id), turn(1, 'guardian', { skull: 5, coin: 3 }, { island: true }, id), turn(2, ...BIG, {}, id), turn(3, ...NIL, {}, id));
  }
  // c speelt één keer en wint: mag niet boven a (6 uit 6) komen
  games.push(game(OLD, { id: 'x', player_ids: ['c', 'b'], status: 'finished', started_at: '2026-02-01' }));
  turns.push({ ...turn(0, ...BIG, {}, 'x'), player_id: 'c' });
  games.push(game(OLD, { id: 'open' }));
  const res = finishedGames({ games, turns });
  assert.equal(res.length, 7);
  const st = playerStats(res);
  const a = st.find((p) => p.id === 'a'), b = st.find((p) => p.id === 'b');
  assert.equal(a.wins, 6); assert.equal(a.minus, 3000); assert.equal(b.damage, 3000);
  assert.equal(b.skulls, 48); assert.equal(b.islands, 6); assert.equal(b.games, 7);
  assert.deepEqual(averageCurve(a.curves), [0, 4000, 8500]);
  assert.deepEqual(competition(st).map((p) => p.id), ['a', 'c', 'b']);
  assert.equal(competition(st)[0].rating, (600 + 150) / 9);
  const rec = records(res);
  assert.equal(rec.turn.value, 4500); assert.equal(rec.game.value, 8500); assert.equal(rec.fastest.value, 2);
});
