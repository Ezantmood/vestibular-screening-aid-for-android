import { readFileSync } from 'node:fs';
import { Buffer } from 'node:buffer';
import { strict as assert } from 'node:assert';
import { randomBytes, createHash } from 'node:crypto';
import { clinicWorker } from './clinicWorker.mjs';
import { setup } from './clinicHarness.mjs';
import { listen } from './site.mjs';

const origin = 'https://preview.example';
const code = 'TEST-CODE-TEST-CODE';
const hash = (value) => createHash('sha256').update(value).digest('hex');
let shorten = false;
let block = false;
const sent = [];
let privatePaths = [];
let wrongAsset = false;
let previousWorker = false;
let replacing = false;
const upgrade = process.argv.includes('--upgrade');
const lookupFailure = process.argv.includes('--failed-lookup');
if (upgrade && process.argv.includes('--stale'))
  throw Error('Test upgrade and stale download separately');
async function prepare(root, config) {
  const pack = await clinicWorker(root, config);
  const {
    main,
    version,
    paths,
    assets: { manifest, files },
  } = pack;
  privatePaths = paths;
  assert(paths.includes('/eye.jpg'));
  const worker = (
    await import('data:text/javascript;base64,' + Buffer.from(main).toString('base64'))
  ).default;
  const env = {
    ACCESS_CODE: code,
    SESSION_KEY: randomBytes(32).toString('hex'),
    ACCESS_LIMIT: {
      async limit() {
        return { success: true };
      },
    },
    ASSETS: {
      async fetch(req) {
        const file = new URL(req.url).pathname;
        assert(!req.headers.has('cookie'));
        sent.push(file);
        // Loopback only. Give the tab an active previous service worker.
        // Its ready promise resolves before the replacement has all files.
        if (previousWorker && file === '/offline.js')
          return new Response(
            "self.addEventListener('activate', e => e.waitUntil(self.clients.claim()))",
          );
        if (replacing && file === '/vision/prepare.js')
          await new Promise((done) => setTimeout(done, 800));
        if (wrongAsset && file === '/vision/face_landmarker.task') return new Response('obsolete');
        const entry = files.get(manifest[file]?.hash);
        return entry ? new Response(entry.data) : new Response(null, { status: 404 });
      },
    },
  };
  const run = (path, init = {}, bindings = env) =>
    worker.fetch(new Request(origin + path, init), bindings);
  const grant = async (password, language = 'en') =>
    run('/access', {
      method: 'POST',
      headers: { origin },
      body: new URLSearchParams({ code: password, lang: language }),
    });
  for (const path of ['/', ...paths, '/session']) {
    const page = ['/', '/index.html'].includes(path);
    for (const method of ['HEAD', 'GET']) {
      const challenge = await run(path, { method });
      assert.equal(challenge.status, page ? 200 : 401);
      assert.match(challenge.headers.get('permissions-policy'), /camera=\(\)/);
      if (page && method === 'GET') {
        assert.equal(challenge.headers.get('x-preview-gate'), 'required');
        const text = await challenge.text();
        assert.match(text, /technical access code/);
        assert(!text.includes('/app.js'));
      }
    }
  }
  assert.equal(sent.length, 0);
  assert.equal((await grant('wrong')).status, 401);
  const response = await grant(code, 'vi');
  assert.equal(response.status, 303);
  assert.equal(response.headers.get('location'), '/?lang=vi');
  const raw = response.headers.getSetCookie().find((v) => v.startsWith('__Host-review='));
  assert.match(raw, /; Secure; HttpOnly; SameSite=Strict; Max-Age=1800/);
  const cookie = raw.split(';')[0];
  const auth = { headers: { cookie } };
  for (const path of paths) {
    const asset = await run(path, auth);
    assert.equal(asset.status, 200);
    if (path === '/eye.jpg') assert.equal(asset.headers.get('content-type'), 'image/jpeg');
    assert.equal(asset.headers.get('x-clinic-build'), version);
    assert.match(asset.headers.get('cache-control'), /no-store/);
    assert.match(asset.headers.get('permissions-policy'), /camera=\(self\), microphone=\(\)/);
    assert.equal(
      hash(new Uint8Array(await asset.arrayBuffer())),
      hash(files.get(manifest[path].hash).data),
    );
  }
  assert.equal((await run('/unlisted', auth)).status, 404);
  assert.equal(
    (await run('/app.js', auth, { ...env, ACCESS_CODE: 'TEST-CODE-ROTATED-XX' })).status,
    401,
  );
  assert.equal(
    (await run('/session', { headers: { cookie: cookie + '; __Host-preview-closed=1' } })).status,
    401,
  );
  assert.equal((await run('/session', auth)).status, 204);
  const out = await run('/logout', { method: 'POST', headers: { origin, cookie } });
  assert.equal(out.status, 204);
  assert.equal(out.headers.get('clear-site-data'), null);
  assert.match(out.headers.get('set-cookie'), /Max-Age=0/);
  assert.equal(
    (
      await run('/logout', {
        method: 'POST',
        headers: { origin: 'https://foreign.example', cookie },
      })
    ).status,
    403,
  );
  console.log(
    'Verified signed sessions and headers on',
    paths.length,
    'private assets, closing, rotation and separate origin.',
  );

  // HTTP loopback only. Test the production cookie attributes above and
  // map just the host cookie here for browsers requiring TLS for Secure.
  const host = await listen(async (req) => {
    const u = new URL(req.url);
    const headers = new Headers(req.headers);
    if (headers.get('origin') === url) headers.set('origin', origin);
    if (headers.get('cookie'))
      headers.set('cookie', headers.get('cookie').replace('test_session=', '__Host-review='));
    if (block) return new Response(null, { status: 401 });
    const res = await run(u.pathname + u.search, {
      method: req.method,
      headers,
      ...(req.method === 'POST' ? { body: await req.arrayBuffer() } : {}),
    });
    if (
      ['/', '/logout', '/access', '/session', '/offline.js'].includes(u.pathname) ||
      res.status >= 400
    )
      console.log(req.method, u.pathname, res.status);
    const set = res.headers.getSetCookie();
    if (set.length) {
      res.headers.delete('set-cookie');
      for (const value of set) {
        res.headers.append(
          'set-cookie',
          value.startsWith('__Host-review=')
            ? value.replace('__Host-review=', 'test_session=').replace('; Secure;', ';')
            : value,
        );
      }
    }
    if (shorten && u.pathname === '/session' && res.status === 204)
      res.headers.set('X-Review-Remaining', '3');
    const policy = res.headers.get('content-security-policy');
    if (policy)
      res.headers.set(
        'content-security-policy',
        policy.replace(/connect-src [^;]+/, "connect-src 'self'"),
      );
    return res;
  });
  const url = host.url.replace('127.0.0.1', 'localhost');
  return { ...host, url };
}

