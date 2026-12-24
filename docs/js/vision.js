// Beeldherkenning zonder AI. Stenen zijn witte vlekken met een gekleurd symbool,
// de kaart is een afbeelding binnen een witte rand. Symbolen en kaarten worden
// vergeleken met eerder aangewezen voorbeelden. Alles gebeurt op het toestel.
// Een beeld is { data: RGBA, width, height }, zoals ImageData.

const CARD = { w: 32, h: 48 };

// ---------- hulpmiddelen ----------

function grow(mask, w, h, r, value) {
  // Dilatie (value 1) of erosie (value 0), eerst horizontaal en dan verticaal.
  let src = mask;
  for (const [step, len, lines, next] of [[1, w, h, w], [w, h, w, 1]]) {
    const out = src.slice();
    // Heen en terug: elke pixel binnen r van de laatst geziene waarde.
    for (let l = 0; l < lines; l++) {
      const start = l * next;
      for (let p = 0, last = -1e9; p < len; p++) { const i = start + p * step; if (src[i] === value) last = p; else if (p - last <= r) out[i] = value; }
      for (let p = len - 1, last = 1e9; p >= 0; p--) { const i = start + p * step; if (src[i] === value) last = p; else if (last - p <= r) out[i] = value; }
    }
    src = out;
  }
  return src;
}

/** Aaneengesloten vlakken van een masker, als lijsten met pixelnummers. */
function regions(mask, w, h, least) {
  const left = mask.slice(), out = [], stack = [];
  for (let start = 0; start < left.length; start++) {
    if (!left[start]) continue;
    const list = [];
    left[start] = 0; stack.push(start);
    while (stack.length) {
      const i = stack.pop(), x = i % w;
      list.push(i);
      if (x && left[i - 1]) { left[i - 1] = 0; stack.push(i - 1); }
      if (x < w - 1 && left[i + 1]) { left[i + 1] = 0; stack.push(i + 1); }
      if (i >= w && left[i - w]) { left[i - w] = 0; stack.push(i - w); }
      if (i < left.length - w && left[i + w]) { left[i + w] = 0; stack.push(i + w); }
    }
    if (list.length >= least) out.push(list);
  }
  return out;
}

/** Alles buiten het masker dat vanaf de rand bereikbaar is. */
function outsideOf(mask, w, h) {
  const out = new Uint8Array(mask.length), stack = [];
  const visit = (i) => { if (!mask[i] && !out[i]) { out[i] = 1; stack.push(i); } };
  for (let x = 0; x < w; x++) { visit(x); visit(mask.length - w + x); }
  for (let y = 0; y < h; y++) { visit(y * w); visit(y * w + w - 1); }
  while (stack.length) {
    const i = stack.pop(), x = i % w;
    if (x) visit(i - 1); if (x < w - 1) visit(i + 1); if (i >= w) visit(i - w); if (i < mask.length - w) visit(i + w);
  }
  return out;
}

function outline(list, w) {
  const rows = new Map(); // per regel zijn de uitersten genoeg
  for (const i of list) {
    const x = i % w, y = (i - x) / w, e = rows.get(y);
    if (!e) rows.set(y, [x, x]); else { if (x < e[0]) e[0] = x; if (x > e[1]) e[1] = x; }
  }
  const points = [];
  for (const [y, [a, b]] of rows) points.push([a, y], [b + 1, y], [a, y + 1], [b + 1, y + 1]);
  return hull(points);
}

const median = (list) => list.sort((a, b) => a - b)[list.length >> 1];

function hull(points) {
  points.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const half = (list) => {
    const out = [];
    for (const p of list) {
      while (out.length > 1) {
        const [a, b] = out.slice(-2);
        if ((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]) > 0) break;
        out.pop();
      }
      out.push(p);
    }
    out.pop();
    return out;
  };
  return [...half(points), ...half([...points].reverse())];
}

/** Kleinste omsluitende rechthoek: midden, lange zijde, korte zijde, hoek van de lange zijde. */
function minRect(h) {
  let best = null;
  for (let i = 0; i < h.length; i++) {
    const a = h[i], b = h[(i + 1) % h.length];
    const t = Math.atan2(b[1] - a[1], b[0] - a[0]), c = Math.cos(t), s = Math.sin(t);
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const [x, y] of h) {
      const u = x * c + y * s, v = -x * s + y * c;
      if (u < x0) x0 = u; if (u > x1) x1 = u; if (v < y0) y0 = v; if (v > y1) y1 = v;
    }
    const area = (x1 - x0) * (y1 - y0);
    if (best && area >= best.area) continue;
    const u = (x0 + x1) / 2, v = (y0 + y1) / 2;
    best = { area, cx: u * c - v * s, cy: u * s + v * c, long: x1 - x0, short: y1 - y0, angle: t };
  }
  if (best && best.long < best.short) { [best.long, best.short] = [best.short, best.long]; best.angle += Math.PI / 2; }
  return best;
}

const corners = ({ cx, cy, long, short, angle }) => [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => {
  const u = (a * long) / 2, v = (b * short) / 2;
  return [cx + u * Math.cos(angle) - v * Math.sin(angle), cy + u * Math.sin(angle) + v * Math.cos(angle)];
});

/** De echte hoeken van een (licht scheef gefotografeerde) kaart. */
const cardCorners = (rect, points) => corners(rect).map((c) => {
  const dx = c[0] - rect.cx, dy = c[1] - rect.cy;
  return points.reduce((a, p) => ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy > 0 ? p : a));
});

// ---------- stenen en kaart vinden ----------

/** Alleen het stuk beeld rond een vlek: rekent veel sneller dan het hele beeld. */
function cut({ data, width: W, height: H }, list, margin) {
  let x0 = W, x1 = 0, y0 = H, y1 = 0;
  for (const i of list) { const x = i % W, y = (i - x) / W; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  x0 = Math.max(0, x0 - margin); y0 = Math.max(0, y0 - margin); x1 = Math.min(W - 1, x1 + margin); y1 = Math.min(H - 1, y1 + margin);
  const width = x1 - x0 + 1, height = y1 - y0 + 1, out = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) out.set(data.subarray(((y + y0) * W + x0) * 4, ((y + y0) * W + x0 + width) * 4), y * width * 4);
  return { img: { data: out, width, height }, list: list.map((i) => { const x = i % W; return ((i - x) / W - y0) * width + x - x0; }), x0, y0 };
}

