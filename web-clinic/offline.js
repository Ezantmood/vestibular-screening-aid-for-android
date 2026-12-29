// Only build assets are allowed. Firebase, charts, video and
// account requests are outside this manifest.
const version = 'BUILD_ID';
const hosted = 'HOSTED';
const digests = new Map(Object.entries('STATIC_PATHS'));
const prefix = 'vsa-static-';
const cacheId = prefix + version;
async function clean() {
  const existing = await caches.keys();
  await Promise.all(
    existing.filter((id) => id.startsWith(prefix) && id !== cacheId).map((id) => caches.delete(id)),
  );
}
self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(cacheId);
      // Reject errors and mixed builds during a rolling deployment.
      await cache.addAll(
        Array.from(
          digests,
          ([file, integrity]) =>
            new Request(file, {
              integrity,
              credentials: 'same-origin',
              cache: 'no-store',
              redirect: 'error',
            }),
        ),
      );
    })(),
  );
});
self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      await clean();
      await self.clients.claim();
    })(),
  );
});
self.addEventListener('fetch', (event) => {
  const r = event.request,
    url = new URL(r.url);
  if (r.method !== 'GET' || url.origin !== self.location.origin) return;
  const file = url.pathname === '/' ? '/index.html' : url.pathname;
  const language = file === '/index.html' && ['?lang=vi', '?lang=en'].includes(url.search);
  if (!digests.has(file) || (url.search && !language)) return;
  event.respondWith(
    (async () => {
      if (hosted) {
        // Prefer the live release. Fall back to verified assets only when offline.
        try {
          return await fetch(r);
        } catch {
          return (await caches.match(file, { cacheName: cacheId })) ?? Response.error();
        }
      }
      return (await caches.match(file, { cacheName: cacheId })) ?? fetch(r);
    })(),
  );
});
