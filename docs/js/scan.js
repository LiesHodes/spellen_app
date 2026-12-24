// Camera en beeldherkenning.
import { SUPABASE_URL, SUPABASE_KEY } from '../config.js';

const ERRORS = {
  not_configured: 'Scannen is nog niet ingesteld: de API-sleutel ontbreekt op de server (zie README).',
  unknown_code: 'Deze groepscode bestaat niet (meer).',
  limit: 'De scanlimiet van vandaag is bereikt. Vul de stenen met de hand in.',
  busy: 'De scandienst is even druk. Probeer het zo opnieuw.',
};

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

/** Verkleint een videobeeld of foto tot een JPEG (base64, zonder prefix). */
export function toJpeg(source, width, height) {
  const scale = Math.min(1, 1568 / Math.max(width, height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  canvas.getContext('2d').drawImage(source, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/jpeg', 0.85).split(',')[1];
}

export async function fileToJpeg(file) {
  const bmp = await createImageBitmap(file);
  return toJpeg(bmp, bmp.width, bmp.height);
}

export async function recognise(code, image, cards) {
  let res;
  try {
    res = await fetch(`${SUPABASE_URL}/functions/v1/bg-scan`, {
      method: 'POST',
      headers: { apikey: SUPABASE_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify({ code, image, cards }),
    });
  } catch { throw new Error('Geen verbinding met de scandienst.'); }
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(ERRORS[body.error] || 'De foto kon niet worden gelezen. Probeer het opnieuw, met meer licht.');
  return body;
}
