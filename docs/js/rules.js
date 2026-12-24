// Spelregels van 1000 Bommen & Granaten. Puur rekenwerk, geen DOM of netwerk.
// icon is kant-en-klare SVG-tekst.
import { replaySheet } from './sheet.js';

import { dieIcon, cardIcon } from './icons.js';

export const SYMBOLS = {
  coin: { name: 'Munt', icon: dieIcon('coin') },
  diamond: { name: 'Diamant', icon: dieIcon('diamond') },
  saber: { name: 'Sabel', icon: dieIcon('saber') },
  monkey: { name: 'Aap', icon: dieIcon('monkey') },
  parrot: { name: 'Papegaai', icon: dieIcon('parrot') },
  skull: { name: 'Doodskop', icon: dieIcon('skull') },
};
export const SYMBOL_KEYS = Object.keys(SYMBOLS);

export const CARDS = {
  chest: { name: 'Schateiland', icon: cardIcon('chest'), hint: 'Leg dobbelstenen veilig op de kaart; die tellen ook als je af bent.' },
  pirate: { name: 'Piraat', icon: cardIcon('pirate'), hint: 'Alle punten van deze beurt tellen dubbel.' },
  guardian: { name: 'Waarzegster', icon: cardIcon('guardian'), hint: 'Je mag één keer een doodskop opnieuw gooien.' },
  animals: { name: 'Dieren', icon: cardIcon('animals'), hint: 'Apen en papegaaien tellen samen als één combinatie.' },
  coin: { name: 'Gouden munt', icon: cardIcon('coin'), hint: 'Je begint met één extra munt.' },
  diamond: { name: 'Diamant', icon: cardIcon('diamond'), hint: 'Je begint met één extra diamant.' },
  skull1: { name: '1 doodskop', icon: cardIcon('skull1'), hint: 'Je begint met één doodskop.' },
  skull2: { name: '2 doodskoppen', icon: cardIcon('skull2'), hint: 'Je begint met twee doodskoppen.' },
  ship2: { name: 'Piratenschip 2', icon: cardIcon('ship2'), hint: 'Minstens 2 sabels: +300. Mislukt: −300.' },
  ship3: { name: 'Piratenschip 3', icon: cardIcon('ship3'), hint: 'Minstens 3 sabels: +500. Mislukt: −500.' },
  ship4: { name: 'Piratenschip 4', icon: cardIcon('ship4'), hint: 'Minstens 4 sabels: +1000. Mislukt: −1000.' },
  shipwreck: { name: 'Schipbreuk', icon: cardIcon('shipwreck'), hint: 'Maximaal 2 worpen. Alleen munten en diamanten tellen, en die tellen dubbel.', special: true },
  peace: { name: 'Vrede', icon: cardIcon('peace'), hint: 'Zonder sabels tellen je punten dubbel. Elke sabel kost punten.', special: true },
  zombie: { name: 'Zombie-aanval', icon: cardIcon('zombie'), hint: 'Gooi door tot er alleen sabels en doodskoppen liggen. 5 of meer sabels wint.', special: true },
};
export const CARD_KEYS = Object.keys(CARDS);
export const SPECIAL_CARDS = CARD_KEYS.filter((c) => CARDS[c].special);

export const SHIPS = { ship2: [2, 300], ship3: [3, 500], ship4: [4, 1000] };
const SET_POINTS = [0, 0, 0, 100, 200, 500, 1000, 2000, 4000];

export const DEFAULT_SETTINGS = {
  variant: 'old',
  rules: {
    old: { target: 6000, negative: true, special: [] },
    new: {
      target: 8000,
      negative: true,
      special: [...SPECIAL_CARDS],
      peacePenalty: 1000,
      zombiePoints: 1200,
      shipwreckBust: false,
    },
  },
};
export const VARIANTS = { old: 'Oude versie', new: 'Nieuwe versie' };

export function mergeSettings(s = {}) {
  const d = DEFAULT_SETTINGS;
  return {
    variant: s.variant === 'new' ? 'new' : 'old',
    rules: { old: { ...d.rules.old, ...s.rules?.old }, new: { ...d.rules.new, ...s.rules?.new } },
  };
}

export const cardsFor = (rules) =>
  CARD_KEYS.filter((c) => !CARDS[c].special || (rules.special || []).includes(c));

