// This manifest contains only content-hashed build inputs. Requests to the
// identity service, feedback and cloud backup never pass through this cache.
const version = 'BUILD_ID';
const paths = new Set('STATIC_PATHS');
const prefix = 'vsa-static-';
const cacheId = prefix + version;
self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(cacheId);
      await cache.addAll(Array.from(paths));
    })(),
  );
});
self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      for (const id of await caches.keys())
        if (id.startsWith(prefix) && id !== cacheId) await caches.delete(id);
      await self.clients.claim();
    })(),
  );
});
self.addEventListener('fetch', (event) => {
  const r = event.request,
    url = new URL(r.url);
  if (r.method !== 'GET' || url.origin !== self.location.origin || url.search) return;
  const file = url.pathname === '/' ? '/index.html' : url.pathname;
  if (!paths.has(file)) return;
  event.respondWith(
    (async () => {
      const cache = await caches.open(cacheId);
      return (await cache.match(file)) ?? fetch(r);
    })(),
  );
});
