import { readFileSync } from 'node:fs';
import { Buffer } from 'node:buffer';
import { strict as assert } from 'node:assert';
import { createHash } from 'node:crypto';
import { clinicWorker } from './clinicWorker.mjs';
import { setup } from './clinicHarness.mjs';
import { listen } from './site.mjs';

const origin = 'https://preview.example';
const hash = (value) => createHash('sha256').update(value).digest('hex');
let block = false;
const sent = [];
let assetPaths = [];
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
  assetPaths = paths;
  assert(paths.includes('/eye.jpg'));
  const worker = (
    await import('data:text/javascript;base64,' + Buffer.from(main).toString('base64'))
  ).default;
  const env = {
    ASSETS: {
      async fetch(req) {
        const file = new URL(req.url).pathname;
        assert(!req.headers.has('cookie'));
        assert(!req.headers.has('range'));
        assert.equal(new URL(req.url).search, '');
        assert.equal(req.method, 'GET');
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
  for (const path of ['/', '/?lang=vi', '/?lang=en', ...paths]) {
    const file = path.startsWith('/?') || path === '/' ? '/index.html' : path;
    for (const method of ['GET', 'HEAD']) {
      const res = await run(path, { method });
      assert.equal(res.status, 200, path);
      assert.equal(res.headers.get('x-clinic-build'), version);
      assert.equal(res.headers.get('set-cookie'), null);
      assert.equal(res.headers.get('x-review-remaining'), null);
      assert.match(res.headers.get('cache-control'), /no-store/);
      assert.match(res.headers.get('permissions-policy'), /camera=\(self\), microphone=\(\)/);
      assert.match(res.headers.get('content-security-policy'), /frame-ancestors 'none'/);
      if (method === 'HEAD') assert.equal(res.body, null);
      else
        assert.equal(
          hash(Buffer.from(await res.arrayBuffer())),
          hash(files.get(manifest[file].hash).data),
        );
    }
  }
  const redirect = await worker.fetch(new Request('http://preview.example/?lang=vi'), env);
  assert.equal(redirect.status, 308);
  assert.equal(redirect.headers.get('location'), origin + '/?lang=vi');
  const legacy = await run('/?lang=vi', {
    headers: { cookie: '__Host-preview-closed=1; __Host-review=expired', range: 'bytes=0-15' },
  });
  assert.equal(legacy.status, 200);
  assert.doesNotMatch(await legacy.text(), /name="code"|private-preview/);
  assert.equal((await run('/', {}, {})).status, 503);
  const before = sent.length;
  for (const path of ['/session', '/logout', '/.env', '/records', '/app.js.map'])
    assert.equal((await run(path)).status, 404);
  assert.equal((await run('/app.js', { method: 'POST' })).status, 405);
  assert.equal((await run('/access', { method: 'POST' })).status, 405);
  const oldForm = await run('/access?next=https://invalid.test', {
    method: 'POST',
    headers: { origin },
  });
  assert.equal(oldForm.status, 303);
  assert.equal(oldForm.headers.get('location'), '/?lang=vi');
  assert.equal(oldForm.headers.get('set-cookie'), null);
  assert.equal(sent.length, before);
  console.log(
    'Direct access to',
    paths.length,
    'allowlisted files. Legacy cookies do not block sign-in.',
  );
  const host = await listen(async (req) => {
    const u = new URL(req.url);
    const headers = new Headers(req.headers);
    if (headers.get('origin') === url) headers.set('origin', origin);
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
const retiredRequests = [];
page.on('request', (r) => {
  const path = new URL(r.url()).pathname;
  if (['/session', '/access', '/logout'].includes(path)) retiredRequests.push(path);
});
const cachesEmpty = () =>
  page.waitForFunction(async () =>
    (await caches.keys()).every((v) => !v.startsWith('vsa-static-')),
  );
const offlineReady = () =>
  page.waitForFunction(() => !!navigator.serviceWorker.controller, undefined, { timeout: 60000 });
try {
  t.fixture.verified = true;
  await page.goto(server.url + '/?lang=vi');
  await get('email').waitFor();
  assert.equal(await page.locator('input[name=code], .account-step').count(), 0);
  assert.equal(await get('create').count(), 0);
  assert.equal(await page.locator('html').getAttribute('lang'), 'vi');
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
  await page.evaluate(() => sessionStorage.setItem('vsa-preview-expiry', '1'));
  await page.goto(server.url);
  await get('email').waitFor();
  assert.equal(await page.locator('input[name=code]').count(), 0);
  console.log(t.name, 'Direct Vietnamese and English sign-in with no code.');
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
  assert.deepEqual(files, assetPaths.filter((p) => p !== '/offline.js').sort());
  await context.setOffline(true);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await get('create').waitFor();
  await page.getByText('PersonAlpha', { exact: true }).first().waitFor();
  console.log(t.name, 'Verified offline reload and static-only cache after account entry.');
  await click('tab-settings');
  await get('offline-status').filter({ hasText: 'Offline files ready' }).waitFor({ timeout: 7000 });
  await context.setOffline(false);
  await click('exit');
  await click('confirm-exit');
  await get('email').waitFor();
  await cachesEmpty();
  assert.equal(await get('create').count(), 0);
  assert.equal(await page.locator('input[name=code]').count(), 0);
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
  // Advance past the retired half-hour limit, with trusted user input
  // inside each idle window. The account still expires after inactivity.
  for (let i = 0; i < 3; i++) {
    await page.evaluate(() => {
      const now = Date.now();
      Date.now = () => now + 11 * 60 * 1000;
    });
    await page.keyboard.press('Tab');
    await page.evaluate(() => window.dispatchEvent(new Event('pageshow')));
    await get('create').waitFor({ timeout: 5000 });
  }
  console.log('Active account remained open beyond 30 minutes.');
  await context.setOffline(true);
  await page.evaluate(() => {
    const now = Date.now();
    Date.now = () => now + 16 * 60 * 1000;
    window.dispatchEvent(new Event('pageshow'));
  });
  await get('email').waitFor({ timeout: 7500 });
  await cachesEmpty();
  assert.equal(await get('create').count(), 0);
  await context.setOffline(false);
  await page.goto(server.url);
  await get('email').waitFor();
  assert.equal(await page.locator('input[name=code]').count(), 0);
  if (!upgrade && !lookupFailure && !process.argv.includes('--stale')) {
    await login('a');
    await get('create').waitFor();
    const second = await context.newPage();
    await second.goto(server.url);
    const other = (id) => second.getByTestId(id);
    await other('email').fill('staff-a@example.invalid');
    await other('password').fill('TestAccount90');
    await other('authenticate').click();
    await other('create').waitFor();
    await other('exit').click();
    await other('confirm-exit').click();
    await other('email').waitFor();
    await get('email').waitFor({ timeout: 6000 });
    await second.close();
    await cachesEmpty();
    console.log('Signing out also closed the same account in another tab.');
  }
  assert.deepEqual(retiredRequests, []);
  console.log(
    'Network denials take precedence over cache. Idle logout returns directly to sign-in.',
  );
  t.assertClean();
} catch (e) {
  await t.debug();
  throw e;
} finally {
  await t.finish();
}