/** Kaarten in een witte vlek: rechthoekige afbeeldingen binnen de witte rand. Geeft vierhoeken met hun oppervlak. */
function findCards(whole, blob, gain) {
  const { img: { data, width: w, height: h }, list, x0, y0 } = cut(whole, blob, 6);
  const n = whole.width * whole.height;
  // Kleur van de rand: de lichtste pixels van de vlek langs de buitenkant.
  const inBlob = new Uint8Array(w * h);
  for (const i of list) inBlob[i] = 1;
  const near = grow(outsideOf(inBlob, w, h), w, h, Math.max(3, Math.round(whole.width / 100)), 1);
  const rim = list.filter((i) => near[i]);
  if (!rim.length) return [];
  const px = (i, c) => data[i * 4 + c] * gain[c];
  const rg = median(rim.map((i) => px(i, 0) / (px(i, 1) + 1)));
  const bg = median(rim.map((i) => px(i, 2) / (px(i, 1) + 1)));
  const level = median(rim.map((i) => px(i, 1)));
  // Alleen de rand zelf: een lichte lucht op de kaart heeft een andere tint.
  const border = new Uint8Array(w * h);
  for (const i of list) {
    const g = px(i, 1) + 1;
    if (g > level * 0.6 && Math.abs(px(i, 0) / g - rg) < 0.12 && Math.abs(px(i, 2) / g - bg) < 0.12) border[i] = 1;
  }
  const found = [];
  for (const close of [0, 1, 2]) {
    const wall = close ? grow(border, w, h, close, 1) : border;
    const out = outsideOf(wall, w, h);
    const hole = wall.map((v, i) => (v || out[i] ? 0 : 1));
    for (const part of regions(hole, w, h, n * 0.004)) {
      const edge = outline(part, w), rect = minRect(edge);
      const ratio = rect.long / rect.short;
      let area = 0;
      edge.forEach((p, i) => { const q = edge[(i + 1) % edge.length]; area += (p[0] * q[1] - q[0] * p[1]) / 2; });
      if (ratio < 1.25 || ratio > 1.85 || Math.abs(area) / rect.area < 0.88) continue;
      found.push({ quad: cardCorners(rect, edge).map(([x, y]) => [x + x0, y + y0]), area: rect.area, short: rect.short });
    }
    if (found.length) break;
  }
  return found;
}

/**
 * Tegen elkaar liggende stenen in één witte vlek. De symbolen wijzen de stenen aan:
 * het best leesbare symbool eerst, en daarna alles wat er niet mee overlapt.
 */
function apart(whole, blob, size, isDie) {
  const { img, list, x0, y0 } = cut(whole, blob.list, Math.ceil(size));
  const { data, width: w, height: h } = img;
  const light = list.map((i) => data[i * 4 + 1]).sort((a, b) => b - a)[Math.floor(list.length * 0.2)] + 1;
  const spots = [];
  for (const limit of INK) {
    const marks = new Uint8Array(w * h);
    for (const i of list) if (Math.min(data[i * 4], data[i * 4 + 1], data[i * 4 + 2]) < light * limit) marks[i] = 1;
    for (const join of [1, 2, 3, 0]) for (const part of regions(join ? grow(marks, w, h, join, 1) : marks, w, h, size * size * 0.015)) {
      if (part.length > size * size * 0.9) continue;
      let mx = 0, my = 0;
      for (const i of part) { mx += i % w; my += Math.floor(i / w); }
      mx /= part.length; my /= part.length;
      if (!spots.some((p) => Math.hypot(p.x - mx, p.y - my) < size * 0.1)) spots.push({ x: mx, y: my, d: Infinity });
    }
  }
  const from = { cx: whole.width / 2 - x0, cy: whole.height / 2 - y0, w: whole.width, h: whole.height };
  for (const p of spots) for (const limit of INK) {
    if (p.d < 0.1) break;
    let { x, y } = p, quad, read;
    for (let again = 0; again < 2; again++) {
      quad = corners({ cx: x, cy: y, long: size, short: size, angle: blob.rect.angle });
      read = readDie(img, quad, from, limit);
      // Zet het vak precies op het symbool.
      if (!read || Math.hypot(read.at[0] - x, read.at[1] - y) < size * 0.05) break;
      [x, y] = read.at;
    }
    const d = read ? (isDie ? isDie(read.bytes) : 0.1) : Infinity;
    if (d < p.d) Object.assign(p, { x, y, quad, d, close: limit });
  }
  const taken = [];
  for (const p of spots.filter((q) => q.d < 0.3).sort((a, b) => a.d - b.d)) {
    if (!taken.some((q) => Math.hypot(q.x - p.x, q.y - p.y) < size * 0.72)) taken.push(p);
  }
  return taken.map((p) => ({ d: p.d, close: p.close, quad: p.quad.map(([x, y]) => [x + x0, y + y0]) }));
}

/**
 * Stenen die op de kaart liggen. Hun wit loopt over in de rand en de lucht van de
 * kaart, dus zoeken we hier de symbolen zelf en vragen isDie of het er echt een is.
 */
