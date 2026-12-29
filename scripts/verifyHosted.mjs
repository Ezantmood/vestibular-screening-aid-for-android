import { strict as assert } from 'node:assert';
import { Buffer } from 'node:buffer';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { clinicWorker } from './clinicWorker.mjs';
import { reviewWorker } from './reviewWorker.mjs';

// Use only a configured deployment. Never send credentials to a caller-supplied host.
const targets = new Map([
  ['stage', 'vestibular-review-stage'],
  ['review', 'vestibular-review'],
  ['preview', 'vestibular-clinic-preview'],
]);
const mode = process.argv[2];
if (!targets.has(mode)) throw Error('Choose stage, review or preview');
const origin = 'https://' + targets.get(mode) + '.little-crater.workers.dev';
const preview = mode === 'preview';
const pack = preview ? await clinicWorker() : await reviewWorker();
const paths = preview ? pack.paths : [...pack.files.keys()];
const digest = (bytes) => createHash('sha256').update(bytes).digest('hex');
async function call(path, init = {}) {
  return fetch(origin + path, { redirect: 'manual', signal: AbortSignal.timeout(90000), ...init });
}
async function verifyReview() {
  const closed = await call('/');
  if (closed.status !== 200 || !(await closed.text()).includes('name="code"'))
    throw Error('Access page unavailable: ' + closed.status);
  for (const path of [...paths, '/session']) {
    const res = await call(path);
    if (path === '/index.html') {
      if (res.status !== 200 || !(await res.text()).includes('name="code"'))
        throw Error('Missing page protection');
    } else {
      await res.body?.cancel();
      if (res.status !== 401)
        throw Error('Expected a closed asset ' + path + ' but got status ' + res.status);
    }
  }
  console.log('Server checked access on', paths.length, 'assets and the session endpoint.');
  if (!process.argv.includes('--closed-only')) {
    let input = '';
    for await (const chunk of process.stdin) input += chunk;
    const code = input.trim().split(/\s+/)[0];
    if (!/^[A-Z2-9]{4}(?:-[A-Z2-9]{4}){3}$/.test(code))
      throw Error('An access code on stdin is required');
    const login = await call('/access', {
      method: 'POST',
      headers: { origin },
      body: new URLSearchParams({ code }),
    });
    const raw = login.headers.getSetCookie().find((h) => h.startsWith('__Host-review='));
    if (login.status !== 303 || !raw?.includes('Secure; HttpOnly; SameSite=Strict; Max-Age=1800'))
      throw Error('Check login response and session attributes. Status ' + login.status);
    const cookie = raw.split(';')[0];
    const headers = { cookie };
    const status = await call('/session', { headers });
    assert.equal(status.status, 204);
    assert.ok(Number(status.headers.get('X-Review-Remaining')) > 0);
    await verifyAssets(headers);
    const bye = await call('/logout', { method: 'POST', headers: { cookie, origin } });
    assert.equal(bye.status, 303);
    assert.ok(bye.headers.get('set-cookie')?.includes('Max-Age=0'));
    console.log('Verified simulation sign-in and logout.');
  }
}

async function verifyAssets(headers = {}) {
  let size = 0;
  for (const path of paths) {
    const asset = await call(path, { headers });
    if (asset.status !== 200) throw Error('Missing asset ' + path + ' status ' + asset.status);
    assert.match(asset.headers.get('cache-control'), /no-store/);
    assert.match(
      asset.headers.get('permissions-policy'),
      preview ? /camera=\(self\), microphone=\(\)/ : /camera=\(\), microphone=\(\)/,
    );
    assert.match(asset.headers.get('content-security-policy'), /frame-ancestors 'none'/);
    if (preview) {
      assert.equal(asset.headers.get('x-clinic-build'), pack.version);
      assert.ok(!asset.headers.has('set-cookie'));
      assert.ok(!asset.headers.has('x-review-remaining'));
    }
    const data = Buffer.from(await asset.arrayBuffer());
    const content =
      !preview && path === '/index.html'
        ? data.toString().replace(/<meta name="review-remaining" content="[0-9]+">/, '')
        : data;
    const expected = preview
      ? await readFile(resolve('dist/clinic') + path)
      : pack.files.get(path).data;
    assert.equal(digest(content), digest(expected), 'Mismatch ' + path);
    size += data.length;
  }
  console.log(
    'Verified files, digests and permissions.',
    mode,
    pack.version,
    paths.length,
    'files',
    size,
    'bytes',
  );
}

if (preview) {
  const index = await readFile(resolve('dist/clinic/index.html'));
  for (const path of ['/', '/?lang=vi', '/?lang=en']) {
    const page = await call(path);
    assert.equal(page.status, 200);
    assert.equal(page.headers.get('x-clinic-build'), pack.version);
    assert.ok(!page.headers.has('set-cookie'));
    assert.equal(digest(Buffer.from(await page.arrayBuffer())), digest(index));
  }
  assert.equal((await call('/session')).status, 404);
  await verifyAssets();
} else await verifyReview();
