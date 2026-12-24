import { DIGITS, PER, SCALE } from './digits.js';
import { LETTERS, PER as LETTER_PER, SCALE as LETTER_SCALE } from './letters.js';

// Leest een foto van een scoreblad: papier zoeken, rechtzetten, lijnen en kolommen vinden, en de
// cijfers vergelijken met voorbeelden (digits.js). Alles gebeurt op het toestel zelf.

// ---------- cijfers ----------
const BOX = 20, PAD = 3, SIDE = BOX + PAD * 2, CELLS = 5, DIRS = 8;
export const FEATURE = CELLS * CELLS * DIRS + 1;

/** Kenmerken van een cijfer: in welke richting lopen de randen, per vakje. mask: 0–1 per punt. */
export function strokes(mask, w, h) {
  let x0 = w, x1 = -1, y0 = h, y1 = -1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (mask[y * w + x] > 0.4) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  if (x1 < x0) return null;
  const bw = x1 - x0 + 1, bh = y1 - y0 + 1, k = Math.max(bw, bh) / BOX;
  const g = new Float32Array(SIDE * SIDE), n = Math.max(1, Math.ceil(k));
  const ox = (BOX - bw / k) / 2, oy = (BOX - bh / k) / 2;
  for (let y = 0; y < SIDE; y++) for (let x = 0; x < SIDE; x++) {
    let s = 0;
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const u = Math.floor(x0 + (x - PAD - ox + (i + 0.5) / n) * k), v = Math.floor(y0 + (y - PAD - oy + (j + 0.5) / n) * k);
      if (u >= x0 && v >= y0 && u <= x1 && v <= y1) s += mask[v * w + u];
    }
    g[y * SIDE + x] = s / (n * n);
  }
  // Vervagen maakt de dikte van de pen minder belangrijk.
  let b = g;
  for (let r = 0; r < 2; r++) {
    const o = new Float32Array(g.length);
    for (let y = 1; y < SIDE - 1; y++) for (let x = 1; x < SIDE - 1; x++) {
      const i = y * SIDE + x;
      o[i] = (4 * b[i] + 2 * (b[i - 1] + b[i + 1] + b[i - SIDE] + b[i + SIDE]) + b[i - SIDE - 1] + b[i - SIDE + 1] + b[i + SIDE - 1] + b[i + SIDE + 1]) / 16;
    }
    b = o;
  }
  const f = new Float32Array(FEATURE), size = SIDE / CELLS;
  for (let y = 1; y < SIDE - 1; y++) for (let x = 1; x < SIDE - 1; x++) {
    const i = y * SIDE + x, dx = b[i + 1] - b[i - 1], dy = b[i + SIDE] - b[i - SIDE], m = Math.hypot(dx, dy);
    if (m < 0.02) continue;
    const a = ((Math.atan2(dy, dx) / (2 * Math.PI) + 1) % 1) * DIRS, a0 = Math.floor(a) % DIRS, ta = a - Math.floor(a);
    const cx = (x + 0.5) / size - 0.5, cy = (y + 0.5) / size - 0.5, ix = Math.floor(cx), iy = Math.floor(cy), tx = cx - ix, ty = cy - iy;
    for (const [jx, wx] of [[ix, 1 - tx], [ix + 1, tx]]) for (const [jy, wy] of [[iy, 1 - ty], [iy + 1, ty]]) {
      if (jx < 0 || jy < 0 || jx >= CELLS || jy >= CELLS) continue;
      const c = (jy * CELLS + jx) * DIRS;
      f[c + a0] += m * wx * wy * (1 - ta); f[c + (a0 + 1) % DIRS] += m * wx * wy * ta;
    }
  }
  let sum = 1e-6;
  for (const v of f) sum += v;
  for (let i = 0; i < FEATURE - 1; i++) f[i] = Math.sqrt(f[i] / sum); // lengte 1, minder nadruk op dikke randen
  f[FEATURE - 1] = 0.35 * Math.min(1.5, bw / bh);
  return f;
}