function onCard(whole, spot, size, ref, isDie) {
  const { img, list, x0, y0 } = cut(whole, spot.list, Math.ceil(size));
  const blob = { list };
  const from = { cx: whole.width / 2 - x0, cy: whole.height / 2 - y0, w: whole.width, h: whole.height };
  const { data, width: w, height: h } = img;
  const inside = new Uint8Array(w * h);
  for (const i of blob.list) inside[i] = 1;
  // Zonder uitsteeksels blijft de kaart zelf over, ook als er een steen tegenaan ligt.
  const r = Math.ceil(size * 0.6);
  const core = regions(grow(grow(inside, w, h, r, 0), w, h, r, 1), w, h, size * size * 11).sort((a, b) => b.length - a.length)[0];
  if (!core) return null;
  const rect = minRect(outline(core, w));
  if (rect.long / rect.short > 2.1) return null;
  const marks = new Uint8Array(w * h);
  for (const i of blob.list) {
    const p = i * 4;
    if (Math.min(data[p] / ref[0], data[p + 1] / ref[1], data[p + 2] / ref[2]) < 0.62) marks[i] = 1;
  }
  const found = [];
  const seen = [];
  for (const join of [0, 1, 2]) for (const part of regions(join ? grow(marks, w, h, join, 1) : marks, w, h, size * size * 0.015)) {
    if (part.length > size * size * 0.8) continue;
    const mx = part.reduce((t, i) => t + (i % w), 0) / part.length, my = part.reduce((t, i) => t + Math.floor(i / w), 0) / part.length;
    if (seen.some(([x, y]) => Math.hypot(x - mx, y - my) < size * 0.06)) continue;
    seen.push([mx, my]);
    const quad = corners({ cx: mx, cy: my, long: size, short: size, angle: rect.angle });
    const read = readDie(img, quad, from);
    const d = read ? isDie(read.bytes) : Infinity;
    if (d < 0.15) found.push({ d, quad, cx: mx, cy: my });
  }
  found.sort((a, b) => a.d - b.d);
  const dice = [];
  for (const f of found) if (!dice.some((x) => Math.hypot(x.cx - f.cx, x.cy - f.cy) < size * 0.72)) dice.push(f);
  const c = Math.cos(rect.angle), q = Math.sin(rect.angle);
  for (const f of dice) {
    const x = f.cx - rect.cx, y = f.cy - rect.cy;
    f.saved = Math.abs(x * c + y * q) < rect.long / 2 + size * 0.25 && Math.abs(-x * q + y * c) < rect.short / 2 + size * 0.25;
  }
  const back = ([x, y]) => [x + x0, y + y0];
  return { dice: dice.map((f) => ({ quad: f.quad.map(back), saved: f.saved })), quad: corners(rect).map(back), art: corners({ ...rect, long: rect.long - rect.short * 0.15, short: rect.short * 0.85 }).map(back) };
}

const DIE_PER_CARD = 0.37; // breedte van een steen ten opzichte van de korte zijde van de kaart

function find(img, gain, isDie, isCard) {
  const { data, width: w, height: h } = img;
  const n = w * h;
  // Wit: weinig kleur en licht genoeg vergeleken met de lichtste plekken in beeld.
  const least = new Uint8Array(n), hist = new Uint32Array(256);
  for (let i = 0, p = 0; i < n; i++, p += 4) {
    const r = data[p] * gain[0], g = data[p + 1] * gain[1], b = data[p + 2] * gain[2];
    const lo = r < g ? (r < b ? r : b) : g < b ? g : b, hi = r > g ? (r > b ? r : b) : g > b ? g : b;
    if (lo < hi * 0.66) continue;
    least[i] = lo > 255 ? 255 : lo;
    hist[least[i]]++;
  }
  let ref = 255, seen = 0;
  while (ref > 60 && (seen += hist[ref]) < n * 0.01) ref--;
  const mask = new Uint8Array(n);
  for (let i = 0; i < n; i++) if (least[i] > ref * 0.5) mask[i] = 1;
  const clean = grow(grow(mask, w, h, 1, 0), w, h, 1, 1); // glitters en losse puntjes weg
  // Kiertjes dichten, zodat een symbool vlak langs de rand de vlek niet openbreekt.
  const outside = outsideOf(grow(clean, w, h, 2, 1), w, h);
  const solid = grow(outside.map((v) => 1 - v), w, h, 2, 0);

  const blobs = regions(solid, w, h, n * 0.0006).map((list) => {
    const rect = minRect(outline(list, w));
    const edge = list.some((i) => { const x = i % w; return !x || x === w - 1 || i < w || i >= n - w; });
    return { list, rect, area: list.length, edge, fill: list.length / rect.area };
  });

  // De open kaart: niet de gedekte stapel, en bij twijfel de kaart die we kennen.
  let card = null;
  const cards = [];
  for (const b of blobs) if (b.area > n * 0.01) for (const c of findCards(img, b.list, gain)) cards.push({ ...c, blob: b });
  for (const c of cards.sort((a, b) => b.area - a.area).slice(0, 4)) {
    const bytes = readCard(img, c.quad);
    if (isBack(bytes)) continue;
    const seen1 = cards.length > 1 || isCard?.back ? isCard?.(bytes) : null;
    if (seen1?.near === 'back' && seen1.distance < 0.9 || seen1?.label === 'back') continue;
    c.miss = seen1 ? (seen1.label ? seen1.distance : 1) : 1;
    if (!card || c.miss < card.miss - 0.05) card = c;
  }

  const shape1 = (b) => b.rect.long / b.rect.short < 1.45 && b.fill > 0.72;
  const isPile = (b) => cards.some((c) => c.blob === b);
  const guess = cards.length ? cards[0].short * DIE_PER_CARD : 0;
  const single = blobs.filter((b) => !isPile(b) && !b.edge && shape1(b)
    && (!guess || (b.area > (guess * 0.6) ** 2 && b.area < (guess * 1.6) ** 2)) && readDie(img, corners(b.rect)));
  const like = (a, b) => a.area < b.area * 1.6 && a.area > b.area / 1.6;
  const count = (b) => single.filter((x) => like(x, b)).length;
  const typical = single.length && single.reduce((a, b) => (count(b) > count(a) || (count(b) === count(a) && b.area < a.area) ? b : a));
  const loose = blobs.filter((b) => !isPile(b) && !b.edge);
  // Een blokje van vier stenen lijkt ook vierkant. Eén losse vlek vertrouwen we dus alleen naast de kaart.
  const sizes = [];
  if (typical) sizes.push(Math.sqrt(median(single.filter((b) => like(b, typical)).map((b) => b.area))));
  if (guess && !typical) sizes.push(guess);
  if (!guess && (!typical || count(typical) < 3)) {
    const total = loose.reduce((t, b) => t + b.area, 0);
    if (total) sizes.push(Math.sqrt(total / 8));
  }

  let real = [], size = sizes[0] || 0;
  for (const s of sizes) {
    const dice = [];
    for (const b of loose) {
      if (b.area < s ** 2 * 0.6 || b.rect.short < s * 0.7 || b.area > s ** 2 * 11) continue;
      // Een steen die schuin tegen een rand ligt toont twee vlakken en lijkt langer.
      const one = b.fill > 0.72 && b.rect.long / b.rect.short < 1.7;
      if (b.area < s ** 2 * 1.45 && one) { const q = corners(b.rect); if (readDie(img, q)) dice.push({ quad: q }); continue; }
      const parts = apart(img, b, s, isDie);
      if (parts.length > 1 || (parts.length && !one)) dice.push(...parts);
      else if (one && b.area < s ** 2 * 1.8 && readDie(img, corners(b.rect))) dice.push({ quad: corners(b.rect) });
      else dice.push(...parts);
    }
    if (Math.abs(8 - dice.length) < Math.abs(8 - real.length)) { real = dice; size = s; }
  }

  // Mist er iets, dan liggen er misschien stenen op de kaart. Dat mag alleen op
  // Schateiland, dus de tekening moet daar ook op lijken.
  let quad = card?.quad || null, chest = null;
  if (isDie && size && real.length < 8) for (const b of blobs) {
    if (b.edge || b.area < size ** 2 * 11) continue;
    const pool = (typical || b).list, center = typical?.rect;
    const near = (center ? pool.filter((i) => Math.hypot((i % w) - center.cx, Math.floor(i / w) - center.cy) < size * 0.45) : pool.slice()).sort((x, y) => data[y * 4 + 1] - data[x * 4 + 1]);
    const bright = near.slice(0, Math.ceil(near.length * 0.4));
    const white = [0, 1, 2].map((c) => bright.reduce((t, i) => t + data[i * 4 + c], 0) / bright.length + 1);
    const extra = onCard(img, b, size, white, isDie);
    if (!extra?.dice.length || real.length + extra.dice.length > 8) continue;
    let sure;
    if (extra.dice.some((d) => d.saved)) {
      const own = cards.find((c) => c.blob === b);
      const like1 = isCard?.(readCard(img, own?.quad || extra.art));
      // Zeker een andere kaart, of de gedekte stapel: dan is het de tekening zelf.
      if (own && own !== card) continue;
      if (like1?.label && like1.label !== 'chest') continue;
      const to = like1?.all?.chest;
      if (to > like1?.distance * 1.35) continue;
      sure = to <= like1?.distance && to < 1.2; // zonder voorbeeld van Schateiland: laat de speler kijken
      quad = own?.quad || extra.quad;
      chest = { sure };
    }
    real.push(...extra.dice);
  }
  real.sort((a, b) => a.quad[0][1] + a.quad[2][1] - b.quad[0][1] - b.quad[2][1]);
  return { dice: real.map((d) => d.quad), saved: real.map((d) => Boolean(d.saved)), close: real.map((d) => d.close || 0), card: quad, chest };
}

