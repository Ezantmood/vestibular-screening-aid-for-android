import { Buffer } from 'node:buffer';
import { strict as assert } from 'node:assert';
import { randomBytes } from 'node:crypto';
import { reviewWorker } from './reviewWorker.mjs';
const { files, source, version } = await reviewWorker();
const { handle, lifetime } = await import(
  'data:text/javascript;base64,' + Buffer.from(source).toString('base64')
);
const now = 1800000000;
const origin = 'https://simulation.example';
const code = 'TEST-CODE-TEST-CODE';
const env = {
  ACCESS_CODE: code,
  SESSION_KEY: randomBytes(32).toString('hex'),
  ACCESS_LIMIT: {
    async limit() {
      return { success: true };
    },
  },
};
const call = (path, options = {}, bindings = env, clock = now) =>
  handle(new Request(origin + path, options), bindings, files, clock);
for (const path of files.keys()) {
  const denied = await call(path);
  if (path === '/index.html') assert.match(await denied.text(), /name="code"/);
  else assert.equal(denied.status, 401);
}
const entry = await call('/');
assert.equal(entry.headers.get('Referrer-Policy'), 'same-origin', 'Forms must supply an Origin');
assert.match(entry.headers.get('Permissions-Policy'), /camera=\(\)/);
assert(!(await entry.text()).includes(code));
const viEntry = await (await call('/?lang=vi')).text();
assert.match(viEntry, /Mã truy cập/);
assert.match(viEntry, /Mô phỏng/);
assert.match(viEntry, /Không cần camera/);
assert(!viEntry.includes('<aside'));
assert(
  viEntry.includes(
    files.get('/symbol.svg').data.toString().replace('<svg ', '<svg aria-hidden="true" '),
  ),
);
assert.equal((await call('/', {}, {})).status, 503);
const access = (candidate, from = origin) => ({
  method: 'POST',
  headers: { origin: from },
  body: new URLSearchParams({ code: candidate }),
});
assert.equal((await call('/access', access('wrong'))).status, 401);
assert.equal((await call('/access', access(code, 'https://other.example'))).status, 403);
assert.equal(
  (
    await call('/access', access(code), {
      ...env,
      ACCESS_LIMIT: { limit: async () => ({ success: false }) },
    })
  ).status,
  429,
);
assert.equal((await call('/access', access('X'.repeat(2000)))).status, 413);
const entered = await call('/access', access(code));
assert.equal(entered.status, 303);
assert.equal(entered.headers.get('location'), '/');
const cookie = entered.headers.get('set-cookie');
assert(!cookie.includes(code));
for (const term of ['__Host-', 'HttpOnly', 'SameSite=Strict', 'Path=/', 'Secure', 'Max-Age=1800'])
  assert(cookie.includes(term));
const options = { headers: { cookie: cookie.split(';')[0] } };
for (const path of files.keys()) {
  const response = await call(path, options);
  assert.equal(response.status, 200);
  assert.match(response.headers.get('cache-control'), /no-store/);
  assert.match(response.headers.get('Content-Security-Policy'), /frame-ancestors 'none'/);
  if (path !== '/index.html')
    assert.deepEqual(Buffer.from(await response.arrayBuffer()), files.get(path).data);
  else assert.match(await response.text(), /review-remaining/);
}
assert.equal((await call('/session', options, env, now + lifetime - 1)).status, 204);
assert.equal((await call('/session', options, env, now + lifetime)).status, 401);
assert.equal(
  (await call('/session', options, { ...env, ACCESS_CODE: 'OTHER-CODE-OTHER-ONE' })).status,
  401,
);
assert.equal(
  (await call('/session', options, { ...env, SESSION_KEY: randomBytes(32).toString('hex') }))
    .status,
  401,
);
const exit = await call('/logout', access(''));
assert.equal(exit.status, 303);
assert.match(exit.headers.get('set-cookie'), /Max-Age=0/);
console.log(
  'Access checks passed',
  version,
  files.size,
  'private assets, expiry, rotation and logout',
);
