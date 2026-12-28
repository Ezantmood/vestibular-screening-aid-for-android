import assert from 'node:assert/strict';
import { test } from 'node:test';
import { deployWorker } from './workerService.mjs';

// No network or live credentials. An update must keep both existing secrets
// and route every asset through the access check before serving it.
test('only the expected protected camera deployment can retain secrets', async (t) => {
  const request = {
    app: 'vestibular-clinic-preview',
    account: '0'.repeat(32),
    token: 'local-fixture',
    marker: 'demo',
    replace: 'old',
    version: 'new',
    namespaceId: '0',
    main: '',
    assets: { manifest: {}, files: new Map() },
  };
  let existing = 'old';
  let sent = false;
  const bindings = [{ type: 'secret_text', name: 'ACCESS_CODE' }];
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    const success = (result) => Response.json({ result, success: true });
    if (url.endsWith('/settings'))
      return success({ tags: ['demo', 'build-' + existing], bindings });
    if (url.endsWith('/assets-upload-session')) return success({ buckets: [], jwt: 'local' });
    if (url.endsWith('/subdomain')) return success({ enabled: true, previews_enabled: false });
    assert.equal(init.method, 'PUT');
    const data = JSON.parse(init.body.get('metadata'));
    assert.deepEqual(data.keep_bindings, ['secret_text']);
    assert.equal(data.assets.config.run_worker_first, true);
    assert.ok(!data.bindings.some((binding) => binding.type === 'secret_text'));
    assert.ok(data.bindings.some((binding) => binding.type === 'ratelimit'));
    assert.equal(data.observability.enabled, false);
    existing = request.version;
    sent = true;
    return success({});
  });
  await assert.rejects(deployWorker(request), /missing camera access/);
  await assert.rejects(deployWorker({ ...request, replace: null }), /Invalid access/);
  await assert.rejects(deployWorker({ ...request, app: 'vestibular-review' }), /Invalid access/);
  bindings.push({ type: 'secret_text', name: 'SESSION_KEY' });
  await assert.rejects(deployWorker({ ...request, replace: 'stale' }), /mismatch/);
  assert.equal(sent, false);
  t.mock.method(console, 'log', () => {});
  assert.equal(await deployWorker(request), request.version);
  assert.equal(sent, true);
});