// ---------- papier zoeken en rechtzetten ----------
/** Verkleinde kopie met de laagste kleurwaarde per punt: papier is licht in alle kleuren, een tafelkleed niet. */
function shrink({ data, width, height }, max) {
  const k = Math.max(1, Math.max(width, height) / max), w = Math.floor(width / k), h = Math.floor(height / k), v = new Float32Array(w * h);
  const n = Math.max(1, Math.round(k));
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let s = 0;
    for (let j = 0; j < n; j += 2) for (let i = 0; i < n; i += 2) {
      const p = (Math.min(height - 1, Math.floor(y * k) + j) * width + Math.min(width - 1, Math.floor(x * k) + i)) * 4;
      s += Math.min(data[p] * 0.8, data[p + 1], data[p + 2] * 1.25);
    }
    v[y * w + x] = s / Math.ceil(n / 2) ** 2;
  }
  return { v, w, h, k };
}
function otsu(v) {
  const hist = new Array(256).fill(0);
  for (const x of v) hist[Math.max(0, Math.min(255, Math.round(x)))]++;
  let sum = 0, sb = 0, wb = 0, best = 0, at = 128;
  hist.forEach((n, i) => { sum += n * i; });
  for (let i = 0; i < 256; i++) {
    wb += hist[i]; sb += hist[i] * i;
    const wf = v.length - wb;
    if (!wb || !wf) continue;
    const d = wb * wf * (sb / wb - (sum - sb) / wf) ** 2;
    if (d > best) { best = d; at = i; }
  }
  return at;
}
/** Samenhangende vlekken in een 0/1-beeld. */
function blobs(on, w, h) {
  const seen = new Uint8Array(w * h), out = [], stack = [];
  for (let s = 0; s < on.length; s++) {
    if (!on[s] || seen[s]) continue;
    const px = [];
    let x0 = w, x1 = 0, y0 = h, y1 = 0;
    seen[s] = 1; stack.push(s);
    while (stack.length) {
      const i = stack.pop(), x = i % w, y = (i - x) / w;
      px.push(i);
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      for (let j = Math.max(0, y - 1); j <= Math.min(h - 1, y + 1); j++) for (let k = Math.max(0, x - 1); k <= Math.min(w - 1, x + 1); k++) {
        const t = j * w + k;
        if (on[t] && !seen[t]) { seen[t] = 1; stack.push(t); }
      }
    }
    out.push({ px, x0, x1: x1 + 1, y0, y1: y1 + 1 });
  }
  return out;
}
const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
function hull(points) {
  const p = points.sort((a, b) => a[0] - b[0] || a[1] - b[1]), half = (l) => {
    const o = [];
    for (const q of l) { while (o.length > 1 && cross(o.at(-2), o.at(-1), q) <= 0) o.pop(); o.push(q); }
    o.pop();
    return o;
  };
  return [...half(p), ...half([...p].reverse())];
}
/** Grootste vierhoek binnen een bolle omtrek: de hoeken van het blaadje. */
function quadIn(h) {
  let best = [0];
  const n = h.length;
  for (let a = 0; a < n; a++) for (let c = a + 2; c < n; c++) {
    let b = [0], d = [0];
    for (let i = a + 1; i < c; i++) { const s = Math.abs(cross(h[a], h[c], h[i])); if (s > b[0]) b = [s, i]; }
    for (let i = c + 1; i < a + n; i++) { const s = Math.abs(cross(h[a], h[c], h[i % n])); if (s > d[0]) d = [s, i % n]; }
    if (b[0] + d[0] > best[0] && b[0] && d[0]) best = [b[0] + d[0], a, b[1], c, d[1]];
  }
  return best[0] ? { area: best[0] / 2, quad: best.slice(1).map((i) => h[i]) } : null;
}
/** Alle blaadjes op de foto, als vierhoeken (met de klok mee), van links naar rechts. */
export function findPapers(img) {
  const { v, w, h, k } = shrink(img, 420), t = otsu(v);
  let on = Uint8Array.from(v, (x) => (x > t ? 1 : 0));
  const thin = new Uint8Array(on.length); // losmaken wat net tegen elkaar ligt
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) { const i = y * w + x; thin[i] = on[i] & on[i - 1] & on[i + 1] & on[i - w] & on[i + w]; }
  on = thin;
  const found = [];
  for (const b of blobs(on, w, h)) {
    if (b.px.length < w * h * 0.025) continue;
    const rows = new Map();
    for (const i of b.px) { const x = i % w, y = (i - x) / w, r = rows.get(y); if (!r) rows.set(y, [x, x]); else { r[0] = Math.min(r[0], x); r[1] = Math.max(r[1], x); } }
    const q = quadIn(hull([...rows].flatMap(([y, [l, r]]) => [[l, y], [r, y]])));
    if (!q || b.px.length < q.area * 0.7) continue;
    const mx = q.quad.reduce((s, p) => s + p[0] / 4, 0), my = q.quad.reduce((s, p) => s + p[1] / 4, 0);
    found.push({ area: q.area, quad: q.quad.map(([x, y]) => [(x + 0.5 + (x - mx) * 0.03) * k, (y + 0.5 + (y - my) * 0.03) * k]) });
  }
  const big = Math.max(0, ...found.map((f) => f.area));
  const list = found.filter((f) => f.area > big * 0.2).map((f) => f.quad);
  if (!list.length) { const { width: W, height: H } = img; return [[[0, 0], [W, 0], [W, H], [0, H]]]; }
  return list.sort((a, b) => a[0][0] + a[2][0] - b[0][0] - b[2][0]);
}

/** Zet een vierhoek recht (met perspectief). Geeft een gewoon beeld { data, width, height }. */
export function flatten(img, quad, long = 1400) {
  // Begin linksboven, met de klok mee.
  let q = cross(quad[0], quad[1], quad[2]) < 0 ? [...quad].reverse() : [...quad];
  const s = q.map((p, i) => [p[0] + p[1], i]).sort((a, b) => a[0] - b[0])[0][1];
  q = [0, 1, 2, 3].map((i) => q[(s + i) % 4]);
  const len = (a, b) => Math.hypot(q[a][0] - q[b][0], q[a][1] - q[b][1]);
  const bw = (len(0, 1) + len(2, 3)) / 2, bh = (len(1, 2) + len(3, 0)) / 2, k = long / Math.max(bw, bh);
  const w = Math.round(bw * k), h = Math.round(bh * k), out = new Uint8ClampedArray(w * h * 4);
  // Projectie van het eenheidsvierkant naar de vierhoek.
  const [[x0, y0], [x1, y1], [x2, y2], [x3, y3]] = q;
  const dx1 = x1 - x2, dx2 = x3 - x2, dx3 = x0 - x1 + x2 - x3, dy1 = y1 - y2, dy2 = y3 - y2, dy3 = y0 - y1 + y2 - y3, den = dx1 * dy2 - dx2 * dy1;
  const g = (dx3 * dy2 - dx2 * dy3) / den, m = (dx1 * dy3 - dx3 * dy1) / den;
  const a = x1 - x0 + g * x1, b = x3 - x0 + m * x3, d = y1 - y0 + g * y1, e = y3 - y0 + m * y3;
  const { data, width, height } = img;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const u = (x + 0.5) / w, v = (y + 0.5) / h, z = g * u + m * v + 1;
    const X = Math.max(0, Math.min(width - 1.01, (a * u + b * v + x0) / z - 0.5)), Y = Math.max(0, Math.min(height - 1.01, (d * u + e * v + y0) / z - 0.5));
    const ix = Math.floor(X), iy = Math.floor(Y), tx = X - ix, ty = Y - iy, p = (iy * width + ix) * 4, o = (y * w + x) * 4;
    for (let c = 0; c < 3; c++) out[o + c] = (data[p + c] * (1 - tx) + data[p + 4 + c] * tx) * (1 - ty) + (data[p + width * 4 + c] * (1 - tx) + data[p + width * 4 + 4 + c] * tx) * ty;
    out[o + 3] = 255;
  }
  return { data: out, width: w, height: h };
}
/** Kwartslagen met de klok mee. */
export function turn({ data, width, height }, quarter) {
  const r = ((quarter % 4) + 4) % 4;
  if (!r) return { data, width, height };
  const w = r % 2 ? height : width, h = r % 2 ? width : height, s = new Uint32Array(data.buffer, data.byteOffset, width * height), o = new Uint32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const [u, v] = r === 1 ? [y, height - 1 - x] : r === 2 ? [width - 1 - x, height - 1 - y] : [width - 1 - y, x];
    o[y * w + x] = s[v * width + u];
  }
  return { data: new Uint8ClampedArray(o.buffer), width: w, height: h };
}

