// Service worker: mette in cache tutti i file così il gioco funziona anche offline.
// Cambia VERSION a ogni aggiornamento per far scaricare la nuova versione.
const VERSION = 'altrove-v1';
const FILES = [
  './', 'index.html', 'manifest.webmanifest',
  'src/style.css', 'src/game.js', 'src/world.js', 'src/render.js', 'src/audio.js',
  'levels/levels.json',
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