// Gewoon licht, warm lamplicht en koel licht.
export const LIGHTS = [[1, 1, 1], [0.9, 1, 1.3], [1.12, 1, 0.92]];

/**
 * Zoekt de stenen en de open kaart. Geeft vierhoeken in pixels van img, en per steen
 * of hij op de kaart ligt (saved) of tegen een andere aan (close, door te geven aan readDie); chest.sure zegt of de tekening dan ook Schateiland is.
 * isDie(bytes) geeft het verschil met het best passende steensymbool, isCard(bytes)
 * de uitkomst van classify voor een kaart. Zonder isDie worden stenen op de kaart
 * overgeslagen.
 */
export function detect(img, { lights = LIGHTS, isDie = null, isCard = null } = {}) {
  let best = null, points = -1;
  for (const gain of lights) {
    const r = find(img, gain, isDie, isCard);
    const p = 8 - Math.abs(8 - r.dice.length) + (r.card ? 2 : 0);
    if (p > points) { points = p; best = r; }
    if (points === 10) break;
  }
  return best;
}

// ---------- stenen lezen ----------

const M = 32;        // kaartje van het symbool
const DIE_BYTES = M * M + 4;
// Donkerder dan dit is inkt. De strengere grens is voor stenen in de schaduw van een buursteen.
const INK = [0.62, 0.48];

/**
 * Leest het symbool op de bovenkant van een steen. Ook zijkanten zijn vaak
 * zichtbaar; de camera hangt boven het midden, dus de bovenkant ligt altijd
 * aan de buitenkant en is het minst vertekend.
 * close: de steen ligt tegen andere aan; lees dan alleen het symbool in het midden, met deze grens voor inkt.
 * from: midden en maat van de hele foto, als img maar een uitsnede is.
 * Geeft { bytes, unclear } of null als er geen symbool is.
 */
