import {
  SYMBOLS, SYMBOL_KEYS, CARDS, SHIPS, SPECIAL_CARDS, VARIANTS, cardsFor, emptyDice, countDice, mergeSettings,
  askIsland, savedMatters, turnProblem, scoreTurn, replay,
} from './rules.js';
import { finishedGames, playerStats, averageCurve, competition, records, onPaper, PRIOR_GAMES } from './stats.js';
import * as db from './store.js';
import { play, unlock, muted, setMuted } from './sound.js';
import { showFinale } from './finale.js';
import { paperGame } from './paper.js';
import { openCamera, capture, watch, thumb, cardReader } from './scan.js';
import { SPRITE, ui } from './icons.js';
import { nameDie, nameCard, readCard, prepare, classify, encode, safeGroup, isBack } from './vision.js';
import { DICE } from './samples.js';
import { lineChart, chartHover } from './chart.js';
import { checkUpdate, takePlace } from './update.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const fmt = (n) => Math.round(n).toLocaleString('nl-NL');
const dec = (n, d = 1) => n.toLocaleString('nl-NL', { maximumFractionDigits: d, minimumFractionDigits: d });
const signed = (n) => `<span class="num ${n < 0 ? 'neg' : n > 0 ? 'pos' : ''}">${n > 0 ? '+' : ''}${fmt(n)}</span>`;
const day = (iso) => new Date(iso).toLocaleDateString('nl-NL', { day: 'numeric', month: 'short', year: 'numeric' });
const names = (ids) => new Intl.ListFormat('nl').format(ids.map((id) => player(id).name));

let store = null;
let tab = 'play';
let gameId = null;       // geopend potje
let setup = null;        // concept voor een nieuw potje
let draft = null;        // concept van de huidige beurt
let filter = { scope: 'all', competition: '', variant: '' };
let perGame = true;
let curvePlayers = null;
let compId = '';
let busy = false;

const S = () => store.state;
const player = (id) => S().players.find((p) => p.id === id) || { id, name: '?', color: 0 };
const activePlayers = () => S().players.filter((p) => !p.archived);
const settings = () => mergeSettings(S().group.settings);
const turnsOf = (id) => S().turns.filter((t) => t.game_id === id).sort((a, b) => a.seq - b.seq);
const nextSeq = (turns) => (turns.at(-1)?.seq ?? -1) + 1;
const dot = (p) => `<i class="dot c${p.color}"></i>`;

// ---------- algemeen ----------
let toastTimer;
function toast(msg, action = '') {
  $('toast').className = '';
  $('toast').innerHTML = `<span>${esc(msg)}</span>${action}`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { $('toast').textContent = ''; }, action ? 12000 : 4500);
}

/** Grote melding boven in beeld nadat een beurt is opgeslagen. */
function savedToast(t, res) {
  const points = res.others || res.own, good = res.others ? res.others < 0 : res.own > 0;
  toast('', `<div class="who">${ui('check')}<span>Opgeslagen voor <b>${esc(player(t.player_id).name)}</b></span></div>
    <strong class="num">${points > 0 ? '+' : ''}${fmt(points)}${res.others ? '<small> voor alle anderen</small>' : ''}</strong>
    <div class="what">${CARDS[t.card].icon}${CARDS[t.card].name}${t.saved ? `, ${countDice(t.saved)} veilig` : ''}${res.outcome === 'island' ? ', Doodskopeiland' : ''}</div>
    <div class="row"><button data-act="fix-turn" data-v="${t.id}">Aanpassen</button><button data-act="hide-toast">Sluiten</button></div>`);
  $('toast').className = `saved ${good ? 'good' : points ? 'bad' : ''}`;
}

/** Voert een opslagactie uit, met foutmelding en bescherming tegen dubbel tikken. */
async function run(fn) {
  if (busy) return false;
  busy = true;
  try { await fn(); return true; }
  catch (e) {
    if (!(e instanceof db.StoreError)) console.error(e);
    if (e.code === 'TURN_TAKEN') { draft = null; await store.sync().catch(() => {}); }
    toast(e instanceof db.StoreError ? e.message : 'Er ging iets mis bij het opslaan.');
    return false;
  } finally { busy = false; render(); }
}

/** Dialoog; geeft FormData terug, of null bij annuleren. */
function ask(html, okLabel = 'Opslaan') {
  const d = $('dialog');
  d.className = '';
  d.innerHTML = `<form method="dialog">${html}<div class="row"><button class="btn grow" value="" formnovalidate>Annuleren</button>
    <button class="btn main grow" value="ok">${okLabel}</button></div></form>`;
  d.returnValue = '';
  d.showModal();
  d.querySelector('input,select')?.focus();
  // Enter kiest anders de eerste knop (Annuleren).
  d.querySelector('form').addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && e.target.tagName === 'INPUT') { e.preventDefault(); d.querySelector('.main').click(); }
  });
  return new Promise((res) => d.addEventListener('close', () =>
    res(d.returnValue === 'ok' ? new FormData(d.querySelector('form')) : null), { once: true }));
}
const confirmBox = (title, text, ok) => ask(`<h2>${esc(title)}</h2><p>${esc(text)}</p>`, ok);

function render() {
  const key = document.activeElement?.dataset?.key;
  $('top').innerHTML = store
    ? `<h1>${esc(S().group.name)}</h1><small>${store.ref.code ? `${ui('cloud')} gedeeld` : `${ui('phone')} dit toestel`}</small>`
    : `<h1>${ui('bomb')} Bommen & Granaten</h1>`;
  $('tabs').hidden = !store;
  if (store) {
    $('tabs').innerHTML = [['play', 'Spelen'], ['stats', 'Statistieken'], ['comp', 'Competitie'], ['group', 'Instellingen']]
      .map(([id, l]) => `<button data-act="tab" data-v="${id}" data-key="tab-${id}" ${tab === id ? 'aria-current="page"' : ''}>${ui({ play: 'play', stats: 'stats', comp: 'trophy', group: 'settings' }[id])}${l}</button>`).join('');
  }
  $('view').innerHTML = !store ? viewWelcome() : { play: viewPlay, stats: viewStats, comp: viewComp, group: viewGroup }[tab]();
  if (key) document.querySelector(`[data-key="${CSS.escape(key)}"]`)?.focus({ preventScroll: true });
  watchGame();
}

// Hoe het open potje er net voor stond, om de laatste ronde en het einde precies één keer te vieren.
let moment = null;
function watchGame() {
  const g = store && game();
  if (!g) { moment = null; return; }
  const r = replay(g, turnsOf(g.id));
  const now = { id: g.id, final: !r.finalRound ? 0 : r.finalRound.last ? 2 : 1, done: r.finished };
  const was = moment;
  moment = now;
  if (was?.id !== g.id) return; // net geopend: niets te vieren
  if (now.done && !was.done) celebrate(g, r);
  else if (now.final > was.final) play('tension');
}
function celebrate(g, r = replay(g, turnsOf(g.id))) {
  if (!r.steps.length) return;
  const low = Math.min(...Object.values(r.totals));
  const losers = g.player_ids.filter((id) => r.totals[id] === low && !r.winners.includes(id));
  $('toast').textContent = '';
  showFinale($('finale'), {
    winner: { names: esc(names(r.winners)), points: fmt(r.totals[r.winners[0]]) }, tie: r.winners.length > 1, magic: Boolean(r.magicWinner),
    loser: losers.length ? { names: esc(names(losers)), points: fmt(low) } : null,
  });
}

// ---------- welkom ----------
function viewWelcome() {
  return `<section class="panel"><h2>Nieuwe groep</h2>
    <p class="muted">Een groep bevat jullie spelers, potjes en competities.</p>
    <label class="field">Naam van de groep<input type="text" id="new-name" maxlength="60" placeholder="Bijv. Familie Piraat"></label>
    ${db.cloudEnabled ? '<button class="btn main wide" data-act="create" data-v="cloud">Gedeelde groep maken</button>' : ''}
    <button class="btn wide ${db.cloudEnabled ? '' : 'main'}" data-act="create" data-v="local">Groep op alleen dit toestel</button>
    ${db.cloudEnabled ? '' : '<p class="muted">Delen met anderen is nog niet ingesteld. Een groep die je nu maakt kun je later alsnog delen.</p>'}</section>
    ${db.cloudEnabled ? `<section class="panel"><h2>Meedoen met een groep</h2>
    <label class="field">Groepscode of link<input type="text" id="join-code" autocapitalize="characters" autocomplete="off" placeholder="ABCD-EFGH-JKLM"></label>
    <button class="btn wide" data-act="join">Meedoen</button></section>` : ''}
    ${db.listGroups().length ? `<section class="panel"><h2>Jouw groepen</h2>${groupList()}</section>` : ''}`;
}
const groupList = () => `<ul class="list">${db.listGroups().map((g) => `<li><button class="link" data-act="open-group" data-v="${esc(db.refId(g))}"><b>${esc(g.name)}</b></button>
  <span class="muted">${g.code ? 'gedeeld' : 'dit toestel'}</span></li>`).join('')}</ul>`;

