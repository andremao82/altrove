// Service worker: mette in cache tutti i file così il gioco funziona anche offline.
// Cambia VERSION a ogni aggiornamento per far scaricare la nuova versione.
const VERSION = 'altrove-v4';
const FILES = [
  './', 'index.html', 'manifest.webmanifest',
  'src/style.css?v=4', 'src/game.js?v=4', 'src/world.js?v=4', 'src/render.js?v=4', 'src/audio.js?v=4',
  'levels/levels.json', 'levels/generated.json',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// rete prima (così gli aggiornamenti arrivano subito), cache se offline
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  e.respondWith(
    fetch(e.request)
      .then((res) => {
        const copy = res.clone();
        caches.open(VERSION).then((c) => c.put(e.request, copy));
        return res;
      })
      .catch(() => caches.match(e.request, { ignoreSearch: true }))
  );
});
