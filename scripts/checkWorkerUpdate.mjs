import assert from 'node:assert/strict';
import { test } from 'node:test';
import { deployWorker } from './workerService.mjs';

// No network or live credentials. Only the camera site serves public files.
test('the camera Web deploys without a code and keeps version checks', async (t) => {
  const request = {
    app: 'vestibular-clinic-preview',
    account: '0'.repeat(32),
    token: 'local-fixture',
    marker: 'demo',
    replace: 'old',
    version: 'new',
    main: '',
    assets: { manifest: {}, files: new Map() },
  };
  let existing = 'old';
  let sent = false;
  const bindings = [];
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
    assert.deepEqual(data.bindings, [{ name: 'ASSETS', type: 'assets' }]);
    assert.equal(data.observability.enabled, false);
    existing = request.version;
    sent = true;
    return success({});
  });
  await assert.rejects(deployWorker({ ...request, replace: null }), /already exists/);
  await assert.rejects(deployWorker({ ...request, code: 'legacy' }), /Unexpected camera/);
  await assert.rejects(deployWorker({ ...request, assets: null }), /Unexpected camera/);
  for (const app of ['vestibular-review', 'vestibular-review-stage'])
    await assert.rejects(deployWorker({ ...request, app }), /Invalid access/);
  await assert.rejects(deployWorker({ ...request, replace: 'stale' }), /mismatch/);
  assert.equal(sent, false);
  t.mock.method(console, 'log', () => {});
  assert.equal(await deployWorker(request), request.version);
  assert.equal(sent, true);
});
