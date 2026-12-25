// Eerst het netwerk, anders de laatst bewaarde versie. API-verkeer blijft erbuiten.
const CACHE = 'bg-v10';
const FILES = ['./', 'index.html', 'style.css', 'config.js', 'manifest.webmanifest',
  ...['app', 'icons', 'rules', 'stats', 'store', 'update', 'version', 'pack', 'scan', 'vision', 'samples', 'chart', 'sound', 'finale', 'sheet', 'paper', 'reader', 'ink', 'digits', 'letters'].map((f) => `js/${f}.js`), 'icons/icon-192.png'];

// De browser houdt bestanden zelf ook vast en vraagt dan niets na. Met deze kop doet hij dat wel,
// zodat oude en nieuwe bestanden na een update nooit door elkaar lopen.
const alwaysAsk = (res) => {
  if (!res.ok) return res;
  const headers = new Headers(res.headers);
  headers.set('Cache-Control', 'no-cache');
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
};

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  // no-cache: vraag altijd na of het bestand nog klopt, anders blijft een oude versie tot 10 minuten hangen.
  const ask = e.request.mode === 'navigate' ? fetch(e.request.url, { cache: 'no-cache', redirect: 'manual' })
    : fetch(e.request, { cache: e.request.cache === 'no-store' ? 'no-store' : 'no-cache' });
  e.respondWith(
    ask
      .then((res) => {
        if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); }
        return alwaysAsk(res);
      })
      .catch(() => caches.match(e.request, { ignoreSearch: true }).then((r) => (r ? alwaysAsk(r) : Response.error()))),
  );
});