/** Pen op papier: donkerder dan het papier eromheen, ongeacht schaduw of geel licht. 0 = papier, 1 = inkt. */
export function ink({ data, width: w, height: h }) {
  const B = 24, gw = Math.ceil(w / B) + 1, gh = Math.ceil(h / B) + 1, grid = new Float32Array(gw * gh), v = new Float32Array(w * h);
  for (let i = 0; i < v.length; i++) v[i] = data[i * 4] * 0.7 + data[i * 4 + 1] * 0.3; // blauwe pen valt op in rood
  for (let j = 0; j < gh; j++) for (let i = 0; i < gw; i++) {
    const l = [];
    for (let y = Math.max(0, (j - 1) * B); y < Math.min(h, (j + 1) * B); y += 3) for (let x = Math.max(0, (i - 1) * B); x < Math.min(w, (i + 1) * B); x += 3) l.push(v[y * w + x]);
    l.sort((a, b) => a - b);
    grid[j * gw + i] = l.length ? l[Math.floor(l.length * 0.75)] : 255;
  }
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const X = x / B, Y = y / B, i = Math.floor(X), j = Math.floor(Y), tx = X - i, ty = Y - j;
    const bg = (grid[j * gw + i] * (1 - tx) + grid[j * gw + i + 1] * tx) * (1 - ty) + (grid[(j + 1) * gw + i] * (1 - tx) + grid[(j + 1) * gw + i + 1] * tx) * ty;
    out[y * w + x] = Math.max(0, Math.min(1, (0.88 - v[y * w + x] / Math.max(20, bg)) / 0.3));
  }
  return out;
}

// ---------- lijnen en kolommen ----------
/**
 * Getrokken lijnen van rand tot rand, ook als het papier bol staat: het pad met de meeste inkt van boven
 * naar beneden (of van links naar rechts bij across). Geeft [{ at: plek per punt, mid: 0–1, cover }].
 */
function lines(mask, w, h, across) {
  const S = 4, L = Math.floor((across ? w : h) / S), W = Math.floor((across ? h : w) / S), v = new Float32Array(L * W);
  for (let i = 0; i < L; i++) for (let j = 0; j < W; j++) {
    let m = 0;
    for (let a = 0; a < S; a += 1) { let r = 0; for (let b = 0; b < S; b++) { const x = across ? i * S + a : j * S + b, y = across ? j * S + b : i * S + a; r = Math.max(r, mask[y * w + x]); } m += r; }
    v[i * W + j] = m / S;
  }
  const out = [], edge = Math.ceil(W * 0.035), from = Math.floor(L * 0.04), to = Math.floor(L * 0.96);
  for (let round = 0; round < 10; round++) {
    let row = new Float32Array(W);
    const back = new Int8Array(L * W);
    for (let i = from; i < to; i++) {
      const next = new Float32Array(W);
      for (let j = edge; j < W - edge; j++) {
        let b = row[j], d = 0;
        if (row[j - 1] - 0.35 > b) { b = row[j - 1] - 0.35; d = -1; }
        if (row[j + 1] - 0.35 > b) { b = row[j + 1] - 0.35; d = 1; }
        next[j] = b + v[i * W + j]; back[i * W + j] = d;
      }
      row = next;
    }
    let j = edge;
    for (let k = edge; k < W - edge; k++) if (row[k] > row[j]) j = k;
    const cover = row[j] / (to - from), at = new Array(L);
    if (cover < 0.62) break;
    for (let i = L - 1; i >= 0; i--) { at[i] = j; if (i >= from && i < to) j += back[i * W + j]; }
    // Een lijn is recht: waar het pad een letterpoot volgt in plaats van een vage lijn, telt de rechte.
    let use = at.map((_, i) => i).slice(from, to), fit = (i) => at[i];
    for (let k = 0; k < 4; k++) {
      const mi = use.reduce((a, i) => a + i, 0) / use.length, mj = use.reduce((a, i) => a + at[i], 0) / use.length;
      const b = use.reduce((a, i) => a + (i - mi) * (at[i] - mj), 0) / use.reduce((a, i) => a + (i - mi) ** 2, 1e-6);
      fit = (i) => mj + b * (i - mi);
      const near = use.filter((i) => Math.abs(at[i] - fit(i)) < W * (0.03 - k * 0.006));
      if (near.length < at.length * 0.5) break;
      use = near;
    }
    for (let i = 0; i < L; i++) if (Math.abs(at[i] - fit(i)) > W * 0.016) at[i] = Math.max(0, Math.min(W - 1, fit(i)));
    out.push({ at: at.map((x) => (x + 0.5) * S), mid: at[L >> 1] / W, cover });
    for (let i = 0; i < L; i++) for (let k = Math.max(0, Math.round(at[i] - W * 0.05)); k < Math.min(W, at[i] + W * 0.05); k++) v[i * W + k] = -0.2;
  }
  return out;
}
const lineAt = (l, i) => l.at[Math.max(0, Math.min(l.at.length - 1, Math.floor(i / 4)))];

/** Wist een lijn, maar laat staan wat er dwars doorheen of tegenaan geschreven is. */
function erase(mask, w, h, line, across) {
  const L = across ? w : h, W = across ? h : w, id = (i, j) => (across ? j * w + i : i * w + j);
  for (let i = 0; i < L; i++) {
    const mid = Math.round(lineAt(line, i));
    let best = -1;
    for (let j = Math.max(0, mid - 9); j <= Math.min(W - 1, mid + 9); j++) if (mask[id(i, j)] > 0.4 && (best < 0 || Math.abs(j - mid) < Math.abs(best - mid))) best = j;
    if (best < 0) continue;
    let a = best, b = best;
    while (a > 0 && mask[id(i, a - 1)] > 0.15) a--;
    while (b < W - 1 && mask[id(i, b + 1)] > 0.15) b++;
    if (b - a > 14) { a = Math.max(a, best - 4); b = Math.min(b, best + 4); }
    for (let j = a; j <= b; j++) mask[id(i, j)] = 0;
  }
}

