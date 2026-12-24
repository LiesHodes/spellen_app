// Beeldherkenning zonder AI: stenen en kaart zoeken op een effen ondergrond en
// ze vergelijken met eerder aangewezen voorbeelden. Alles gebeurt op het toestel.
// Een beeld is { data: RGBA, width, height }, zoals ImageData.

const DIE = { w: 24, h: 24 };
const CARD = { w: 32, h: 48 };
const sizeOf = (kind) => (kind === 'card' ? CARD : DIE);

// ---------- stenen en kaart vinden ----------

/** Ondergrond: meest voorkomende kleur, met een lineair verloop voor het licht. */
function background(ch, w, h) {
  const n = w * h;
  const bins = new Map();
  for (let i = 0; i < n; i += 3) {
    const k = ((ch[0][i] >> 4) << 8) | (((ch[1][i] + 128) >> 4) << 4) | ((ch[2][i] + 128) >> 4);
    bins.set(k, (bins.get(k) || 0) + 1);
  }
  const k = [...bins].reduce((a, b) => (b[1] > a[1] ? b : a))[0];
  let model = [[((k >> 8) << 4) + 8, 0, 0], [(((k >> 4) & 15) << 4) - 120, 0, 0], [((k & 15) << 4) - 120, 0, 0]];
  let limit = 45;
  let spread = 10;
  for (let round = 0; round < 5; round++) {
    // Kleinste kwadraten op [1, x, y] over de punten die bij de ondergrond passen.
    let s = 0, sx = 0, sy = 0, sxx = 0, sxy = 0, syy = 0;
    const r = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
    let dev = 0;
    for (let y = 1; y < h; y += 3) for (let x = 1; x < w; x += 3) {
      const i = y * w + x, u = x / w - 0.5, v = y / h - 0.5;
      const d = [0, 1, 2].map((c) => ch[c][i] - model[c][0] - model[c][1] * u - model[c][2] * v);
      const dist = Math.hypot(...d);
      if (dist > limit) continue;
      dev += dist; s++; sx += u; sy += v; sxx += u * u; sxy += u * v; syy += v * v;
      for (let c = 0; c < 3; c++) { r[c][0] += ch[c][i]; r[c][1] += ch[c][i] * u; r[c][2] += ch[c][i] * v; }
    }
    if (s < 50) break;
    const det = s * (sxx * syy - sxy * sxy) - sx * (sx * syy - sxy * sy) + sy * (sx * sxy - sxx * sy);
    if (Math.abs(det) < 1e-6) break;
    model = r.map(([a, b, c]) => [
      (a * (sxx * syy - sxy * sxy) - sx * (b * syy - sxy * c) + sy * (b * sxy - sxx * c)) / det,
      (s * (b * syy - c * sxy) - a * (sx * syy - sxy * sy) + sy * (sx * c - b * sy)) / det,
      (s * (sxx * c - sxy * b) - sx * (sx * c - b * sy) + a * (sx * sxy - sxx * sy)) / det,
    ]);
    spread = dev / s;
    limit = Math.max(24, spread * 3.2);
  }
  return { model, limit: Math.min(60, limit) };
}

function grow(mask, w, h, r, value) {
  // Dilatie (value 1) of erosie (value 0), eerst horizontaal en dan verticaal.
  let src = mask;
  for (const [step, len, lines, next] of [[1, w, h, w], [w, h, w, 1]]) {
    const out = src.slice();
    for (let l = 0; l < lines; l++) for (let p = 0; p < len; p++) {
      const i = l * next + p * step;
      if (src[i] !== value) continue;
      for (let d = 1; d <= r; d++) { if (p >= d) out[i - d * step] = value; if (p + d < len) out[i + d * step] = value; }
    }
    src = out;
  }
  return src;
}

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

