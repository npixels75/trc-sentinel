/* Service worker de VigiTrail : l'app s'ouvre sans réseau, et les tuiles de carte déjà vues restent en cache. */
const VERSION = 'jalon-v52'; // identifiant interne conservé ; changer aussi VERSION dans js/about.js
const TILE_CACHE = 'jalon-tiles';
const MAX_TILES = 3000;
const LEAFLET = 'https://unpkg.com/leaflet@1.9.4/dist/';
const SHELL = [
  './', './index.html', './css/app.css', './js/app.js', './js/db.js', './js/sync.js', './js/geo.js', './js/voice.js', './js/relief.js', './js/annot.js', './js/track.js', './js/near.js', './js/push.js', './js/about.js',
  './manifest.webmanifest', './icons/icon-192.png', './icons/icon-512.png', './icons/icon-maskable-512.png',
  './icons/apple-touch-icon.png', './icons/logo.png', './icons/favicon-64.png', './icons/wordmark.png',
  LEAFLET + 'leaflet.css', LEAFLET + 'leaflet.js', LEAFLET + 'images/layers.png', LEAFLET + 'images/layers-2x.png',
];
const TILE_HOSTS = ['tile.opentopomap.org', 'tile.openstreetmap.org'];

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(VERSION);
    await Promise.all(SHELL.map(url => cache.add(new Request(url, { cache: 'reload' })).catch(() => {})));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(k => k !== VERSION && k !== TILE_CACHE).map(k => caches.delete(k)));
    await self.clients.claim();
  })());
});

let putsSinceTrim = 0;
async function trimTiles() {
  const cache = await caches.open(TILE_CACHE);
  const keys = await cache.keys();
  const extra = keys.length - MAX_TILES;
  for (let i = 0; i < extra; i++) await cache.delete(keys[i]);
}

async function tileFirst(request) {
  const cache = await caches.open(TILE_CACHE);
  const hit = await cache.match(request);
  if (hit) return hit;
  const res = await fetch(request);
  if (res.ok && res.type !== 'opaque') {
    cache.put(request, res.clone());
    if (++putsSinceTrim >= 100) { putsSinceTrim = 0; trimTiles(); }
  }
  return res;
}

async function networkFirst(request) {
  const cache = await caches.open(VERSION);
  try {
    const res = await Promise.race([
      fetch(request, { cache: 'no-cache' }), // toujours revalider : les mises à jour arrivent tout de suite
      new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 4000)),
    ]);
    if (res.ok) cache.put(request, res.clone());
    return res;
  } catch (err) {
    const hit = await cache.match(request, { ignoreSearch: true }) ||
      (request.mode === 'navigate' ? await cache.match('./index.html') : null);
    if (hit) return hit;
    throw err;
  }
}

async function cacheFirst(request) {
  const cache = await caches.open(VERSION);
  const hit = await cache.match(request);
  if (hit) return hit;
  const res = await fetch(request);
  if (res.ok) cache.put(request, res.clone());
  return res;
}

self.addEventListener('fetch', event => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (TILE_HOSTS.some(h => url.hostname.endsWith(h))) event.respondWith(tileFirst(request));
  else if (url.origin === self.location.origin) event.respondWith(networkFirst(request));
  else if (url.href.startsWith(LEAFLET)) event.respondWith(cacheFirst(request));
});

/* ---------- Notifications push (voir js/push.js et supabase/functions/notify) ---------- */
self.addEventListener('push', event => {
  let msg = {};
  try { msg = event.data ? event.data.json() : {}; } catch (_) { msg = { body: event.data && event.data.text() }; }
  event.waitUntil(self.registration.showNotification(msg.title || 'VigiTrail', {
    body: msg.body || '',
    tag: msg.tag, // une nouvelle notification sur la même fiche remplace l'ancienne
    icon: './icons/icon-192.png',
    badge: './icons/favicon-64.png',
    data: { open: msg.open || '' },
  }));
});

// Toucher la notification : ouvre l'app (ou la ramène au premier plan) sur la fiche concernée.
self.addEventListener('notificationclick', event => {
  event.notification.close();
  const open = (event.notification.data && event.notification.data.open) || '';
  event.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const win = wins.find(w => new URL(w.url).origin === self.location.origin);
    if (win) {
      await win.focus().catch(() => {});
      win.postMessage({ type: 'open', open });
      return;
    }
    await self.clients.openWindow(open ? `./?open=${encodeURIComponent(open)}` : './');
  })());
});
