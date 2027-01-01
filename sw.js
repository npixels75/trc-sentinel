/* Service worker de VigiTrail : l'app s'ouvre sans réseau, et les tuiles de carte déjà vues restent en cache. */
const VERSION = 'jalon-v75'; // identifiant interne conservé ; changer aussi VERSION dans js/about.js
const TILE_CACHE = 'jalon-tiles';
const MAX_TILES = 3000;
const LEAFLET = 'https://unpkg.com/leaflet@1.9.4/dist/';
const SHELL = [
  './', './index.html', './css/app.css', './js/app.js', './js/theme.js', './js/entree.js', './js/ui.js', './js/clean.js', './js/db.js', './js/sync.js', './js/geo.js', './js/voice.js', './js/relief.js', './js/annot.js', './js/track.js', './js/chrono.js', './js/crew.js', './js/near.js', './js/push.js', './js/team.js', './js/car.js', './js/news.js', './js/about.js', './js/reports.js', './js/qr.js', './js/share.js', './js/hunt.js', './lib/jsqr/jsQR.js',
  './carte/', './carte/index.html', './carte/carte.css', './carte/carte.js', './carte/signaler.js', './carte/chasse.js', // carte publique
  './manifest.webmanifest', './icons/icon-192.png', './icons/icon-512.png', './icons/icon-maskable-512.png',
  './icons/apple-touch-icon.png', './icons/logo.png', './icons/favicon-64.png', './icons/wordmark.png',
  LEAFLET + 'leaflet.css', LEAFLET + 'leaflet.js', LEAFLET + 'images/layers.png', LEAFLET + 'images/layers-2x.png',
];
const TILE_HOSTS = ['tile.opentopomap.org', 'tile.openstreetmap.org'];

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    // L'app s'installe en entier ou pas du tout : jamais une page neuve avec un ancien script.
    const cache = await caches.open(VERSION);
    await Promise.all(SHELL.map(async url => {
      const own = url.startsWith('./');
      try {
        const res = await fetch(own ? `${url}?v=${VERSION}` : url, { cache: 'reload' });
        if (!res.ok) throw new Error(`${url} : ${res.status}`);
        // Copie sans l'adresse « ?v= » : chaque fichier garde son adresse normale.
        await cache.put(url, own ? new Response(await res.blob(), { headers: { 'content-type': res.headers.get('content-type') || '' } }) : res);
      } catch (err) {
        if (own) throw err; // l'ancienne version reste en service ; nouvel essai à la prochaine ouverture
        const old = await caches.match(url);
        if (old) await cache.put(url, old);
      }
    }));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(k => k !== VERSION && k !== TILE_CACHE).map(k => caches.delete(k)));
    await self.clients.claim();
    // Les pages ouvertes avec une autre version se rechargent (voir js/app.js).
    (await self.clients.matchAll({ type: 'window' })).forEach(c => c.postMessage({ type: 'version', version: VERSION }));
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

// Fichiers de l'app : toujours ceux de la version installée, tous du même lot.
const SHELL_PATHS = new Set(SHELL.filter(u => u.startsWith('./')).map(u => new URL(u, self.location).pathname));
async function shellFirst(request) {
  const cache = await caches.open(VERSION);
  return await cache.match(request, { ignoreSearch: true }) || networkFirst(request);
}

// Le reste du site (guide de l'utilisateur).
async function networkFirst(request) {
  const cache = await caches.open(VERSION);
  try {
    const res = await Promise.race([
      fetch(request, { cache: 'no-cache' }),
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
  else if (url.origin === self.location.origin) event.respondWith(SHELL_PATHS.has(url.pathname) ? shellFirst(request) : networkFirst(request));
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
    const home = new URL('./', self.location).pathname; // l'app de l'équipe, pas la carte publique ni le guide
    const win = wins.find(w => { const u = new URL(w.url); return u.origin === self.location.origin && [home, home + 'index.html'].includes(u.pathname); });
    if (win) {
      await win.focus().catch(() => {});
      win.postMessage({ type: 'open', open });
      return;
    }
    await self.clients.openWindow(open ? `./?open=${encodeURIComponent(open)}` : './');
  })());
});
