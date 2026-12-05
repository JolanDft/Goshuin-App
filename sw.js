// Service worker : l'app fonctionne hors connexion après la première ouverture.
const VERSION = 'goshuin-v30';
const SHELL = [
  './', 'index.html', 'css/style.css', 'js/app.js', 'js/db.js', 'js/data.js', 'js/japan-map.js', 'js/editor.js', 'js/book3d.js', 'manifest.webmanifest',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png',
];
const LEAFLET = [
  'https://unpkg.com/maplibre-gl@4.7.1/dist/maplibre-gl.css',
  'https://unpkg.com/maplibre-gl@4.7.1/dist/maplibre-gl.js',
];
const TILES = 'goshuin-tiles-v2';   // l'ancien cache (avec des réponses « opaques » très lourdes) est supprimé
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
    for (const k of await caches.keys()) if (k.startsWith('goshuin-') && k !== VERSION && k !== TILES) await caches.delete(k);   // ne touche pas aux caches de la V2
    await self.clients.claim();
  })());
});

let puts = 0;
async function trimTiles() {
  if (++puts % 200) return;          // on ne fait le ménage que de temps en temps
  const c = await caches.open(TILES);
  const keys = await c.keys();
  for (let i = 0; i < keys.length - MAX_TILES; i++) await c.delete(keys[i]);
}

self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET') return;

  // Fonds de carte : réseau d'abord, sinon cache (zones déjà vues)
  if (url.hostname.endsWith('tile.openstreetmap.fr') || url.hostname === 'tiles.openfreemap.org' || url.pathname.startsWith('/elevation-tiles-prod/')) {
    e.respondWith((async () => {
      const c = await caches.open(TILES);
      try {
        const r = await fetch(e.request);
        if (r.ok) e.waitUntil(c.put(e.request, r.clone()).then(trimTiles).catch(() => {}));
        return r;
      } catch {
        return (await c.match(e.request)) || Response.error();
      }
    })());
    return;
  }

  // Recherche de lieux : toujours en ligne
  if (url.hostname.includes('nominatim')) return;

  // App : réseau d'abord (pour avoir toujours la dernière version), cache si hors connexion
  if (url.origin === location.origin) {
    e.respondWith((async () => {
      const c = await caches.open(VERSION);
      try {
        const r = await fetch(e.request, { cache: 'no-cache' });
        if (r.ok) c.put(e.request, r.clone());
        return r;
      } catch {
        return (await c.match(e.request, { ignoreSearch: true }))
          || (e.request.mode === 'navigate' ? await c.match('index.html') : null)
          || Response.error();
      }
    })());
    return;
  }

  // Leaflet : cache d'abord (version fixe)
  if (url.hostname === 'unpkg.com') {
    e.respondWith((async () => {
      const c = await caches.open(VERSION);
      const cached = await c.match(e.request);
      if (cached) return cached;
      const r = await fetch(e.request);
      if (r.ok) c.put(e.request, r.clone());
      return r;
    })());
  }
});
