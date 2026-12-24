// Geluiden, ter plekke gemaakt met Web Audio: geen bestanden, werkt ook zonder internet.
const KEY = 'bg.mute';
let ctx = null, current = null;

export const muted = () => { try { return localStorage.getItem(KEY) === '1'; } catch { return false; } };
export function setMuted(on) { try { localStorage.setItem(KEY, on ? '1' : '0'); } catch { /* dan alleen nu */ } if (on) stop(); }

/** Telefoons staan pas geluid toe na een tik; daarna mag het ook vanzelf (na een scan). */
export function unlock() {
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC || muted()) return;
  ctx ||= new AC();
  if (ctx.state !== 'running') ctx.resume().catch(() => {});
}

const hz = (midi) => 440 * 2 ** ((midi - 69) / 12);

/** Eén toon; to = eindtoon (glijdend), cut = helderheid in Hz. */
function tone(c, out, { at, len, note, to = note, type = 'sawtooth', vol = 0.15, cut = 2400, wobble = 0, attack = 0.02 }) {
  const o = c.createOscillator(), g = c.createGain(), f = c.createBiquadFilter();
  o.type = type;
  o.frequency.setValueAtTime(hz(note), at);
  if (to !== note) o.frequency.exponentialRampToValueAtTime(hz(to), at + len);
  f.type = 'lowpass'; f.frequency.value = cut;
  g.gain.setValueAtTime(0.0001, at);
  g.gain.exponentialRampToValueAtTime(vol, at + attack);
  g.gain.setValueAtTime(vol, at + Math.max(attack, len * 0.7));
  g.gain.exponentialRampToValueAtTime(0.0001, at + len);
  if (wobble) {
    const l = c.createOscillator(), d = c.createGain();
    l.frequency.value = wobble; d.gain.value = hz(note) * 0.02;
    l.connect(d).connect(o.frequency); l.start(at); l.stop(at + len);
  }
  o.connect(f).connect(g).connect(out);
  o.start(at); o.stop(at + len + 0.02);
}
const drum = (c, out, at, vol = 0.6) => tone(c, out, { at, len: 0.35, note: 45, to: 26, type: 'sine', vol, attack: 0.005 });

const SOUNDS = {
  // Hartslag die versnelt, met strijkers die omhoog kruipen en een slag aan het eind.
  tension(c, out, t) {
    let at = t;
    for (let i = 0; i < 7; i++) { drum(c, out, at, 0.5); drum(c, out, at + 0.18, 0.32); at += 0.78 - i * 0.07; }
    for (const n of [50, 51, 57]) tone(c, out, { at: t, len: 3.9, note: n, to: n + 7, vol: 0.05, cut: 1100, wobble: 7, attack: 1.5 });
    for (const n of [38, 50, 53, 56]) tone(c, out, { at: t + 3.95, len: 1.3, note: n, vol: 0.11, cut: 1500 });
    drum(c, out, t + 3.95, 0.8);
  },
  // Trompetten: opmaat, melodie, slotakkoord.
  victory(c, out, t) {
    const q = 0.17;
    [[0, 1, 67], [1, 1, 67], [2, 1, 67], [3, 3, 72], [6, 3, 76], [9, 1.5, 74], [10.5, 1.5, 72], [12, 3, 79],
      [15, 1, 77], [16, 1, 76], [17, 1, 74], [18, 3, 76], [21, 1.5, 74], [22.5, 1.5, 71], [24, 9, 72]].forEach(([b, l, n]) => {
      tone(c, out, { at: t + b * q, len: l * q * 0.95, note: n, vol: 0.16, cut: 3200 });
      tone(c, out, { at: t + b * q, len: l * q * 0.95, note: n - 12, type: 'square', vol: 0.05, cut: 1600 });
    });
    [[3, 48, 64, 67], [6, 48, 64, 67], [9, 43, 62, 67], [12, 48, 64, 67], [15, 41, 65, 69], [18, 48, 64, 67], [21, 43, 62, 65]].forEach(([b, ...ns]) => {
      ns.forEach((n) => tone(c, out, { at: t + b * q, len: 2.8 * q, note: n, vol: 0.055, cut: 1500 }));
      drum(c, out, t + b * q, 0.45);
    });
    for (const n of [48, 60, 64, 67, 84]) tone(c, out, { at: t + 24 * q, len: 9 * q, note: n, vol: 0.06, cut: 2600 });
    for (let i = 0; i < 6; i++) drum(c, out, t + (24 + i * 0.5) * q, 0.4);
  },
  // Schuiffluit omhoog bij het groeien.
  grow(c, out, t) { tone(c, out, { at: t, len: 3.4, note: 58, to: 86, type: 'triangle', vol: 0.2, wobble: 6 }); },
  // Treurige trombone bij het verwelken.
  wilt(c, out, t) {
    [[0, 0.4, 62], [0.45, 0.4, 61], [0.9, 0.4, 60]].forEach(([a, l, n]) => tone(c, out, { at: t + a, len: l, note: n - 5, vol: 0.2, cut: 1100 }));
    tone(c, out, { at: t + 1.35, len: 1.7, note: 54, to: 50, vol: 0.2, cut: 900, wobble: 5 });
  },
};

export function compose(name, c, out, at) { SOUNDS[name](c, out, at); }

export function stop() { current?.disconnect(); current = null; }

export async function play(name) {
  if (muted() || !ctx) return;
  try {
    if (ctx.state !== 'running') await Promise.race([ctx.resume(), new Promise((r) => setTimeout(r, 400))]);
    if (ctx.state !== 'running') return;
    stop();
    current = ctx.createGain();
    current.gain.value = 0.7;
    current.connect(ctx.destination);
    compose(name, ctx, current, ctx.currentTime + 0.05);
  } catch { /* zonder geluid gaat het spel gewoon door */ }
}
