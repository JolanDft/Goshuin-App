// Service worker : l'app fonctionne hors connexion après la première ouverture.
const VERSION = 'goshuin-v2';
const SHELL = [
  './', 'index.html', 'css/style.css', 'js/app.js', 'js/db.js', 'js/data.js', 'manifest.webmanifest',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png',
];
const LEAFLET = [
  'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css',
  'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js',
];
const TILES = 'goshuin-tiles';
const MAX_TILES = 1500;

self.addEventListener('install', e => {
  e.waitUntil((async () => {
    const c = await caches.open(VERSION);
    await c.addAll(SHELL);
    await Promise.all(LEAFLET.map(u => c.add(new Request(u, { mode: 'cors' })).catch(() => {})));
    self.skipWaiting();
  })());
});

self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k !== VERSION && k !== TILES) await caches.delete(k);
    await self.clients.claim();
  })());
});

async function trimTiles() {
  const c = await caches.open(TILES);
  const keys = await c.keys();
  for (let i = 0; i < keys.length - MAX_TILES; i++) await c.delete(keys[i]);
}

self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET') return;

  // Fonds de carte : réseau d'abord, sinon cache (zones déjà vues)
  if (url.hostname.endsWith('tile.openstreetmap.fr') || url.hostname.endsWith('tile.openstreetmap.org')) {
    e.respondWith((async () => {
      const c = await caches.open(TILES);
      try {
        const r = await fetch(e.request);
        if (r.ok || r.type === 'opaque') { c.put(e.request, r.clone()); trimTiles(); }
        return r;
      } catch {
        return (await c.match(e.request)) || Response.error();
      }
    })());
    return;
  }

  // Recherche de lieux : toujours en ligne
  if (url.hostname.includes('nominatim')) return;

  // App + Leaflet : cache d'abord, mise à jour en arrière-plan
  if (url.origin === location.origin || url.hostname === 'unpkg.com') {
    e.respondWith((async () => {
      const c = await caches.open(VERSION);
      const cached = await c.match(e.request, { ignoreSearch: true });
      const net = fetch(e.request).then(r => { if (r.ok) c.put(e.request, r.clone()); return r; }).catch(() => null);
      if (cached) { e.waitUntil(net); return cached; }
      const r = await net;
      if (r) return r;
      if (e.request.mode === 'navigate') return (await c.match('index.html')) || Response.error();
      return Response.error();
    })());
  }
});
