// Korte vorm van beurten voor de opslag op het toestel (localStorage is klein, vaak 5 MB).
// Per potje één blok: { g: potje-id, t: starttijd in ms, p: speler-id's, r: beurten }.
// Een beurt is [id, seq, speler, kaart, stenen, ms na start, vlaggen, veilige stenen?].
// Wat niet precies past, blijft voluit bewaard.

// Alleen achteraan aanvullen: bewaarde beurten verwijzen naar de plek in deze lijsten.
const CARDS = ['chest', 'pirate', 'guardian', 'animals', 'coin', 'diamond', 'skull1', 'skull2',
  'ship2', 'ship3', 'ship4', 'shipwreck', 'peace', 'zombie'];
const DICE = ['coin', 'diamond', 'saber', 'monkey', 'parrot', 'skull'];
const FIELDS = new Set(['id', 'game_id', 'seq', 'player_id', 'card', 'dice', 'saved', 'island', 'scanned', 'created_at', 'deleted']);
const ISLAND = [null, true, false];

const TIME = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d{1,3})?(Z|[+-]\d\d:\d\d)$/;
const diceFits = (d) => d && Object.keys(d).length === DICE.length && DICE.every((s) => Number.isInteger(d[s]) && d[s] >= 0 && d[s] <= 9);
const packDice = (d) => DICE.map((s) => d[s]).join('');
const unpackDice = (s) => Object.fromEntries(DICE.map((k, i) => [k, Number(s[i])]));

const fits = (t) => Object.keys(t).every((k) => FIELDS.has(k)) && !t.deleted
  && [t.id, t.game_id, t.player_id, t.card].every((v) => typeof v === 'string') && Number.isInteger(t.seq)
  && diceFits(t.dice) && (t.saved === null || diceFits(t.saved)) && ISLAND.includes(t.island)
  && typeof t.scanned === 'boolean' && TIME.test(t.created_at) && !Number.isNaN(Date.parse(t.created_at));

/** Geeft een kopie van de stand waarin de beurten kort zijn opgeschreven. */
export function pack(state) {
  const blocks = new Map();
  const rest = [];
  for (const t of state.turns) {
    if (!fits(t)) { rest.push(t); continue; }
    const at = Date.parse(t.created_at);
    let b = blocks.get(t.game_id);
    if (!b) blocks.set(t.game_id, b = { g: t.game_id, t: at, p: [], r: [] });
    let p = b.p.indexOf(t.player_id);
    if (p < 0) p = b.p.push(t.player_id) - 1;
    const card = CARDS.indexOf(t.card);
    const row = [t.id, t.seq, p, card < 0 ? t.card : card, packDice(t.dice), at - b.t, Number(t.scanned) + 2 * ISLAND.indexOf(t.island)];
    if (t.saved) row.push(packDice(t.saved));
    b.r.push(row);
  }
  return { ...state, turns: rest, packed: [...blocks.values()] };
}

/** Het omgekeerde van pack. Een stand in de oude, lange vorm komt er ongewijzigd uit. */
export function unpack(stored) {
  if (!stored?.packed) return stored;
  const { packed, ...state } = stored;
  const turns = packed.flatMap((b) => b.r.map(([id, seq, p, card, dice, ms, flags, saved]) => ({
    id, game_id: b.g, seq, player_id: b.p[p], card: typeof card === 'number' ? CARDS[card] : card,
    dice: unpackDice(dice), saved: saved ? unpackDice(saved) : null, island: ISLAND[flags >> 1], scanned: Boolean(flags & 1),
    created_at: new Date(b.t + ms).toISOString(),
  })));
  return { ...state, turns: [...turns, ...state.turns] };
}

const canon = (t) => JSON.stringify(Object.keys(t).filter((k) => k !== 'deleted' || t[k]).sort()
  .map((k) => [k, k === 'created_at' && TIME.test(t[k]) ? Date.parse(t[k])
    : t[k] && typeof t[k] === 'object' ? Object.entries(t[k]).sort(([a], [b]) => (a < b ? -1 : 1)) : t[k]]));

/** Klopt de korte vorm? Vergelijkt elke beurt, ongeacht volgorde en schrijfwijze van de tijd. */
export function sameTurns(a, b) {
  if (a.length !== b.length) return false;
  const seen = new Map(a.map((t) => [t.id, canon(t)]));
  return seen.size === a.length && b.every((t) => seen.get(t.id) === canon(t));
}

// ---------- oude potjes ----------
// Van een oud potje bewaart het toestel alleen een verslag: per beurt speler, kaart, stenen, eiland en
// eventueel de veilige stenen, bijvoorbeeld "2c4100120". Daar volgen alle statistieken uit, maar er is
// niets aan te passen. De database maakt hetzelfde verslag in bg_load_start.
const letter = (i) => String.fromCharCode(97 + i);

/** Verslag van een potje (turns op seq gesorteerd), of null als iets er niet in past. */
export function toLog(game, turns) {
  const parts = turns.map((t) => {
    const p = game.player_ids.indexOf(t.player_id), card = CARDS.indexOf(t.card), island = ISLAND.indexOf(t.island ?? null);
    if (p < 0 || p > 9 || card < 0 || island < 0 || !diceFits(t.dice) || (t.saved && !diceFits(t.saved))) return null;
    return p + letter(card) + packDice(t.dice) + island + (t.saved ? packDice(t.saved) : '');
  });
  return parts.includes(null) ? null : parts.join(',');
}

const LOG = /^\d[a-n]\d{6}[012](\d{6})?$/;
/** Beurten uit een verslag, of null als het verslag niet te lezen is. */
export function fromLog(game, log) {
  const parts = log.split(',');
  if (!parts.every((s) => LOG.test(s) && s[0] < game.player_ids.length)) return null;
  return parts.map((s, i) => ({
    id: `${game.id}:${i}`, game_id: game.id, seq: i, player_id: game.player_ids[s[0]], card: CARDS[s.charCodeAt(1) - 97],
    dice: unpackDice(s.slice(2, 8)), island: ISLAND[s[8]], saved: s.length > 9 ? unpackDice(s.slice(9)) : null,
  }));
}
