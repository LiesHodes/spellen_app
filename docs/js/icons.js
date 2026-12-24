// Eigen pictogrammen, als één verzameling SVG-symbolen in de pagina.
// Steensymbolen en kaarten hebben de kleuren van het echte spel; de rest volgt de tekstkleur.

const INK = { coin: '#c76f0a', diamond: '#1f4f86', saber: '#2a2a30', monkey: '#6d2f22', parrot: '#2c6a2e', skull: '#1c1c20' };
const bone = (x1, y1, x2, y2) => `<path d="M${x1} ${y1}L${x2} ${y2}" stroke-width="4"/>${[[x1, y1], [x2, y2]].map(([x, y]) => `<circle cx="${x - 1.6}" cy="${y + (y > 24 ? 1.6 : -1.6)}" r="2.4" fill="currentColor" stroke="none"/><circle cx="${x + 1.6}" cy="${y + (y > 24 ? 1.6 : -1.6)}" r="2.4" fill="currentColor" stroke="none"/>`).join('')}`;
const sword = '<path d="M6 5c14 2 25 11 31 25l-5 4C26 21 17 12 6 5z" fill="#fff"/><path d="M27 38l14-11M37 34l6 8" stroke-width="4"/>';

const SYMBOL = {
  coin: '<circle cx="24" cy="24" r="20" fill="#fff"/><circle cx="24" cy="24" r="14.5" stroke-width="4" stroke-dasharray="0 6.07"/><path d="M21 15h6l-1.5 6.500L32 20v8l-6.5-1.500L27 33h-6l1.5-6.500L16 28v-8l6.5 1.500z" fill="currentColor" stroke="none"/>',
  diamond: '<path d="M13 9h22l9 12-20 21L4 21z" fill="#fff"/><path d="M4 21h40M13 9l4 12 7 21 7-21 4-12M24 9l-7 12M24 9l7 12"/>',
  saber: `<g>${sword}</g><g transform="matrix(-1 0 0 1 48 0)">${sword}</g>`,
  monkey: '<circle cx="8" cy="23" r="5.5" fill="#fff"/><circle cx="40" cy="23" r="5.5" fill="#fff"/><path d="M24 6c10 0 16 7 16 17 0 12-7 19-16 19S8 35 8 23C8 13 14 6 24 6z" fill="currentColor"/><path d="M24 17c-2-3-5-4-8-3-4 2-4 8-1 11-3 3-4 6-3 9 2 4 7 6 12 6s10-2 12-6c1-3 0-6-3-9 3-3 3-9-1-11-3-1-6 0-8 3z" fill="#fff" stroke="none"/><circle cx="18.5" cy="21" r="2.3" fill="currentColor" stroke="none"/><circle cx="29.5" cy="21" r="2.3" fill="currentColor" stroke="none"/><path d="M22 27.500h4M17 33c4 3.5 10 3.5 14 0"/><path d="M20 6c0-3 3-4 5-3"/>',
  parrot: '<path d="M15 16C15 8 21 4 27 4c8 0 13 6 13 14 0 11-7 17-12 20l-7 7c0-5 1-7-1-11-4-5-5-11-5-18z" fill="#fff"/><path d="M15 12c-6 0-9 4-8 11 3-2 5-3 8-2z" fill="currentColor"/><circle cx="22" cy="12.5" r="2.5" fill="currentColor" stroke="none"/><path d="M38 19c-9 0-14 7-12 17 6-2 12-9 12-17z" fill="currentColor"/><path d="M36 21c-3 3-6 6-8 11M20 22c1 4 2 6 4 8" /><path d="M36 21c-3 3-6 6-8 11" stroke="#fff" stroke-width="1.6"/><path d="M28 5c1-2 3-3 6-2"/>',
  skull: `${bone(6, 13, 42, 38)}${bone(42, 13, 6, 38)}<path d="M24 6c-9 0-14 6-14 13 0 5 2 8 5 10v7h18v-7c3-2 5-5 5-10 0-7-5-13-14-13z" fill="#fff"/><circle cx="18.5" cy="20" r="4" fill="currentColor" stroke="none"/><circle cx="29.5" cy="20" r="4" fill="currentColor" stroke="none"/><path d="M24 24l-2 4h4z" fill="currentColor" stroke-width="1"/><path d="M20 31v5M24 31v5M28 31v5" stroke-width="2"/>`,
};