export function readDie(img, quad, from = { cx: img.width / 2, cy: img.height / 2, w: img.width, h: img.height }, close = 0) {
  const { data, width: W, height: H } = img;
  const cx = (quad[0][0] + quad[2][0]) / 2, cy = (quad[0][1] + quad[2][1]) / 2;
  const side = Math.sqrt(Math.hypot(quad[1][0] - quad[0][0], quad[1][1] - quad[0][1]) * Math.hypot(quad[2][0] - quad[1][0], quad[2][1] - quad[1][1]));
  // Uitsnede van 1,5 × 1,5 steen; een kleine steen heeft niet meer punten nodig dan er zijn.
  const N = side < 60 ? 72 : 120, S = N / 1.5;
  const step = (side * 1.5) / N;
  const px = new Float32Array(N * N * 3), lows = [];
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const fx = Math.max(0, Math.min(W - 1.01, cx + (x + 0.5 - N / 2) * step)), fy = Math.max(0, Math.min(H - 1.01, cy + (y + 0.5 - N / 2) * step));
    const x0 = Math.floor(fx), y0 = Math.floor(fy), u = fx - x0, v = fy - y0, p = (y0 * W + x0) * 4;
    for (let c = 0; c < 3; c++) px[(y * N + x) * 3 + c] = (data[p + c] * (1 - u) + data[p + 4 + c] * u) * (1 - v) + (data[p + W * 4 + c] * (1 - u) + data[p + W * 4 + 4 + c] * u) * v;
    if (Math.hypot(x - N / 2, y - N / 2) < S * 0.45) lows.push(y * N + x);
  }
  // Wit van deze steen als maatstaf, zodat lamplicht en schaduw wegvallen.
  lows.sort((a, b) => px[b * 3 + 1] - px[a * 3 + 1]);
  const bright = lows.slice(Math.floor(lows.length * 0.05), Math.floor(lows.length * 0.4));
  const ref = [0, 1, 2].map((c) => bright.reduce((s, i) => s + px[i * 3 + c], 0) / bright.length + 1);
  const ink = new Float32Array(N * N), wall = new Uint8Array(N * N);
  for (let i = 0; i < N * N; i++) {
    const v = Math.min(px[i * 3] / ref[0], px[i * 3 + 1] / ref[1], px[i * 3 + 2] / ref[2]);
    ink[i] = Math.max(0, Math.min(1, (0.85 - v) * 2));
    wall[i] = v >= (close || INK[0]) ? 1 : 0;
  }
  // Symbolen zijn helemaal omringd door wit; schaduw en tafel lopen door naar buiten.
  const outside = outsideOf(wall, N, N);
  const marks = wall.map((v, i) => (v || outside[i] ? 0 : 1));
  const joined = grow(marks, N, N, Math.round(S * 0.045), 1);
  const options = [];
  for (const part of regions(joined, N, N, S * S * 0.01)) {
    const own = part.filter((i) => marks[i]);
    if (own.length < S * S * 0.012) continue;
    let s = 0, mx = 0, my = 0;
    for (const i of own) { s += ink[i]; mx += ink[i] * (i % N); my += ink[i] * Math.floor(i / N); }
    mx /= s; my /= s;
    let rr = 0;
    for (const i of own) rr += ink[i] * ((i % N - mx) ** 2 + (Math.floor(i / N) - my) ** 2);
    const radius = Math.sqrt(rr / s);
    const off = Math.hypot(mx - N / 2, my - N / 2) / S;
    if (radius < S * 0.09 || radius > S * 0.42 || off > (close ? 0.15 : 0.45)) continue;
    // Hoe ver ligt het symbool naar buiten, gezien vanaf het midden van de foto?
    const ox = cx - from.cx, oy = cy - from.cy, far = Math.hypot(ox, oy) || 1;
    const out = (((mx - N / 2) * ox + (my - N / 2) * oy) / far / S) * Math.min(1, far / (0.2 * Math.max(from.w, from.h)));
    const box = minRect(outline(own, N));
    options.push({ own, mx, my, radius, score: Math.sqrt(box.area) / S * (1 + 0.8 * out - 0.4 * off) });
  }
  if (!options.length) return null;
  options.sort((a, b) => b.score - a.score);
  const top = options[0];

  const mine = new Uint8Array(N * N);
  for (const i of top.own) mine[i] = 1;
  const soft = grow(mine, N, N, 1, 1);
  const bytes = new Uint8Array(DIE_BYTES);
  const scale = (top.radius * 4.4) / M;
  for (let y = 0; y < M; y++) for (let x = 0; x < M; x++) {
    let t = 0;
    for (let j = 0; j < 3; j++) for (let i = 0; i < 3; i++) {
      const sx = Math.round(top.mx + (x + (i + 0.5) / 3 - M / 2) * scale), sy = Math.round(top.my + (y + (j + 0.5) / 3 - M / 2) * scale);
      if (sx >= 0 && sy >= 0 && sx < N && sy < N && soft[sy * N + sx]) t += ink[sy * N + sx];
    }
    bytes[y * M + x] = (t / 9) * 255;
  }
  // Inktkleur van de donkerste helft, los van de witte steen.
  const dark = top.own.sort((a, b) => ink[b] - ink[a]).slice(0, Math.ceil(top.own.length / 2));
  for (let c = 0; c < 3; c++) bytes[M * M + c] = Math.min(255, dark.reduce((s, i) => s + px[i * 3 + c], 0) / dark.length / ref[c] * 255);
  bytes[M * M + 3] = Math.min(255, (top.radius / S) * 512);
  // at: waar het gelezen symbool in het beeld ligt.
  return { bytes, at: [cx + (top.mx - N / 2) * step, cy + (top.my - N / 2) * step], unclear: options.length > 1 && options[1].score > top.score * 0.8 };
}

// ---------- kaart lezen ----------

/** Zet een vierhoek recht en egaliseert het licht. Geeft bytes: w × h × 3. */
export function readCard(img, quad) {
  const { w, h } = CARD;
  const { data, width: W, height: H } = img;
  // Kaart rechtop: de lange zijde wordt de hoogte.
  const q = [quad[1], quad[2], quad[3], quad[0]];
  const inset = 0.03;
  const side = Math.hypot(q[1][0] - q[0][0], q[1][1] - q[0][1]) / w;
  const sub = Math.max(2, Math.min(6, Math.ceil(side)));
  const px = new Float32Array(w * h * 3);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const o = (y * w + x) * 3;
    for (let j = 0; j < sub; j++) for (let i = 0; i < sub; i++) {
      const u = inset + (1 - 2 * inset) * ((x + (i + 0.5) / sub) / w);
      const v = inset + (1 - 2 * inset) * ((y + (j + 0.5) / sub) / h);
      const at = (c) => (q[0][c] * (1 - u) + q[1][c] * u) * (1 - v) + (q[3][c] * (1 - u) + q[2][c] * u) * v;
      const sx = Math.max(0, Math.min(W - 1, Math.floor(at(0)))), sy = Math.max(0, Math.min(H - 1, Math.floor(at(1))));
      const p = (sy * W + sx) * 4;
      px[o] += data[p]; px[o + 1] += data[p + 1]; px[o + 2] += data[p + 2];
    }
  }
  // Witbalans op de witte rand net buiten de afbeelding.
  const mx = q.reduce((t, p) => t + p[0] / 4, 0), my = q.reduce((t, p) => t + p[1] / 4, 0);
  const rim = [];
  for (const grow of [1.03, 1.045, 1.06]) for (let i = 0; i < 4; i++) for (let t = 0.15; t < 0.9; t += 0.05) {
    const a = q[i], b = q[(i + 1) % 4];
    const x = Math.round(mx + (a[0] + (b[0] - a[0]) * t - mx) * grow), y = Math.round(my + (a[1] + (b[1] - a[1]) * t - my) * grow);
    if (x >= 0 && y >= 0 && x < W && y < H) rim.push((y * W + x) * 4);
  }
  const white = [0, 1, 2].map((c) => (rim.length ? median(rim.map((p) => data[p + c])) : 200) * sub * sub + 1);
  const out = new Uint8Array(px.length);
  for (let i = 0; i < px.length; i++) out[i] = Math.max(0, Math.min(255, (px[i] / white[i % 3]) * 225));
  return out;
}

/** Spreiding in helderheid: een egaal vlak (lucht, weerschijn, rug van een kaart) is geen herkenbare kaart. */
function detail(bytes) {
  let t = 0, q = 0;
  const n = bytes.length / 3;
  for (let i = 0; i < n; i++) { const v = (bytes[i * 3] + bytes[i * 3 + 1] + bytes[i * 3 + 2]) / 3; t += v; q += v * v; }
  return Math.sqrt(Math.max(0, q / n - (t / n) ** 2));
}
const PLAIN = 15;