/** Geeft per punt of het tafel is in plaats van papier: donkere vlakken die aan de rand vastzitten. */
function table({ data, width: w, height: h }) {
  const S = 10, gw = Math.ceil(w / S), gh = Math.ceil(h / S), v = new Float32Array(gw * gh);
  for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) {
    let s = 0, n = 0;
    for (let j = y * S; j < Math.min(h, y * S + S); j += 2) for (let i = x * S; i < Math.min(w, x * S + S); i += 2) { const p = (j * w + i) * 4; s += Math.min(data[p] * 0.8, data[p + 1], data[p + 2] * 1.25); n++; }
    v[y * gw + x] = s / n;
  }
  const paper = [...v].sort((a, b) => a - b)[Math.floor(v.length * 0.6)], out = new Uint8Array(gw * gh);
  for (const b of blobs(Uint8Array.from(v, (x) => (x < paper * 0.5 ? 1 : 0)), gw, gh)) if (b.x0 < 2 || b.y0 < 2 || b.x1 > gw - 2 || b.y1 > gh - 2) for (const i of b.px) out[i] = 1;
  return (i) => out[Math.floor(Math.floor(i / w) / S) * gw + Math.floor((i % w) / S)];
}

/** Zoekt welke kant boven is (de namen staan boven een lijn dicht bij de rand) en waar de kolommen zitten. */
export function layout(sheet) {
  const mask = ink(sheet), { width: w, height: h } = sheet;
  const flat = lines(mask, w, h, true), up = lines(mask, w, h, false);
  const options = [];
  for (const [quarter, heads, cuts, f] of [[0, flat, up, (m) => m], [2, flat, up, (m) => 1 - m], [3, up, flat, (m) => m], [1, up, flat, (m) => 1 - m]])
    for (const l of heads) if (f(l.mid) < 0.36 && cuts.length) options.push({ quarter, at: f(l.mid) });
  options.sort((a, b) => a.at - b.at);
  return options[0]?.quarter ?? null;
}

// ---------- regels en getallen ----------
const unpack = (text, scale) => Float32Array.from(atob(text), (c) => c.charCodeAt(0) / scale);
let known = null, alphabet = null;
/** Afstand tot het beste voorbeeld van elk teken. */
function nearest(mask, w, h, table, per, count) {
  const f = strokes(mask, w, h), out = new Array(count).fill(9);
  if (!f) return out;
  for (let i = 0; i < per * count; i++) {
    const c = Math.floor(i / per);
    let d = 0;
    for (let k = 0, o = i * FEATURE; k < FEATURE && d < out[c]; k++) d += (f[k] - table[o + k]) ** 2;
    if (d < out[c]) out[c] = d;
  }
  return out;
}
const digitCosts = (m, w, h) => nearest(m, w, h, known ??= unpack(DIGITS, SCALE), PER, 10);
/** Gemiddelde over een paar schuine standen: minder gevoelig voor toevallige details van de foto. */
function slanted(m, w, h) {
  const all = [digitCosts(m, w, h)];
  for (const a of [-0.2, 0.2]) {
    const pad = Math.ceil(Math.abs(a) * h), nw = w + pad, o = new Float32Array(nw * h);
    for (let y = 0; y < h; y++) { const d = Math.round(a > 0 ? a * (h - 1 - y) : -a * y); for (let x = 0; x < w; x++) o[y * nw + x + d] = m[y * w + x]; }
    all.push(digitCosts(o, nw, h));
  }
  return all[0].map((_, c) => all.reduce((n, l) => n + l[c], 0) / all.length);
}
const letterCosts = (m, w, h) => nearest(m, w, h, alphabet ??= unpack(LETTERS, LETTER_SCALE), LETTER_PER, 52);
/** Aantal gesloten lussen: 2 bij een 8, 1 bij een 0, 6 of 9, geen bij een golfje. */
function loops(m, w, h, min) {
  const seen = new Uint8Array(w * h), stack = [];
  let n = 0;
  for (let s = 0; s < seen.length; s++) {
    if (seen[s] || m[s] > 0.4) continue;
    let size = 0, edge = false;
    seen[s] = 1; stack.push(s);
    while (stack.length) {
      const i = stack.pop(), x = i % w, y = (i - x) / w;
      size++;
      if (!x || !y || x === w - 1 || y === h - 1) edge = true;
      if (x > 0 && !seen[i - 1] && !(m[i - 1] > 0.4)) { seen[i - 1] = 1; stack.push(i - 1); }
      if (x < w - 1 && !seen[i + 1] && !(m[i + 1] > 0.4)) { seen[i + 1] = 1; stack.push(i + 1); }
      if (y > 0 && !seen[i - w] && !(m[i - w] > 0.4)) { seen[i - w] = 1; stack.push(i - w); }
      if (y < h - 1 && !seen[i + w] && !(m[i + w] > 0.4)) { seen[i + w] = 1; stack.push(i + w); }
    }
    if (!edge && size > min) n++;
  }
  return n;
}
/** De laatste twee nullen zijn een maatstaf: een 9 of 7 zakt er vaak onder, een 0 is net zo hoog, een 6 of 8 steekt uit. */
const besideZeros = (c, below, tall) => (c === 0 ? Math.max(0, tall - 1.2) * 6 : 0) + (below > 0.25 && ![4, 7, 9].includes(c) ? Math.min(3, (below - 0.25) * 8) : 0) + (c === 6 || c === 8 ? Math.max(0, 1.15 - tall) * 5 : 0);
/** Hoe slecht een cijfer past bij het aantal lussen. */
const LOOPS = [[0.6, 0, 0, 0, 0, 0, 0.6, 0, 0.8, 0.6], [0, 4, 1.2, 2, 1, 1.5, 0, 2, 0.1, 0], [2.5, 6, 4, 4, 4, 4, 2.5, 5, -0.6, 2.5]];
const median = (l) => [...l].sort((a, b) => a - b)[l.length >> 1];