const water = (y) => `<path d="M3 ${y}c4-3 7-3 10.5 0s7 3 10.5 0 7-3 10.5 0 7 3 10.5 0" stroke="#2f7fb0"/>`;
const ship = '<path d="M7 30h34l-5 10H13z" fill="#7a4a23" stroke="#4d2c12"/><path d="M24 30V5" stroke="#4d2c12"/><path d="M22 9v17H9c5-4 10-10 13-17z" fill="#2a2a30" stroke="none"/><path d="M27 8c7 4 11 10 12 18H27z" fill="#2a2a30" stroke="none"/><path d="M24 4h8l-3 2.500L32 9h-8z" fill="#c2371f" stroke="none"/>';
const pair = (a, b) => `<use href="#s-${a}" x="0" y="0" width="29" height="29" color="${INK[a]}"/><use href="#s-${b}" x="19" y="19" width="29" height="29" color="${INK[b]}"/>`;
const one = (a) => `<use href="#s-${a}" x="3" y="3" width="42" height="42" color="${INK[a]}"/>`;
const fleet = (n) => `<g transform="translate(-1 0) scale(.86)">${ship}</g><circle cx="36" cy="35" r="11" fill="#c2371f" stroke="#fff"/><text x="36" y="41" text-anchor="middle" font-family="system-ui, sans-serif" font-size="17" font-weight="800" fill="#fff" stroke="none">${n}</text>`;

const CARD = {
  chest: '<path d="M3 42c6-6 12-7 21-7s15 1 21 7z" fill="#e4c078" stroke="none"/><path d="M8 22c0-8 4-13 16-13s16 5 16 13z" fill="#7a4a23" stroke="#4d2c12"/><path d="M10 22c4-5 9-3 12-5 4 3 10 0 16 5z" fill="#f2b01e" stroke="none"/><path d="M8 22h32v15H8z" fill="#8d5829" stroke="#4d2c12"/><path d="M15 22v15M33 22v15" stroke="#4d2c12"/><path d="M20.5 22h7v7h-7z" fill="#f2b01e" stroke="#4d2c12" stroke-width="1.8"/>',
  pirate: '<path d="M12 20h24v10c0 8-5 13-12 13s-12-5-12-13z" fill="#e9b98f" stroke="none"/><path d="M12 30c4 0 6-2 12-2s8 2 12 2c0 9-5 15-12 15s-12-6-12-15z" fill="#3a2416" stroke="none"/><path d="M20 35c3 1.5 5 1.5 8 0" stroke="#e9b98f" stroke-width="2"/><circle cx="18" cy="25" r="2" fill="#2a2a30" stroke="none"/><circle cx="30" cy="25" r="4" fill="#2a2a30" stroke="none"/><path d="M12 20l24 8" stroke="#2a2a30" stroke-width="1.8"/><path d="M3 20C10 18 12 4 24 4s14 14 21 16c-12 4-30 4-42 0z" fill="#2a2a30" stroke="#2a2a30"/><use href="#s-skull" x="17" y="6" width="14" height="13" color="#2a2a30"/>',
  guardian: '<path d="M12 43l4-8h16l4 8z" fill="#7a4a23" stroke="#4d2c12"/><circle cx="24" cy="21" r="16" fill="#b79be8" stroke="#5a3a9c"/><path d="M13 19c1-5 4-7 8-8" stroke="#fff"/><path d="M27 15l1.8 5.200L34 22l-5.2 1.800L27 29l-1.8-5.200L20 22l5.2-1.800z" fill="#fff" stroke="none"/>',
  animals: pair('monkey', 'parrot'), coin: one('coin'), diamond: one('diamond'), skull1: one('skull'), skull2: pair('skull', 'skull'),
  ship2: fleet(2), ship3: fleet(3), ship4: fleet(4),
  shipwreck: `<g transform="rotate(-24 24 34) translate(2 1) scale(.9)">${ship}</g><path d="M2 36h44v10H2z" fill="#cfe6f2" stroke="none"/>${water(36)}${water(43)}`,
  peace: '<path d="M6 25c7 1 11-1 14-5C19 12 14 8 9 6c12-2 20 3 23 12 2-2 5-3 8-1l5 3-5 2c-2 10-9 16-19 16l-9 5 3-8c-4-2-7-5-9-10z" fill="#fff" stroke="#3d6f8f"/><circle cx="38" cy="20" r="1.5" fill="#3d6f8f" stroke="none"/><path d="M44 21c-1 5-3 8-6 10M42 26l4 1M40 30l3 3" stroke="#2c6a2e" stroke-width="2"/>',
  zombie: '<path d="M11 11c3-6 23-6 26 0l2 16c0 4-3 6-4 9l-2 8H15l-2-8c-1-3-4-5-4-9z" fill="#8fb05a" stroke="#3f5422"/><path d="M11 13c6 1 6-3 10-1s8-3 16 1c-1-8-6-10-13-10S12 5 11 13z" fill="#3f5422" stroke="none"/><circle cx="17.5" cy="23" r="4.5" fill="#fff" stroke="#3f5422"/><circle cx="31" cy="23" r="3" fill="#fff" stroke="#3f5422"/><circle cx="18" cy="23.5" r="1.5" fill="#1c1c20" stroke="none"/><circle cx="31" cy="23" r="1.2" fill="#1c1c20" stroke="none"/><path d="M15 34h18M19 31.500v5M24 31.500v5M29 31.500v5" stroke="#3f5422" stroke-width="2"/>',
};

