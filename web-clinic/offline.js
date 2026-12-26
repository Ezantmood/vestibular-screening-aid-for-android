// Only build assets are allowed. Firebase, charts, video, access pages and
// account requests are outside this manifest.
const version = 'BUILD_ID';
const gated = 'GATED';
const digests = new Map(Object.entries('STATIC_PATHS'));
const prefix = 'vsa-static-';
const cacheId = prefix + version;
async function clean(all) {
  const existing = await caches.keys();
  await Promise.all(
    existing
      .filter((id) => id.startsWith(prefix) && (all || id !== cacheId))
      .map((id) => caches.delete(id)),
  );
}
self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(cacheId);
      // An expired session returns a challenge or 401. Neither this response
      // nor an asset from a rolling upgrade may enter a working offline set.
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
      await clean(false);
      await self.clients.claim();
    })(),
  );
});
self.addEventListener('message', (event) => {
  if (!gated || event.data !== 'close-preview') return;
  event.waitUntil(
    (async () => {
      await clean(true);
      await self.registration.unregister();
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
      if (gated) {
        // Always honour a server challenge. A disconnected window can use
        // previously verified assets, with the gate and Firebase timeouts intact.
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
