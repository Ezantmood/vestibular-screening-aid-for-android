import { handle } from './handler.mjs';
import { clinicHeaders } from './clinicHeaders.mjs';

// Only the signed gate can reach the static binding. The browser never
// supplies a URL for the internal fetch, a cookie, or a range to the binding.
export function createPreview(build, types) {
  const paths = new Map(Object.entries(types));
  const site = {
    preview: true,
    async serve(path, request, env, remaining) {
      const mime = paths.get(path);
      if (!mime || !env.ASSETS) return new Response(null, { status: 404, headers: clinicHeaders });
      const url = new URL(path, new URL(request.url).origin);
      const asset = await env.ASSETS.fetch(new Request(url, { method: 'GET', redirect: 'manual' }));
      if (asset.status !== 200) return new Response(null, { status: 503, headers: clinicHeaders });
      const headers = new Headers(clinicHeaders);
      headers.set('Content-Type', mime);
      headers.set('X-Clinic-Build', build);
      headers.set('Strict-Transport-Security', 'max-age=31536000');
      if (path === '/index.html') headers.set('X-Review-Remaining', String(remaining));
      if (path === '/offline.js') headers.set('Service-Worker-Allowed', '/');
      if (request.method === 'HEAD') {
        void asset.body?.cancel().catch(() => undefined);
        return new Response(null, { headers });
      }
      return new Response(asset.body, { headers });
    },
  };
  return {
    async fetch(request, env) {
      try {
        return await handle(request, env, site);
      } catch {
        return new Response(null, {
          status: 503,
          headers: {
            'Cache-Control': 'no-store',
            'Permissions-Policy': 'camera=(), microphone=()',
          },
        });
      }
    },
  };
}
