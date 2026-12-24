// Een handgeschreven potje invoeren: foto van het scoreblad lezen, nakijken en opslaan.
import { solveExact, pack, unpackCols } from './sheet.js';
import { alike } from './ink.js';
import { VARIANTS } from './rules.js';

const MAX = 2400; // langste zijde van de foto waarmee we rekenen
const today = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const clean = (v) => (v === '-' || v === '~' ? v : /^\d{1,5}$/.test(v) ? Number(v) : null);

/** Rekent in een aparte draad; lukt dat niet, dan gewoon hier. */
function reader() {
  let worker = null, plain = null, n = 0;
  const waiting = new Map();
  const start = () => {
    worker = new Worker(new URL('./reader.js', import.meta.url), { type: 'module' });
    worker.onmessage = ({ data }) => { waiting.get(data.id)?.ok(data); waiting.delete(data.id); };
    worker.onerror = () => { for (const w of waiting.values()) w.fail(new Error('worker')); waiting.clear(); worker = null; plain = import('./reader.js'); };
  };
  return {
    async ask(msg) {
      if (!worker && !plain) { try { start(); } catch { plain = import('./reader.js'); } }
      const answer = plain ? (await plain).handle(msg) : await new Promise((ok, fail) => { const id = ++n; waiting.set(id, { ok, fail }); worker.postMessage({ id, ...msg }); });
      if (answer.error) throw new Error(answer.error);
      return answer;
    },
    stop() { worker?.terminate(); worker = null; waiting.clear(); },
  };
}

