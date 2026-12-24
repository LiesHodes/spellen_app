// Een met de hand bijgehouden scoreblad omrekenen naar beurten en rondes.
//
// Op papier staat per speler een kolom met tussenstanden. Een streepje is een beurt waarin
// je af was, een golfje een beurt waarin je de anderen minpunten gaf. Die anderen schrijven dan
// hun lagere stand op, zonder zelf aan de beurt te zijn. Het aantal regels is dus niet het
// aantal rondes: dat volgt pas als je het hele potje beurt voor beurt nabootst.

/** Regel op het blad: getal, '-' (af) of '~' (minpunten voor de anderen). */
export const isEntry = (e) => e === '-' || e === '~' || Number.isInteger(e);

const COST = {
  miss: 7,     // een beurt die niet op het blad staat
  fix: 5,      // een getal dat anders gelezen is dan het moet zijn
  nohit: 6,    // golfje, maar deze speler schreef geen lagere stand op
  ownLoss: 1,  // zelf punten verloren met een gewone zeeslag
  oddLoss: 2.5, same: 0.8, small: 1, big: 3,
};
const BEAM = 250;

/**
 * columns: per speler (in speelvolgorde) een lijst regels: { alts: [[waarde, kosten], …], drop }.
 * alts zijn mogelijke lezingen, drop de kosten om een regel te negeren (vlekje, dwarsstreep van een 5).
 * Zoekt de goedkoopste kloppende volgorde. Geeft { steps: [{ p, kind, deltas }], cols, notes, cost };
 * cols zegt per regel in welke ronde die hoort, en door wie (by) als het andermans golfje was.
 */
export function solve(input) {
  // Onleesbare vlekken tellen niet mee; index onthoudt waar de overgebleven regels stonden.
  const index = input.map((c) => c.flatMap((e, i) => (e.alts.length ? [i] : [])));
  const columns = input.map((c) => c.filter((e) => e.alts.length));
  const n = columns.length;
  const start = { at: columns.map(() => 0), sum: columns.map(() => 0), cost: 0, prev: null };
  // Eerstvolgende echte regel: vlekjes en losse streepjes die goedkoop weg mogen, staan er soms tussen.
  const real = (q, i) => { while (columns[q][i]?.drop < 2) i++; return i; };
  let beam = [start], best = null;
  const limit = columns.reduce((a, c) => a + c.length, 0) + n * 4;
  const left = (s) => columns.reduce((a, c, p) => a + c.length - s.at[p], 0);

  for (let turn = 0; turn <= limit && beam.length; turn++) {
    const p = turn % n, next = new Map();
    const add = (s, change) => {
      const cost = s.cost + change.cost;
      if (best && cost >= best.cost) return;
      const at = change.at || s.at, sum = change.sum || s.sum, key = `${at}|${sum}`;
      const old = next.get(key);
      if (!old || cost < old.cost) next.set(key, { at, sum, cost, prev: s, step: change.step, used: change.used, note: change.note });
    };
    // Regels overslaan die waarschijnlijk geen regel zijn.
    const open = [];
    for (const s of beam) {
      open.push(s);
      let cur = s;
      while (cur.at[p] < columns[p].length && columns[p][cur.at[p]].drop < 50) {
        const e = columns[p][cur.at[p]], at = [...cur.at];
        at[p]++;
        cur = { at, sum: cur.sum, cost: cur.cost + e.drop, prev: cur, used: [], step: null };
        open.push(cur);
      }
    }
    for (const s of open) {
      const row = columns[p][s.at[p]];
      if (!row) {
        if (!left(s) && turn && (!best || s.cost < best.cost)) best = s;
        if (left(s)) add(s, { cost: COST.miss, step: { p, kind: 'skip', deltas: columns.map(() => 0) }, note: { p, type: 'miss' } });
        continue;
      }
      const at = [...s.at];
      at[p]++;
      for (const [v, c] of row.alts) {
        const used = [[p, s.at[p], v]];
        if (v === '-') add(s, { at, cost: c, step: { p, kind: '-', deltas: columns.map(() => 0) }, used });
        else if (v !== '~') {
          const d = v - s.sum[p], sum = [...s.sum];
          sum[p] = v;
          const odd = d < 0 && ![-300, -500, -1000].includes(d);
          add(s, { at, sum, used, cost: c + (odd ? COST.oddLoss : d < 0 ? COST.ownLoss : d === 0 ? COST.same : d > 4000 ? COST.big : 0),
            step: { p, kind: d === 0 ? '-' : '+', deltas: columns.map((_, q) => (q === p ? d : 0)) }, note: odd ? { p, type: 'loss', value: v } : null });
        } else {
          // Hoeveel de anderen verliezen blijkt uit hun volgende regel; het moet voor iedereen gelijk zijn.
          const others = columns.map((_, q) => q).filter((q) => q !== p);
          const sizes = new Set();
          for (const q of others) for (const [w] of columns[q][real(q, s.at[q])]?.alts || []) if (Number.isInteger(w) && w < s.sum[q]) sizes.add(s.sum[q] - w);
          for (const size of sizes.size ? sizes : [0]) {
            const to = [...at], sum = [...s.sum], deltas = columns.map(() => 0), seen = [...used];
            let cost = c + (!size ? 3 : size < 300 || size > 2800 ? COST.small : 0), note = null;
            for (const q of others) {
const want = s.sum[q] - size, i = real(q, s.at[q]), row = columns[q][i], has = row?.alts || [];
              const alt = has.find(([w]) => w === want || (w === 0 && s.sum[q] > 0 && s.sum[q] < size))
                // verkeerd gelezen, maar uit de anderen blijkt wat er moet staan
                || (row?.guess && want >= 0 ? [want, COST.fix] : null);
              if (alt && size) {
                cost += alt[1]; to[q] = i + 1;
                for (let k = s.at[q]; k < i; k++) cost += columns[q][k].drop; sum[q] = alt[0]; deltas[q] = alt[0] - s.sum[q];
                seen.push([q, i, alt[0]]);
              } else if (s.sum[q] > 0) { cost += COST.nohit; note = { p: q, by: p, type: 'nohit', at: s.at[q] }; }
            }
            add(s, { at: to, sum, cost, step: { p, kind: '~', deltas }, used: seen, note });
          }
        }
      }
      // Er kan ook een beurt vergeten zijn.
      add(s, { cost: COST.miss, step: { p, kind: 'skip', deltas: columns.map(() => 0) }, note: { p, type: 'miss' } });
    }
    beam = [...next.values()].sort((a, b) => (a.cost - b.cost) || left(a) - left(b)).slice(0, BEAM);
  }
  if (!best) return null;
  const steps = [], notes = [], cols = columns.map(() => []);
  const path = [];
  for (let s = best; s; s = s.prev) path.unshift(s);
  for (const s of path) {
    for (const [q, i, v] of s.used || []) cols[q].push([i, v, Math.floor(steps.length / n) + 1, q === s.step.p ? null : s.step.p]);
    if (s.note) notes.push({ ...s.note, round: Math.floor(steps.length / n) + 1 });
    if (s.step) steps.push(s.step);
  }
  return { steps, notes, cost: best.cost, cols: cols.map((c, p) => c.sort((a, b) => a[0] - b[0]).map(([i, value, round, by]) => ({ row: index[p][i], value, round, by }))) };
}

