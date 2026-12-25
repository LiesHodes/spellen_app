// Eerst het netwerk, anders de laatst bewaarde versie. API-verkeer blijft erbuiten.
const CACHE = 'bg-v9';
const FILES = ['./', 'index.html', 'style.css', 'config.js', 'manifest.webmanifest',
  ...['app', 'icons', 'rules', 'stats', 'store', 'pack', 'scan', 'vision', 'samples', 'chart', 'sound', 'finale', 'sheet', 'paper', 'reader', 'ink', 'digits', 'letters'].map((f) => `js/${f}.js`), 'icons/icon-192.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(
    fetch(e.request)
      .then((res) => {
        if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); }
        return res;
      })
      .catch(() => caches.match(e.request, { ignoreSearch: true }).then((r) => r || Response.error())),
  );
});