const t = await setup({ prepare });
const { page, server, context, get, login, click, enter, add } = t;
const gate = page.locator('input[name=code]');
const grant = async () => {
  await gate.fill(code);
  assert.ok(await gate.evaluate((node) => node.checkValidity()));
  await page.locator('button[type=submit]').click();
  await get('email').waitFor({ timeout: 15000 });
  console.log(t.name, 'Preview passed, verified account still required.');
};
const cachesEmpty = () =>
  page.waitForFunction(async () =>
    (await caches.keys()).every((v) => !v.startsWith('vsa-static-')),
  );
const offlineReady = () =>
  page.waitForFunction(() => !!navigator.serviceWorker.controller, undefined, { timeout: 60000 });
try {
  t.fixture.verified = true;
  await page.goto(server.url + '/?lang=vi');
  await gate.waitFor();
  assert.match(await page.locator('h1').innerText(), /Kiểm tra vận nhãn/);
  const android = page.getByRole('link', { name: 'Tải APK Android' });
  const version = JSON.parse(readFileSync('app.json', 'utf8')).expo.version;
  assert.equal(
    await android.getAttribute('href'),
    'https://github.com/Ezantmood/vestibular-screening-aid-for-android/releases/tag/v' +
      version +
      '-beta.1',
  );
  assert.match(await android.getAttribute('rel'), /noreferrer/);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  assert.match(await page.locator('.step').innerText(), /Bước 1\/2/);
  assert.equal(await get('email').count(), 0);
  await gate.fill('incorrect');
  await page.locator('button[type=submit]').click();
  await page.getByRole('alert').waitFor();
  assert.equal(await gate.getAttribute('aria-invalid'), 'true');
  assert.equal(await gate.inputValue(), '');
  await grant();
  assert.match(await page.locator('.account-step').innerText(), /Bước 2\/2/);
  assert.equal(await gate.count(), 0);
  assert.equal(await page.locator('html').getAttribute('lang'), 'vi');
  const exit = page.waitForResponse((r) => r.url().endsWith('/logout'), { timeout: 10000 });
  await get('exit-preview').click();
  assert.equal((await exit).status(), 204);
  await get('preview-closed').waitFor();
  await page.waitForFunction(() => !sessionStorage.getItem('vsa-preview-expiry'));
  await page.goto(server.url);
  await grant();
  await cachesEmpty();
  assert.equal(await page.evaluate(() => navigator.serviceWorker.controller), null);
  wrongAsset = process.argv.includes('--stale');
  previousWorker = upgrade;
  if (lookupFailure) {
    await page.evaluate(() => {
      const service = navigator.serviceWorker;
      const get = service.getRegistration.bind(service);
      service.getRegistration = async (...args) => {
        if (!window.lookupFailed) {
          window.lookupFailed = true;
          throw new DOMException('Transient status failure', 'AbortError');
        }
        return get(...args);
      };
    });
  }
  await login('a');
  await enter();
  if (lookupFailure) {
    await offlineReady();
    await click('tab-settings');
    await get('offline-status')
      .filter({ hasText: 'Offline files ready' })
      .waitFor({ timeout: 16000 });
    assert.equal(await page.evaluate(() => window.lookupFailed), true);
    await click('tab-records');
    console.log(
      'A failed initial status lookup did not block installation or bypass asset verification.',
    );
  }
  if (upgrade) {
    await offlineReady();
    previousWorker = false;
    replacing = true;
    await page.reload({ waitUntil: 'domcontentloaded' });
    await get('create').waitFor();
    await click('tab-settings');
    await get('offline-status')
      .filter({ hasText: 'An update is waiting' })
      .waitFor({ timeout: 22000 });
    assert.equal(await get('retry-offline').count(), 0);
    assert.ok(
      await page.evaluate(async () => !!(await navigator.serviceWorker.getRegistration())?.waiting),
    );
    replacing = false;
    // Navigate away to release the old controller, then reopen online.
    await page.goto('about:blank');
    await page.goto(server.url);
    await get('create').waitFor();
    await click('tab-settings');
    await get('offline-status')
      .filter({ hasText: 'Offline files ready' })
      .waitFor({ timeout: 18000 });
    await click('tab-records');
    console.log('The update waited for the old tab to close before reporting offline readiness.');
  }
  if (wrongAsset) {
    await click('tab-settings');
    await get('retry-offline').waitFor({ timeout: 22000 });
    assert.equal(await page.evaluate(() => !!navigator.serviceWorker.controller), false);
    wrongAsset = false;
    await click('retry-offline');
    await get('offline-status')
      .filter({ hasText: 'Offline files ready' })
      .waitFor({ timeout: 16000 });
    await click('tab-records');
    console.log('A stale model could not activate. Fresh download recovered.');
  }
  await add('a');
  console.log('Waiting for the static installation');
  await offlineReady();
  const files = await page.evaluate(async () => {
    const lists = await Promise.all(
      (await caches.keys()).map(async (id) =>
        (await (await caches.open(id)).keys()).map((r) => new URL(r.url).pathname),
      ),
    );
    return lists.flat().sort();
  });
  assert.deepEqual(files, privatePaths.filter((p) => p !== '/offline.js').sort());
  await context.setOffline(true);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await get('create').waitFor();
  await page.getByText('PersonAlpha', { exact: true }).first().waitFor();
  console.log(t.name, 'Verified offline reload and static-only cache after account entry.');
  await click('tab-settings');
  await get('offline-status').filter({ hasText: 'Offline files ready' }).waitFor({ timeout: 7000 });
  await context.setOffline(false);
  await click('exit');
  const loggedOut = page.waitForResponse((r) => r.url().endsWith('/logout'), { timeout: 10000 });
  await click('confirm-exit');
  assert.equal((await loggedOut).status(), 204);
  await get('preview-closed').waitFor();
  await cachesEmpty();
  assert.ok(!(await context.cookies()).some((c) => c.name === 'test_session'));
  await page.goto(server.url);
  await grant();
  await login('a');
  await get('create').waitFor();
  await page.getByText('PersonAlpha', { exact: true }).first().waitFor();
  console.log('Re-entry preserved encrypted chart after explicit logout.');
  await offlineReady();
  block = true;
  await page.reload({ waitUntil: 'domcontentloaded' });
  assert.equal(await get('create').count(), 0);
  assert.equal(await page.locator('script').count(), 0);
  block = false;
  await page.goto(server.url);
  await get('create').waitFor();
  shorten = true;
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await page.locator('.preview-expiry').waitFor();
  await context.setOffline(true);
  await get('preview-closed').waitFor({ timeout: 7500 });
  await cachesEmpty();
  assert.equal(await get('create').count(), 0);
  await context.setOffline(false);
  await context.clearCookies();
  await page.goto(server.url);
  await gate.waitFor();
  console.log(
    'Network denials take precedence over cache. Deadline locks offline. No chart UI remains.',
  );
  t.assertClean();
} catch (e) {
  await t.debug();
  throw e;
} finally {
  await t.finish();
}
