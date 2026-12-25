// Statistieken en competitie, berekend uit de ruwe beurten.
import { replay, SYMBOL_KEYS, SHIPS } from './rules.js';
import { fromLog } from './pack.js';

/** Zoveel denkbeeldige gemiddelde potjes telt iedereen mee (zie competition). */
export const PRIOR_GAMES = 3;

export function finishedGames(state, { competition = null, variant = null, last = false } = {}) {
  const byGame = new Map();
  for (const t of state.turns) {
    if (!byGame.has(t.game_id)) byGame.set(t.game_id, []);
    byGame.get(t.game_id).push(t);
  }
  const all = state.games
    .filter((g) => (!competition || g.competition_id === competition) && (!variant || g.variant === variant))
    .map((g) => ({ game: g, ...replay(g, state.logs?.[g.id] ? fromLog(g, state.logs[g.id]) || [] : (byGame.get(g.id) || []).sort((a, b) => a.seq - b.seq)) }))
    .filter((r) => r.finished && r.steps.length)
    .sort((a, b) => a.game.started_at.localeCompare(b.game.started_at));
  return last ? all.slice(-1) : all;
}

/** Klassering 0-100: het percentage tegenstanders dat je voorbleef. */
export function placement(r, p) {
  const rank = (q) => (r.magicWinner ? (q === r.magicWinner ? Infinity : r.totals[q]) : r.totals[q]);
  const others = r.game.player_ids.filter((q) => q !== p);
  const beaten = others.reduce((n, q) => n + (rank(q) < rank(p) ? 1 : rank(q) === rank(p) ? 0.5 : 0), 0);
  return others.length ? (beaten / others.length) * 100 : 0;
}

/**
 * Van een handgeschreven potje zijn alleen de tussenstanden bekend. Het telt mee voor eindscores, minpunten,
 * reeksen en het spelverloop, niet voor alles wat kaarten, stenen of losse beurten nodig heeft.
 * Daarom heeft `full` (potjes met alle beurten) zijn eigen telling naast `games`.
 */
export const onPaper = (r) => Boolean(r.game.rules.sheet);

export function playerStats(results) {
  const all = {};
  const get = (p) => (all[p] ??= {
    id: p, games: 0, full: 0, wins: 0, points: 0, bestGame: -Infinity, worstGame: Infinity,
    turns: 0, earned: 0, bestTurn: 0, busts: 0, skulls: 0, minus: 0, damage: 0, islands: 0,
    fullChests: 0, shipTries: 0, shipWins: 0, bustStreak: 0, safeStreak: 0, placement: 0,
    cards: {}, symbols: Object.fromEntries(SYMBOL_KEYS.map((s) => [s, 0])), curves: [], _b: 0, _s: 0,
  });

  for (const r of results) {
    const curves = Object.fromEntries(r.game.player_ids.map((p) => [p, [0]]));
    const n = r.game.player_ids.length;
    r.steps.forEach((s, i) => {
      const { turn: t, result: x } = s;
      const me = get(t.player_id);
      const paper = onPaper(r);
      if (!paper) {
        me.turns++;
        me.earned += s.deltas[t.player_id];
        me.bestTurn = Math.max(me.bestTurn, s.deltas[t.player_id]);
        me.skulls += t.dice.skull;
        for (const k of SYMBOL_KEYS) me.symbols[k] += t.dice[k] || 0;
        me.cards[t.card] = (me.cards[t.card] || 0) + 1;
        if (x.fullChest) me.fullChests++;
        if (SHIPS[t.card]) { me.shipTries++; if (x.outcome === 'shipWin') me.shipWins++; }
        if (x.outcome === 'island') me.islands++;
      }
      const lost = ['bust', 'shipFail', 'peaceFail'].includes(x.outcome);
      if (lost && !paper) me.busts++;
      if (x.outcome === 'skip'); // niet opgeschreven: telt niet als beurt
      else if (lost) { me._b++; me._s = 0; } else { me._s++; me._b = 0; }
      me.bustStreak = Math.max(me.bustStreak, me._b);
      me.safeStreak = Math.max(me.safeStreak, me._s);
      for (const p of r.game.player_ids) {
        if (s.deltas[p] < 0) {
          get(p).minus -= s.deltas[p];
          if (p !== t.player_id && !paper) me.damage -= s.deltas[p];
        }
        if ((i + 1) % n === 0 || i === r.steps.length - 1) curves[p].push(s.totals[p]);
      }
    });
    for (const p of r.game.player_ids) {
      const me = get(p);
      const total = r.totals[p];
      me.games++;
      if (!onPaper(r)) me.full++;
      me.points += total;
      me.placement += placement(r, p);
      if (r.winners.includes(p)) me.wins++;
      me.bestGame = Math.max(me.bestGame, total);
      me.worstGame = Math.min(me.worstGame, total);
      me.curves.push(curves[p]);
    }
  }
  return Object.values(all);
}

