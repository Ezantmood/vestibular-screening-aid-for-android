import { signInPage } from './access.mjs';

export const lifetime = 30 * 60;
const sessionName = '__Host-review';
const encoder = new TextEncoder();
const common = {
  'Cache-Control': 'private, no-store, max-age=0',
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'same-origin',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'X-Robots-Tag': 'noindex, nofollow, noarchive',
  'Strict-Transport-Security': 'max-age=31536000',
  'Content-Security-Policy':
    "default-src 'none'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; media-src 'self'; script-src 'self'; connect-src 'self'; frame-ancestors 'none'; object-src 'none'; base-uri 'none'; form-action 'self'",
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), display-capture=(), payment=()',
};
const hex = (bytes) =>
  Array.from(new Uint8Array(bytes), (v) => v.toString(16).padStart(2, '0')).join('');
const keyFor = (env) =>
  crypto.subtle.importKey(
    'raw',
    encoder.encode(env.SESSION_KEY),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify'],
  );
const sign = (key, data) => crypto.subtle.sign('HMAC', key, encoder.encode(data));
const verify = (key, mac, data) => crypto.subtle.verify('HMAC', key, mac, encoder.encode(data));
function cookie(value, seconds) {
  return (
    sessionName + '=' + value + '; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=' + seconds
  );
}
function signedData(env, origin, value) {
  return ['review-session-v1', origin, env.ACCESS_CODE, value].join('\n');
}
async function issue(env, origin, now) {
  const value = String(now + lifetime) + '.' + hex(crypto.getRandomValues(new Uint8Array(16)));
  const mac = await sign(await keyFor(env), signedData(env, origin, value));
  return cookie(value + '.' + hex(mac), lifetime);
}
async function authorised(request, env, origin, now) {
  const raw = (request.headers.get('cookie') ?? '')
    .split(';')
    .map((v) => v.trim())
    .find((v) => v.startsWith(sessionName + '='));
  const parts = raw
    ?.slice(sessionName.length + 1)
    .match(/^(\d{10})\.([a-f0-9]{32})\.([a-f0-9]{64})$/);
  if (!parts) return 0;
  const [, end, id, mac] = parts,
    remaining = Number(end) - now;
  if (remaining <= 0 || remaining > lifetime) return 0;
  const bytes = Uint8Array.from(mac.match(/../g), (s) => parseInt(s, 16));
  const ok = await verify(await keyFor(env), bytes, signedData(env, origin, end + '.' + id));
  return ok ? remaining : 0;
}
async function formData(request) {
  const max = 1024;
  if (Number(request.headers.get('content-length')) > max || !request.body) return null;
  const reader = request.body.getReader(),
    buf = new Uint8Array(max);
  let size = 0;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    if (size + value.byteLength > max) {
      await reader.cancel();
      return null;
    }
    buf.set(value, size);
    size += value.byteLength;
  }
  return new URLSearchParams(new TextDecoder().decode(buf.subarray(0, size)));
}
function reply(status, body = null, extra = {}) {
  return new Response(body, { status, headers: { ...common, ...extra } });
}
const html = { 'Content-Type': 'text/html; charset=utf-8' };
const locationFor = (vi) => (vi ? '/?lang=vi' : '/');

export async function handle(request, env, files, now = Math.floor(Date.now() / 1000)) {
  const preview = files.preview === true;
  const url = new URL(request.url);
  const { pathname: path, origin } = url;
  const { method, headers } = request;
  if (url.protocol !== 'https:') return reply(308, null, { Location: 'https://' + url.host + '/' });
  if (
    !env.ACCESS_CODE ||
    env.ACCESS_CODE.length < 16 ||
    !env.SESSION_KEY ||
    env.SESSION_KEY.length < 32 ||
    !env.ACCESS_LIMIT
  )
    return reply(503);
  if (method === 'POST') {
    if (headers.get('origin') !== origin) return reply(403);
    if (path === '/logout') {
      if (preview) return reply(204, null, { 'Set-Cookie': cookie('', 0) });
      return reply(303, null, {
        Location: '/',
        'Set-Cookie': cookie('', 0),
        'Clear-Site-Data': '"cache", "storage"',
      });
    }
    if (path !== '/access') return reply(404);
    if (
      headers.get('content-type')?.split(';')[0].trim().toLowerCase() !==
      'application/x-www-form-urlencoded'
    )
      return reply(415);
    const { success } = await env.ACCESS_LIMIT.limit({
      key: headers.get('cf-connecting-ip') || 'unknown',
    });
    if (!success)
      return reply(
        429,
        signInPage(headers.get('accept-language')?.startsWith('vi'), 429, preview),
        {
          ...html,
          'Retry-After': '60',
        },
      );
    const form = await formData(request);
    if (!form) return reply(413);
    const vi = form.get('lang') === 'vi';
    const submitted = form.getAll('code');
    const candidate = (submitted.length === 1 ? submitted[0] : '')
      .trim()
      .toUpperCase()
      .replace(/[ -]/g, '');
    const key = await keyFor(env);
    const expected = await sign(key, 'code:' + env.ACCESS_CODE.replace(/-/g, ''));
    const match = await verify(key, expected, 'code:' + candidate);
    if (!match) return reply(401, signInPage(vi, 401, preview), html);
    const result = reply(303, null, {
      Location: locationFor(vi),
      'Set-Cookie': await issue(env, origin, now),
    });
    if (preview)
      result.headers.append(
        'Set-Cookie',
        '__Host-preview-closed=; Path=/; Secure; SameSite=Strict; Max-Age=0',
      );
    return result;
  }
  if (method !== 'GET' && method !== 'HEAD') return reply(405, null, { Allow: 'GET, HEAD, POST' });
  const page = path === '/' || path === '/index.html';
  // An explicit sign-out while offline cannot clear an HTTP-only cookie.
  // This deny-only flag also works until the next successful access request.
  const closing =
    preview &&
    (headers.get('cookie') ?? '').split(';').some((v) => v.trim() === '__Host-preview-closed=1');
  const remaining = closing ? 0 : await authorised(request, env, origin, now);
  if (!remaining) {
    if (!page) return reply(401);
    return reply(
      200,
      method === 'HEAD' ? null : signInPage(url.searchParams.get('lang') === 'vi', 200, preview),
      preview ? { ...html, 'X-Preview-Gate': 'required' } : html,
    );
  }
  if (path === '/session') return reply(204, null, { 'X-Review-Remaining': String(remaining) });
  if (preview) return files.serve(page ? '/index.html' : path, request, env, remaining);
  const item = files.get(page ? '/index.html' : path);
  if (!item) return reply(404);
  const content = page
    ? new TextDecoder()
        .decode(item.data)
        .replace('<head>', '<head><meta name="review-remaining" content="' + remaining + '">')
    : item.data;
  return reply(200, method === 'HEAD' ? null : content, { 'Content-Type': item.mime });
}
