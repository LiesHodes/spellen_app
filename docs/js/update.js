// Automatisch bijwerken: staat er een nieuwe versie online, dan herlaadt de app, maar nooit terwijl je bezig bent.
import { VERSION } from './version.js';

const TRIED = 'bg.update';
const PLACE = 'bg.place';
// Pas als sw.js de bestanden levert, zijn ze na herladen zeker allemaal nieuw.
const controlled = Boolean(globalThis.navigator?.serviceWorker?.controller);

/** Leest het versiekenmerk uit de tekst van version.js. */
export const readVersion = (text) => /VERSION = '([0-9a-f]{12})'/.exec(text)?.[1] || null;

/** tried = de versie waarvoor al is herladen; zo blijft de app nooit in een kringetje herladen. */
export const wantsUpdate = (running, online, tried) => Boolean(online) && online !== running && online !== tried;

/** Kijkt of er een nieuwe versie is. idle() zegt of herladen nu kan, place() waar je bent in de app. */
export async function checkUpdate({ idle, place }) {
  if (!controlled) return;
  try {
    const res = await fetch('js/version.js', { cache: 'no-store' });
    if (!res.ok) return;
    const online = readVersion(await res.text());
    if (!wantsUpdate(VERSION, online, sessionStorage.getItem(TRIED)) || !idle()) return;
    sessionStorage.setItem(TRIED, online);
    sessionStorage.setItem(PLACE, JSON.stringify(place()));
    location.reload();
  } catch { /* geen internet of geen opslag: volgende keer weer */ }
}

/** Waar je was voordat de app zichzelf herlaadde, of null. */
export function takePlace() {
  try {
    const p = JSON.parse(sessionStorage.getItem(PLACE));
    sessionStorage.removeItem(PLACE);
    return p;
  } catch { return null; }
}