/**
 * Leest een rij cijfers. Scores zijn altijd honderdtallen, dus de laatste twee cijfers zijn nullen;
 * tails zijn plekken waar een staart naar beneden is afgeknipt. Cijfers die aan elkaar vast zitten worden op de dunste plekken gesplitst. Geeft [[getal, kosten], …].
 */
function readNumber(m, w, h, size, tails = []) {
  const col = new Float32Array(w);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) col[x] += m[y * w + x] > 0.4 ? 1 : 0;
  const cuts = [0];
  for (let x = 1; x < w; x++) {
    const near = Math.max(2, Math.round(size * 0.09));
    if (!col[x] && col[x - 1]) cuts.push(x);
    else if (col[x] && !col[x - 1]) { if (cuts.at(-1) !== x) cuts.push(x); }
    else if (col[x] && col[x] < size * 0.9) {
      let low = true;
      for (let k = -near; k <= near && low; k++) if ((col[x + k] ?? 99) < col[x] || (k < 0 && col[x + k] === col[x])) low = false;
      if (low) cuts.push(x);
    }
  }
  cuts.push(w);
  const cost = new Map();
  const seg = (a, b) => {
    const key = a * 1000 + b;
    if (!cost.has(key)) {
      const x0 = cuts[a], sw = cuts[b] - x0;
      let any = false;
      const s = new Float32Array(sw * h);
      let ya = h, yb = 0, xa = sw, xb = 0;
      for (let y = 0; y < h; y++) for (let x = 0; x < sw; x++) {
        const v = m[y * w + x0 + x];
        s[y * sw + x] = v;
        if (v > 0.4) { any = true; if (y < ya) ya = y; if (y > yb) yb = y; if (x < xa) xa = x; if (x > xb) xb = x; }
      }
      let r = null;
      const tall = (yb + 1 - ya) / size, wide = (xb + 1 - xa) / size;
      if (any && tall > 0.45 && wide < 1.6) {
        const ring = LOOPS[Math.min(2, loops(s, sw, h, size * size * 0.006))];
        r = slanted(s, sw, h).map((d, c) => ring[c] + Math.max(0, d - 0.06) / 0.07 + (wide > 1.15 ? (wide - 1.15) * 8 : 0) + (tall < 0.6 ? 2 : 0) + (c === 1 ? Math.max(0, wide - 0.5) * 8 : Math.max(0, 0.3 - wide) * 14));
      }
      cost.set(key, { any, r, top: ya, end: tails.some((x) => x >= x0 && x < x0 + sw) ? h + size : yb });
    }
    return cost.get(key);
  };
  // Van rechts naar links: eerst twee nullen, dan de rest.
  let states = [{ at: cuts.length - 1, text: '', cost: 0, end: 0, tall: 0 }];
  const done = new Map();
  for (let n = 0; n < 6 && states.length; n++) {
    const next = [];
    for (const s of states) for (let a = s.at - 1; a >= 0; a--) {
      if (cuts[s.at] - cuts[a] > size * 1.8) break;
      const g = seg(a, s.at);
      if (!g.any) { if (a === s.at - 1) { const t = { ...s, at: a }; if (a === 0) finish(t); else states.push(t); } continue; }
      if (!g.r) continue;
      for (let c = 0; c < 10; c++) {
        if (n < 2 && c) break;
        const t = { at: a, text: c + s.text, cost: s.cost + g.r[c] + (col[cuts[a]] && col[cuts[a] - 1] ? 0.4 : 0), end: n < 2 ? s.end + g.end / 2 : s.end, tall: n < 2 ? s.tall + (g.end - g.top + 1) / 2 : s.tall };
        if (n > 1) t.cost += besideZeros(c, (g.end - s.end) / size, (g.end - g.top + 1) / s.tall);
        if (a === 0) finish(t);
        next.push(t);
      }
    }
    states = next.sort((a, b) => a.cost - b.cost).slice(0, 60).filter((s) => s.at > 0);
  }
  function finish(t) {
    if (t.text.length < 3 || t.text[0] === '0' || t.text.length > 5) return;
    const v = Number(t.text), c = t.cost + (v > 9900 ? 5 : 0) + Math.max(0, w / size / t.text.length - 1.2) * 18;
    if (!(done.get(v) <= c)) done.set(v, c);
  }
  return [...done].sort((a, b) => a[1] - b[1]).slice(0, 8);
}