/** De gedekte stapel: vrijwel helemaal beige of egaal. */
export function isBack(bytes) {
  if (detail(bytes) < PLAIN) return true;
  let beige = 0;
  for (let i = 0; i < bytes.length; i += 3) {
    const r = bytes[i], g = bytes[i + 1], b = bytes[i + 2];
    if (Math.max(r, g, b) > 120 && Math.min(r, g, b) > Math.max(r, g, b) * 0.5 && r >= b) beige++;
  }
  return beige / (bytes.length / 3) > 0.72;
}

// Wanneer twee groepjes stenen een voorstel zijn, en wanneer zeker genoeg om niet te vragen.
// split = hoe duidelijk gescheiden (-1 tot 1), gap = tussenruimte in steenbreedtes,
// Boven 'clear' mag de tussenruimte kleiner zijn dan de ruimte binnen een groepje.
// ratio = die ruimte ten opzichte van de grootste ruimte binnen een groepje.
export const GROUPS = { split: 0.3, clear: 0.55, gap: 0.25, sure: { split: 0.45, gap: 0.7, ratio: 1.6, lead: 0.08 } };

/**
 * Schateiland zonder stenen op de kaart: de veilige stenen liggen als groepje apart van de
 * doodskoppen en de rest. Omdat alle doodskoppen bij elkaar horen, zijn er weinig verdelingen
 * mogelijk; we proberen ze allemaal en nemen de duidelijkste.
 * Geeft { safe: [per steen], sure }, of null als er geen twee groepjes zijn.
 */
export function safeGroup(quads, isSkull) {
  const n = quads.length, mid = quads.map((q) => [0, 1].map((k) => q.reduce((s, p) => s + p[k], 0) / 4));
  const width = quads.map((q) => q.reduce((s, p, i) => s + Math.hypot(p[0] - q[(i + 1) % 4][0], p[1] - q[(i + 1) % 4][1]), 0) / 4).sort((a, b) => a - b)[n >> 1];
  const dist = mid.map((a) => mid.map((b) => Math.hypot(a[0] - b[0], a[1] - b[1]) / width));
  const free = quads.map((_, i) => i).filter((i) => !isSkull[i]);
  if (!free.length || free.length === n) return null;
  // Grootste stap die nodig is om alle stenen van een groepje te verbinden.
  const widest = (g) => {
    const linked = [g[0]], left = g.slice(1);
    let max = 0;
    while (left.length) {
      let best = [Infinity, 0];
      for (const i of linked) left.forEach((j, k) => { if (dist[i][j] < best[0]) best = [dist[i][j], k]; });
      max = Math.max(max, best[0]);
      linked.push(...left.splice(best[1], 1));
    }
    return max;
  };
  const mean = (i, g) => {
    const others = g.filter((j) => j !== i);
    return others.length ? others.reduce((s, j) => s + dist[i][j], 0) / others.length : 1.1;
  };
  let best = null, second = -1;
  for (let bits = 1; bits < 1 << free.length; bits++) {
    const safe = Array(n).fill(false);
    free.forEach((i, k) => { safe[i] = Boolean((bits >> k) & 1); });
    const kept = [], rest = [];
    safe.forEach((v, i) => (v ? kept : rest).push(i));
    let split = 0;
    for (let i = 0; i < n; i++) {
      const own = mean(i, safe[i] ? kept : rest), other = mean(i, safe[i] ? rest : kept);
      split += (other - own) / Math.max(own, other) / n;
    }
    if (!best || split > best.split) { second = best?.split ?? -1; best = { safe, kept, rest, split }; }
    else if (split > second) second = split;
  }
  const { safe, kept, rest, split } = best;
  const gap = Math.min(...kept.flatMap((i) => rest.map((j) => dist[i][j]))) - 1;
  const s = GROUPS.sure, inside = Math.max(widest(kept), widest(rest)) - 1;
  if (split < GROUPS.split || gap < GROUPS.gap || (split < GROUPS.clear && gap < inside + 0.1)) return null;
  // Stenen die elkaar raken hebben ruimte 0; reken daarom met minstens een halve steen.
  const ratio = gap / Math.max(0.5, inside);
  // Alleen doodskoppen apart kan ook betekenen dat de rest gewoon is blijven liggen.
  const sure = rest.some((i) => !isSkull[i]) && split >= s.split && gap >= s.gap && ratio >= s.ratio && split - second > s.lead;
  return { safe, sure };
}

export const encode = (bytes) => btoa(String.fromCharCode(...bytes));
export const decode = (text) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));

/** Lichte vervaging: een paar punten verschuiving mag niet uitmaken. */
function blur(b, w) {
  const h = b.length / 3 / w, out = new Float32Array(b.length);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) for (let c = 0; c < 3; c++) {
    let s = 0, n = 0;
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
      if (x + i < 0 || x + i >= w || y + j < 0 || y + j >= h) continue;
      const k = i && j ? 1 : i || j ? 2 : 4;
      s += k * b[((y + j) * w + x + i) * 3 + c]; n += k;
    }
    out[(y * w + x) * 3 + c] = s / n;
  }
  return out;
}

/** Draait een paar graden, voor als de rand van de steen niet precies gevonden is. */
function tilt(f, w, h, degrees) {
  if (!degrees) return f;
  const out = new Float32Array(f.length), t = (degrees * Math.PI) / 180, c = Math.cos(t), s = Math.sin(t);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const u = x - (w - 1) / 2, v = y - (h - 1) / 2;
    const sx = Math.max(0, Math.min(w - 1, Math.round(u * c - v * s + (w - 1) / 2)));
    const sy = Math.max(0, Math.min(h - 1, Math.round(u * s + v * c + (h - 1) / 2)));
    for (let k = 0; k < 3; k++) out[(y * w + x) * 3 + k] = f[(sy * w + sx) * 3 + k];
  }
  return out;
}

/** Kenmerken: genormaliseerde helderheid en twee kleurverschillen per punt. */
function features(raw, w) {
  const bytes = blur(raw, w);
  const n = bytes.length / 3;
  const f = new Float32Array(bytes.length);
  let mean = 0;
  for (let i = 0; i < n; i++) {
    const r = bytes[i * 3], g = bytes[i * 3 + 1], b = bytes[i * 3 + 2];
    const y = 0.299 * r + 0.587 * g + 0.114 * b;
    f[i * 3] = y; f[i * 3 + 1] = (r - g) / 60; f[i * 3 + 2] = ((r + g) / 2 - b) / 60;
    mean += y / n;
  }
  let sd = 0;
  for (let i = 0; i < n; i++) sd += (f[i * 3] - mean) ** 2 / n;
  sd = Math.max(12, Math.sqrt(sd)); // vlakke stukken niet opblazen tot ruis
  for (let i = 0; i < n; i++) f[i * 3] = (f[i * 3] - mean) / sd;
  return f;
}

