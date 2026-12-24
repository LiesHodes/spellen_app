// Einde van een potje: eerst de winnaar met muziek, daarna de plant voor de verliezer.
import { ui } from './icons.js';
import { play, stop } from './sound.js';

const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const mix = (a, b, t) => `rgb(${a.map((v, i) => Math.round(v + (b[i] - v) * t)).join(' ')})`;
const ease = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

/**
 * De "piemelplant" (Amorphophallus): een spitse kolf in een gerimpeld schutblad.
 * up = hoe ver gegroeid (0–1), dry = hoe ver verwelkt (0–1).
 */
export function plant(up, dry) {
  const stalk = ease(up * 2.2), open = ease(up * 2 - 0.7), cone = ease(up * 1.7 - 0.7);
  const baseY = 292 - 62 * stalk * (1 - dry * 0.15), green = mix([74, 134, 62], [122, 98, 58], dry);
  // De kolf is een lijn die bij het verwelken steeds verder ombuigt.
  const left = [], right = [], ridges = [], n = 22, long = 172 * cone;
  let x = 150, y = baseY, a = -Math.PI / 2;
  for (let i = 0; i <= n; i++) {
    const t = i / n, w = 19 * Math.min(1, cone * 1.5) * (1 - t) ** 0.75 * (1 - dry * 0.35);
    const nx = -Math.sin(a), ny = Math.cos(a);
    left.push([x + nx * w, y + ny * w]); right.push([x - nx * w, y - ny * w]);
    if (i % 3 === 1 && w > 3) ridges.push(`M${x + nx * w * 0.8} ${y + ny * w * 0.8}L${x - nx * w * 0.8} ${y - ny * w * 0.8 - 3}`);
    x += Math.cos(a) * (long / n); y += Math.sin(a) * (long / n);
    a += dry * 0.155 * (0.35 + t);
  }
  const path = (p) => p.map(([u, v], i) => `${i ? 'L' : 'M'}${u.toFixed(1)} ${v.toFixed(1)}`).join('');
  // Schutblad: gerimpelde kraag, die bij het verwelken naar beneden zakt.
  const r = 12 + 62 * open, rim = [];
  for (let i = 0; i <= 14; i++) {
    const t = i / 14, k = i % 2 ? 1 : 0.86, droop = dry * 46 * Math.abs(t - 0.5) * 2;
    rim.push([150 + (t - 0.5) * 2 * r * (1 + dry * 0.1), baseY - 62 * open * k * (1 - dry * 0.75) - Math.sin(t * Math.PI) * 6 + droop]);
  }
  const collar = `M150 ${baseY + 26}Q${150 - r} ${baseY + 14} ${rim[0].join(' ')}${path(rim).replace(/^M/, 'L')}Q${150 + r} ${baseY + 14} 150 ${baseY + 26}z`;
  const leaf = (s) => { const l = 74 * stalk, d = dry * 34; return `M150 290Q${150 + s * l * 0.5} ${262 - l * 0.35 + d} ${150 + s * l * 1.25} ${280 - l * 0.45 + d * 1.4}Q${150 + s * l * 0.8} ${290 + d * 0.4} 150 296z`; };
  return `<path d="${leaf(-1)}${leaf(1)}" fill="${green}"/>
    <path d="M150 300L150 ${baseY + 16}" stroke="${green}" stroke-width="${6 + 10 * stalk}" stroke-linecap="round"/>
    <path d="${path([...left, ...right.reverse()])}z" fill="${mix([226, 190, 84], [128, 100, 66], dry)}" stroke="${mix([160, 122, 40], [84, 64, 42], dry)}" stroke-width="2" stroke-linejoin="round"/>
    <path d="${ridges.join('')}" stroke="${mix([176, 138, 48], [92, 70, 46], dry)}" stroke-width="1.5" fill="none"/>
    ${open > 0 ? `<path d="${collar}" fill="${mix([122, 34, 72], [96, 70, 54], dry)}" stroke="${mix([74, 124, 58], [84, 64, 42], dry)}" stroke-width="4" stroke-linejoin="round"/>` : ''}
    <path d="M98 292h104l-11 42h-82z" fill="#b5562f"/><path d="M92 284h116v14H92z" fill="#cd6a3e"/>`;
}

/** winner/loser: { names, points }; loser is null bij een gelijke stand. */
export function showFinale(d, { winner, loser, tie, magic }) {
  let frame = 0;
  const end = () => { cancelAnimationFrame(frame); stop(); };
  const pieces = calm() ? '' : Array.from({ length: 42 }, (_, i) =>
    `<i class="c${i % 8}" style="left:${(i * 37) % 100}%;animation-delay:${-((i * 53) % 40) / 10}s;animation-duration:${3 + (i % 5) * 0.5}s"></i>`).join('');

  const first = () => {
    end();
    d.innerHTML = `<div class="confetti" aria-hidden="true">${pieces}</div><div class="stage"><div class="cup">${ui('trophy')}</div>
      <p>${tie ? 'Gelijkspel tussen' : 'De winnaar is'}</p><h2>${winner.names}</h2><strong class="num">${winner.points} punten</strong>${magic ? '<p>Piratenmagie: negen gelijke!</p>' : ''}
      <div class="foot">${loser ? '<button class="btn big wide gold" data-f="loser">Naar de verliezer</button>' : ''}<button class="btn wide" data-f="close">Sluiten</button></div></div>`;
    play('victory');
  };

  const second = () => {
    end();
    d.innerHTML = `<div class="stage"><p>Laatste plaats, ${loser.points} punten</p><h2>${loser.names}</h2>
      <svg class="plant" viewBox="0 0 300 340" role="img" aria-label="Een piemelplant groeit en verwelkt daarna"></svg><p class="say" aria-live="polite"></p>
      <div class="foot"><button class="btn wide" data-f="loser">Nog een keer</button><button class="btn wide gold" data-f="close">Sluiten</button></div></div>`;
    const svg = d.querySelector('.plant'), say = d.querySelector('.say');
    const GROW = 3600, BLOOM = 1300, WILT = 3000;
    const text = (t) => { if (say.textContent !== t) say.textContent = t; };
    if (calm()) { svg.innerHTML = plant(1, 1); text('Jouw piemelplant bloeide even, en is nu verwelkt.'); play('wilt'); return; }
    play('grow');
    const from = performance.now();
    let sad = false;
    const step = (now) => {
      const t = Math.max(0, now - from), dry = (t - GROW - BLOOM) / WILT;
      const sway = dry < 0 ? Math.sin(t / 260) * 1.5 : 0;
      svg.innerHTML = `<g transform="rotate(${sway.toFixed(2)} 150 290)">${plant(Math.min(1, t / GROW), ease(dry))}</g>`;
      text(t < GROW ? 'Er groeit iets moois voor jou…' : dry < 0 ? 'Een piemelplant!' : dry < 1 ? 'O nee…' : 'Verwelkt. Volgende keer beter!');
      if (dry >= 0 && !sad) { sad = true; play('wilt'); }
      if (dry < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
  };

  d.onclick = (e) => {
    const f = e.target.closest('[data-f]')?.dataset.f;
    if (f === 'loser') second();
    if (f === 'close') d.close();
  };
  d.onclose = () => { end(); d.innerHTML = ''; };
  if (!d.open) d.showModal();
  first();
}
