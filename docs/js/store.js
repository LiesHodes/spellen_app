// Opslag. Een groep staat in de cloud (Supabase, gedeeld) of alleen op dit toestel.
import { SUPABASE_URL, SUPABASE_KEY } from '../config.js';
import { pack, unpack, sameTurns, toLog, fromLog } from './pack.js';
import { replay } from './rules.js';

export const cloudEnabled = Boolean(SUPABASE_URL && SUPABASE_KEY);
/** Zoveel potjes blijven zichtbaar en aan te passen; oudere tellen alleen mee in de statistieken. */
export const RECENT = 10;
const KINDS = { player: 'players', competition: 'competitions', game: 'games', turn: 'turns', sample: 'samples' };
const GROUPS_KEY = 'bg.groups';
const CURRENT_KEY = 'bg.current';
const dataKey = (ref) => `bg.data.${ref.code || ref.id}`;

const read = (k, fallback) => {
  try { return JSON.parse(localStorage.getItem(k)) ?? fallback; } catch { return fallback; }
};
const write = (k, v) => localStorage.setItem(k, JSON.stringify(v));

/** Bij het meedoen komen ook gewiste rijen mee; die horen niet in de stand. */
function dropDeleted(state) {
  for (const list of Object.values(KINDS)) if (state[list]) state[list] = state[list].filter((r) => !r.deleted);
  return state;
}
const writeState = (ref, state) => write(dataKey(ref), pack(state));

const MESSAGES = {
  UNKNOWN_CODE: 'Deze groepscode bestaat niet (meer).',
  TURN_TAKEN: 'Iemand anders heeft deze beurt al ingevoerd.',
  TOO_MANY_GROUPS: 'Er zijn vandaag te veel groepen aangemaakt. Probeer het morgen weer.',
  INVALID: 'De server heeft dit niet geaccepteerd.',
};
export class StoreError extends Error {
  constructor(code) {
    super(MESSAGES[code] || 'Geen verbinding. Controleer je internet en probeer het opnieuw.');
    this.code = code;
  }
}