/** Rekent ingevulde kolommen (['-', 800, '~', …] per speler) om; er wordt niets meer aan de getallen veranderd. */
export const solveExact = (cols) => solve(cols.map((c) => c.map((v) => ({ alts: [[v, 0]], drop: 99 }))));

const list = (text) => text.split(',').map((v) => (v === '-' || v === '~' ? v : Number(v)));
/**
 * Zo gaat een blad mee in het potje (als rules.sheet), kort omdat een potje maar klein mag zijn.
 * cols: per speler wat er op papier staat. steps: per beurt '-', 'x' (staat niet op papier), de eigen punten, of '~' met wat ieder kwijtraakt.
 */
export const pack = (cols, solved) => ({
  cols: cols.map((c) => c.join(',')),
  steps: solved.steps.map((s, i) => (s.kind === '-' ? '-' : s.kind === 'skip' ? 'x' : s.kind === '~' ? `~${s.deltas.map((d) => -d).join('/')}` : s.deltas[i % cols.length])).join(','),
});
export const unpackCols = (sheet) => sheet.cols.map(list);

/** Een opgeslagen blad nabootsen, in dezelfde vorm als een gewoon potje. */
export function replaySheet(game) {
  const ids = game.player_ids, totals = Object.fromEntries(ids.map((p) => [p, 0]));
  const steps = game.rules.sheet.steps.split(',').map((text, i) => {
    const me = ids[i % ids.length], wave = text[0] === '~', lost = wave ? text.slice(1).split('/').map(Number) : null;
    const own = /^-?\d/.test(text) ? Number(text) : 0;
    const deltas = Object.fromEntries(ids.map((id, q) => [id, wave ? 0 - lost[q] : id === me ? own : 0]));
    for (const id of ids) totals[id] += deltas[id];
    return {
      turn: { id: `${game.id}:${i}`, player_id: me }, deltas, totals: { ...totals },
      result: { outcome: wave ? 'island' : text === '-' ? 'bust' : text === 'x' ? 'skip' : own < 0 ? 'shipFail' : 'score', own, others: wave ? 0 - Math.max(...lost) : 0, lines: [] },
    };
  });
  const top = Math.max(...Object.values(totals));
  return { steps, totals, finished: true, winners: ids.filter((p) => totals[p] === top), magicWinner: null, finalRound: null, nextPlayer: null, round: Math.ceil(steps.length / ids.length) };
}
