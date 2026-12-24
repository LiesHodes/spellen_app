// Camera: beeld ophalen en live zoeken. De herkenning zelf staat in vision.js.
import { detect, prepare, classify } from './vision.js';
import { DICE } from './samples.js';

const BUILT_IN = prepare(DICE, 'die');
const isDie = (bytes) => classify(bytes, BUILT_IN, 'die').distance;

/** Hoe een gevonden kaart wordt vergeleken met de voorbeelden van de groep. */
export function cardReader(samples) {
  const known = prepare(samples, 'card');
  const isCard = (bytes) => classify(bytes, known, 'card');
  isCard.back = known.some((s) => s.label === 'back');
  return isCard;
}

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
export function capture(source, width, height, isCard) {
  const full = draw(source, width, height, FULL);
  const quick = draw(full, full.width, full.height, QUICK);
  const k = full.width / quick.width;
  const up = (q) => q.map((p) => [p[0] * k, p[1] * k]);
  const { dice, saved, close, card, chest } = detect(pixels(quick), { isDie, isCard });
  return { canvas: full, img: pixels(full), dice: dice.map(up), saved, close, chest, card: card && up(card) };
}

const STILL = 4;       // gemiddeld verschil in helderheid waaronder het beeld stil is
const PATIENCE = 1500; // langer wachten we niet op een stil beeld (ms)

/**
 * Kijkt alleen of het beeld stil is; dat kost bijna niets. Pas dan maakt hij intern
 * een foto en zoekt daarin. Staan er 8 stenen en een kaart op, dan is dat meteen de
 * foto die wordt gelezen (onDone). Anders laat hij zien wat er wel is en probeert opnieuw.
 */
export function watch(video, overlay, isCard, { onLooking, onFound, onDone }) {
  const tiny = document.createElement('canvas');
  tiny.width = 48; tiny.height = 48;
  const t = tiny.getContext('2d', { willReadFrequently: true });
  let timer, stopped = false, last = null, still = 0, since = performance.now();
  const clear = () => overlay.getContext('2d').clearRect(0, 0, overlay.width, overlay.height);
  const look = () => {
    if (stopped) return;
    const shot = capture(video, video.videoWidth, video.videoHeight, isCard);
    if (shot.dice.length === 8 && shot.card) { stopped = true; onDone(shot); return; }
    overlay.width = shot.canvas.width; overlay.height = shot.canvas.height;
    const g = overlay.getContext('2d');
    g.lineWidth = 6;
    const box = (q, color) => { g.strokeStyle = color; g.beginPath(); q.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.closePath(); g.stroke(); };
    shot.dice.forEach((q, i) => box(q, shot.saved[i] ? '#ffd166' : '#5fffa8'));
    if (shot.card) box(shot.card, '#ffd166');
    onFound(shot);
    last = null; still = 0; since = performance.now();
    timer = setTimeout(tick, 250);
  };
  const tick = () => {
    if (stopped) return;
    if (video.videoWidth && !video.paused) {
      t.drawImage(video, 0, 0, 48, 48);
      const now = t.getImageData(0, 0, 48, 48).data;
      let diff = 0;
      if (last) for (let i = 1; i < now.length; i += 4) diff += Math.abs(now[i] - last[i]) / 2304;
      still = last && diff < STILL ? still + 1 : 0;
      if (last && diff > STILL * 3) clear(); // de kaders horen bij een ouder beeld
      last = now;
      if (still >= 2 || performance.now() - since > PATIENCE) {
        onLooking();
        timer = setTimeout(look, 30); // laat de melding eerst zien
        return;
      }
    }
    timer = setTimeout(tick, 80);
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
