import { strict as assert } from 'node:assert';
import { resolve } from 'node:path';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { createMockUserToken } from '@firebase/util';
import { chromium, webkit } from 'playwright';
import { buildClinic, serveClinic } from './clinicSite.mjs';

// A separate Firebase project name that cannot open the real app vault.
// SDK calls are intercepted before leaving the test browser.
export const projectId = 'demo-vestibular-synthetic';
export const fixtureConfig = {
  EXPO_PUBLIC_FIREBASE_PROJECT_ID: projectId,
  EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN: projectId + '.example',
  EXPO_PUBLIC_FIREBASE_API_KEY: 'local-test-only',
  EXPO_PUBLIC_FIREBASE_APP_ID: 'test-app',
};
export async function setup(options = {}) {
  const engine = process.argv.includes('--webkit') ? webkit : chromium;
  const name = engine.name();
  const profile = name + (options.layout ? '-layout' : '');
  const base = resolve('artifacts/test-clinic');
  await mkdir(base, { recursive: true });
  const root = await mkdtemp(base + '/' + profile + '-');
  const output = resolve('artifacts/browser/clinic-' + profile);
  await mkdir(output, { recursive: true });
  if (!options.prepare) await buildClinic(root, fixtureConfig);
  const server = options.prepare
    ? await options.prepare(root, fixtureConfig)
    : await serveClinic(root, 0, true);
  const browser = await engine.launch({ timeout: 120000, ...options.launch });
  const context = await browser.newContext({
    viewport: name === 'webkit' ? { width: 390, height: 844 } : { width: 1380, height: 920 },
    hasTouch: name === 'webkit',
    isMobile: name === 'webkit',
    ...options.context,
  });
  const page = await context.newPage();
  page.setDefaultTimeout(45000);
  const fixture = {
    verified: false,
    sent: [],
    uid: 'a',
    sample: null,
    blockFeedback: false,
    feedback: [],
  };
  const errors = [];
  const calls = [];
  context.on('page', (p) => p.on('pageerror', (e) => errors.push(e.message.slice(0, 130))));
  page.on('pageerror', (e) => errors.push(e.message.slice(0, 130)));
  page.on('console', (m) => {
    if (m.type() === 'error' && /Content Security Policy/.test(m.text())) errors.push('CSP error');
  });
  const users = { a: 'staff-a@example.invalid', b: 'staff-b@example.invalid' };
  // WebKit can delegate requests to a service worker before Playwright
  // routing. Intercept SDK fetch in the test context and keep connect-src
  // restricted to this loopback origin as a second guard.
  await context.route('https://**/*', (route) => route.abort());
  await context.exposeBinding('localFirebase', async (_, href, method, data) => {
    const url = new URL(href);
    const send = (json, status = 200) => ({ status, json });
    let body = {};
    try {
      body = JSON.parse(data || '{}');
    } catch {
      /* form */
    }
    const endpoint = url.pathname.split(':').at(-1);
    calls.push([url.hostname, endpoint, method]);
    if (/PrivateChart|PersonAlpha|PersonBeta|NoteOnlyOnDevice|LocalCase707/.test(data ?? ''))
      errors.push('Chart in external request');
    if (url.hostname === 'identitytoolkit.googleapis.com') {
      if (body.email) fixture.uid = body.email === users.b ? 'b' : 'a';
      const uid = fixture.uid;
      const email = users[uid];
      const user = {
        localId: uid,
        email,
        emailVerified: fixture.verified,
        createdAt: '1790000000000',
        lastLoginAt: '1790000000000',
        providerUserInfo: [{ providerId: 'password', federatedId: email, email }],
      };
      if (endpoint === 'lookup') return send({ users: [user] });
      if (endpoint === 'sendOobCode') {
        fixture.sent.push(body.requestType);
        return send({ email });
      }
      if (['signInWithPassword', 'signUp'].includes(endpoint)) {
        if (body.password !== 'TestAccount90')
          return send({ error: { code: 400, message: 'INVALID_LOGIN_CREDENTIALS' } }, 400);
        const idToken = createMockUserToken(
          {
            sub: uid,
            email,
            email_verified: fixture.verified,
            iat: Math.floor(Date.now() / 1000),
            firebase: { sign_in_provider: 'password', identities: { email: [email] } },
          },
          projectId,
        );
        return send({ ...user, refreshToken: 'mock', idToken, expiresIn: '3600' });
      }
    }
    if (url.hostname === 'securetoken.googleapis.com') {
      const idToken = createMockUserToken(
        {
          sub: fixture.uid,
          email: users[fixture.uid],
          email_verified: fixture.verified,
          iat: Math.floor(Date.now() / 1000),
        },
        projectId,
      );
      return send({
        access_token: idToken,
        id_token: idToken,
        refresh_token: 'mock',
        expires_in: '3600',
        user_id: fixture.uid,
        project_id: projectId,
      });
    }
    if (url.hostname === 'firestore.googleapis.com') {
      if (endpoint === 'commit') {
        const write = body.writes[0].update;
        if (write.name.includes('clinicSampleBackups')) fixture.sample = write;
        else if (write.name.includes('clinicFeedback')) {
          fixture.feedback.push(write);
          if (fixture.blockFeedback)
            return send({ error: { message: 'Unavailable', status: 'UNAVAILABLE' } }, 503);
        } else errors.push('Unexpected collection');
        return send({
          writeResults: [{ updateTime: '2026-01-01T01:01:01.001Z' }],
          commitTime: '2026-01-01T01:01:01.001Z',
        });
      }
      if (endpoint === 'batchGet' && fixture.sample)
        return send([
          {
            found: {
              ...fixture.sample,
              createTime: '2026-01-01T01:01:01.001Z',
              updateTime: '2026-01-01T01:01:01.001Z',
            },
            readTime: '2026-01-01T01:01:01.001Z',
          },
        ]);
    }
    errors.push('Unrecognised external request ' + url.hostname + ' ' + endpoint);
    return send({ error: { message: 'unrecognised request' } }, 400);
  });
  await context.addInitScript(() => {
    const fetchOriginal = window.fetch.bind(window);
    window.fetch = async (input, init) => {
      const request = new Request(input, init);
      const url = new URL(request.url);
      if (url.origin === location.origin || url.protocol === 'data:') return fetchOriginal(request);
      const { status, json } = await window.localFirebase(
        request.url,
        request.method,
        await request.text(),
      );
      return new Response(JSON.stringify(json), {
        status,
        headers: { 'Content-Type': 'application/json' },
      });
    };
  });
  const get = (id) => page.getByTestId(id);
  const click = (id) => get(id).click();
  const fill = (id, value) => get(id).fill(value);
  const shot = (id) =>
    page.screenshot({ path: output + '/' + id + '.png', fullPage: true, timeout: 90000 });
  const load = async () => {
    await page.goto(server.url, { waitUntil: 'domcontentloaded' });
    await get('email').waitFor();
  };
  const login = async (uid, registration = false) => {
    if (registration) await click('register');
    await fill('email', users[uid]);
    await fill('password', 'TestAccount90');
    if (registration) await fill('confirm', 'TestAccount90');
    await click('authenticate');
  };
  const enter = async () => {
    await click('tutorial-done');
    await get('create').waitFor();
    await page.locator('dialog').waitFor({ state: 'detached' });
  };
  const logout = async () => {
    await click('exit');
    await click('confirm-exit');
    await get('email').waitFor();
  };
  const add = async (uid) => {
    await click('create');
    await fill('person-name', uid === 'a' ? 'PersonAlpha' : 'PersonBeta');
    await fill('birth', '1997-02-03');
    await fill('external-id', 'LocalCase707-' + uid);
    await fill('person-notes', 'NoteOnlyOnDevice');
    await click('save-person');
    await get('edit-person').waitFor();
  };
  const finish = async () => {
    await context.close();
    await browser.close();
    server.close();
    await rm(root, { recursive: true, force: true });
  };
  const debug = async () => {
    console.log({
      calls: calls.slice(-5),
      errors: errors.slice(-5),
      screen: (
        await page
          .locator('body')
          .innerText({ timeout: 3000 })
          .catch(() => '')
      ).slice(0, 340),
    });
    await shot('failure').catch(() => undefined);
  };
  return {
    fixture,
    page,
    context,
    server,
    browser,
    engine,
    name,
    output,
    root,
    get,
    click,
    fill,
    shot,
    load,
    login,
    enter,
    logout,
    add,
    finish,
    debug,
    assertClean: () => assert.deepEqual(errors, []),
  };
}
