// App-Dateien offline verfügbar machen. Bei jeder Änderung an App-Dateien VERSION erhöhen.
// Der Cache-Name beginnt mit "reise-", weil andere Apps unter derselben Adresse eigene Caches haben.
const VERSION = 'reise-1.8.0';
const ASSETS = ['./', './index.html', './manifest.webmanifest', './css/app.css', './js/app.js', './js/store.js', './js/sprache.js', './js/info.js', './js/teilen.js', './js/strassen.js', './js/wetter.js', './js/kalender.js', './lib/d3.min.js', './lib/topojson.min.js', './laender.json',
  './fonts/overpass-latin-400-normal.woff2', './fonts/overpass-latin-600-normal.woff2', './fonts/overpass-latin-800-normal.woff2', './icons/icon.svg', './icons/icon-192.png', './icons/apple-touch-icon.png'];
self.addEventListener('install', (e) => e.waitUntil(caches.open(VERSION).then((c) => c.addAll(ASSETS.map((u) => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', (e) => e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith('reise-') && k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim())));
// Sofort aus dem Speicher anzeigen. Neue Versionen kommen über eine neue VERSION.
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  // Fehlt etwas (andere Apps unter dieser Adresse räumen teils alle Caches weg), wird es neu geladen und wieder abgelegt.
  e.respondWith(caches.open(VERSION).then((c) => c.match(e.request, { ignoreSearch: true }).then((r) => r || fetch(e.request).then((n) => {
    if (n.ok) e.waitUntil(c.put(e.request.url.split(/[?#]/)[0], n.clone()));
    return n;
  }))));
});