function rotate(f, w, h, quarter) {
  if (!quarter) return f;
  const out = new Float32Array(f.length);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const [sx, sy] = quarter === 1 ? [y, w - 1 - x] : quarter === 2 ? [w - 1 - x, h - 1 - y] : [h - 1 - y, x];
    for (let c = 0; c < 3; c++) out[(y * w + x) * 3 + c] = f[(sy * w + sx) * 3 + c];
  }
  return out;
}

/** Verschil tussen twee vlakken: gemiddeld, plus extra gewicht voor de slechtst passende stukken. */
function difference(a, b, w, h, dx, dy, stop) {
  const limit = stop * w * h * 0.8;
  let run = 0;
  const B = 8, cols = w / B, sums = new Float32Array(cols * (h / B)), counts = new Float32Array(sums.length);
  for (let y = Math.max(0, -dy); y < Math.min(h, h - dy); y++) { if (run > limit) return Infinity; for (let x = Math.max(0, -dx); x < Math.min(w, w - dx); x++) {
    const i = (y * w + x) * 3, j = ((y + dy) * w + x + dx) * 3;
    const l = a[i] - b[j], p = a[i + 1] - b[j + 1], q = a[i + 2] - b[j + 2];
    const k = Math.floor(y / B) * cols + Math.floor(x / B);
    const v = Math.min(6, 0.5 * l * l + p * p + q * q);
    sums[k] += v; run += v; counts[k]++;
  } }
  let total = 0, worst = 0;
  for (let k = 0; k < sums.length; k++) { const v = sums[k] / counts[k]; total += v / sums.length; if (v > worst) worst = v; }
  return total > stop ? Infinity : total * 0.7 + worst * 0.3;
}

// ---------- vergelijken ----------

/** Symbool: vervaagde lijnen binnen een cirkel, op gemiddelde 0 en lengte 1. */
const DISC = [];
for (let y = 0; y < M; y++) for (let x = 0; x < M; x++) if (Math.hypot(x - 15.5, y - 15.5) < 15) DISC.push([x, y]);

function shape(bytes, turn = 0) {
  const src = shape.soft(bytes), c = Math.cos(turn), s = Math.sin(turn);
  const f = new Float32Array(DISC.length);
  let mean = 0;
  DISC.forEach(([x, y], i) => {
    const u = x - 15.5, v = y - 15.5;
    const fx = Math.max(0, Math.min(M - 1.01, u * c - v * s + 15.5)), fy = Math.max(0, Math.min(M - 1.01, u * s + v * c + 15.5));
    const x0 = fx | 0, y0 = fy | 0, a = fx - x0, b = fy - y0, p = y0 * M + x0;
    f[i] = (src[p] * (1 - a) + src[p + 1] * a) * (1 - b) + (src[p + M] * (1 - a) + src[p + M + 1] * a) * b;
    mean += f[i] / f.length;
  });
  let len = 0;
  for (let i = 0; i < f.length; i++) { f[i] -= mean; len += f[i] ** 2; }
  len = Math.sqrt(len) || 1;
  for (let i = 0; i < f.length; i++) f[i] /= len;
  return f;
}
shape.soft = (bytes) => {
  const out = new Float32Array(M * M);
  for (let y = 0; y < M; y++) for (let x = 0; x < M; x++) {
    let s = 0, n = 0;
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
      if (x + i < 0 || y + j < 0 || x + i >= M || y + j >= M) continue;
      const k = i && j ? 1 : i || j ? 2 : 4;
      s += k * bytes[(y + j) * M + x + i]; n += k;
    }
    out[y * M + x] = s / n;
  }
  return out;
};

/** Kleurtint van de inkt; zwart ligt in het midden. */
function tint(bytes) {
  const [r, g, b] = bytes.slice(M * M, M * M + 3);
  return [(r - g) / 255, ((r + g) / 2 - b) / 255];
}

const TURNS = Array.from({ length: 48 }, (_, i) => (i * Math.PI) / 24);

/** Bereidt opgeslagen voorbeelden voor: [{ label, … }] van één soort. */
export const prepare = (samples, kind) => samples.filter((s) => s.kind === kind)
  .map((s) => ({ label: s.label, bytes: decode(s.data) }))
  .filter((s) => s.bytes.length === (kind === 'die' ? DIE_BYTES : CARD.w * CARD.h * 3))
  .filter((s) => kind === 'die' || detail(s.bytes) >= PLAIN) // een mislukt voorbeeld lijkt op alles
  .map(({ label, bytes }) => (kind === 'die' ? { label, f: shape(bytes), tint: tint(bytes) } : { label, f: features(bytes, CARD.w) }));

/**
 * Zoekt het best passende voorbeeld. label is null als niets genoeg lijkt;
 * sure is false als een ander symbool er bijna net zo goed op lijkt.
 */
export function classify(bytes, prepared, kind) {
  const best = {};
  if (kind === 'die') {
    const turned = TURNS.map((t) => shape(bytes, t)), own = tint(bytes);
    for (const s of prepared) {
      let like = 0;
      for (const t of turned) { let dot = 0; for (let i = 0; i < t.length; i++) dot += t[i] * s.f[i]; if (dot > like) like = dot; }
      const d = 1 - like + 1.2 * Math.hypot(own[0] - s.tint[0], own[1] - s.tint[1]);
      best[s.label] = Math.min(best[s.label] ?? Infinity, d);
    }
  } else {
    const { w, h } = CARD, base = features(bytes, w);
    const turns = [0, 2].flatMap((q) => [0, -4, 4].map((deg) => tilt(rotate(base, w, h, q), w, h, deg)));
    let top = Infinity; // veel slechter dan de beste hoeft niet precies
    for (const s of prepared) {
      let d = Math.min(3, top * 2);
      for (const t of turns) for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++)
        d = Math.min(d, difference(t, s.f, w, h, dx, dy, d * 1.5));
      best[s.label] = Math.min(best[s.label] ?? Infinity, d);
      top = Math.min(top, d);
    }
  }
  const [first, second] = Object.entries(best).sort((a, b) => a[1] - b[1]);
  const { max, sure } = LIMITS[kind];
  if (!first || first[1] > max) return { label: null, sure: false, distance: first?.[1] ?? Infinity, near: first?.[0], all: best };
  return { label: first[0], sure: first[1] < sure && (!second || first[1] < second[1] * 0.75), distance: first[1], second: second?.[1], all: best };
}
export const LIMITS = { die: { max: 0.22, sure: 0.15 }, card: { max: 0.6, sure: 0.4 } };