export const emptyDice = () => Object.fromEntries(SYMBOL_KEYS.map((s) => [s, 0]));
export const countDice = (d) => SYMBOL_KEYS.reduce((n, s) => n + (d?.[s] || 0), 0);

export const cardSkulls = (card) => (card === 'skull1' ? 1 : card === 'skull2' ? 2 : 0);
export const totalSkulls = (t) => (t.dice?.skull || 0) + cardSkulls(t.card);

// Doodskopeiland kan alleen bij 4+ doodskoppen, en niet met deze kaarten.
// Bij een zeeslag mag het wel: wie erheen vaart, vecht de zeeslag niet uit.
export const islandPossible = (t) =>
  totalSkulls(t) >= 4 && t.card !== 'shipwreck' && t.card !== 'zombie';

// Wie al stenen veilig heeft liggen, was niet meteen bij de eerste worp op Doodskopeiland.
export const askIsland = (t) => islandPossible(t) && !(t.card === 'chest' && countDice(t.saved) > 0);

// Bij Schateiland tellen de stenen op de kaart mee als je af bent.
export const savedMatters = (t) =>
  t.card === 'chest' && totalSkulls(t) >= 3 && !(askIsland(t) && t.island !== false);

/** Geeft een Nederlandse foutmelding, of null als de beurt compleet is. */
export function turnProblem(t) {
  if (!t.card || !CARDS[t.card]) return 'Kies de kaart';
  const n = countDice(t.dice);
  if (n !== 8) return n < 8 ? `Nog ${8 - n} dobbelste${8 - n === 1 ? 'en' : 'nen'}` : `${n - 8} dobbelste${n === 9 ? 'en' : 'nen'} te veel`;
  if (t.card === 'zombie' && t.dice.skull + t.dice.saber !== 8) return 'Alleen sabels en doodskoppen mogen over zijn';
  if (askIsland(t) && typeof t.island !== 'boolean') return 'Beantwoord de vraag over Doodskopeiland';
  if (savedMatters(t) && SYMBOL_KEYS.some((s) => s !== 'skull' && (t.saved?.[s] || 0) > (t.dice[s] || 0)))
    return 'Er liggen meer stenen op Schateiland dan je gegooid hebt';
  return null;
}

/** Punten voor losse stenen en combinaties. */
function scoreDice(dice, card) {
  const lines = [];
  let used = 0;
  let magic = false;
  const groups = card === 'animals'
    ? [['coin'], ['diamond'], ['saber'], ['monkey', 'parrot']]
    : [['coin'], ['diamond'], ['saber'], ['monkey'], ['parrot']];
  for (const g of groups) {
    const rolled = g.reduce((n, s) => n + (dice[s] || 0), 0);
    const n = rolled + (g[0] === card ? 1 : 0); // munt- en diamantkaart tellen als extra steen
    const treasure = g[0] === 'coin' || g[0] === 'diamond';
    const label = g.map((s) => SYMBOLS[s].icon).join('');
    if (n >= 3) lines.push([`${n}× ${label}`, SET_POINTS[Math.min(n, 8)]]);
    if (n >= 9) magic = true;
    if (treasure && n) lines.push([`${n} × 100 ${label}`, n * 100]);
    if (treasure || n >= 3) used += rolled;
  }
  return { lines, used, magic };
}

const sum = (lines) => lines.reduce((a, [, p]) => a + p, 0);

/**
 * Rekent één beurt uit.
 * own = punten voor de speler, others = punten voor élke tegenstander.
 */