/** Regels in één kolom, van boven naar beneden: { alts, drop, box, scrap }. */
function readColumn(mask, w, x0, x1, y0, y1, size) {
  const cw = x1 - x0, ch = y1 - y0, m = new Float32Array(cw * ch);
  for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) m[y * cw + x] = mask[(y + y0) * w + x + x0];
  let parts = blobs(Uint8Array.from(m, (v) => (v > 0.4 ? 1 : 0)), cw, ch).filter((b) => b.px.length > size * size * 0.02);
  // Een staart die de regel eronder raakt: knip op de dunste rij.
  parts = parts.flatMap((b) => {
    const tall = b.y1 - b.y0;
    if (tall < size * 1.75) return [b];
    const rows = new Array(tall).fill(0);
    for (const i of b.px) rows[Math.floor(i / cw) - b.y0]++;
    let at = -1;
    for (let y = Math.floor(tall * 0.3); y < tall * 0.7; y++) if (at < 0 || rows[y] < rows[at]) at = y;
    // Een staart van een 9 of 7 die nergens tegenaan loopt, hoort gewoon bij het cijfer.
    const next = parts.some((o) => { const c = (o.y0 + o.y1) / 2; return o !== b && o.y1 - o.y0 > size * 0.5 && c > b.y0 + at && c < b.y1 + size * 0.5 && o.x0 < b.x1 + size * 1.2 && o.x1 > b.x0 - size * 1.2; });
    if (!next && tall < size * 2.4) return [b];
    return [b.px.filter((i) => Math.floor(i / cw) - b.y0 < at), b.px.filter((i) => Math.floor(i / cw) - b.y0 >= at)].filter((p) => p.length).map((px, k) => {
      const xs = px.map((i) => i % cw), ys = px.map((i) => Math.floor(i / cw)), low = (l) => l.reduce((a, c) => Math.min(a, c), 1e9), top = (l) => l.reduce((a, c) => Math.max(a, c), 0);
      return { px, x0: low(xs), x1: top(xs) + 1, y0: low(ys), y1: top(ys) + 1, tail: k === 0 };
    });
  });
  const shape = (b) => {
    const bw = b.x1 - b.x0, bh = b.y1 - b.y0, sy = new Float32Array(bw), n = new Float32Array(bw);
    for (const i of b.px) { const x = i % cw - b.x0; sy[x] += Math.floor(i / cw); n[x]++; }
    // Rechte lijn door het midden van de streep; een golfje wijkt daarvan af.
    let sx = 0, s1 = 0, sxx = 0, sxy = 0, k = 0;
    for (let x = 0; x < bw; x++) if (n[x]) { const y = sy[x] / n[x]; sx += x; s1 += y; sxx += x * x; sxy += x * y; k++; }
    const a = (k * sxy - sx * s1) / (k * sxx - sx * sx || 1), c = (s1 - a * sx) / k;
    let off = 0;
    for (let x = 0; x < bw; x++) if (n[x]) off += (sy[x] / n[x] - a * x - c) ** 2;
    return { bw, bh, thick: b.px.length / bw, off: Math.sqrt(off / k), slope: Math.abs(a) };
  };
  const dashes = [], rest = [];
  for (const b of parts) {
    const s = shape(b);
    if (s.bw > size * 0.32 && s.bh < size * 0.55 && s.thick < size * 0.24 && s.off < Math.max(1.6, s.bw * 0.045) && s.slope < 0.45) dashes.push(b);
    else rest.push(b);
  }
  const rows = [];
  for (const b of rest.filter((p) => p.y1 - p.y0 > size * 0.25).sort((p, q) => p.x0 - q.x0)) {
    const mid = (b.y0 + b.y1) / 2;
    let best = null;
    for (const r of rows) {
      const last = r.parts.at(-1), d = Math.min(Math.abs(mid - (last.y0 + last.y1) / 2), Math.abs(mid - r.mid)), low = Math.min(b.y1 - b.y0, last.y1 - last.y0), over = Math.min(b.y1, last.y1) - Math.max(b.y0, last.y0);
      if ((d < size * 0.5 || (d < size * 0.8 && over > low * 0.6)) && over > 0 && b.x0 - last.x1 < size * 1.6 && (!best || d < best.d)) best = { r, d };
    }
    if (best) { best.r.parts.push(b); best.r.mid = median(best.r.parts.map((p) => (p.y0 + p.y1) / 2)); }
    else rows.push({ parts: [b], mid });
  }
  const out = [];
  const box = (l) => [Math.min(...l.map((b) => b.x0)) + x0, Math.min(...l.map((b) => b.y0)) + y0, Math.max(...l.map((b) => b.x1)) + x0, Math.max(...l.map((b) => b.y1)) + y0];
  for (const r of rows) {
    // Doorgekrast: veel meer pen per breedte dan bij cijfers.
    const good = r.parts.filter((b) => { const s = shape(b); return !(s.thick > size * 0.42 && s.bw > size * 1.4); });
    if (!good.length) continue;
    const b = box(good), bw = b[2] - b[0], bh = b[3] - b[1];
    if (bw < size * 1.5) {
      const s = shape(good.reduce((p, q) => (p.px.length > q.px.length ? p : q)));
      if (bw > size * 0.6 && bw > bh * 1.2) out.push({ alts: [['~', 0], ['-', 4]], drop: 3, box: b });
      else if (good.length > 1 && bh > size * 0.5) out.push({ alts: [['~', 3]], drop: 1, box: b });
      continue;
    }
    const cut = (list) => {
      const c = box(list), nw = c[2] - c[0] + 2, nh = c[3] - c[1] + 2, g = new Float32Array(nw * nh);
      for (const p of list) for (const i of p.px) g[(Math.floor(i / cw) + y0 - c[1] + 1) * nw + (i % cw) + x0 - c[0] + 1] = m[i];
      return { g, nw, nh, c, tails: list.filter((p) => p.tail).map((p) => (p.x0 + p.x1) / 2 + x0 - c[0] + 1) };
    };
    const messy = ({ g, nw, nh }) => { let n = 0; for (const v of g) if (v > 0.4) n++; return n / nw / size > 0.355 || loops(g, nw, nh, size * size * 0.006) > 5; };
    const read = (list) => {
      const k = cut(list);
      if (messy(k)) return null;
      const alts = readNumber(k.g, k.nw, k.nh, size, k.tails);
      return alts.length ? { alts, box: k.c, each: alts[0][1] / String(alts[0][0]).length } : null;
    };
    const all = cut(good);
    if (bw < size * 2.6 && bh < size * 1.35 && good.length < 3 && !loops(all.g, all.nw, all.nh, size * size * 0.006) && Math.max(...good.map((p) => p.px.length)) > good.reduce((n, p) => n + p.px.length, 0) * 0.85) {
      out.push({ alts: [['~', 0], ['-', 6]], drop: 6, box: b });
      continue;
    }
    let best = read(good);
    const other = best ? [best] : [];
    const gap = good.some((p, i) => i && p.x0 - Math.max(...good.slice(0, i).map((q) => q.x1)) > size * 0.8);
    if (!best || gap || bw > size * 5.4) {
      // Doorgekraste getallen of voorgedrukte tekst op dezelfde regel: zoek het stuk dat wel een getal is.
      for (let i = 0; i < good.length; i++) for (let j = i + 2; j <= Math.min(good.length, i + 6); j++) {
        if (!i && j === good.length) continue;
        const c = box(good.slice(i, j)), wide = (c[2] - c[0]) / size;
        if (wide < 2.3 || wide > 5.4 || c[3] - c[1] < size * 0.85) continue;
        const t = read(good.slice(i, j));
        if (t && t.each < 2.4) other.push(t);
        if (t && t.each < 2.4 && (!best || t.each - (j - i) * 0.5 < best.each - (best.n || 0) * 0.5)) best = { ...t, n: j - i };
      }
    }
    if (best && bh > size * 0.6 && best.each < 6.2) {
      // Kosten ten opzichte van de beste lezing; een slecht passende rij is misschien geen getal.
      const low = best.alts[0][1], { each } = best;
      for (const t of other) if (t !== best && !best.alts.some(([v]) => v === t.alts[0][0])) best.alts.push([t.alts[0][0], low + 1.5]);
      out.push({ alts: best.alts.map(([v, c]) => [v, c - low]), drop: each > 5.7 ? 3 : each > 4.6 ? 5 : 9, box: best.box, each, guess: true, good, read, full: b });
    } else out.push({ alts: [], drop: 0, box: b, full: b });
  }
  for (const d of dashes) {
    const b = box([d]);
    // De dwarsstreep van een 5 of 7 staat vlak boven of in een getal.
    const on = out.some((o) => o.alts[0]?.[0] !== '~' && b[1] > o.box[1] - size * 0.35 && b[3] < o.box[3] && b[0] > o.box[0] - 4 && b[2] < o.box[2] + size * 0.3);
    const inside = (q, up) => b[0] >= q[0] - 3 && b[2] <= q[2] + 3 && b[1] >= q[1] - size * up && b[3] <= q[3] + 3;
    // Een stukje van een cijfer dat door een dunne pen los kwam, of een lijn die over de kolomrand doorloopt.
    let bit = b[0] - x0 < size * 0.35 || out.some((o) => o.full && inside(o.full, 0.05));
    // Staat het vlak boven een getal, lees dat dan ook eens mét het streepje erbij: de losse bovenkant van een 5.
    for (const o of out) if (o.good && !bit && inside(o.box, 0.35)) {
      const t = o.read([...o.good, d]);
      if (!t || t.each * String(t.alts[0][0]).length > o.each * String(o.alts[0][0]).length - 0.3) continue;
      const low = t.alts[0][1];
      Object.assign(o, { alts: t.alts.map(([v, c]) => [v, c - low]), each: t.each, box: t.box });
      bit = true;
    }
    out.push({ alts: [['-', (bit ? 0.6 : 0) + (b[2] - b[0] < size * 0.62 ? 1 : 0)]], drop: bit ? 0.3 : on ? 1.5 : 6, box: b });
  }
  for (const o of out) { delete o.good; delete o.read; delete o.full; }
  return { rows: out.sort((p, q) => (p.box[1] + p.box[3]) - (q.box[1] + q.box[3])) };
}