/** Leest een steen en benoemt hem. Is dat niet meteen zeker, dan ook met de andere grenzen voor inkt. */
export function nameDie(img, quad, close, prepared) {
  let best = null;
  for (const limit of new Set([close || 0, 0, ...INK])) {
    const read = readDie(img, quad, undefined, limit);
    if (!read) continue;
    const r = classify(read.bytes, prepared, 'die');
    const sure = r.sure && !read.unclear;
    if (!best || (sure && !best.sure) || (sure === best.sure && r.distance < best.distance)) best = { ...r, bytes: read.bytes, sure };
    if (sure) break;
  }
  return best;
}

// Sabels bovenaan een zeeslagkaart, in kaartpunten (32 breed): afstand tussen twee sabels en breedte van één.
const SABER = { step: 6.3, wide: 4.6, sure: { fit: 0.6, lead: 0.35, light: 14 } };

// Zeeslagkaart rechtop: verschil in lichtheid tussen regel y en de regel er recht tegenover (zeilen donker, horizon licht).
const UPRIGHT = [30, 22, 22, 28, 23, 19, -4, -24, -27, -17, -17, -24, -21, -14, -17, -21, -29, -32, -25, -9, -6, -8, -4, 2];

/**
 * Telt de witte sabels op een zeeslagkaart (2, 3 of 4 naast elkaar, gecentreerd).
 * De zeilen en de horizon wijzen de bovenkant aan; daar staan de sabels.
 * Geeft { count, sure }; bij weerschijn of een scheve uitsnede is sure false.
 */
export function countSabers(bytes) {
  const { w, h } = CARD, none = { count: null, sure: false };
  const get = (x, y, c, flip) => bytes[(flip ? (h - 1 - y) * w + (w - 1 - x) : y * w + x) * 3 + c];
  // Boven of onder: vergelijk de lichtheid van elke regel met die van de regel er recht tegenover.
  const level = Array.from({ length: h }, (_, y) => { let s = 0; for (let x = 4; x < 28; x++) s += get(x, y, 0, false); return s; });
  const skew = UPRIGHT.map((_, y) => level[y] - level[h - 1 - y]);
  const like = skew.reduce((s, v, y) => s + v * UPRIGHT[y], 0) / (Math.hypot(...skew) * Math.hypot(...UPRIGHT) + 1e-6);
  if (Math.abs(like) < 0.6) return none;
  const flip = like < 0;

  // Per aantal: hoe goed past een rij van zoveel witte blokken op een vloeiend verlopende lucht?
  const best = {};
  for (let top = 0; top <= 3; top++) {
    const line = Array.from({ length: w }, (_, x) => { let s = 0; for (let y = top; y < top + 5; y++) s += get(x, y, 0, flip); return s / 5; });
    for (const count of [2, 3, 4]) for (const k of [0.95, 1, 1.05]) for (let mid = 14; mid <= 17.5; mid += 0.5) {
      const row = line.map((_, x) => {
        let v = 0;
        for (let i = 0; i < count; i++) v = Math.max(v, Math.min(1, Math.max(0, SABER.wide / 2 + 0.5 - Math.abs(x - mid - (i - (count - 1) / 2) * SABER.step * k))));
        return v;
      });
      const r = fitRow(line, row);
      if (r.light > 0 && (!best[count] || r.fit > best[count].fit)) best[count] = r;
    }
  }
  const [first, second] = Object.entries(best).sort((a, b) => b[1].fit - a[1].fit);
  if (!first) return none;
  const { fit, lead, light } = SABER.sure;
  return { count: Number(first[0]), fit: first[1].fit, light: first[1].light, lead: first[1].fit - (second?.[1].fit ?? 0),
    sure: first[1].fit >= fit && first[1].light >= light && first[1].fit - (second?.[1].fit ?? 0) >= lead };
}

/** Deel van de variatie dat de rij verklaart, nadat een vloeiend verloop (kwadratisch) uit beide is gehaald. */
function fitRow(line, row) {
  const n = line.length, basis = [];
  const project = (v) => { for (const b of basis) { const d = v.reduce((s, x, i) => s + x * b[i], 0); v = v.map((x, i) => x - d * b[i]); } return v; };
  for (const p of [0, 1, 2]) {
    const v = project(line.map((_, i) => ((i - (n - 1) / 2) / n) ** p)), len = Math.hypot(...v);
    basis.push(v.map((x) => x / len));
  }
  const a = project([...line]), b = project([...row]);
  const ab = a.reduce((s, x, i) => s + x * b[i], 0), aa = a.reduce((s, x) => s + x * x, 0), bb = b.reduce((s, x) => s + x * x, 0);
  return { fit: (ab * ab) / (aa * bb + 1e-6), light: ab / (bb + 1e-6) };
}

const FAINT = 1.2;
const isShip = (label) => /^ship\d$/.test(label || '');

/**
 * Benoemt een kaart. De drie zeeslagkaarten hebben dezelfde tekening; daar beslist het aantal sabels.
 * ship: true betekent: wel een zeeslagkaart, maar het aantal is niet zeker.
 */
export function nameCard(bytes, prepared) {
  const r = classify(bytes, prepared, 'card');
  // Bij weerschijn past de tekening minder goed; een duidelijke rij sabels geeft dan de doorslag.
  if (!isShip(r.label) && !(isShip(r.near) && r.distance < FAINT)) return r;
  const other = Math.min(Infinity, ...Object.entries(r.all).filter(([l]) => !isShip(l)).map(([, d]) => d));
  const n = countSabers(bytes);
  if (!n.sure) return r.label ? { ...r, label: null, sure: false, ship: true } : r;
  return { ...r, label: `ship${n.count}`, sure: r.distance < other * 0.75 }; // een duidelijke rij sabels is zelf al bewijs
}