async function rpc(name, args) {
  let res;
  try {
    res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/${name}`, {
      method: 'POST',
      headers: { apikey: SUPABASE_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify(args),
    });
  } catch { throw new StoreError('OFFLINE'); }
  const body = await res.json().catch(() => null);
  if (!res.ok) throw new StoreError(MESSAGES[body?.message] ? body.message : 'INVALID');
  return body;
}

// ---- groepen op dit toestel ----
export const listGroups = () => read(GROUPS_KEY, []);
export const refId = (ref) => ref.code || ref.id;
export function currentGroup() {
  const id = read(CURRENT_KEY, null);
  return listGroups().find((g) => refId(g) === id) || listGroups()[0] || null;
}
export const selectGroup = (ref) => write(CURRENT_KEY, refId(ref));
function remember(ref) {
  write(GROUPS_KEY, [...listGroups().filter((g) => refId(g) !== refId(ref)), ref]);
  selectGroup(ref);
}
export function forgetGroup(ref) {
  write(GROUPS_KEY, listGroups().filter((g) => refId(g) !== refId(ref)));
  localStorage.removeItem(dataKey(ref));
}

const empty = (name) => ({ version: 0, group: { name, settings: {} }, players: [], competitions: [], games: [], turns: [], samples: [], logs: {} });

export async function createGroup(name, shared) {
  let ref;
  if (shared) {
    ref = await rpc('bg_create_group', { p_name: name });
  } else {
    ref = { id: crypto.randomUUID(), name };
    write(dataKey(ref), empty(name));
  }
  remember(ref);
  return ref;
}

export const cleanCode = (s) => {
  const m = /join=([A-Za-z0-9-]+)/.exec(s);
  return (m ? m[1] : s).toUpperCase().replace(/[^A-Z0-9]/g, '');
};

export async function joinGroup(input) {
  const code = cleanCode(input);
  const data = await rpc('bg_load_start', { p_code: code, p_recent: RECENT });
  if (!data) throw new StoreError('UNKNOWN_CODE');
  const ref = { code, name: data.group.name };
  writeState(ref, dropDeleted(data));
  remember(ref);
  return ref;
}

/** De nieuwste potjes, nieuwste eerst. Bij gelijke tijd beslist het id, net als in de database. */
export const recentGames = (state) => [...state.games]
  .sort((a, b) => Date.parse(b.started_at) - Date.parse(a.started_at) || (a.id < b.id ? 1 : -1)).slice(0, RECENT);

function merge(state, kind, rows) {
  const list = KINDS[kind];
  const byId = new Map(state[list].map((r) => [r.id, r]));
  for (const r of rows) { if (r.deleted) byId.delete(r.id); else byId.set(r.id, r); }
  state[list] = [...byId.values()];
}

export class Store {
  constructor(ref) {
    this.ref = ref;
    this.checked = new Map(); // verslagen die al zijn nagekeken
    const stored = read(dataKey(ref), empty(ref.name));
    this.state = dropDeleted(unpack(stored));
    if (!this.state.samples) { // bewaard door een eerdere versie van de app
      this.state.samples = [];
      if (ref.code) this.state.version = 0;
    }
    this.state.logs ??= {};
    if (!stored.packed) this.shrink();
  }

  /** Zet de oude, lange vorm eenmalig om. Alleen als er precies hetzelfde uit terugkomt. */
  shrink() {
    try {
      const short = JSON.stringify(pack(this.state));
      if (sameTurns(this.state.turns, unpack(JSON.parse(short)).turns)) localStorage.setItem(dataKey(this.ref), short);
    } catch { /* de lange vorm blijft staan en blijft werken */ }
  }

  /**
   * Vervangt de beurten van oude, uitgespeelde potjes door een kort verslag. Alleen bij een gedeelde
   * groep: daar staan de beurten zelf in de database. Een potje dat nog bezig is blijft heel.
   */
  archive() {
    const { state } = this;
    const ids = new Set(state.games.map((g) => g.id));
    for (const id of Object.keys(state.logs)) if (!ids.has(id)) delete state.logs[id];
    if (!this.ref.code || state.games.length <= RECENT) return;
    const keep = new Set(recentGames(state).map((g) => g.id));
    const byGame = new Map();
    for (const t of state.turns) if (!keep.has(t.game_id)) byGame.set(t.game_id, [...(byGame.get(t.game_id) || []), t]);
    const gone = new Set();
    for (const g of state.games) {
      const turns = byGame.get(g.id)?.sort((a, b) => a.seq - b.seq);
      if (!turns || !replay(g, turns).finished) continue;
      const log = toLog(g, turns);
      if (log) { state.logs[g.id] = log; gone.add(g.id); }
    }
    if (gone.size) state.turns = state.turns.filter((t) => !gone.has(t.game_id));
  }

  /** Haalt alle beurten van één potje op, zodat het weer aan te passen is. */
  async loadGame(id) {
    const turns = await rpc('bg_load_game', { p_code: this.ref.code, p_game: id });
    if (!turns) throw new StoreError('UNKNOWN_CODE');
    return turns;
  }

  /** Potjes met een verslag die toch heel moeten zijn: weer bij de nieuwste, niet uitgespeeld of onleesbaar. */
  async restore() {
    const { state } = this;
    if (!Object.keys(state.logs).length) return false;
    const recent = new Set(recentGames(state).map((g) => g.id));
    let changed = false;
    for (const g of state.games) {
      const log = state.logs[g.id];
      if (!log) continue;
      if (!recent.has(g.id)) {
        const key = `${log}|${g.status}|${JSON.stringify(g.rules)}`;
        if (this.checked.get(g.id) === key) continue;
        const turns = fromLog(g, log);
        if (turns && replay(g, turns).finished) { this.checked.set(g.id, key); continue; }
      }
      const turns = await this.loadGame(g.id);
      delete state.logs[g.id];
      merge(state, 'turn', turns);
      changed = true;
    }
    return changed;
  }

  save() {
    this.archive();
    // Een volle localStorage mag het spelen niet blokkeren bij een cloudgroep.
    try { writeState(this.ref, this.state); } catch (e) { if (!this.ref.code) throw e; }
    if (this.ref.name !== this.state.group.name) {
      this.ref.name = this.state.group.name;
      write(GROUPS_KEY, listGroups().map((g) => (refId(g) === refId(this.ref) ? this.ref : g)));
    }
  }

  /** Haalt wijzigingen van anderen op. Geeft true als er iets veranderd is. */
  async sync() {
    if (!this.ref.code) return false;
    if (!this.state.version) { // nog niets op dit toestel: haal oude potjes meteen als verslag op
      const start = await rpc('bg_load_start', { p_code: this.ref.code, p_recent: RECENT });
      if (!start) throw new StoreError('UNKNOWN_CODE');
      this.state = start;
      await this.restore().catch(() => {});
      this.save();
      return true;
    }
    const data = await rpc('bg_load', { p_code: this.ref.code, p_since: this.state.version });
    if (!data) throw new StoreError('UNKNOWN_CODE');
    if (data.version <= this.state.version) {
      if (!(await this.restore())) return false;
      this.save();
      return true;
    }
    // Is er iets veranderd in een oud potje, haal dan alle beurten op en maak een nieuw verslag.
    const touched = [...new Set(data.turns.map((t) => t.game_id))].filter((id) => this.state.logs[id]);
    const whole = [];
    for (const id of touched) whole.push(...await this.loadGame(id));
    for (const id of touched) delete this.state.logs[id];
    merge(this.state, 'turn', whole);
    for (const [kind, list] of Object.entries(KINDS)) merge(this.state, kind, data[list]);
    this.state.group = data.group;
    this.state.version = data.version;
    await this.restore().catch(() => {}); // lukt dit niet, dan bij de volgende keer
    this.save();
    return true;
  }

  async push(kind, row) {
    if (this.ref.code) {
      await rpc('bg_push', { p_code: this.ref.code, p_kind: kind, p_row: row });
      // De wijziging staat vast. Lukt ophalen niet, werk dan voorlopig lokaal bij.
      if (await this.sync().then(() => true, () => false)) return;
    }
    if (kind === 'group') this.state.group = row;
    else merge(this.state, kind, [row]);
    this.save();
  }

  /** Bewaart scanvoorbeelden en wist oude. */
  async pushSamples(add, remove = []) {
    if (this.ref.code) {
      await rpc('bg_push_samples', { p_code: this.ref.code, p_add: add, p_remove: remove });
      if (await this.sync().then(() => true, () => false)) return;
    }
    merge(this.state, 'sample', [...add, ...remove.map((id) => ({ id, deleted: true }))]);
    this.save();
  }

  /** Zet een groep van dit toestel over naar een gedeelde groep. */
  async shareLocal() {
    const ref = await rpc('bg_create_group', { p_name: this.state.group.name });
    const send = (kind, row) => rpc('bg_push', { p_code: ref.code, p_kind: kind, p_row: row });
    await send('group', this.state.group);
    for (const [kind, list] of Object.entries(KINDS)) if (kind !== 'sample') for (const row of this.state[list]) await send(kind, row);
    await rpc('bg_push_samples', { p_code: ref.code, p_add: this.state.samples, p_remove: [] });
    const old = this.ref;
    const joined = await joinGroup(ref.code);
    forgetGroup(old);
    selectGroup(joined);
    return joined;
  }

  async rotateCode() {
    const code = await rpc('bg_rotate_code', { p_code: this.ref.code });
    if (!code) throw new StoreError('UNKNOWN_CODE');
    const old = { ...this.ref };
    this.ref = { code, name: old.name };
    remember(this.ref);
    this.save();
    forgetGroup(old);
  }
}