/** Gemiddelde stand na elke ronde; stopt als minder dan de helft van de potjes zo lang duurde. */
export function averageCurve(curves) {
  const out = [];
  for (let i = 0; ; i++) {
    const vals = curves.filter((c) => c.length > i).map((c) => c[i]);
    if (!vals.length || vals.length < curves.length / 2) return out;
    out.push(vals.reduce((a, b) => a + b, 0) / vals.length);
  }
}

/**
 * Competitiestand, genormaliseerd naar aantal potjes: de gemiddelde klassering
 * per potje, waarbij iedereen begint met PRIOR_GAMES neutrale potjes van 50.
 * Zo staat iemand met één gelukkige winst niet meteen bovenaan.
 */
export function competition(stats) {
  return stats
    .map((s) => ({
      ...s,
      avgPlacement: s.placement / s.games,
      rating: (s.placement + PRIOR_GAMES * 50) / (s.games + PRIOR_GAMES),
      winRate: s.wins / s.games,
      avgPoints: s.points / s.games,
    }))
    .sort((a, b) => b.rating - a.rating || b.winRate - a.winRate || b.avgPoints - a.avgPoints);
}

/** Records over losse beurten en potjes. */
export function records(results) {
  const best = {};
  const set = (k, value, player, r) => {
    if (value > 0 && (!best[k] || value > best[k].value)) best[k] = { value, player, at: r.game.started_at };
  };
  for (const r of results) {
    const ids = r.game.player_ids;
    const skulls = {};
    const minus = {};
    const behind = {};
    for (const s of r.steps) {
      const p = s.turn.player_id;
      if (!onPaper(r)) {
        set('turn', s.deltas[p], p, r);
        set('turnSkulls', s.turn.dice.skull, p, r);
        skulls[p] = (skulls[p] || 0) + s.turn.dice.skull;
      }
      const lead = Math.max(...Object.values(s.totals));
      for (const q of ids) {
        if (s.deltas[q] < 0) minus[q] = (minus[q] || 0) - s.deltas[q];
        behind[q] = Math.max(behind[q] || 0, lead - s.totals[q]);
      }
    }
    for (const p of ids) {
      set('game', r.totals[p], p, r);
      set('gameSkulls', skulls[p] || 0, p, r);
      set('gameMinus', minus[p] || 0, p, r);
    }
    if (r.winners.length === 1) {
      const w = r.winners[0];
      if (!onPaper(r)) set('comeback', behind[w], w, r);
      set('margin', r.totals[w] - Math.max(...ids.filter((p) => p !== w).map((p) => r.totals[p])), w, r);
      if (r.game.status !== 'finished') {
        const rounds = Math.ceil(r.steps.length / ids.length);
        if (!best.fastest || rounds < best.fastest.value) best.fastest = { value: rounds, player: w, at: r.game.started_at };
      }
    }
  }
  return best;
}
