// Einde van een potje: eerst de winnaar met muziek, daarna de plant voor de verliezer.
import { ui } from './icons.js';
import { play, stop } from './sound.js';

const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const mix = (a, b, t) => `rgb(${a.map((v, i) => Math.round(v + (b[i] - v) * t)).join(' ')})`;
const ease = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

/** Eén bloem van de amaryllis: zes puntige bloembladen om een lichtgroen hart, met lange meeldraden. */
function bloom(x, y, size, turn, dry) {
  const red = mix([206, 32, 44], [112, 66, 48], dry), edge = mix([138, 14, 30], [78, 46, 36], dry), vein = mix([240, 118, 112], [134, 92, 68], dry);
  const petal = (a, long, fill) => `<g transform="rotate(${a})"><path d="M0 4C${-19 + dry * 11} -10 ${-17 + dry * 10} ${-long * 0.72} 0 ${-long}C${17 - dry * 10} ${-long * 0.72} ${19 - dry * 11} -10 0 4z" fill="${fill}" stroke="${edge}" stroke-width="1.5" stroke-linejoin="round"/><path d="M0 -8V${-long * 0.8}" stroke="${vein}" stroke-width="1.6" fill="none"/></g>`;
  const back = [60, 180, 300].map((a) => petal(a, 45, edge)).join(''), front = [0, 120, 240].map((a) => petal(a, 48, red)).join('');
  const threads = [-22, -11, 0, 11, 22].map((u) => `<path d="M0 2Q${u * 0.4} 12 ${u} ${22 + dry * 6}" stroke="${mix([250, 214, 196], [120, 90, 66], dry)}" stroke-width="1.6" fill="none"/><ellipse cx="${u}" cy="${23 + dry * 6}" rx="3" ry="2" fill="${mix([246, 206, 74], [104, 80, 50], dry)}"/>`).join('');
  return `<g transform="translate(${x.toFixed(1)} ${y.toFixed(1)}) rotate(${turn.toFixed(1)}) scale(${(size * (1 - dry * 0.45)).toFixed(3)} ${(size * (1 - dry * 0.15)).toFixed(3)})">${back}${front}<circle r="7" fill="${mix([196, 214, 120], [110, 92, 58], dry)}"/>${threads}</g>`;
}

/**
 * De piemelplant is een amaryllis: een dikke knop op een kale steel uit een bol, die opengaat in grote rode bloemen.
 * up = hoe ver gegroeid (0–1), dry = hoe ver verwelkt (0–1).
 */
export function plant(up, dry) {
  const stalk = ease(up * 1.45), knop = ease(up * 2.4), open = ease(up * 3.2 - 2.2);
  const green = mix([88, 146, 62], [128, 104, 62], dry), dark = mix([54, 104, 44], [94, 74, 46], dry);
  // De steel buigt bij het verwelken steeds verder om.
  const n = 16, long = 14 + 158 * stalk;
  let x = 150, y = 272, a = -Math.PI / 2;
  const line = [[x, y]];
  for (let i = 0; i < n; i++) {
    x += Math.cos(a) * (long / n); y += Math.sin(a) * (long / n);
    line.push([x, y]);
    a += dry * 0.2 * (0.15 + i / n);
  }
  const path = line.map(([u, v], i) => `${i ? 'L' : 'M'}${u.toFixed(1)} ${v.toFixed(1)}`).join('');
  const lean = (a * 180) / Math.PI + 90;
  // Lange, smalle bladeren uit de bol.
  const leaf = (s, l, w) => { const d = dry * 70, tx = 150 + s * l * 0.75, ty = 270 - l + d; return `M${150 - w} 272Q${150 + s * l * 0.1 - w} ${262 - l * 0.8 + d * 0.3} ${tx} ${ty}Q${150 + s * l * 0.25 + w} ${264 - l * 0.55 + d * 0.3} ${150 + w} 272z`; };
  const leaves = stalk > 0 ? `<path d="${leaf(-1, 112 * stalk, 7)}${leaf(1, 96 * stalk, 7)}" fill="${dark}"/><path d="${leaf(-1.5, 66 * stalk, 6)}${leaf(1.5, 74 * stalk, 6)}" fill="${green}"/>` : '';
  // De knop: een spits schutblad, dat openbarst en als een vliesje blijft hangen.
  const k = knop * (1 - open * 0.55), bud = `<path d="M-9 4C-17 -14 -13 -38 0 -54C13 -38 17 -14 9 4z" fill="${mix([150, 172, 92], [136, 108, 70], dry)}" stroke="${dark}" stroke-width="2" stroke-linejoin="round"/><path d="M-4 0C-8 -16 -6 -32 0 -46M4 0C8 -16 6 -32 0 -46" stroke="${mix([190, 74, 70], [104, 78, 54], dry)}" stroke-width="2" fill="none"/>`;
  const flowers = open > 0 ? bloom(-30 * open, -16, 0.92 * open, -62 - dry * 50, dry) + bloom(30 * open, -16, 0.92 * open, 62 + dry * 50, dry) + bloom(0, -30 * open, 1.05 * open, dry * 25, dry) : '';
  return `${leaves}<path d="${path}" stroke="${dark}" stroke-width="16" stroke-linecap="round" stroke-linejoin="round" fill="none"/><path d="${path}" stroke="${green}" stroke-width="12" stroke-linecap="round" stroke-linejoin="round" fill="none"/>
    <g transform="translate(${x.toFixed(1)} ${y.toFixed(1)}) rotate(${lean.toFixed(1)})"><g transform="scale(${k.toFixed(3)})">${bud}</g>${flowers}</g>
    <path d="M150 258C172 262 186 276 184 296H116C114 276 128 262 150 258z" fill="#b98a52" stroke="#7d5730" stroke-width="2"/><path d="M150 260C140 270 136 282 136 294M150 260C160 270 164 282 164 294" stroke="#7d5730" stroke-width="1.5" fill="none"/>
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
      <svg class="plant" viewBox="0 0 300 340" role="img" aria-label="Een amaryllis groeit, bloeit rood en verwelkt daarna"></svg><p class="say" aria-live="polite"></p>
      <div class="foot"><button class="btn wide" data-f="loser">Nog een keer</button><button class="btn wide gold" data-f="close">Sluiten</button></div></div>`;
    const svg = d.querySelector('.plant'), say = d.querySelector('.say');
    const GROW = 3600, BLOOM = 1300, WILT = 3000;
    const text = (t) => { if (say.textContent !== t) say.textContent = t; };
    if (calm()) { svg.innerHTML = plant(1, 1); text('Jouw piemelplant, een amaryllis, bloeide even en is nu verwelkt.'); play('wilt'); return; }
    play('grow');
    const from = performance.now();
    let sad = false;
    const step = (now) => {
      const t = Math.max(0, now - from), dry = (t - GROW - BLOOM) / WILT;
      const sway = dry < 0 ? Math.sin(t / 260) * 1.5 : 0;
      svg.innerHTML = `<g transform="rotate(${sway.toFixed(2)} 150 290)">${plant(Math.min(1, t / GROW), ease(dry))}</g>`;
      text(t < GROW ? 'Er groeit iets moois voor jou…' : dry < 0 ? 'Een piemelplant! Oftewel: een amaryllis.' : dry < 1 ? 'O nee…' : 'Verwelkt. Volgende keer beter!');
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
