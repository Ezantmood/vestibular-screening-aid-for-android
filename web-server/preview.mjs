import { clinicHeaders } from './clinicHeaders.mjs';

// The public Web serves only files from this build. Account sign-in and
// access to local records are handled separately in the application.
export function createPreview(build, types) {
  const paths = new Map(Object.entries(types));
  return {
    async fetch(request, env) {
      const headers = new Headers(clinicHeaders);
      headers.set('Strict-Transport-Security', 'max-age=31536000');
      const empty = (status) => new Response(null, { status, headers });
      try {
        const url = new URL(request.url);
        if (url.protocol !== 'https:') {
          headers.set(
            'Location',
            'https://' + url.host + (url.searchParams.get('lang') === 'vi' ? '/?lang=vi' : '/'),
          );
          return empty(308);
        }
        const path = url.pathname === '/' ? '/index.html' : url.pathname;
        // A tab left on the retired form can reach sign-in without reusing
        // its body, query string or cookies.
        if (
          path === '/access' &&
          (request.method === 'GET' ||
            (request.method === 'POST' && request.headers.get('Origin') === url.origin))
        ) {
          headers.set('Location', '/?lang=vi');
          return empty(303);
        }
        if (request.method !== 'GET' && request.method !== 'HEAD') {
          headers.set('Allow', 'GET, HEAD');
          return empty(405);
        }
        const mime = paths.get(path);
        if (!mime) return empty(404);
        if (!env.ASSETS) return empty(503);
        // Do not forward cookies, query strings or partial-content headers.
        const asset = await env.ASSETS.fetch(
          new Request(new URL(path, url.origin), {
            method: 'GET',
            redirect: 'manual',
          }),
        );
        if (asset.status !== 200 || request.method === 'HEAD')
          void asset.body?.cancel().catch(() => undefined);
        if (asset.status !== 200) return empty(503);
        headers.set('Content-Type', mime);
        headers.set('X-Clinic-Build', build);
        if (path === '/offline.js') headers.set('Service-Worker-Allowed', '/');
        return request.method === 'HEAD' ? empty(200) : new Response(asset.body, { headers });
      } catch {
        return empty(503);
      }
    },
  };
}
