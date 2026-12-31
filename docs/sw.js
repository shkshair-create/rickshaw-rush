// Offline cache for the game's big files (models, textures, sky, sounds).
// Pages and code always come from the network, so game updates are picked up at once.
// RULE: whenever a file under assets/ is added, removed or changed, bump ASSET_CACHE below.
// Each new value makes the browser drop the old cache on the next visit.
const ASSET_CACHE = 'rr-assets-2026-12-31-a';

self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('rr-assets-') && k !== ASSET_CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== self.location.origin) return;
  if (!url.pathname.includes('/assets/')) return;
  // Partial requests (audio seeking) are passed straight through.
  if (req.headers.has('range')) return;
  event.respondWith((async () => {
    const cache = await caches.open(ASSET_CACHE);
    const hit = await cache.match(req);
    if (hit) return hit;
    const res = await fetch(req);
    if (res.ok && res.status === 200) cache.put(req, res.clone());
    return res;
  })());
});