/**
 * Leest een rechtgezet blaadje. Geeft { columns: [{ rows, head }], sheet } waarbij sheet rechtop staat,
 * rows de regels zijn voor solve() en head het vak met de naam.
 */
export function readSheet(flatSheet, quarter = layout(flatSheet), names = []) {
  const sheet = turn(flatSheet, -(quarter || 0)), { width: w, height: h } = sheet, mask = ink(sheet);
  const heads = lines(mask, w, h, true).filter((l) => l.mid < 0.36).sort((a, b) => a.mid - b.mid), head = heads[0];
  const cuts = lines(mask, w, h, false).sort((a, b) => a.mid - b.mid);
  const top = head ? median(head.at) : h * 0.12;
  for (const l of cuts) erase(mask, w, h, l, false);
  if (head) erase(mask, w, h, head, true);
  const under = (x) => (head ? lineAt(head, x) : top);
  // Vlekken aan de rand van het blad zijn tafel, geen pen: veeg vanaf elke rand tot het papier begint.
  const off = table(sheet);
  const sweep = (n, len, id) => {
    for (let i = 0; i < n; i++) for (let j = 0, clean = 0; j < len * 0.12 && clean < 5; j++) { const k = id(i, j); if (mask[k] > 0.35 || off(k)) clean = 0; else clean++; mask[k] = 0; }
  };
  sweep(h, w, (i, j) => i * w + j); sweep(h, w, (i, j) => i * w + w - 1 - j);
  sweep(w, h, (i, j) => j * w + i); sweep(w, h, (i, j) => (h - 1 - j) * w + i);
  for (const b of blobs(Uint8Array.from(mask, (v) => (v > 0.15 ? 1 : 0)), w, h)) if (b.x0 < 3 || b.y0 < 3 || b.x1 > w - 3 || b.y1 > h - 3) for (const i of b.px) {
    const x = i % w, y = (i - x) / w;
    if (Math.min(x, w - x) < w * 0.05 || Math.min(y, h - y) < h * 0.05) mask[i] = 0;
  }
  const tall = blobs(Uint8Array.from(mask, (v) => (v > 0.4 ? 1 : 0)), w, h).filter((b) => b.y0 > top && b.y1 - b.y0 > h * 0.025 && b.y1 - b.y0 < h * 0.13 && b.x1 - b.x0 > (b.y1 - b.y0) * 0.45 && b.x1 - b.x0 < (b.y1 - b.y0) * 1.5);
  const size = tall.length ? median(tall.map((b) => b.y1 - b.y0)) : h * 0.05;
  const at = [0, ...cuts.map((l) => median(l.at)), w];
  const columns = at.slice(1).map((x, i) => ({
    ...readColumn(mask, w, Math.round(at[i]), Math.round(x), Math.round(top + size * 0.1), h, size),
  }));
  columns.forEach((c, i) => {
    const word = nameInk(mask, w, [Math.round(at[i]), 0, Math.round(at[i + 1]), Math.round(top)], under);
    c.head = word?.box || [Math.round(at[i]), 0, Math.round(at[i + 1]), Math.round(top)];
    c.look = word ? look(word) : null;
    c.names = word ? fitNames(word, names) : names.map(() => 99);
  });
  return { sheet, columns, size, quarter };
}

