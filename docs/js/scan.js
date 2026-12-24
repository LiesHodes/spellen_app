// Camera: beeld ophalen en live zoeken. De herkenning zelf staat in vision.js.
import { detect, LIGHTS, prepare, classify } from './vision.js';
import { DICE } from './samples.js';

const BUILT_IN = prepare(DICE, 'die');
const isDie = (bytes) => classify(bytes, BUILT_IN, 'die').distance;

const FULL = 1600;  // breedte waarop symbolen worden gelezen
const QUICK = 800;  // breedte waarop stenen worden gezocht

export async function openCamera(video) {
  if (!navigator.mediaDevices?.getUserMedia) throw new Error('no-camera');
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: false,
    video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1440 } },
  });
  video.srcObject = stream;
  await video.play();
  return () => stream.getTracks().forEach((t) => t.stop());
}

function draw(source, width, height, max, canvas = document.createElement('canvas')) {
  const scale = Math.min(1, max / Math.max(width, height));
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  canvas.getContext('2d', { willReadFrequently: true }).drawImage(source, 0, 0, canvas.width, canvas.height);
  return canvas;
}
const pixels = (c) => c.getContext('2d').getImageData(0, 0, c.width, c.height);

/** Eén scherp beeld met de gevonden vierhoeken. source: video of ImageBitmap. */
export function capture(source, width, height) {
  const full = draw(source, width, height, FULL);
  const quick = draw(full, full.width, full.height, QUICK);
  const k = full.width / quick.width;
  const up = (q) => q.map((p) => [p[0] * k, p[1] * k]);
  const { dice, saved, card } = detect(pixels(quick), { isDie });
  return { canvas: full, img: pixels(full), dice: dice.map(up), saved, card: card && up(card) };
}

/**
 * Zoekt doorlopend in het videobeeld en tekent wat er gevonden is.
 * onSteady wordt één keer aangeroepen als 8 stenen en de kaart stilliggen.
 */
export function watch(video, overlay, onFrame, onSteady) {
  const small = document.createElement('canvas');
  let timer, last = null, steady = 0, stopped = false, light = 0;
  const tick = () => {
    if (stopped) return;
    if (video.videoWidth && !video.paused) {
      draw(video, video.videoWidth, video.videoHeight, QUICK, small);
      // Per beeld één lichtsoort proberen, dat houdt het vloeiend.
      const found = detect(pixels(small), { lights: [LIGHTS[light]], isDie });
      if (found.dice.length !== 8 || !found.card) light = (light + 1) % LIGHTS.length;
      overlay.width = small.width; overlay.height = small.height;
      const g = overlay.getContext('2d');
      g.lineWidth = 3;
      for (const q of [...found.dice, ...(found.card ? [found.card] : [])]) {
        g.strokeStyle = q === found.card || found.saved[found.dice.indexOf(q)] ? '#ffd166' : '#5fffa8';
        g.beginPath(); q.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.closePath(); g.stroke();
      }
      onFrame(found);
      const complete = found.dice.length === 8 && found.card;
      const mid = found.dice.map((q) => [(q[0][0] + q[2][0]) / 2, (q[0][1] + q[2][1]) / 2]);
      const still = complete && last && mid.every((m) => last.some((l) => Math.hypot(l[0] - m[0], l[1] - m[1]) < 10));
      steady = still ? steady + 1 : 0;
      last = complete ? mid : null;
      if (steady >= 2) { stopped = true; onSteady(); return; }
    }
    timer = setTimeout(tick, 140);
  };
  tick();
  return () => { stopped = true; clearTimeout(timer); };
}

/** Uitsnede van een gevonden vlak, om te laten zien. */
export function thumb(canvas, quad) {
  const xs = quad.map((p) => p[0]), ys = quad.map((p) => p[1]);
  const x = Math.min(...xs), y = Math.min(...ys), w = Math.max(...xs) - x, h = Math.max(...ys) - y;
  const out = document.createElement('canvas');
  const k = 128 / Math.max(w, h);
  out.width = w * k; out.height = h * k;
  out.getContext('2d').drawImage(canvas, x, y, w, h, 0, 0, out.width, out.height);
  return out.toDataURL('image/jpeg', 0.8);
}