/** Zoekt losse stenen en de kaart. Geeft vierhoeken in pixels van img. */
export function detect(img) {
  const { data, width: w, height: h } = img;
  const n = w * h;
  const ch = [new Int16Array(n), new Int16Array(n), new Int16Array(n)];
  for (let i = 0, p = 0; i < n; i++, p += 4) {
    const r = data[p], g = data[p + 1], b = data[p + 2];
    const y = 0.299 * r + 0.587 * g + 0.114 * b;
    ch[0][i] = y; ch[1][i] = 0.564 * (b - y) * 1.5; ch[2][i] = 0.713 * (r - y) * 1.5;
  }
  const { model: m, limit } = background(ch, w, h);
  let mask = new Uint8Array(n);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x, u = x / w - 0.5, v = y / h - 0.5;
    const base = m[0][0] + m[0][1] * u + m[0][2] * v;
    const dy = ch[0][i] - base;
    const d1 = ch[1][i] - m[1][0] - m[1][1] * u - m[1][2] * v;
    const d2 = ch[2][i] - m[2][0] - m[2][1] * u - m[2][2] * v;
    // Schaduw: donkerder, maar met bijna dezelfde kleur.
    const shadow = dy < 0 && ch[0][i] > base * 0.4 && Math.hypot(d1, d2) < 14 + 0.12 * -dy;
    if (!shadow && Math.hypot(dy, d1, d2) > limit) mask[i] = 1;
  }
  const r = Math.max(1, Math.round(Math.max(w, h) / 320));
  mask = grow(grow(mask, w, h, r, 1), w, h, r, 0);

  // Gaten vullen: alles wat niet vanaf de rand bereikbaar is hoort bij een voorwerp.
  const stack = [];
  const outside = new Uint8Array(n);
  const visit = (i) => { if (!mask[i] && !outside[i]) { outside[i] = 1; stack.push(i); } };
  for (let x = 0; x < w; x++) { visit(x); visit(n - w + x); }
  for (let y = 0; y < h; y++) { visit(y * w); visit(y * w + w - 1); }
  while (stack.length) {
    const i = stack.pop(), x = i % w;
    if (x) visit(i - 1); if (x < w - 1) visit(i + 1); if (i >= w) visit(i - w); if (i < n - w) visit(i + w);
  }
  for (let i = 0; i < n; i++) mask[i] = outside[i] ? 0 : 1;
  mask = grow(grow(mask, w, h, r * 2, 0), w, h, r * 2, 1);

  // Aaneengesloten vlakken.
  const found = [];
  for (let start = 0; start < n; start++) {
    if (!mask[start]) continue;
    let area = 0, edge = 0;
    const border = [];
    mask[start] = 0; stack.push(start);
    const seen = [];
    while (stack.length) {
      const i = stack.pop(), x = i % w, y = (i - x) / w;
      area++; seen.push(i);
      if (!x || !y || x === w - 1 || y === h - 1) edge++;
      if (x && mask[i - 1]) { mask[i - 1] = 0; stack.push(i - 1); }
      if (x < w - 1 && mask[i + 1]) { mask[i + 1] = 0; stack.push(i + 1); }
      if (y && mask[i - w]) { mask[i - w] = 0; stack.push(i - w); }
      if (y < h - 1 && mask[i + w]) { mask[i + w] = 0; stack.push(i + w); }
    }
    if (area < n * 0.0008 || edge > 3) continue;
    // Per regel alleen de uitersten: genoeg voor de omtrek.
    const rows = new Map();
    for (const i of seen) {
      const x = i % w, y = (i - x) / w, e = rows.get(y);
      if (!e) rows.set(y, [x, x]); else { if (x < e[0]) e[0] = x; if (x > e[1]) e[1] = x; }
    }
    for (const [y, [a, b]] of rows) border.push([a, y], [b + 1, y], [a, y + 1], [b + 1, y + 1]);
    const outline = hull(border);
    const rect = minRect(outline);
    if (rect && area / rect.area > 0.72) found.push({ ...rect, area, outline });
  }

  // De grootste rechthoek is de kaart als hij veel groter is dan de stenen.
  const squares = found.filter((f) => f.long / f.short < 1.35);
  if (!squares.length) return { dice: [], card: null };
  squares.sort((a, b) => a.area - b.area);
  // Typische steen: de maat met de meeste soortgenoten.
  const like = (a, b) => a.area < b.area * 1.7 && a.area > b.area / 1.7;
  const typical = squares.reduce((a, b) => (squares.filter((x) => like(x, b)).length > squares.filter((x) => like(x, a)).length ? b : a));
  const card = found.filter((f) => f.area > typical.area * 5 && f.long / f.short > 1.15 && f.long / f.short < 2)
    .sort((a, b) => b.area - a.area)[0];

  const dice = [];
  for (const f of found) {
    if (f === card) continue;
    if (f.long / f.short < 1.35 && like(f, typical)) { dice.push(f); continue; }
    // Stenen die in een rij tegen elkaar liggen.
    const k = Math.round(f.long / f.short);
    if (k < 2 || k > 4 || f.area / k > typical.area * 1.4 || f.area / k < typical.area / 1.4) continue;
    for (let i = 0; i < k; i++) {
      const o = ((i + 0.5) / k - 0.5) * f.long;
      dice.push({ cx: f.cx + o * Math.cos(f.angle), cy: f.cy + o * Math.sin(f.angle), long: f.long / k, short: f.short, angle: f.angle });
    }
  }
  dice.sort((a, b) => a.cy - b.cy || a.cx - b.cx);
  return { dice: dice.map(corners), card: card ? cardCorners(card, card.outline) : null };
}

