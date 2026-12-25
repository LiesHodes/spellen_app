// Opslag. Een groep staat in de cloud (Supabase, gedeeld) of alleen op dit toestel.
import { SUPABASE_URL, SUPABASE_KEY } from '../config.js';
import { pack, unpack, sameTurns } from './pack.js';

export const cloudEnabled = Boolean(SUPABASE_URL && SUPABASE_KEY);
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

const empty = (name) => ({ version: 0, group: { name, settings: {} }, players: [], competitions: [], games: [], turns: [], samples: [] });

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
  const data = await rpc('bg_load', { p_code: code, p_since: 0 });
  if (!data) throw new StoreError('UNKNOWN_CODE');
  const ref = { code, name: data.group.name };
  writeState(ref, dropDeleted(data));
  remember(ref);
  return ref;
}

function merge(state, kind, rows) {
  const list = KINDS[kind];
  const byId = new Map(state[list].map((r) => [r.id, r]));
  for (const r of rows) { if (r.deleted) byId.delete(r.id); else byId.set(r.id, r); }
  state[list] = [...byId.values()];
}

export class Store {
  constructor(ref) {
    this.ref = ref;
    const stored = read(dataKey(ref), empty(ref.name));
    this.state = dropDeleted(unpack(stored));
    if (!this.state.samples) { // bewaard door een eerdere versie van de app
      this.state.samples = [];
      if (ref.code) this.state.version = 0;
    }
    if (!stored.packed) this.shrink();
  }

  /** Zet de oude, lange vorm eenmalig om. Alleen als er precies hetzelfde uit terugkomt. */
  shrink() {
    try {
      const short = JSON.stringify(pack(this.state));
      if (sameTurns(this.state.turns, unpack(JSON.parse(short)).turns)) localStorage.setItem(dataKey(this.ref), short);
    } catch { /* de lange vorm blijft staan en blijft werken */ }
  }

  save() {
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
    const data = await rpc('bg_load', { p_code: this.ref.code, p_since: this.state.version });
    if (!data) throw new StoreError('UNKNOWN_CODE');
    if (data.version <= this.state.version) return false;
    for (const [kind, list] of Object.entries(KINDS)) merge(this.state, kind, data[list]);
    this.state.group = data.group;
    this.state.version = data.version;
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