// ---------- spelen ----------
function viewPlay() {
  if (paper.active()) return paper.view();
  if (setup) return viewSetup();
  const opened = game();
  if (opened) return viewGame(opened);
  const recent = db.recentGames(S());
  // Oudere potjes staan hier alleen als ze nog bezig zijn.
  const older = S().games.filter((g) => !recent.includes(g) && !g.rules.sheet && !S().logs[g.id] && !replay(g, turnsOf(g.id)).finished)
    .sort((a, b) => b.started_at.localeCompare(a.started_at));
  const games = [...recent, ...older];
  const item = (g) => {
    const r = replay(g, turnsOf(g.id));
    return { g, done: r.finished, html: `<li><button class="link" data-act="open-game" data-v="${g.id}"><b>${esc(names(g.player_ids))}</b><br>
      <span class="muted">${r.finished ? (r.winners.length ? `${ui('trophy')} ${esc(names(r.winners))} met ${fmt(r.totals[r.winners[0]])}` : '') : `Ronde ${r.round}`} · ${day(g.started_at)} · ${VARIANTS[g.variant]}${g.rules.sheet ? ` · ${ui('note')} van papier` : ''}</span></button></li>` };
  };
  const items = games.map(item);
  const open = items.filter((i) => !i.done), done = items.filter((i) => i.done);
  return `<button class="btn main big wide" data-act="new-game">${ui('play')} Nieuw potje</button>
    <button class="btn wide" data-act="new-paper">${ui('note')} Handgeschreven potje invoeren</button>
    ${open.length ? `<section class="panel"><h2>Bezig</h2><ul class="list">${open.map((i) => i.html).join('')}</ul></section>` : ''}
    <section class="panel"><h2>Gespeeld</h2>${done.length ? `<ul class="list">${done.map((i) => i.html).join('')}</ul>` : '<p class="muted">Nog geen potjes uitgespeeld.</p>'}
      ${S().games.length > games.length ? `<p class="muted">Je ziet de laatste ${db.RECENT} potjes. De ${fmt(S().games.length - games.length)} oudere tellen mee in de statistieken en competitie.</p>` : ''}</section>`;
}