const UI = {
  camera: '<path d="M5 15h9l3-6h14l3 6h9v25H5z"/><circle cx="24" cy="27" r="8"/>',
  bomb: '<circle cx="21" cy="29" r="14" fill="currentColor"/><path d="M31 18l4-4c3-3 6-2 7 1M14 26c1-3 3-5 6-6" /><path d="M42 8v3M46 15h-3M45 9l-2 2"/>',
  play: '<rect x="5" y="17" width="23" height="23" rx="5"/><path d="M20 17l3-9 21 6-6 21-10-3"/><circle cx="12.5" cy="24.5" r="2" fill="currentColor" stroke="none"/><circle cx="20.5" cy="32.5" r="2" fill="currentColor" stroke="none"/>',
  stats: '<path d="M6 42h36M11 42V28h6v14M21 42V8h6v34M31 42V19h6v23"/>',
  trophy: '<path d="M14 6h20v14c0 7-4 11-10 11s-10-4-10-11zM14 10H6c0 8 3 12 9 13M34 10h8c0 8-3 12-9 13M24 31v7M15 42h18M18 42c0-3 2-4 6-4s6 1 6 4"/>',
  settings: '<path d="M6 13h20M38 13h4M6 35h4M22 35h20M6 24h4M22 24h20"/><circle cx="32" cy="13" r="5"/><circle cx="16" cy="24" r="5"/><circle cx="16" cy="35" r="5"/>',
  cloud: '<path d="M14 38c-6 0-10-4-10-9s4-9 9-9c1-7 6-11 12-11 7 0 12 5 12 12 4 1 7 4 7 8 0 5-4 9-9 9z"/>',
  phone: '<rect x="13" y="4" width="22" height="40" rx="4"/><path d="M21 37h6"/>',
  grip: '<path d="M10 16h28M10 24h28M10 32h28" stroke-width="4"/>',
  crown: '<path d="M6 38L4 14l11 9 9-15 9 15 11-9-2 24z"/>',
  down: '<path d="M5 11l14 14 7-7 16 17M42 22v13H29"/>', up: '<path d="M5 36l14-14 7 7 16-17M42 25V12H29"/>',
  bolt: '<path d="M27 4L9 27h13l-3 17 19-24H25z"/>',
  medal: '<circle cx="24" cy="30" r="13"/><path d="M17 19L10 4M31 19l7-15M18 4l6 13 6-13M24 24v12M20.5 26.500L24 24"/>',
  shield: '<path d="M24 4l17 6v13c0 11-7 17-17 21C14 40 7 34 7 23V10zM16 23l6 6 11-12"/>',
  grave: '<path d="M10 42V20C10 10 16 5 24 5s14 5 14 15v22M5 42h38M24 14v14M18 20h12"/>',
  island: '<path d="M5 41c4-8 11-10 19-10s15 2 19 10zM25 31c-1-7 0-12 3-18M28 13c-6-6-13-5-16 1 6-1 11-1 16-1zM28 13c2-8 10-10 15-4-6 0-10 1-15 4zM28 13c6 0 10 4 10 10-4-4-7-7-10-10zM28 13c-5 1-9 5-9 11 4-4 6-7 9-11z"/>',
  wheel: '<circle cx="24" cy="24" r="12"/><circle cx="24" cy="24" r="3"/><path d="M24 3v18M24 27v18M3 24h18M27 24h18M9 9l13 13M26 26l13 13M39 9L26 22M22 26L9 39"/>',
  rain: '<path d="M14 28c-6 0-9-3-9-8 0-4 3-8 8-8 2-5 6-7 11-7 7 0 11 4 12 10 4 0 7 3 7 7 0 4-3 6-7 6zM14 34l-3 8M25 34l-3 8M36 34l-3 8"/>',
  clover: '<path d="M24 22c-9 0-12-4-12-9 0-4 3-6 6-6 4 0 6 3 6 6 0-3 2-6 6-6 3 0 6 2 6 6 0 5-3 9-12 9zM24 22c-2 9-6 12-11 11-4-1-6-4-5-7s4-5 7-4M24 22c2 9 6 12 11 11 4-1 6-4 5-7s-4-5-7-4M24 22c0 9 1 15 5 21"/>',
  dash: '<path d="M10 24h28" stroke-width="5"/>', wave: '<path d="M7 28c5-11 11-11 17-4s12 7 17-4" stroke-width="5"/>', plus: '<path d="M24 9v30M9 24h30" stroke-width="4"/>',
  note: '<path d="M10 5h28v38H10zM10 14h28M24 14v29M15 21h4M15 28h4M29 21h4M29 28h4M29 35h4"/>',
  check: '<path d="M8 25l11 11 22-25" stroke-width="5"/>', close: '<path d="M11 11l26 26M37 11L11 37" stroke-width="4"/>', back: '<path d="M20 10L8 22l12 12M8 22h22c7 0 11 4 11 12"/>',
};

const def = (id, body) => `<symbol id="${id}" viewBox="0 0 48 48"><g fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round">${body}</g></symbol>`;
export const SPRITE = `<svg width="0" height="0" style="position:absolute" aria-hidden="true">${Object.entries(SYMBOL).map(([k, b]) => def(`s-${k}`, b)).join('')}${Object.entries(CARD).map(([k, b]) => def(`c-${k}`, b)).join('')}${Object.entries(UI).map(([k, b]) => def(`u-${k}`, b)).join('')}</svg>`;

const use = (cls, id, style = '') => `<svg class="ic ${cls}" ${style} aria-hidden="true"><use href="#${id}"/></svg>`;
export const dieIcon = (k) => use('face', `s-${k}`, `style="color:${INK[k]}"`);
export const cardIcon = (k) => use('mini', `c-${k}`);
export const ui = (k) => use('', `u-${k}`);