// ---------- namen ----------
const LOOK_W = 24, LOOK_H = 8;
/** De geschreven naam boven een kolom, zonder doorgekraste stukken: { g, w, h, box }. */
function nameInk(mask, w, box, under) {
  const [x0, y0, x1, y1] = box, cw = x1 - x0, ch = y1 - y0;
  if (cw < 10 || ch < 10) return null;
  const m = new Float32Array(cw * ch);
  for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) m[y * cw + x] = y + y0 < under(x + x0) - 3 ? mask[(y + y0) * w + x + x0] : 0;
  let parts = blobs(Uint8Array.from(m, (v) => (v > 0.4 ? 1 : 0)), cw, ch).filter((b) => b.px.length > ch * ch * 0.006);
  if (!parts.length) return null;
  const tall = Math.max(...parts.map((b) => b.y1 - b.y0));
  parts = parts.filter((b) => {
    const bw = b.x1 - b.x0, bh = b.y1 - b.y0;
    return !(bw > bh * 1.1 && b.px.length / bw / bh > 0.36 && bh > tall * 0.4) && b.y0 < ch * 0.6;
  }).sort((a, b) => a.x0 - b.x0);
  if (!parts.length) return null;
  const a = Math.min(...parts.map((b) => b.x0)), b = Math.max(...parts.map((q) => q.x1)), c = Math.min(...parts.map((q) => q.y0)), d = Math.max(...parts.map((q) => q.y1));
  const nw = b - a + 2, nh = d - c + 2, g = new Float32Array(nw * nh);
  for (const p of parts) for (const i of p.px) g[(Math.floor(i / cw) - c + 1) * nw + (i % cw) - a + 1] = m[i];
  return { g, w: nw, h: nh, box: [a + x0, c + y0, b + x0, d + y0] };
}
/** Klein plaatje van de naam, om dezelfde naam op een volgend blaadje te herkennen. */
function look({ g, w, h }) {
  const out = new Uint8Array(LOOK_W * LOOK_H + 1), v = new Float32Array(LOOK_W * LOOK_H);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) v[Math.floor((y / h) * LOOK_H) * LOOK_W + Math.floor((x / w) * LOOK_W)] += g[y * w + x];
  const top = Math.max(...v, 1e-6);
  v.forEach((q, i) => { out[i] = Math.round((q / top) * 255); });
  out[LOOK_W * LOOK_H] = Math.min(255, Math.round((w / h) * 25));
  return btoa(String.fromCharCode(...out));
}
/** Gelijkenis van twee plaatjes, 0 tot 1. */
export function alike(a, b) {
  const p = Uint8Array.from(atob(a), (c) => c.charCodeAt(0)), q = Uint8Array.from(atob(b), (c) => c.charCodeAt(0)), n = LOOK_W * LOOK_H;
  if (p.length !== n + 1 || q.length !== n + 1) return 0;
  const soft = (v) => { const o = new Float32Array(n); for (let i = 0; i < n; i++) { const x = i % LOOK_W; o[i] = v[i] * 2 + (x ? v[i - 1] : 0) + (x < LOOK_W - 1 ? v[i + 1] : 0) + (i >= LOOK_W ? v[i - LOOK_W] : 0) + (i < n - LOOK_W ? v[i + LOOK_W] : 0); } const m = o.reduce((s, t) => s + t, 0) / n; return o.map((t) => t - m); };
  const u = soft(p), v = soft(q);
  let uv = 0, uu = 1e-6, vv = 1e-6;
  for (let i = 0; i < n; i++) { uv += u[i] * v[i]; uu += u[i] ** 2; vv += v[i] ** 2; }
  return Math.max(0, uv / Math.sqrt(uu * vv)) * Math.min(p[n], q[n]) / Math.max(p[n], q[n], 1);
}
/** Hoe goed past elke bekende naam bij wat er staat? Lager is beter; rond 1 is goed. */
function fitNames({ g, w, h }, names) {
  const col = new Float32Array(w);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (g[y * w + x] > 0.4) col[x]++;
  const cuts = [0], near = Math.max(2, Math.round(h * 0.07));
  for (let x = 1; x < w; x++) {
    if (!col[x] !== !col[x - 1]) cuts.push(x);
    else if (col[x] && col[x] < h * 0.45) {
      let low = true;
      for (let k = -near; k <= near && low; k++) if ((col[x + k] ?? 99) < col[x] || (k < 0 && col[x + k] === col[x])) low = false;
      if (low) cuts.push(x);
    }
  }
  cuts.push(w);
  const memo = new Map(), n = cuts.length;
  const seg = (a, b) => {
    const key = a * 1000 + b;
    if (!memo.has(key)) {
      const sw = cuts[b] - cuts[a], s = new Float32Array(sw * h);
      let ink = 0;
      for (let y = 0; y < h; y++) for (let x = 0; x < sw; x++) { const v = g[y * w + cuts[a] + x]; s[y * sw + x] = v; if (v > 0.4) ink++; }
      memo.set(key, ink ? { c: letterCosts(s, sw, h), wide: sw / h } : null);
    }
    return memo.get(key);
  };
  return names.map((name) => {
    const letters = [...name.normalize('NFD').replace(/[^A-Za-z]/g, '')];
    if (!letters.length || letters.length > 14) return 99;
    let row = new Array(n).fill(99); row[0] = 0;
    for (const ch of letters) {
      const c = ch.toUpperCase().charCodeAt(0) - 65, next = new Array(n).fill(99);
      for (let a = 0; a < n - 1; a++) if (row[a] < 99) for (let b = a + 1; b < n; b++) {
        if (cuts[b] - cuts[a] > h * 2) break;
        const s = seg(a, b);
        if (!s) { if (b === a + 1 && row[a] < row[b]) row[b] = row[a]; continue; }
        // Vergelijk met de beste letter die er ook had kunnen staan.
        const d = Math.min(s.c[c], s.c[c + 26]), best = Math.min(...s.c), t = row[a] + (d - best) * 12 + d * 3 + Math.max(0, s.wide - 1.3) + ('IJLT'.includes(ch.toUpperCase()) ? 0 : Math.max(0, 0.25 - s.wide) * 5);
        if (t < next[b]) next[b] = t;
      }
      row = next;
    }
    for (let a = 0; a < n - 1; a++) if (row[a] < row[a + 1] && !seg(a, a + 1)) row[a + 1] = row[a];
    return row[n - 1] / letters.length;
  });
}