function viewSetup() {
  const pool = activePlayers();
  const chosen = setup.players.map(player);
  const comps = S().competitions.filter((c) => !c.archived);
  return `<section class="panel"><h2>Wie doen er mee?</h2>
    <p class="muted">Tik in de volgorde waarin jullie aan de beurt zijn (2 tot 10 spelers).</p>
    <div class="chips">${pool.map((p) => {
      const i = setup.players.indexOf(p.id);
      return `<button class="chip" data-act="pick" data-v="${p.id}" data-key="pick-${p.id}" aria-pressed="${i >= 0}">${dot(p)}${esc(p.name)}${i >= 0 ? ` <b>${i + 1}</b>` : ''}</button>`;
    }).join('')}</div>
    <div class="row tight"><input class="grow" type="text" id="quick-player" data-key="quick" maxlength="30" placeholder="Nieuwe speler" aria-label="Naam nieuwe speler">
    <button class="btn" data-act="quick-player">Toevoegen</button></div>
    ${chosen.length > 1 ? `<h3>Volgorde</h3><p class="muted">Versleep een naam om de volgorde te veranderen.</p>
      <ol class="order">${chosen.map((p, i) => `<li data-id="${p.id}"><b class="num">${i + 1}</b>${dot(p)}<span class="grow">${esc(p.name)}</span><button class="grip" data-key="grip-${p.id}" aria-label="${esc(p.name)}, plek ${i + 1}. Verplaats met pijl omhoog of omlaag">${ui('grip')}</button></li>`).join('')}</ol>` : ''}</section>
    <section class="panel"><h2>Spel</h2>
    <div class="seg" role="group" aria-label="Spelversie">${Object.entries(VARIANTS).map(([v, l]) => `<button data-act="setup-variant" data-v="${v}" data-key="sv-${v}" aria-pressed="${setup.variant === v}">${l}</button>`).join('')}</div>
    <p class="muted">Tot ${fmt(settings().rules[setup.variant].target)} punten${setup.variant === 'new' ? ', met de speciale kaarten' : ''}. Aan te passen bij Instellingen.</p>
    <label class="field">Competitie<select data-change="setup-comp"><option value="">Geen (vriendschappelijk)</option>${comps.map((c) => `<option value="${c.id}" ${setup.competition === c.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select></label></section>
    <div class="row"><button class="btn" data-act="cancel-setup">Annuleren</button>
    <button class="btn main big grow" data-act="start-game" ${setup.players.length < 2 ? 'disabled' : ''}>Start potje</button></div>`;
}

/** Beurten van een handgeschreven potje: alleen wat er uit het blad volgt. */
function paperTurns(game, r) {
  const what = { island: 'golfje: minpunten voor de anderen', bust: 'af', skip: 'niet opgeschreven', shipFail: 'punten verloren', score: '' };
  return `<section class="panel"><div class="row"><h2 class="grow">Beurten</h2><button class="btn small" data-act="edit-paper">Blad aanpassen</button></div>
    <p class="muted">${ui('note')} Ingevoerd van een handgeschreven scoreblad.</p>
    <ul class="list">${r.steps.map((s, i) => `<li>${dot(player(s.turn.player_id))}<span class="grow"><b>${esc(player(s.turn.player_id).name)}</b> <span class="muted">ronde ${Math.floor(i / game.player_ids.length) + 1}${what[s.result.outcome] ? `, ${what[s.result.outcome]}` : ''}</span></span>
      <span>${s.result.others ? `<small class="muted">anderen</small> ${signed(s.result.others)}` : signed(s.deltas[s.turn.player_id])}</span></li>`).reverse().join('')}</ul></section>`;
}

function newDraft(game, seq, turn = null) {
  return {
    gameId: game.id, seq, editId: turn?.id || null, card: turn?.card || null, dice: { ...emptyDice(), ...turn?.dice },
    saved: { ...emptyDice(), ...turn?.saved }, island: turn?.island ?? null, scanned: turn?.scanned || false,
  };
}

function viewGame(game) {
  const turns = turnsOf(game.id);
  const r = replay(game, turns);
  if (draft && (draft.gameId !== game.id || (draft.editId ? !turns.some((t) => t.id === draft.editId) : draft.seq !== nextSeq(turns)))) draft = null;
  if (!draft && !r.finished) draft = newDraft(game, nextSeq(turns));
  if (r.finished && !draft?.editId) draft = null;
  const current = draft?.editId ? turns.find((t) => t.id === draft.editId).player_id : r.nextPlayer;
  const comp = S().competitions.find((c) => c.id === game.competition_id);
  const order = r.finished ? [...game.player_ids].sort((a, b) => r.totals[b] - r.totals[a]) : game.player_ids;
  const curves = game.player_ids.map((p) => ({ name: player(p).name, color: player(p).color,
    values: [0, ...r.steps.filter((_, i) => (i + 1) % game.player_ids.length === 0 || i === r.steps.length - 1).map((s) => s.totals[p])] }));

  return `<div class="row"><button class="btn small" data-act="back">← Potjes</button><span class="muted grow">${comp ? `${ui('trophy')} ${esc(comp.name)} · ` : ''}${VARIANTS[game.variant]} · tot ${fmt(game.rules.target)}</span></div>
    ${r.finished ? `<section class="panel"><div class="podium">${ui('trophy')}<div><h2>${r.winners.length > 1 ? 'Gelijkspel' : `${esc(names(r.winners))} wint!`}</h2><p class="muted">${r.magicWinner ? 'Piratenmagie: negen gelijke!' : `${fmt(Math.max(...Object.values(r.totals)))} punten na ${Math.ceil(r.steps.length / game.player_ids.length)} rondes`}</p></div></div>
      <button class="btn wide" data-act="celebrate">${ui('trophy')} Huldiging bekijken</button><button class="btn main wide" data-act="rematch">Nog een potje met dezelfde spelers</button></section>` : ''}
    <section class="panel"><div class="row"><h2 class="grow">Stand</h2>${r.finished ? '' : `<span class="muted">Ronde ${r.round}</span>`}</div>
      <div class="score">${order.map((id) => { const p = player(id); return `<div class="${id === r.nextPlayer ? 'turn' : ''}">${dot(p)}<b>${esc(p.name)}</b>${id === r.nextPlayer ? '<small>aan de beurt</small>' : ''}<span class="num">${fmt(r.totals[id])}</span></div>`; }).join('')}</div>
      ${r.finalRound ? `<p class="note final">${r.finalRound.last ? `${esc(player(r.finalRound.by).name)} haalde als eerste het doel, maar is ingehaald en mag nog één keer gooien.` : `Laatste ronde! ${esc(player(r.finalRound.by).name)} heeft het doel gehaald. Nog ${r.finalRound.left} ${r.finalRound.left === 1 ? 'beurt' : 'beurten'}.`}</p>` : ''}</section>
    ${draft ? viewTurn(game, current) : ''}
    ${r.steps.length >= game.player_ids.length ? `<section class="panel"><h2>Verloop</h2>${lineChart(curves, 'Stand per ronde')}</section>` : ''}
    ${game.rules.sheet ? paperTurns(game, r) : r.steps.length ? `<section class="panel"><div class="row"><h2 class="grow">Beurten</h2><button class="btn small" data-act="undo">Laatste wissen</button></div>
      <ul class="list">${[...r.steps].reverse().map((s) => `<li>${dot(player(s.turn.player_id))}<button class="link" data-act="edit-turn" data-v="${s.turn.id}" aria-label="Beurt van ${esc(player(s.turn.player_id).name)} aanpassen"><b>${esc(player(s.turn.player_id).name)}</b> <span class="muted">${esc(CARDS[s.turn.card]?.name)}</span><br><span class="rolled">${SYMBOL_KEYS.map((k) => SYMBOLS[k].icon.repeat(s.turn.dice[k] || 0)).join('')}</span></button>
        <span>${s.result.others ? `<small class="muted">anderen</small> ${signed(s.result.others)}` : signed(s.deltas[s.turn.player_id])}</span></li>`).join('')}</ul></section>` : ''}
    <div class="row">${r.finished ? '' : '<button class="btn small" data-act="stop-game">Potje nu beëindigen</button>'}<button class="btn small danger" data-act="delete-game">Potje verwijderen</button></div>`;
}

const diceGrid = (which, symbols) => `<div class="dice ${which === 'saved' ? 'small-dice' : ''}">${symbols.map((k) => { const n = draft[which][k]; return `<div class="die ${n ? 'has' : ''}">
  <button class="add" data-act="die" data-w="${which}" data-v="${k}" data-d="1" data-key="${which}-${k}+" aria-label="${SYMBOLS[k].name} erbij">${SYMBOLS[k].icon}${SYMBOLS[k].name}</button>
  <button class="less" data-act="die" data-w="${which}" data-v="${k}" data-d="-1" data-key="${which}-${k}-" aria-label="${SYMBOLS[k].name} eraf">−</button><output>${n}</output></div>`; }).join('')}</div>`;

function viewTurn(game, pid) {
  const problem = turnProblem(draft);
  const res = problem ? null : scoreTurn(draft, game.rules, game.player_ids.length);
  const n = countDice(draft.dice);
  // De kaart van een bestaande beurt blijft kiesbaar, ook als die nu uitstaat.
  const cards = cardsFor(game.rules);
  return `<section class="panel" id="turn"><h2>${draft.editId ? 'Beurt aanpassen: ' : 'Beurt van '}${esc(player(pid).name)}</h2>
    <button class="btn main big wide scan" data-act="scan">${ui('camera')}Scan stenen en kaart</button>
    <h3>Kaart</h3><div class="cards">${cards.map((c) => `<button data-act="card" data-v="${c}" data-key="card-${c}" aria-pressed="${draft.card === c}">${CARDS[c].icon}${CARDS[c].name}</button>`).join('')}</div>
    ${draft.card ? `<p class="muted">${CARDS[draft.card].hint}</p>` : ''}
    <div class="row"><h3 class="grow">Eindstand van de dobbelstenen</h3><b class="num">${n}/8</b></div>${diceGrid('dice', SYMBOL_KEYS)}
    ${draft.card && askIsland(draft) ? `<div class="grid"><h3>Had je bij de eerste worp al 4 of meer doodskoppen?</h3><p class="muted">Dan ging je naar Doodskopeiland en verliezen de anderen punten.${isShip(draft.card) ? ' De zeeslag telt dan niet.' : ''}</p>
      <div class="seg" style="margin-top:8px"><button data-act="island" data-v="1" data-key="isl-1" aria-pressed="${draft.island === true}">Ja, eiland</button><button data-act="island" data-v="" data-key="isl-0" aria-pressed="${draft.island === false}">${isShip(draft.card) ? 'Nee, zeeslag verloren' : 'Nee, af'}</button></div></div>` : ''}
    ${savedMatters(draft) ? `<h3>Welke stenen lagen veilig op Schateiland?</h3><p class="muted">Alleen die tellen, want je bent af.</p>${diceGrid('saved', SYMBOL_KEYS.filter((k) => k !== 'skull'))}` : ''}
    <div class="result" aria-live="polite">${res ? `<strong class="num ${res.own < 0 || (!res.own && res.others < 0) ? 'neg' : ''}">${res.others ? `Anderen ${res.others > 0 ? '+' : ''}${fmt(res.others)}` : `${fmt(res.own)} punten`}</strong>${res.magic ? '<b>Piratenmagie! Dit wint het potje direct.</b>' : ''}${res.lines.map(([l, p]) => `<div><span>${l}</span><span class="num">${fmt(p)}</span></div>`).join('')}` : `<span class="muted">${problem}</span>`}</div>
    <div class="row">${draft.editId ? '<button class="btn" data-act="cancel-edit">Annuleren</button>' : `<button class="btn" data-act="clear">Leegmaken</button>`}<button class="btn main big grow" data-act="save-turn" ${problem ? 'disabled' : ''}>Beurt opslaan</button></div></section>`;
}

// ---------- statistieken ----------
function bars(rows, format) {
  const max = Math.max(...rows.map((r) => r.v), 0);
  return `<div class="bars">${rows.sort((a, b) => b.v - a.v).map((r) => `<div><span class="name">${esc(r.p.name)}</span><span class="track"><span class="fill" style="width:${max ? Math.max(0, (r.v / max) * 100) : 0}%"></span></span><b class="num">${format(r.v)}</b></div>`).join('')}</div>`;
}

/** Wie trekt de meeste zeeslagkaarten: alle samen en per soort. Handgeschreven potjes tellen niet mee. */
function shipDraws(st) {
  const kinds = Object.keys(SHIPS), who = st.filter((s) => s.full);
  const drawn = (s, cards) => cards.reduce((n, c) => n + (s.cards[c] || 0), 0);
  if (!who.some((s) => drawn(s, kinds))) return '';
  const part = (title, cards) => `<h3>${title}</h3>${bars(who.map((s) => ({ p: s.p, v: drawn(s, cards) / (perGame ? s.full : 1) })), (v) => (perGame ? dec(v) : fmt(v)))}`;
  return `<section class="panel"><h2>Zeeslagen getrokken</h2>${part('Alle zeeslagen', kinds)}
    ${kinds.map((c) => part(`${CARDS[c].icon} Met ${SHIPS[c][0]} sabels`, [c])).join('')}</section>`;
}

function viewStats() {
  const comps = [...S().competitions].sort((a, b) => a.archived - b.archived || b.created_at.localeCompare(a.created_at));
  if (!comps.some((c) => c.id === filter.competition)) filter.competition = comps[0]?.id || '';
  const { scope } = filter, last = scope === 'last';
  const results = scope === 'comp' && !filter.competition ? []
    : finishedGames(S(), { competition: scope === 'comp' ? filter.competition : null, variant: (!last && filter.variant) || null, last });
  const seg = [['all', 'Aller tijden'], ['comp', 'Competitie'], ['last', 'Laatste potje']]
    .map(([v, l]) => `<button data-act="scope" data-v="${v}" data-key="sc-${v}" aria-pressed="${scope === v}">${l}</button>`).join('');
  const one = last && results[0];
  const filters = `<section class="panel"><div class="seg" role="group" aria-label="Periode">${seg}</div>
    ${scope === 'comp' && !comps.length ? '<p class="muted">Er is nog geen competitie. Maak er een bij het tabblad Competitie.</p>' : ''}
    ${last ? '' : `<div class="row">${scope === 'comp' && comps.length ? `<label class="field grow">Competitie<select data-change="f-comp">${comps.map((c) => `<option value="${c.id}" ${filter.competition === c.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select></label>` : ''}
    <label class="field grow">Versie<select data-change="f-variant"><option value="">Oud en nieuw</option>${Object.entries(VARIANTS).map(([v, l]) => `<option value="${v}" ${filter.variant === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label></div>`}
    <p class="muted">${one ? `Gespeeld op ${day(one.game.started_at)}, gewonnen door ${esc(names(one.winners))}.` : `${results.length} uitgespeelde ${results.length === 1 ? 'potje' : 'potjes'}`}</p></section>`;
  if (!results.length) return `${filters}<section class="panel"><h2>Nog niets te tellen</h2><p class="muted">Zodra er een potje is uitgespeeld, verschijnen hier de statistieken.</p></section>`;

  const st = playerStats(results).map((s) => ({ ...s, p: player(s.id) }));
  const rec = records(results);
  // full: alleen potjes waarvan kaarten en stenen bekend zijn, dus geen handgeschreven potjes.
  const metric = (title, total, unit = '', decimals = 0, per = 'games') => !st.some((s) => s[per]) ? '' : `<section class="panel"><h2>${title}</h2>${bars(st.filter((s) => s[per]).map((s) => ({ p: s.p, v: perGame ? s[total] / s[per] : s[total] })), (v) => (perGame ? dec(v, decimals) : fmt(v)) + unit)}</section>`;
  const award = (icon, title, value, fmtValue, min = false) => {
    const list = st.map((s) => ({ p: s.p, v: value(s) })).filter((x) => Number.isFinite(x.v) && (min || x.v > 0));
    if (!list.length) return '';
    const best = Math[min ? 'min' : 'max'](...list.map((x) => x.v));
    return `<div>${icon.startsWith('<') ? icon : ui(icon)}<small>${title}</small><b>${esc(new Intl.ListFormat('nl').format(list.filter((x) => x.v === best).map((x) => x.p.name)))}</b><span class="num">${fmtValue(best)}</span></div>`;
  };
  const record = (icon, title, key, f = fmt) => (rec[key] ? `<div>${icon.startsWith('<') ? icon : ui(icon)}<small>${title}</small><b class="num">${f(rec[key].value)}</b><span>${esc(player(rec[key].player).name)} · ${day(rec[key].at)}</span></div>` : '');
  const cardKeys = Object.keys(CARDS).filter((c) => st.some((s) => s.cards[c]));
  curvePlayers ??= st.slice(0, 4).map((s) => s.id);
  const pct = (v) => `${Math.round(v * 100)}%`;

  const written = results.filter(onPaper).length;
  return `${filters}
    ${written ? `<p class="muted">${ui('note')} ${written} van de ${results.length} ${results.length === 1 ? 'potje komt' : 'potjes komen'} van papier. Die tellen mee voor eindscores, minpunten, reeksen en het spelverloop, niet voor kaarten, dobbelstenen en losse beurten.</p>` : ''}
    <section class="panel"><h2>Records</h2><div class="awards">
      ${record(SYMBOLS.coin.icon, 'Beste beurt', 'turn')}${record('crown', 'Hoogste eindstand', 'game')}${record('down', 'Meeste minpunten in een potje', 'gameMinus', (v) => `−${fmt(v)}`)}
      ${record(SYMBOLS.skull.icon, 'Meeste doodskoppen in een beurt', 'turnSkulls')}${record(SYMBOLS.skull.icon, 'Meeste doodskoppen in een potje', 'gameSkulls')}${record('up', 'Grootste inhaalrace', 'comeback')}
      ${record('medal', 'Grootste voorsprong', 'margin')}${record('bolt', 'Snelste winst', 'fastest', (v) => `${v} ${v === 1 ? 'ronde' : 'rondes'}`)}</div></section>
    <section class="panel"><h2>Titels</h2><div class="awards">
      ${award(CARDS.pirate.icon, 'Piratenkoning: hoogste winstpercentage', (s) => s.wins / s.games, pct)}
      ${award('grave', 'Pechvogel: het vaakst af', (s) => s.busts / s.turns, (v) => `${pct(v)} van de beurten`)}
      ${award('shield', 'IJskoud: het minst vaak af', (s) => s.busts / s.turns, (v) => `${pct(v)} van de beurten`, true)}
      ${award('island', 'Schrik van de zee: schade per potje', (s) => s.damage / s.full, fmt)}
      ${award('wheel', 'Beste kapitein: zeeslagen gewonnen', (s) => (s.shipTries ? s.shipWins / s.shipTries : NaN), pct)}
      ${award(CARDS.chest.icon, 'Volle schatkisten', (s) => s.fullChests, fmt)}
      ${award('rain', 'Langste pechreeks', (s) => s.bustStreak, (v) => `${v} op rij af`)}
      ${award('clover', 'Langste geluksreeks', (s) => s.safeStreak, (v) => `${v} beurten niet af`)}</div></section>
    ${last ? '' : `<div class="seg" role="group" aria-label="Weergave"><button data-act="norm" data-v="1" data-key="n1" aria-pressed="${perGame}">Gemiddeld per potje</button><button data-act="norm" data-v="" data-key="n0" aria-pressed="${!perGame}">Totaal</button></div>`}
    ${metric('Punten', 'points')}${metric('Minpunten', 'minus')}<p class="muted">Minpunten zijn verloren zeeslagen, verbroken vrede en wat je kwijtraakt door andermans Doodskopeiland.</p>
    ${metric('Doodskoppen gegooid', 'skulls', '', 1, 'full')}${metric('Keren af', 'busts', '', 1, 'full')}
    ${shipDraws(st)}
    <section class="panel"><h2>${last ? 'Spelverloop' : 'Gemiddeld spelverloop'}</h2><p class="muted">${last ? 'Stand' : 'Gemiddelde stand'} na elke ronde.</p>
      <div class="chips">${st.map((s) => `<button class="chip" data-act="curve" data-v="${s.id}" data-key="cv-${s.id}" aria-pressed="${curvePlayers.includes(s.id)}">${dot(s.p)}${esc(s.p.name)}</button>`).join('')}</div>
      ${lineChart(st.filter((s) => curvePlayers.includes(s.id)).map((s) => ({ name: s.p.name, color: s.p.color, values: averageCurve(s.curves) })), 'Gemiddelde stand per ronde, per speler')}</section>
    ${cardKeys.length ? `<section class="panel"><h2>Wie trekt welke kaart?</h2><ul class="list">${st.map((s) => { const top = Math.max(...Object.values(s.cards), 0); const fav = Object.keys(s.cards).filter((c) => s.cards[c] === top);
      return `<li class="fav"><b>${dot(s.p)} ${esc(s.p.name)}</b><span class="muted">${top ? `${top}×` : '–'}</span>${top ? `<div>${fav.slice(0, 3).map((c) => `<span>${CARDS[c].icon} ${CARDS[c].name}</span>`).join('')}${fav.length > 3 ? `<span class="muted">en ${fav.length - 3} andere</span>` : ''}</div>` : ''}</li>`; }).join('')}</ul>
      <details class="table-view"><summary>Alle kaarten, in % van de beurten</summary><div class="scroll"><table><tr><th>Kaart</th>${st.map((s) => `<th>${esc(s.p.name)}</th>`).join('')}</tr>
      ${cardKeys.map((c) => `<tr><th>${CARDS[c].name}</th>${st.map((s) => { const n = s.cards[c] || 0; return `<td class="${n && n === Math.max(...Object.values(s.cards)) ? 'top' : ''}">${s.turns ? pct(n / s.turns) : '–'}</td>`; }).join('')}</tr>`).join('')}</table></div></details></section>` : ''}
    <section class="panel"><h2>Per speler</h2><div class="scroll"><table><tr><th>Speler</th><th>Potjes</th><th>Winst</th><th>Gem. eindstand</th><th>Punten per beurt</th><th>Beste beurt</th><th>Beste potje</th><th>Slechtste potje</th><th>Doodskoppen per beurt</th><th>Af</th><th>Eiland</th></tr>
      ${st.sort((a, b) => b.wins / b.games - a.wins / a.games).map((s) => `<tr><td>${esc(s.p.name)}</td><td>${s.games}</td><td>${pct(s.wins / s.games)}</td><td>${fmt(s.points / s.games)}</td><td>${s.turns ? fmt(s.earned / s.turns) : '–'}</td><td>${s.full ? fmt(s.bestTurn) : '–'}</td><td>${fmt(s.bestGame)}</td><td>${fmt(s.worstGame)}</td><td>${s.turns ? dec(s.skulls / s.turns) : '–'}</td><td>${s.turns ? pct(s.busts / s.turns) : '–'}</td><td>${s.full ? s.islands : '–'}</td></tr>`).join('')}</table></div></section>`;
}

// ---------- competitie ----------
function viewComp() {
  const comps = [...S().competitions].sort((a, b) => a.archived - b.archived || b.created_at.localeCompare(a.created_at));
  if (!comps.some((c) => c.id === compId)) compId = comps[0]?.id || '';
  const c = comps.find((x) => x.id === compId);
  const add = '<button class="btn wide" data-act="new-comp">Nieuwe competitie</button>';
  if (!c) return `<section class="panel"><h2>Competitie</h2><p>Maak een competitie en koppel er potjes aan. Iedereen kan meedoen, ook als niet iedereen er altijd bij is: de stand telt per potje.</p>${add.replace('btn wide', 'btn main wide')}</section>`;
  const results = finishedGames(S(), { competition: c.id });
  const table = competition(playerStats(results));
  return `<section class="panel"><label class="field">Competitie<select data-change="comp">${comps.map((x) => `<option value="${x.id}" ${x.id === c.id ? 'selected' : ''}>${esc(x.name)}${x.archived ? ' (afgesloten)' : ''}</option>`).join('')}</select></label>
    <div class="row"><button class="btn small" data-act="rename-comp">Naam wijzigen</button><button class="btn small" data-act="close-comp">${c.archived ? 'Heropenen' : 'Afsluiten'}</button></div></section>
    <section class="panel"><div class="row"><h2 class="grow">Stand</h2><span class="muted">${results.length} ${results.length === 1 ? 'potje' : 'potjes'}</span></div>
    ${table.length ? `<div class="scroll"><table><tr><th>#</th><th style="text-align:left">Speler</th><th>Score</th><th>Potjes</th><th>Winst</th><th>Gem. klassering</th><th>Gem. punten</th></tr>
      ${table.map((s, i) => `<tr><td><span class="rank r${i}">${i + 1}</span></td><td style="text-align:left"><b>${esc(player(s.id).name)}</b></td><td class="top">${dec(s.rating)}</td><td>${s.games}</td><td>${Math.round(s.winRate * 100)}%</td><td>${dec(s.avgPlacement)}</td><td>${fmt(s.avgPoints)}</td></tr>`).join('')}</table></div>`
      : '<p class="muted">Nog geen potjes in deze competitie. Kies hem bij het starten van een nieuw potje.</p>'}</section>
    <section class="panel"><h2>Zo telt de score</h2><p>Per potje krijg je 0 tot 100: het percentage tegenstanders dat je voorbleef. Winnen is altijd 100, laatste worden 0, met hoeveel spelers je ook bent.</p>
    <p>De score is het gemiddelde per potje. Vaker spelen levert dus geen voordeel op. Iedereen begint met ${PRIOR_GAMES} neutrale potjes van 50, zodat één gelukkige winst je niet meteen bovenaan zet. Hoe meer je speelt, hoe minder die meetellen.</p></section>${add}`;
}

// ---------- instellingen ----------
function viewGroup() {
  const s = settings();
  const rules = s.rules[s.variant];
  const num = (key, label, step = 100) => `<label class="field">${label}<input type="number" inputmode="numeric" min="0" max="100000" step="${step}" data-change="rule-num" data-v="${key}" value="${rules[key]}"></label>`;
  const link = store.ref.code ? inviteLink() : '';
  return `<section class="panel"><h2>Spelversie</h2><div class="seg" role="group" aria-label="Spelversie">${Object.entries(VARIANTS).map(([v, l]) => `<button data-act="variant" data-v="${v}" data-key="v-${v}" aria-pressed="${s.variant === v}">${l}</button>`).join('')}</div>
    <p class="muted">Dit is de standaard voor nieuwe potjes. Bestaande potjes houden de regels waarmee ze begonnen.</p>
    ${num('target', 'Punten om te winnen', 500)}
    <label class="check"><input type="checkbox" data-change="rule-bool" data-v="negative" ${rules.negative ? 'checked' : ''}>Totaalscore mag onder nul komen</label>
    ${s.variant === 'new' ? `<h3>Speciale kaarten in jullie doos</h3>${SPECIAL_CARDS.map((c) => `<label class="check"><input type="checkbox" data-change="rule-card" data-v="${c}" ${rules.special.includes(c) ? 'checked' : ''}><span>${CARDS[c].icon} ${CARDS[c].name}</span></label>`).join('')}
      ${num('peacePenalty', 'Vrede: minpunten per sabel')}${num('zombiePoints', 'Zombie-aanval: punten')}
      <label class="check"><input type="checkbox" data-change="rule-bool" data-v="shipwreckBust" ${rules.shipwreckBust ? 'checked' : ''}>Schipbreuk: met 3 doodskoppen ben je af</label>
      <p class="muted">Controleer deze waarden met jullie eigen spelregels; edities verschillen.</p>` : ''}</section>
    <section class="panel"><h2>Spelers</h2><ul class="list">${[...S().players].sort((a, b) => a.archived - b.archived).map((p) => `<li>${dot(p)}<span class="grow">${esc(p.name)}${p.archived ? ' <span class="muted">(speelt niet meer mee)</span>' : ''}</span><button class="btn small" data-act="edit-player" data-v="${p.id}">Wijzigen</button></li>`).join('') || '<li class="muted">Nog geen spelers.</li>'}</ul>
    <button class="btn wide" data-act="add-player">Speler toevoegen</button></section>
    <section class="panel"><h2>Scanner</h2><p class="muted">${S().samples.length ? `De camera kent de zes symbolen en ${new Set(S().samples.filter((x) => x.kind === 'card' && x.label !== 'back').map((x) => x.label)).size} van de ${cardsFor(s.rules.new).length} kaarten.` : 'De camera kent de zes symbolen al. De kaarten leert hij tijdens het scannen: elke kaart wijs je één keer aan.'}</p>
      ${S().samples.length ? '<button class="btn wide" data-act="forget-samples">Opnieuw laten leren</button>' : ''}</section>
    <section class="panel"><h2>Geluid</h2><label class="check"><input type="checkbox" data-change="sound" ${muted() ? '' : 'checked'}>Geluid bij de laatste ronde en de uitslag</label>
      <p class="muted">Geldt alleen voor dit toestel. Hoor je niets, zet dan ook de stille stand van je telefoon uit.</p><button class="btn wide" data-act="try-sound">Geluid proberen</button></section>
    <section class="panel"><h2>Groep delen</h2>${store.ref.code ? `<p>Iedereen met deze code kan alles zien en invullen.</p><p class="code">${store.ref.code.match(/.{1,4}/g).join('-')}</p>
      <button class="btn main wide" data-act="share" data-v="${esc(link)}">Uitnodiging delen</button><button class="btn wide" data-act="rotate">Nieuwe code maken</button>`
      : db.cloudEnabled ? '<p>Deze groep staat alleen op dit toestel. Zet hem online om samen te spelen; alle potjes gaan mee.</p><button class="btn main wide" data-act="go-cloud">Groep online zetten</button>'
        : '<p class="muted">Deze groep staat alleen op dit toestel. Delen is nog niet ingesteld (zie README).</p>'}</section>
    <section class="panel"><h2>Groepen</h2>${groupList()}<div class="row"><button class="btn" data-act="rename-group">Naam wijzigen</button><button class="btn" data-act="add-group">Andere groep</button><button class="btn danger" data-act="leave">${store.ref.code ? 'Groep verlaten' : 'Groep wissen'}</button></div></section>
    <section class="panel"><h2>Over je gegevens</h2><p class="muted">Gedeelde groepen staan in een Supabase-database en zijn alleen te openen met de groepscode. Scannen gebeurt op je telefoon: foto’s worden niet verstuurd of bewaard. Alleen kleine voorbeeldplaatjes van de stenen en kaarten worden met je groep gedeeld.</p></section>`;
}
const inviteLink = () => `${location.origin}${location.pathname}#join=${store.ref.code}`;

const saveSettings = (change) => run(() => {
  const s = settings();
  change(s);
  return store.push('group', { name: S().group.name, settings: s });
});
const freeColor = () => {
  const used = S().players.map((p) => p.color);
  return [0, 1, 2, 3, 4, 5, 6, 7].sort((a, b) => used.filter((c) => c === a).length - used.filter((c) => c === b).length || a - b)[0];
};
async function addPlayer(raw) {
  const name = raw.trim();
  if (!name) return null;
  if (S().players.some((p) => p.name.toLowerCase() === name.toLowerCase())) { toast(`${name} bestaat al.`); return null; }
  const p = { id: crypto.randomUUID(), name, color: freeColor(), archived: false };
  return (await run(() => store.push('player', p))) ? p : null;
}
async function openGroup(ref) {
  db.selectGroup(ref);
  store = new db.Store(ref);
  gameId = setup = draft = curvePlayers = null;
  paper.stop();
  filter = { scope: 'all', competition: '', variant: '' };
  tab = 'play';
  render();
  await poll();
}
const startSetup = (ids = [], from = null) => {
  setup = { players: ids, variant: from?.variant || settings().variant, competition: from ? from.competition_id || '' : S().competitions.filter((c) => !c.archived).at(-1)?.id || '' };
  tab = 'play';
};
// Van een oud potje is er alleen een verslag voor de statistieken; dat is niet te openen.
const game = () => S().games.find((g) => g.id === gameId && !S().logs[g.id]);

/** Slaat de ingevulde beurt op en laat zien wat het opleverde, met een knop om het te herstellen. */
async function saveDraft() {
  if (!draft || turnProblem(draft)) return false;
  const g = game(), turns = turnsOf(gameId), t0 = draft;
  const old = turns.find((t) => t.id === t0.editId);
  const t = {
    id: old?.id || crypto.randomUUID(), game_id: gameId, seq: t0.seq, player_id: old?.player_id || replay(g, turns).nextPlayer,
    card: t0.card, dice: { ...t0.dice }, saved: savedMatters(t0) ? { ...t0.saved } : null,
    island: askIsland(t0) ? t0.island : null, scanned: t0.scanned, created_at: old?.created_at || new Date().toISOString(),
  };
  if (!(await run(() => store.push('turn', t)))) return false;
  draft = null;
  render();
  scrollTo(0, 0);
  const res = scoreTurn(t, g.rules, g.player_ids.length);
  savedToast(t, res);
  return true;
}

const paper = paperGame({
  S, player, activePlayers, settings, render, addPlayer, toast, ui, esc, fmt, game, confirmBox: (...a) => confirmBox(...a),
  push: (g) => run(() => store.push('game', g)),
  opened(id) { gameId = id; draft = null; render(); scrollTo(0, 0); },
  async newPlayer() {
    const f = await ask('<h2>Nieuwe speler</h2><label class="field">Naam<input type="text" name="name" maxlength="30" required></label>', 'Toevoegen');
    return f ? addPlayer(f.get('name')) : null;
  },
});

// ---------- acties ----------
const actions = {
  ...paper.actions,
  tab(v) { if (tab === v && v === 'play') gameId = setup = null; tab = v; render(); scrollTo(0, 0); },
  async create(v) {
    const name = $('new-name').value.trim();
    if (!name) return toast('Geef de groep eerst een naam.');
    let ref;
    if (await run(async () => { ref = await db.createGroup(name, v === 'cloud'); })) openGroup(ref);
  },
  async join() {
    let ref;
    const code = $('join-code').value;
    if (await run(async () => { ref = await db.joinGroup(code); })) openGroup(ref);
  },
  'open-group'(v) { const g = db.listGroups().find((x) => db.refId(x) === v); if (g) openGroup(g); },
  'add-group'() { store = null; render(); scrollTo(0, 0); },
  async leave() {
    const cloud = store.ref.code;
    if (!(await confirmBox(cloud ? 'Groep verlaten?' : 'Groep wissen?', cloud ? 'De groep blijft bestaan voor de anderen. Bewaar de code als je later terug wilt.' : 'Alle potjes op dit toestel worden definitief gewist.', cloud ? 'Verlaten' : 'Wissen'))) return;
    db.forgetGroup(store.ref);
    const next = db.currentGroup();
    if (next) openGroup(next); else { store = null; render(); }
  },
  async 'rename-group'() {
    const f = await ask(`<h2>Groep hernoemen</h2><label class="field">Naam<input type="text" name="name" maxlength="60" required value="${esc(S().group.name)}"></label>`);
    const name = f?.get('name').trim();
    if (name) run(() => store.push('group', { ...S().group, name }));
  },
  async share(link) {
    const text = `Doe mee met ${S().group.name} op Bommen & Granaten`;
    try {
      if (navigator.share) await navigator.share({ text, url: link });
      else { await navigator.clipboard.writeText(link); toast('Link gekopieerd.'); }
    } catch (e) { if (e.name !== 'AbortError') toast('Delen lukte niet. Geef de code hierboven door.'); }
  },
  async rotate() {
    if (await confirmBox('Nieuwe code maken?', 'De oude code en link werken daarna niet meer. Iedereen moet opnieuw meedoen met de nieuwe code.', 'Nieuwe code')) run(() => store.rotateCode());
  },
  async 'go-cloud'() {
    let ref;
    toast('Groep wordt online gezet…');
    if (await run(async () => { ref = await store.shareLocal(); })) { await openGroup(ref); tab = 'group'; render(); toast('De groep staat online. Deel de code met de anderen.'); }
  },

  'try-sound'() { if (muted()) toast('Het geluid staat uit.'); else play('tension'); },

  'new-game'() { startSetup(); render(); },
  'cancel-setup'() { setup = null; render(); },
  pick(v) {
    if (setup.players.includes(v)) setup.players = setup.players.filter((p) => p !== v);
    else if (setup.players.length < 10) setup.players.push(v);
    render();
  },
  async 'quick-player'() {
    const p = await addPlayer($('quick-player').value);
    if (p) { if (setup.players.length < 10) setup.players.push(p.id); render(); $('quick-player')?.focus(); }
  },
  'setup-variant'(v) { setup.variant = v; render(); },
  async 'start-game'() {
    const g = { id: crypto.randomUUID(), competition_id: setup.competition || null, variant: setup.variant, rules: { ...settings().rules[setup.variant], lastThrow: true },
      player_ids: [...setup.players], status: 'active', started_at: new Date().toISOString() };
    if (await run(() => store.push('game', g))) { setup = null; draft = null; gameId = g.id; render(); scrollTo(0, 0); }
  },
  celebrate() { celebrate(game()); },
  rematch() {
    const g = game();
    // De volgende speler begint, zodat niet steeds dezelfde persoon start.
    startSetup([...g.player_ids.slice(1), g.player_ids[0]].filter((id) => !player(id).archived), g);
    render(); scrollTo(0, 0);
  },
  'open-game'(v) { gameId = v; draft = null; render(); scrollTo(0, 0); },
  back() { gameId = draft = null; render(); },
  async 'stop-game'() {
    if (!turnsOf(gameId).length) return toast('Er is nog geen beurt gespeeld.');
    if (await confirmBox('Potje beëindigen?', 'De speler met de meeste punten wint en het potje telt mee in de statistieken.', 'Beëindigen')) run(() => store.push('game', { ...game(), status: 'finished' }));
  },
  async 'delete-game'() {
    if (!(await confirmBox('Potje verwijderen?', 'Het potje verdwijnt voor iedereen, ook uit de statistieken en competitie.', 'Verwijderen'))) return;
    if (await run(() => store.push('game', { ...game(), deleted: true }))) { gameId = null; render(); }
  },

  card(v) { draft.card = v; render(); },
  die(v, el) {
    const map = draft[el.dataset.w];
    const n = map[v] + Number(el.dataset.d);
    const room = el.dataset.w === 'saved' ? n <= draft.dice[v] : countDice(draft.dice) < 8;
    if (n < 0 || (el.dataset.d === '1' && !room)) return;
    map[v] = n;
    if (el.dataset.w === 'dice') draft.saved[v] = Math.min(draft.saved[v], n);
    render();
  },
  island(v) { draft.island = Boolean(v); render(); },
  clear() { draft = null; render(); },
  'edit-turn'(v) { const t = turnsOf(gameId).find((x) => x.id === v); draft = newDraft(game(), t.seq, t); render(); $('turn').scrollIntoView(); },
  'cancel-edit'() { draft = null; render(); },
  'save-turn'() { saveDraft(); },
  'hide-toast'() { $('toast').textContent = ''; },
  'fix-turn'(v) {
    $('toast').textContent = '';
    const t = S().turns.find((x) => x.id === v);
    if (!t) return toast('Deze beurt is al gewist.');
    tab = 'play'; setup = null; gameId = t.game_id;
    actions['edit-turn'](v);
  },
  async undo() {
    const g = game();
    const last = turnsOf(gameId).at(-1);
    if (!last || !(await confirmBox('Laatste beurt wissen?', `De beurt van ${player(last.player_id).name} wordt gewist.`, 'Wissen'))) return;
    run(async () => {
      await store.push('turn', { ...last, deleted: true });
      if (g.status === 'finished') await store.push('game', { ...g, status: 'active' });
      draft = null;
    });
  },
  scan() { scanDialog(); },
  async 'forget-samples'() {
    if (await confirmBox('Opnieuw laten leren?', 'Alle voorbeelden worden gewist voor de hele groep. Doe dit als de herkenning vaak fout gaat, of bij een andere doos.', 'Wissen')) run(() => store.pushSamples([], S().samples.map((x) => x.id)));
  },

  scope(v) { filter.scope = v; curvePlayers = null; render(); },
  norm(v) { perGame = Boolean(v); render(); },
  curve(v) {
    if (curvePlayers.includes(v)) curvePlayers = curvePlayers.filter((p) => p !== v);
    else if (curvePlayers.length < 8) curvePlayers = [...curvePlayers, v];
    render();
  },

  async 'new-comp'() {
    const f = await ask('<h2>Nieuwe competitie</h2><label class="field">Naam<input type="text" name="name" maxlength="60" required placeholder="Bijv. Zomer 2027"></label>', 'Maken');
    const name = f?.get('name').trim();
    if (!name) return;
    const c = { id: crypto.randomUUID(), name, archived: false, created_at: new Date().toISOString() };
    if (await run(() => store.push('competition', c))) { compId = c.id; render(); }
  },
  async 'rename-comp'() {
    const c = S().competitions.find((x) => x.id === compId);
    const f = await ask(`<h2>Competitie hernoemen</h2><label class="field">Naam<input type="text" name="name" maxlength="60" required value="${esc(c.name)}"></label>`);
    const name = f?.get('name').trim();
    if (name) run(() => store.push('competition', { ...c, name }));
  },
  'close-comp'() { const c = S().competitions.find((x) => x.id === compId); run(() => store.push('competition', { ...c, archived: !c.archived })); },

  variant(v) { saveSettings((s) => { s.variant = v; }); },
  async 'add-player'() {
    const f = await ask('<h2>Speler toevoegen</h2><label class="field">Naam<input type="text" name="name" maxlength="30" required></label>', 'Toevoegen');
    if (f) addPlayer(f.get('name'));
  },
  async 'edit-player'(v) {
    const p = player(v);
    const f = await ask(`<h2>Speler wijzigen</h2><label class="field">Naam<input type="text" name="name" maxlength="30" required value="${esc(p.name)}"></label>
      <label class="check"><input type="checkbox" name="archived" ${p.archived ? 'checked' : ''}>Speelt niet meer mee (statistieken blijven)</label>`);
    const name = f?.get('name').trim();
    if (name) run(() => store.push('player', { ...p, name, archived: f.has('archived') }));
  },
};

const changes = {
  ...paper.changes,
  sound(el) { setMuted(!el.checked); unlock(); },
  'setup-comp'(el) { setup.competition = el.value; },
  'f-comp'(el) { filter.competition = el.value; curvePlayers = null; render(); },
  'f-variant'(el) { filter.variant = el.value; curvePlayers = null; render(); },
  comp(el) { compId = el.value; render(); },
  'rule-num'(el) {
    const n = Math.round(Number(el.value));
    const key = el.dataset.v;
    if (!Number.isFinite(n) || n < (key === 'target' ? 500 : 0) || n > 100000) { toast('Dat getal kan niet.'); return render(); }
    saveSettings((s) => { s.rules[s.variant][key] = n; });
  },
  'rule-bool'(el) { const on = el.checked; saveSettings((s) => { s.rules[s.variant][el.dataset.v] = on; }); },
  'rule-card'(el) {
    const on = el.checked;
    saveSettings((s) => { const r = s.rules[s.variant]; r.special = SPECIAL_CARDS.filter((c) => (c === el.dataset.v ? on : r.special.includes(c))); });
  },
};

// ---------- scannen ----------
const KEEP = { die: 8, card: 4 }; // voorbeelden per symbool of kaart
const isShip = (c) => /^ship/.test(c || '');

/** Bewaart wat de speler heeft bevestigd, zodat de camera het volgende keer herkent. */
async function learn(items) {
  const add = [], remove = [];
  for (const it of items) {
    if (!it.label) continue;
    if (it.kind === 'card' && it.label !== 'back' && isBack(it.bytes)) continue; // te vaag om van te leren
    const have = S().samples.filter((s) => s.kind === it.kind && s.label === it.label && !remove.includes(s.id));
    const fresh = add.filter((s) => s.kind === it.kind && s.label === it.label).length;
    // Goed en zeker herkend: dan voegt nog een voorbeeld weinig toe.
    if (it.guess === it.label && it.sure && have.length + fresh >= 3) continue;
    if (have.length + fresh >= KEEP[it.kind]) {
      if (it.guess === it.label || !have.length) continue;
      remove.push(have[0].id);
    }
    add.push({ id: crypto.randomUUID(), kind: it.kind, label: it.label, data: encode(it.bytes) });
  }
  if (add.length) await store.pushSamples(add, remove).catch(() => toast('De scanvoorbeelden konden niet worden bewaard.'));
}

async function scanDialog() {
  const d = $('dialog');
  const target = draft;
  const cards = cardsFor(game().rules);
  let open = true, session = 0, stopCamera = null, stopWatch = null, items = [], picking = null;
  let island = null, checked = false; // checked: de speler is zelf aan het verbeteren
  let photo = null; // de foto die nu wordt gelezen
  let chosen = null; // veilige stenen die de speler zelf heeft aangetikt
  d.className = 'camera';
  d.addEventListener('close', () => { open = false; stopWatch?.(); stopCamera?.(); d.className = ''; d.innerHTML = ''; d.onclick = null; }, { once: true });

  const cameraView = () => {
    d.className = 'camera';
    d.innerHTML = `<div class="body"><div class="view"><video playsinline muted></video><canvas></canvas></div><div class="bar"><p role="status">Camera wordt gestart…</p>
      <div class="row"><button class="btn" data-x="close">Sluiten</button><button class="shutter" data-x="shoot" aria-label="Foto maken" disabled></button><label class="btn">Kies foto<input type="file" accept="image/*" capture="environment" hidden></label></div></div></div>`;
    d.querySelector('input').onchange = async (e) => {
      const file = e.target.files[0];
      if (!file) return;
      try { const bmp = await createImageBitmap(file); if (open) read(bmp, bmp.width, bmp.height); }
      catch { if (open) d.querySelector('[role=status]').textContent = 'Deze foto kan niet worden geopend.'; }
    };
  };
  const startWatch = () => {
    const video = d.querySelector('video'), status = d.querySelector('[role=status]');
    d.querySelector('.shutter').disabled = false;
    const say = (text) => { if (status.textContent !== text) status.textContent = text; };
    say('Houd de telefoon stil, recht boven de stenen en de kaart.');
    stopWatch = watch(video, d.querySelector('.view canvas'), cardReader(S().samples), {
      onLooking: () => say('Even kijken…'),
      onFound: (f) => say(f.dice.length || f.card
        ? `${f.dice.length} van de 8 stenen · ${f.saved.includes(true) ? `Schateiland met ${f.saved.filter(Boolean).length} veilig` : f.card ? 'kaart gevonden' : 'nog geen kaart'}`
        : 'Houd de telefoon recht boven de stenen en de kaart.'),
      onDone: (shot) => show(shot),
    });
  };
  const startCamera = async () => {
    const mine = ++session; // vervalt zodra er een foto is gelezen
    stopCamera?.(); stopCamera = null;
    cameraView();
    try {
      const stop = await openCamera(d.querySelector('video'));
      if (!open || mine !== session) return stop();
      stopCamera = stop;
      startWatch();
    } catch { if (open && mine === session) d.querySelector('[role=status]').textContent = 'Geen toegang tot de camera. Tik op “Kies foto” om een foto te maken of te kiezen.'; }
  };

  const read = (source, w, h) => {
    stopWatch?.();
    show(capture(source, w, h, cardReader(S().samples)));
  };

  const show = (shot) => {
    photo = shot.canvas;
    if (!shot.dice.length && !shot.card) {
      if (stopCamera) startWatch();
      d.querySelector('[role=status]').textContent = 'Geen stenen gevonden. Zorg voor genoeg licht en een ondergrond die niet wit is.';
      return;
    }
    session++;
    stopCamera?.(); stopCamera = null;
    const known = { die: prepare([...DICE, ...S().samples], 'die'), card: prepare(S().samples.filter((s) => cards.includes(s.label)), 'card') };
    items = shot.dice.slice(0, 12).flatMap((quad, i) => {
      const r = nameDie(shot.img, quad, shot.close[i], known.die);
      return r ? [{ kind: 'die', quad, bytes: r.bytes, img: thumb(shot.canvas, quad), guess: r.label, label: r.label, sure: r.sure, saved: shot.saved[i] }] : [];
    });
    // Mist er een enkele steen, dan hoeft alleen die nog aangewezen te worden.
    if (items.length >= 6) while (items.length < 8) items.push({ kind: 'die', label: null });
    // Alleen op Schateiland mogen stenen liggen, dus dan is de kaart meteen bekend.
    const chest = shot.saved.includes(true);
    if (!shot.card) items.push({ kind: 'card', label: null });
    else if (chest) items.push({ kind: 'card', img: thumb(shot.canvas, shot.card), label: 'chest', guess: 'chest', sure: Boolean(shot.chest?.sure) });
    else {
      const bytes = readCard(shot.img, shot.card), r = nameCard(bytes, known.card);
      // Alleen als de sabels bovenaan niet goed te tellen zijn, vragen we welk schip het is.
      const ship = Boolean(r.ship);
      items.push({ kind: 'card', bytes, img: thumb(shot.canvas, shot.card), guess: r.label, label: r.label, sure: r.sure, ship });
    }
    island = null; checked = false; chosen = null;
    next();
  };

  /** Welke stenen veilig zijn: zelf aangetikt, op de kaart, of als groepje apart van de doodskoppen. */
  const safeDice = () => {
    if (chosen) return { list: chosen, sure: true };
    const dice = items.filter((i) => i.kind === 'die'), onCard = dice.filter((i) => i.saved);
    // Een steen die niet gevonden was heeft geen plek; dan kan het hooguit een voorstel zijn.
    const placed = dice.filter((i) => i.quad), whole = dice.length === 8 && placed.length === 8;
    const g = dice.length === 8 && placed.length >= 6 ? safeGroup(placed.map((i) => i.quad), placed.map((i) => i.label === 'skull')) : null;
    const group = g ? placed.filter((_, i) => g.safe[i]) : [], sure = Boolean(g?.sure && whole);
    if (onCard.length) {
      // Past niet alles op de kaart, dan liggen er vaak stenen tegenaan die er ook bij horen.
      const more = sure && group.length > onCard.length && onCard.every((i) => group.includes(i));
      return { list: more ? group : onCard, sure: !more };
    }
    // Bij 4 doodskoppen kan het ook de eerste worp zijn, tenzij er duidelijk een groepje veilig ligt.
    if (!g || (!sure && dice.filter((i) => i.label === 'skull').length >= 4 && island !== false)) return { list: [], sure: true };
    return { list: group, sure };
  };

  /** De beurt zoals hij nu in beeld staat. */
  const turn = () => {
    const dice = emptyDice(), saved = emptyDice(), safe = safeDice().list;
    const card = items.find((i) => i.kind === 'card')?.label || null;
    for (const it of items) if (it.kind === 'die' && it.label) {
      dice[it.label]++;
      if (safe.includes(it) && it.label !== 'skull') saved[it.label]++;
    }
    return { card, dice, saved: card === 'chest' ? saved : emptyDice(), island };
  };

  const review = () => {
    d.className = 'review';
    const t = turn(), dice = items.filter((i) => i.kind === 'die'), safeList = safeDice().list;
    const opened = items[picking], left = items.filter((i) => !i.label).length;
    const island1 = !left && askIsland(t), keep = !left && savedMatters(t);
    const tile = (it) => {
      const i = items.indexOf(it), info = it.kind === 'die' ? SYMBOLS[it.label] : CARDS[it.label];
      const safe = keep && it.kind === 'die' && safeList.includes(it) && it.label !== 'skull';
      return `<button class="tile ${it.label ? (it.sure || it.touched ? '' : 'doubt') : 'empty'} ${safe ? 'safe' : ''}" data-x="tile" data-i="${i}" aria-pressed="${i === picking}">${it.img ? `<img src="${it.img}" alt="">` : ''}<span>${it.label ? `${info.icon}<small>${info.name}</small>` : '?'}</span></button>`;
    };
    const options = !opened ? [] : opened.kind === 'die' ? SYMBOL_KEYS.map((k) => [k, SYMBOLS[k]]) : (opened.ship ? cards.filter(isShip) : cards).map((k) => [k, CARDS[k]]);
    const problem = turnProblem(t);
    const res = problem ? null : scoreTurn(t, game().rules, game().player_ids.length);
    const total = res && (res.others ? `anderen ${fmt(res.others)}` : `${fmt(res.own)} punten`);
    d.innerHTML = `<div class="body"><h2>Klopt dit?</h2>
      ${items.some((i) => i.bytes && !i.guess && !i.ship) ? '<p class="note">Wat de app nog niet kent, wijs je één keer aan. Daarna herkent hij het zelf.</p>' : ''}
      <div class="tiles">${dice.map(tile).join('')}</div>${items.filter((i) => i.kind === 'card').map(tile).join('')}
      ${dice.length !== 8 ? `<p class="muted">${dice.length} stenen gevonden in plaats van 8. ${dice.length < 8 ? 'Scan opnieuw, of vul de rest zelf aan.' : 'Tik een vlak aan dat geen steen is en kies “Geen steen”.'}</p>` : ''}
      ${opened ? `<h3>${opened.kind === 'die' ? (opened.img ? 'Welk symbool ligt boven?' : 'Deze steen is niet gevonden. Welk symbool ligt boven?') : opened.ship ? 'Welk getal staat er op het schip?' : 'Welke kaart is dit?'}</h3><div class="options">${options.map(([k, v]) => `<button data-x="label" data-v="${k}" aria-pressed="${opened.label === k}">${v.icon}${v.name}</button>`).join('')}
        ${opened.kind === 'die' ? `<button data-x="drop">${ui('close')}Geen steen</button>` : opened.ship ? `<button data-x="noship">${ui('back')}Andere kaart</button>` : opened.bytes ? `<button data-x="pile">${ui('close')}Gedekte stapel</button>` : ''}</div>`
        : island1 && dice.length === 8 ? `<h3>Lagen er bij de eerste worp al 4 of meer doodskoppen?</h3><div class="row"><button class="btn big grow" data-x="island" data-v="1" aria-pressed="${island === true}">Ja, eiland</button><button class="btn big grow" data-x="island" data-v="" aria-pressed="${island === false}">${isShip(t.card) ? 'Nee, zeeslag verloren' : 'Nee, af'}</button></div>` : ''}
      ${keep && !opened && (!island1 || island === false) ? `<h3>Welke stenen lagen veilig op Schateiland?</h3><p class="muted">${safeList.length ? 'Dit groepje lijkt veilig te liggen. Klopt het niet, tik dan stenen aan of uit.' : 'Je bent af, dus alleen die tellen. Tik ze aan.'}</p>
        <div class="options">${dice.filter((i) => i.label !== 'skull').map((it) => `<button data-x="safe" data-i="${items.indexOf(it)}" aria-pressed="${safeList.includes(it)}">${SYMBOLS[it.label].icon}${safeList.includes(it) ? 'veilig' : 'niet'}</button>`).join('')}</div>` : ''}
      <div class="row"><button class="btn" data-x="again">Opnieuw</button>${res ? `<button class="btn main big grow" data-x="ok">Opslaan: ${total}</button>` : left ? '' : dice.length === 8 ? '' : '<button class="btn main big grow" data-x="fill">Zelf aanvullen</button>'}</div></div>`;
  };

  /** Slaat meteen op als alles zeker is; anders blijft er één scherm over om te controleren. */
  const next = () => {
    picking = items.findIndex((i) => !i.label);
    const t = turn();
    const sure = !checked && picking < 0 && items.every((i) => i.sure || i.touched) && !turnProblem(t);
    // Af op Schateiland zonder duidelijke veilige stenen: laat de speler kijken.
    if (sure && !(savedMatters(t) && (!countDice(t.saved) || !safeDice().sure))) return accept(false);
    review();
  };

  const accept = async (confirmed) => {
    // Ondertussen kan iemand anders deze beurt al hebben opgeslagen.
    if (draft !== target) { d.close(); return toast('Deze beurt is al door iemand anders ingevoerd.'); }
    const t = turn();
    if (countDice(t.dice) > 8) return toast('Dat zijn meer dan 8 stenen.');
    Object.assign(draft, t, { card: t.card || draft.card, scanned: true });
    // Leer alleen van wat iemand heeft gezien of aangewezen.
    const taught = items.filter((i) => i.bytes && (confirmed || i.touched));
    d.close();
    if (!(await saveDraft())) {
      render();
      $('turn')?.scrollIntoView();
      if (draft && turnProblem(draft)) toast(`${turnProblem(draft)}.`);
    }
    learn(taught);
  };

  d.onclick = (e) => {
    const b = e.target.closest('[data-x]');
    if (!b || b.disabled) return;
    const it = items[picking];
    ({
      close: () => d.close(),
      shoot: () => { const v = d.querySelector('video'); read(v, v.videoWidth, v.videoHeight); },
      again: () => startCamera(),
      tile: () => { checked = true; picking = picking === Number(b.dataset.i) ? -1 : Number(b.dataset.i); review(); },
      label: () => { it.label = b.dataset.v; it.touched = true; next(); },
      drop: () => { items.splice(picking, 1); next(); },
      // De achterkant één keer aanwijzen; daarna zoekt de app in dezelfde foto de open kaart.
      pile: async () => { b.disabled = true; await learn([{ ...it, label: 'back', guess: null }]); if (open) read(photo, photo.width, photo.height); },
      noship: () => { it.ship = false; review(); },
      island: () => { island = Boolean(b.dataset.v); next(); },
      safe: () => { const die = items[Number(b.dataset.i)], list = safeDice().list; checked = true; chosen = list.includes(die) ? list.filter((x) => x !== die) : [...list, die]; review(); },
      fill: () => accept(true),
      ok: () => accept(true),
    })[b.dataset.x]();
  };
  d.showModal();
  startCamera();
}

// ---------- gebeurtenissen en synchronisatie ----------
document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-act]');
  if (el && !el.disabled) actions[el.dataset.act]?.(el.dataset.v, el);
});
document.addEventListener('change', (e) => { const k = e.target.dataset?.change; if (k) changes[k](e.target); });
$('view').addEventListener('keydown', (e) => {
  if (e.key !== 'Enter') return;
  if (e.target.id === 'quick-player') actions['quick-player']();
  if (e.target.id === 'join-code') actions.join();
});

// Spelersvolgorde verslepen (vinger of muis), of met de pijltjestoetsen op de greep.
let dragging = null;
const movePlayer = (from, to) => { setup.players.splice(to, 0, ...setup.players.splice(from, 1)); };
$('view').addEventListener('pointerdown', (e) => {
  const li = e.target.closest('.order li');
  if (!li || dragging || e.button) return;
  const all = [...li.parentNode.children], from = all.indexOf(li);
  dragging = { li, all, from, to: from, y: e.clientY, id: e.pointerId, tops: all.map((x) => x.offsetTop), size: all[1].offsetTop - all[0].offsetTop };
  li.setPointerCapture(e.pointerId);
  li.classList.add('drag');
});
$('view').addEventListener('pointermove', (e) => {
  const g = dragging;
  if (g?.id !== e.pointerId) return;
  const dy = Math.max(g.tops[0] - g.tops[g.from], Math.min(g.tops.at(-1) - g.tops[g.from], e.clientY - g.y));
  g.to = g.from + Math.round(dy / g.size);
  g.li.style.transform = `translateY(${dy}px)`;
  g.all.forEach((x, i) => {
    if (x === g.li) return;
    const shift = i > g.from && i <= g.to ? -1 : i < g.from && i >= g.to ? 1 : 0;
    x.style.transform = shift ? `translateY(${shift * g.size}px)` : '';
  });
});
const drop = (e) => {
  const g = dragging;
  if (g?.id !== e.pointerId) return;
  dragging = null;
  if (e.type === 'pointerup' && setup) movePlayer(g.from, g.to);
  render();
};
$('view').addEventListener('pointerup', drop);
$('view').addEventListener('pointercancel', drop);
$('view').addEventListener('keydown', (e) => {
  const li = e.target.closest('.order li'), step = { ArrowUp: -1, ArrowDown: 1 }[e.key];
  if (!li || !step) return;
  e.preventDefault();
  const from = setup.players.indexOf(li.dataset.id), to = from + step;
  if (to >= 0 && to < setup.players.length) { movePlayer(from, to); render(); }
});
for (const type of ['pointerup', 'click', 'keydown']) document.addEventListener(type, unlock, true);

let lastError = null;
async function poll() {
  if (!store?.ref.code || document.hidden || busy) return;
  const s = store;
  try {
    const changed = await s.sync();
    lastError = null;
    // Niet hertekenen terwijl iemand typt; dat komt bij de volgende wijziging.
    if (s === store && changed && !dragging && !['INPUT', 'SELECT'].includes(document.activeElement?.tagName)) render();
  } catch (e) {
    if (s === store && lastError !== e.code) { lastError = e.code; toast(e.message); }
  }
}
setInterval(poll, 4000);
document.addEventListener('visibilitychange', poll);

/** Kan de app nu herladen zonder dat iemand iets kwijtraakt? Een ingevulde beurt, venster of tekstveld telt als bezig. */
const idle = () => !busy && !dragging && !setup && !paper.active() && !document.querySelector('dialog[open]')
  && !(draft && (draft.editId || draft.card || countDice(draft.dice)))
  && ![...document.querySelectorAll('input[type="text"],input[type="number"]')].some((i) => i === document.activeElement || i.value !== i.defaultValue);
const update = () => { if (!document.hidden) checkUpdate({ idle, place: () => ({ group: store && db.refId(store.ref), tab, gameId }) }); };
document.addEventListener('visibilitychange', update);

async function handleInvite() {
  const m = /^#join=(.+)$/.exec(location.hash);
  if (!m) return false;
  history.replaceState(null, '', location.pathname);
  if (!db.cloudEnabled) { toast('Delen is in deze app nog niet ingesteld.'); return false; }
  let ref;
  if (await run(async () => { ref = await db.joinGroup(decodeURIComponent(m[1])); })) { await openGroup(ref); return true; }
  return false;
}
addEventListener('hashchange', handleInvite);

document.body.insertAdjacentHTML('afterbegin', SPRITE);
chartHover($('view'));
if (!(await handleInvite())) {
  const g = db.currentGroup();
  const place = takePlace();
  if (g) {
    openGroup(g);
    if (place?.group === db.refId(g)) { ({ tab, gameId } = place); render(); }
  } else render();
}
update();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