/** app: { S, player, activePlayers, settings, render, push, addPlayer, toast, confirmBox, opened, ui, esc, fmt } */
export function paperGame(app) {
  const { esc, fmt, ui } = app;
  let p = null; // het blad waar we mee bezig zijn
  const col = (player = '') => ({ player, rows: [], head: null, look: null });
  const row = (value = '', box = null, doubt = false) => ({ value: String(value), box, doubt });

  const start = (extra = {}) => {
    p?.reader?.stop();
    const { S, settings } = app;
    p = { step: 'photo', reader: null, pages: 0, page: 0, url: null, size: null, quarter: 0, edit: null, date: today(),
      variant: settings().variant, competition: S().competitions.filter((c) => !c.archived).at(-1)?.id || '', cols: [], ...extra };
  };
  const stop = () => { p?.reader?.stop(); if (p?.url) URL.revokeObjectURL(p.url); p = null; };

  /** Wie hoort er bij deze naam? Eerst eerder nagekeken blaadjes, dan de letters. */
  function whoIs(columns, players) {
    const seen = app.S().games.filter((g) => g.rules.sheet?.looks).flatMap((g) => g.rules.sheet.looks.map((look, i) => [look, g.player_ids[i]])).filter(([l, id]) => l && players.some((q) => q.id === id));
    const options = [];
    columns.forEach((c, i) => {
      const best = {};
      if (c.look) for (const [l, id] of seen) best[id] = Math.max(best[id] || 0, alike(c.look, l));
      const known = Object.entries(best).sort((a, b) => b[1] - a[1]);
      if (known[0]?.[1] > 0.62 && known[0][1] - (known[1]?.[1] || 0) > 0.08) options.push([known[0][1] + 10, i, known[0][0]]);
      const fit = players.map((q, k) => [c.names[k], q.id]).sort((a, b) => a[0] - b[0]);
      if (fit[0]?.[0] < 1.25 && (fit[1]?.[0] ?? 99) - fit[0][0] > 0.12) options.push([5 - fit[0][0], i, fit[0][1]]);
    });
    const out = columns.map(() => '');
    for (const [, i, id] of options.sort((a, b) => b[0] - a[0])) if (!out[i] && !out.includes(id)) out[i] = id;
    return out;
  }

  async function readPage(quarter) {
    const mine = p, players = app.activePlayers();
    Object.assign(p, { step: 'busy', cols: [] });
    app.render();
    try {
      const r = await p.reader.ask({ kind: 'page', page: p.page, names: players.map((q) => q.name), quarter });
      if (p !== mine) return;
      const { data, width, height } = r.sheet, canvas = document.createElement('canvas');
      canvas.width = width; canvas.height = height;
      canvas.getContext('2d').putImageData(new ImageData(data, width, height), 0, 0);
      const blob = await new Promise((ok) => canvas.toBlob(ok, 'image/jpeg', 0.85));
      if (p !== mine) return;
      if (p.url) URL.revokeObjectURL(p.url);
      const who = whoIs(r.columns, players);
      Object.assign(p, { step: 'check', url: URL.createObjectURL(blob), size: [width, height], quarter: r.quarter,
        cols: r.columns.slice(0, 10).map((c, i) => ({ player: who[i], head: c.head, look: c.look, rows: c.rows.map((e) => row(e.value, e.box, e.doubt)) })) });
      while (p.cols.length < 2) p.cols.push(col());
      if (p.cols.every((c) => !c.rows.length)) app.toast('Dit blad kon ik niet lezen. Draai het of vul het zelf in.');
    } catch {
      if (p !== mine) return;
      Object.assign(p, { step: 'check', cols: [col(), col()] });
      app.toast('Lezen lukte niet. Je kunt het blad zelf invullen.');
    }
    app.render();
    scrollTo(0, 0);
  }

  async function takePhoto(file) {
    const mine = p;
    p.step = 'busy';
    app.render();
    let image;
    try {
      const bmp = await createImageBitmap(file), k = Math.min(1, MAX / Math.max(bmp.width, bmp.height)), canvas = document.createElement('canvas');
      canvas.width = Math.round(bmp.width * k); canvas.height = Math.round(bmp.height * k);
      const g = canvas.getContext('2d', { willReadFrequently: true });
      g.drawImage(bmp, 0, 0, canvas.width, canvas.height);
      const { data, width, height } = g.getImageData(0, 0, canvas.width, canvas.height);
      image = { data, width, height };
    } catch {
      if (p === mine) { p.step = 'photo'; app.render(); app.toast('Deze foto kan niet worden geopend.'); }
      return;
    }
    if (p !== mine) return;
    p.reader ||= reader();
    try { p.pages = (await p.reader.ask({ kind: 'photo', image })).pages; } catch { if (p === mine) { p.step = 'photo'; app.render(); app.toast('Lezen lukte niet. Probeer een andere foto.'); } return; }
    if (p !== mine) return;
    p.page = 0;
    readPage();
  }

  // ---------- controle ----------
  const values = () => p.cols.map((c) => c.rows.map((r) => clean(r.value)));
  function check() {
    const vals = values(), ids = p.cols.map((c) => c.player), stop = [];
    if (ids.some((id) => !id)) stop.push('Kies bij elke kolom wie het is.');
    if (new Set(ids.filter(Boolean)).size < ids.filter(Boolean).length) stop.push('Een speler staat bij twee kolommen.');
    if (vals.some((c) => !c.length)) stop.push('Elke kolom heeft minstens één regel nodig.');
    if (vals.some((c) => c.includes(null))) stop.push('Er is nog een regel leeg of geen geldig getal.');
    const solved = vals.length > 1 && vals.every((c) => c.length && !c.includes(null)) ? solveExact(vals) : null;
    return { stop, solved, vals };
  }
  const label = (i) => (p.cols[i]?.player ? app.player(p.cols[i].player).name : `kolom ${i + 1}`);
  const note = (n) => ({
    miss: `Ronde ${n.round}: voor ${label(n.p)} ontbreekt een beurt.`,
    nohit: `Ronde ${n.round}: ${label(n.by)} gooide een golfje, maar bij ${label(n.p)} staat geen even grote daling.`,
    loss: `Ronde ${n.round}: ${label(n.p)} zakt zelf naar ${fmt(n.value)}. Klopt dat getal?`,
  })[n.type];

  const crop = (box, height, max) => {
    if (!p.url || !box) return '';
    const pad = 9, [x0, y0, x1, y1] = box, w = x1 - x0 + pad * 2, h = Math.max(24, y1 - y0) + pad * 2, k = Math.min(height / h, max / w);
    return `<i class="crop" role="img" aria-label="Uitsnede van de foto" style="width:${(w * k).toFixed(1)}px;height:${(h * k).toFixed(1)}px;background-image:url(${p.url});background-size:${(p.size[0] * k).toFixed(1)}px ${(p.size[1] * k).toFixed(1)}px;background-position:${(-(x0 - pad) * k).toFixed(1)}px ${(-((y0 + y1) / 2 - h / 2) * k).toFixed(1)}px"></i>`;
  };

  function viewCheck() {
    const { stop, solved } = check(), players = app.S().players.filter((q) => !q.archived || p.cols.some((c) => c.player === q.id));
    const comps = app.S().competitions.filter((c) => !c.archived || c.id === p.competition), n = p.cols.length;
    const doubts = p.cols.reduce((a, c) => a + c.rows.filter((r) => r.doubt).length, 0);
    const column = (c, i) => `<section class="panel"><div class="row">${crop(c.head, 40, 150)}<label class="field grow">Speler ${i + 1}<select data-change="paper-player" data-v="${i}" data-key="pp-${i}" class="${c.player ? '' : 'todo'}">
        <option value="">Wie is dit?</option>${players.map((q) => `<option value="${q.id}" ${q.id === c.player ? 'selected' : ''}>${esc(q.name)}</option>`).join('')}<option value="new">Nieuwe speler…</option></select></label></div>
      <ol class="sheet">${c.rows.map((r, k) => {
        const at = solved?.cols[i][k], v = `${i}.${k}`;
        return `<li class="${r.doubt ? 'doubt' : ''}"><span class="pic">${crop(r.box, 30, 84) || `<small>${k + 1}</small>`}</span>
          <input type="text" inputmode="numeric" maxlength="5" data-change="paper-value" data-v="${v}" data-key="pv-${v}" aria-label="Regel ${k + 1}" value="${esc({ '-': 'af', '~': 'golfje' }[r.value] ?? r.value)}">
          <button data-act="paper-set" data-v="${v}" data-d="-" data-key="pd-${v}" aria-pressed="${r.value === '-'}" aria-label="Streepje: af">${ui('dash')}</button><button data-act="paper-set" data-v="${v}" data-d="~" data-key="pw-${v}" aria-pressed="${r.value === '~'}" aria-label="Golfje: minpunten voor anderen">${ui('wave')}</button>
          <button data-act="paper-add" data-v="${v}" data-key="pa-${v}" aria-label="Regel hieronder toevoegen">${ui('plus')}</button><button data-act="paper-del" data-v="${v}" data-key="px-${v}" aria-label="Regel wissen">${ui('close')}</button>
          <small class="muted">${at ? (at.by != null ? `door golfje van ${esc(label(at.by))}` : `ronde ${at.round}`) : ''}${r.doubt ? `${at ? ' · ' : ''}<b>kijk even na</b>` : ''}</small></li>`;
      }).join('')}</ol>
      <div class="row"><button class="btn small" data-act="paper-add" data-v="${i}.${c.rows.length - 1}" data-key="pe-${i}">Regel toevoegen</button>${n > 2 ? `<button class="btn small danger" data-act="paper-drop" data-v="${i}">Kolom weglaten</button>` : ''}</div></section>`;
    let summary = '';
    if (solved) {
      const totals = p.cols.map((_, i) => solved.steps.reduce((a, s) => a + s.deltas[i], 0)), top = Math.max(...totals), rounds = Math.ceil(solved.steps.length / n);
      summary = `<div class="score">${totals.map((t, i) => [t, i]).sort((a, b) => b[0] - a[0]).map(([t, i]) => `<div>${t === top ? ui('trophy') : '<i></i>'}<b>${esc(label(i))}</b><span class="num">${fmt(t)}</span></div>`).join('')}</div>
        <p>${rounds} ${rounds === 1 ? 'ronde' : 'rondes'}, uitgerekend uit de streepjes, golfjes en dalingen.</p>
        ${solved.notes.length ? `<div class="note"><p>Hier lijkt iets niet te kloppen:</p><ul>${solved.notes.slice(0, 5).map((x) => `<li>${esc(note(x))}</li>`).join('')}</ul></div>` : `<p class="pos">${ui('check')} Alle beurten sluiten op elkaar aan.</p>`}`;
    }
    return `<div class="row"><button class="btn small" data-act="paper-stop">← ${p.edit ? 'Terug' : 'Stoppen'}</button>${p.pages > 1 ? `<span class="muted grow">Blaadje ${p.page + 1} van ${p.pages}</span><button class="btn small" data-act="paper-next">Overslaan</button>` : ''}</div>
      <section class="panel"><h2>Klopt dit blad?</h2>${p.url ? `<img class="page" src="${p.url}" alt="Rechtgezette foto van het scoreblad"><div class="row"><button class="btn small" data-act="paper-turn">Kwartslag draaien</button><button class="btn small" data-act="paper-again">Andere foto</button></div>` : ''}
        <p class="muted">Vergelijk elke regel met het papier. Streepje: af. Golfje: minpunten voor de anderen. Schrijf bij die anderen de lagere stand op, dan rekent de app de rondes uit.${doubts ? ` <b>${doubts} ${doubts === 1 ? 'regel is' : 'regels zijn'} gemarkeerd om na te kijken.</b>` : ''}</p></section>
      ${p.cols.map(column).join('')}
      ${n < 10 ? '<button class="btn wide" data-act="paper-col">Speler toevoegen</button>' : ''}
      <section class="panel"><h2>Uitslag</h2>${summary || '<p class="muted">Zodra alle regels zijn ingevuld, staat hier de uitslag.</p>'}</section>
      <section class="panel"><h2>Potje</h2>
        <label class="field">Gespeeld op<input type="date" data-change="paper-date" data-key="p-date" value="${p.date}" max="${today()}"></label>
        <div class="seg" role="group" aria-label="Spelversie">${Object.entries(VARIANTS).map(([v, l]) => `<button data-act="paper-variant" data-v="${v}" data-key="pvar-${v}" aria-pressed="${p.variant === v}">${l}</button>`).join('')}</div>
        <label class="field">Competitie<select data-change="paper-comp"><option value="">Geen (vriendschappelijk)</option>${comps.map((c) => `<option value="${c.id}" ${p.competition === c.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select></label></section>
      ${stop.length ? `<div class="note">${stop.map((t) => `<p>${t}</p>`).join('')}</div>` : ''}
      <button class="btn main big wide" data-act="paper-save" ${stop.length || !solved ? 'disabled' : ''}>Potje opslaan</button>`;
  }

  const view = () => (p.step === 'busy' ? `<section class="panel reading"><h2>Blad wordt gelezen…</h2><p class="muted">Dit gebeurt op je eigen telefoon en kan een paar tellen duren.</p><progress></progress><button class="btn" data-act="paper-stop">Stoppen</button></section>`
    : p.step === 'check' ? viewCheck()
      : `<div class="row"><button class="btn small" data-act="paper-stop">← Potjes</button></div>
        <section class="panel"><h2>Handgeschreven potje</h2><p>Leg het scoreblad vlak neer en maak een foto recht van boven. Meerdere blaadjes op één foto mag ook, als ze los van elkaar liggen.</p>
          <label class="btn main big wide">${ui('camera')} Foto maken of kiezen<input type="file" accept="image/*" data-change="paper-photo" hidden></label>
          <button class="btn wide" data-act="paper-blank">Zonder foto invullen</button></section>
        <section class="panel"><h2>Zo leest de app het blad</h2><ul class="legend"><li><b>800</b> je nieuwe stand na je beurt</li><li><b>${ui('dash')}</b> je was af</li><li><b>${ui('wave')}</b> je gaf de anderen minpunten; zij schrijven hun lagere stand eronder</li></ul>
          <p class="muted">Deze potjes tellen mee voor eindscores, minpunten, reeksen, het spelverloop en de competitie. Niet voor kaarten en dobbelstenen.</p></section>`);

  // Wie na het typen meteen op een knop tikt, mag die knop niet onder de vinger zien verdwijnen.
  let pressed = false, wait = 0;
  addEventListener('pointerdown', () => { pressed = true; }, true);
  for (const e of ['pointerup', 'pointercancel']) addEventListener(e, () => { pressed = false; }, true);
  const settle = () => { clearTimeout(wait); wait = setTimeout(() => (pressed ? settle() : p && app.render()), 80); };

  const at = (v) => { const [i, k] = v.split('.').map(Number); return [p.cols[i], k]; };
  const next = () => {
    if (p.page + 1 < p.pages) { p.page++; p.quarter = 0; readPage(); return true; }
    return false;
  };
  const actions = {
    'new-paper'() { start(); app.render(); scrollTo(0, 0); },
    'edit-paper'() {
      const g = app.game();
      start({ step: 'check', edit: g, date: today(new Date(g.started_at)), variant: g.variant, competition: g.competition_id || '',
        cols: unpackCols(g.rules.sheet).map((c, i) => ({ player: g.player_ids[i], head: null, look: g.rules.sheet.looks?.[i] || null, rows: c.map((v) => row(v)) })) });
      app.render(); scrollTo(0, 0);
    },
    async 'paper-stop'() {
      if (p.step === 'check' && p.cols.some((c) => c.rows.length) && !(await app.confirmBox('Stoppen met dit blad?', p.edit ? 'Je wijzigingen worden niet bewaard.' : 'Wat je nog niet hebt opgeslagen, gaat verloren.', 'Stoppen'))) return;
      stop(); app.render(); scrollTo(0, 0);
    },
    'paper-again'() { start({ date: p.date, variant: p.variant, competition: p.competition }); app.render(); scrollTo(0, 0); },
    'paper-blank'() { p.step = 'check'; p.cols = [col(), col()]; for (const c of p.cols) c.rows.push(row()); app.render(); scrollTo(0, 0); },
    'paper-turn'() { readPage((p.quarter + 3) % 4); },
    'paper-next'() { if (!next()) { stop(); app.render(); } },
    'paper-col'() { const c = col(); c.rows.push(row()); p.cols.push(c); app.render(); },
    'paper-drop'(v) { p.cols.splice(Number(v), 1); app.render(); },
    'paper-set'(v, el) { const [c, k] = at(v), r = c.rows[k]; r.value = r.value === el.dataset.d ? '' : el.dataset.d; r.doubt = false; app.render(); },
    'paper-add'(v) {
      const [c, k] = at(v);
      c.rows.splice(k + 1, 0, row());
      app.render();
      document.querySelector(`[data-key="pv-${p.cols.indexOf(c)}.${k + 1}"]`)?.focus();
    },
    'paper-del'(v) { const [c, k] = at(v); c.rows.splice(k, 1); app.render(); },
    'paper-variant'(v) { p.variant = v; app.render(); },
    async 'paper-save'() {
      const { stop: wrong, solved, vals } = check(), old = p.edit;
      if (wrong.length || !solved) return;
      const looks = p.cols.map((c) => c.look);
      const { sheet: _, ...base } = old?.rules || {};
      const rules = { ...(old && old.variant === p.variant ? base : app.settings().rules[p.variant]), sheet: { ...pack(vals, solved), ...(looks.some(Boolean) ? { looks } : {}) } };
      // Dezelfde dag: bewaar het tijdstip, zodat de volgorde van de blaadjes klopt.
      const now = new Date(), same = old && p.date === today(new Date(old.started_at));
      const g = { ...old, id: old?.id || crypto.randomUUID(), competition_id: p.competition || null, variant: p.variant, rules, player_ids: p.cols.map((c) => c.player), status: 'finished',
        started_at: same ? old.started_at : p.date === today(now) ? now.toISOString() : new Date(`${p.date}T12:00:${String(Math.min(59, p.page)).padStart(2, '0')}`).toISOString() };
      if (!(await app.push(g))) return;
      if (next()) return app.toast('Opgeslagen. Nu het volgende blaadje.');
      stop();
      app.opened(g.id);
      app.toast('Het potje is opgeslagen.');
    },
  };
  const changes = {
    'paper-photo'(el) { if (el.files[0]) takePhoto(el.files[0]); },
    async 'paper-player'(el) {
      const c = p.cols[Number(el.dataset.v)];
      if (el.value !== 'new') { c.player = el.value; return app.render(); }
      const made = await app.newPlayer();
      if (made) c.player = made.id;
      app.render();
    },
    'paper-value'(el) {
      const [c, k] = at(el.dataset.v), text = el.value.trim().toLowerCase().replace(/[.\s]/g, '');
      const value = text === 'af' || /^[-–—]$/.test(text) ? '-' : text === 'golfje' || text === '~' ? '~' : text;
      c.rows[k].value = value;
      c.rows[k].doubt = false;
      if (value && clean(value) === null) app.toast('Vul een getal in, of kies het streepje of golfje.');
      settle();
    },
    'paper-date'(el) { if (el.value) p.date = el.value > today() ? today() : el.value; app.render(); },
    'paper-comp'(el) { p.competition = el.value; },
  };
  return { active: () => Boolean(p), view, stop, actions, changes };
}