export function scoreTurn(t, rules, playerCount) {
  const { card, dice } = t;
  const skulls = totalSkulls(t);
  const out = (outcome, own, others, lines, extra = {}) =>
    ({ outcome, own, others, lines, fullChest: false, magic: false, ...extra });

  if (card === 'zombie') {
    const pts = rules.zombiePoints ?? 1200;
    if (dice.saber >= 5) return out('zombieWin', pts, 0, [['Zombies verslagen', pts]]);
    const each = Math.floor(pts / Math.max(1, playerCount - 1));
    return out('zombieLoss', 0, each, [['Zombies winnen: elke tegenstander', each]]);
  }

  if (askIsland(t) && t.island) {
    let each = -100 * skulls * (card === 'pirate' ? 2 : 1);
    if (card === 'peace' && dice.saber > 0) each = 0;
    return out('island', 0, each, [[`Doodskopeiland met ${skulls} ${SYMBOLS.skull.icon}: elke tegenstander`, each]]);
  }

  if (card === 'shipwreck') {
    if (rules.shipwreckBust && skulls >= 3) return out('bust', 0, 0, [['Drie doodskoppen: af', 0]]);
    const only = { ...emptyDice(), coin: dice.coin, diamond: dice.diamond };
    const { lines } = scoreDice(only, card);
    const base = sum(lines);
    return out('score', base * 2, 0, [...lines, ['Schipbreuk: buit dubbel', base]]);
  }

  if (card === 'peace' && dice.saber > 0) {
    const p = -dice.saber * (rules.peacePenalty ?? 1000);
    return out('peaceFail', p, 0, [[`Vrede verbroken: ${dice.saber} ${SYMBOLS.saber.icon}`, p]]);
  }

  const ship = SHIPS[card];
  if (ship && (skulls >= 3 || dice.saber < ship[0]))
    return out('shipFail', -ship[1], 0, [['Zeeslag verloren', -ship[1]]]);

  if (skulls >= 3) {
    if (card === 'chest') {
      const { lines } = scoreDice({ ...emptyDice(), ...t.saved, skull: 0 }, card);
      return out('bust', sum(lines), 0, [['Af, maar de buit op Schateiland telt', 0], ...lines]);
    }
    return out('bust', 0, 0, [['Drie doodskoppen: af', 0]]);
  }

  const { lines, used, magic } = scoreDice(dice, card);
  let usedAll = used;
  if (ship) {
    lines.push(['Zeeslag gewonnen', ship[1]]);
    if (dice.saber < 3) usedAll += dice.saber; // sabels leverden de scheepsbonus op
  }
  const fullChest = usedAll === 8;
  if (fullChest) lines.push(['Volle schatkist', 500]);
  let own = sum(lines);
  if (card === 'pirate' || card === 'peace') {
    lines.push([card === 'pirate' ? 'Piraat: dubbel' : 'Vrede: dubbel', own]);
    own *= 2;
  }
  return out(ship ? 'shipWin' : 'score', own, 0, lines, { fullChest, magic });
}

/**
 * Speelt een potje na. turns moet op seq gesorteerd zijn.
 * Zodra iemand het doel haalt krijgt ieder ander nog één beurt. Gaat iemand er dan
 * overheen, dan mag wie als eerste het doel haalde nog één keer gooien (rules.lastThrow;
 * potjes van voor die regel houden hun uitslag). Is daarna
 * niemand meer boven het doel (door Doodskopeiland), dan gaat het spel door.
 */
export function replay(game, turns) {
  if (game.rules.sheet) return replaySheet(game); // met de hand bijgehouden, zonder kaarten en stenen
  const ids = game.player_ids;
  const rules = game.rules;
  const totals = Object.fromEntries(ids.map((p) => [p, 0]));
  const steps = [];
  let final = null;
  let magicWinner = null;
  let done = false;

  for (const t of turns) {
    if (done) break;
    const result = scoreTurn(t, rules, ids.length);
    const deltas = {};
    for (const p of ids) {
      const want = p === t.player_id ? result.own : result.others;
      const next = rules.negative ? totals[p] + want : Math.max(0, totals[p] + want);
      deltas[p] = next - totals[p];
      totals[p] = next;
    }
    steps.push({ turn: t, result, deltas, totals: { ...totals } });
    if (result.magic) { magicWinner = t.player_id; done = true; break; }
    if (final) final.left--;
    else if (totals[t.player_id] >= rules.target) final = { by: t.player_id, left: ids.length - 1 };
    if (final && final.left <= 0) {
      const top = Math.max(...Object.values(totals));
      if (top < rules.target) final = null;
      else if (rules.lastThrow && !final.last && top > totals[final.by]) final = { ...final, left: 1, last: true };
      else done = true;
    }
  }

  const best = Math.max(...Object.values(totals));
  const finished = done || game.status === 'finished';
  const winners = !finished ? [] : magicWinner ? [magicWinner] : ids.filter((p) => totals[p] === best);
  return {
    steps, totals, finished, winners, magicWinner,
    finalRound: !finished && final ? final : null,
    nextPlayer: finished ? null : ids[steps.length % ids.length],
    round: Math.floor(steps.length / ids.length) + 1,
  };
}