// ---------- vergelijken ----------

/** Zet een vierhoek recht en egaliseert het licht. Geeft bytes: w × h × 3. */
export function patch(img, quad, kind) {
  const { w, h } = sizeOf(kind);
  const { data, width: W, height: H } = img;
  // Kaart rechtop: de lange zijde wordt de hoogte.
  const q = kind === 'card' ? [quad[1], quad[2], quad[3], quad[0]] : quad;
  const inset = kind === 'card' ? 0.03 : 0.1;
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
  // Witbalans: het lichte deel van het vlak wordt neutraal, zodat lamplicht minder uitmaakt.
  const out = new Uint8Array(px.length);
  const lum = [];
  for (let i = 0; i < px.length; i += 3) lum.push([px[i] + px[i + 1] + px[i + 2], i]);
  lum.sort((a, b) => b[0] - a[0]);
  const top = lum.slice(Math.floor(lum.length * 0.03), Math.ceil(lum.length * 0.25));
  const white = [0, 1, 2].map((c) => top.reduce((s, [, i]) => s + px[i + c], 0) / top.length || 1);
  for (let i = 0; i < px.length; i++) out[i] = Math.max(0, Math.min(255, (px[i] / white[i % 3]) * 215));
  return out;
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
  const B = 8, cols = w / B, sums = new Float32Array(cols * (h / B)), counts = new Float32Array(sums.length);
  for (let y = Math.max(0, -dy); y < Math.min(h, h - dy); y++) for (let x = Math.max(0, -dx); x < Math.min(w, w - dx); x++) {
    const i = (y * w + x) * 3, j = ((y + dy) * w + x + dx) * 3;
    const l = a[i] - b[j], p = a[i + 1] - b[j + 1], q = a[i + 2] - b[j + 2];
    const k = Math.floor(y / B) * cols + Math.floor(x / B);
    sums[k] += Math.min(6, 0.5 * l * l + p * p + q * q); counts[k]++;
  }
  let total = 0, worst = 0;
  for (let k = 0; k < sums.length; k++) { const v = sums[k] / counts[k]; total += v / sums.length; if (v > worst) worst = v; }
  return total > stop ? Infinity : total * 0.7 + worst * 0.3;
}

/** Bereidt opgeslagen voorbeelden voor: [{ label, data }] van één soort. */
export const prepare = (samples, kind) => samples.filter((s) => s.kind === kind)
  .map((s) => ({ label: s.label, f: features(decode(s.data), sizeOf(kind).w) }));

/**
 * Zoekt het best passende voorbeeld. label is null als niets genoeg lijkt;
 * sure is false als een ander symbool er bijna net zo goed op lijkt.
 */
export function classify(bytes, prepared, kind) {
  const { w, h } = sizeOf(kind);
  const base = features(bytes, w);
  const turns = (kind === 'card' ? [0, 2] : [0, 1, 2, 3])
    .flatMap((q) => [0, -8, 8].map((deg) => tilt(rotate(base, w, h, q), w, h, deg)));
  const best = {};
  for (const s of prepared) {
    let d = Infinity;
    for (const t of turns) for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++)
      d = Math.min(d, difference(t, s.f, w, h, dx, dy, d * 1.5));
    best[s.label] = Math.min(best[s.label] ?? Infinity, d);
  }
  const [first, second] = Object.entries(best).sort((a, b) => a[1] - b[1]);
  if (!first || first[1] > MAX_DISTANCE) return { label: null, sure: false, distance: first?.[1] ?? Infinity };
  return { label: first[0], sure: first[1] < SURE_DISTANCE && (!second || first[1] < second[1] * 0.75), distance: first[1], second: second?.[1] };
}
export const MAX_DISTANCE = 0.6;
export const SURE_DISTANCE = 0.4;
