import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { chromium, webkit } from 'playwright';
import { androidDocument } from './androidUiFixture.mjs';
import { androidAccessAssets } from './androidAccessFixture.mjs';

const assets = await androidAccessAssets();
const axe = await readFile('node_modules/axe-core/axe.min.js', 'utf8');

async function check(browser, lang, fontScale) {
  const size = { width: fontScale === 1 ? 390 : 320, height: fontScale === 1 ? 844 : 640 };
  const page = await browser.newPage({ viewport: size, permissions: [], hasTouch: true });
  const errors = [];
  const tag = [browser.browserType().name(), lang, fontScale].join('-');
  page.on('pageerror', (e) => errors.push(e.message));
  await page.route('**/*', (r) => {
    errors.push('Unexpected network request');
    return r.abort();
  });
  page.setDefaultTimeout(6000);
  const get = (id) => page.getByTestId(id);
  const click = (id) => get(id).click();
  const show = (id) => get(id).waitFor();
  const gone = (id) => get(id).waitFor({ state: 'detached' });
  const read = () =>
    page.evaluate(() => ({
      cues: window.lab.cues,
      calls: window.lab.calls,
      permissions: window.lab.permissions,
      unchanged: window.old === JSON.stringify(window.data.sessions),
      quick: JSON.parse(window.lab.session)?.biometricEnabled,
      status: window.auth.gate.status,
    }));
  const flags = (patch) =>
    page.evaluate((patch) => Object.assign(window.lab, patch) && null, patch);
  const keyBack = () => page.evaluate(() => window.dispatchEvent(new Event('goback')));
  const stage = (value) =>
    page.evaluate(
      (value) => window.dispatchEvent(new CustomEvent('stage', { detail: value })),
      value,
    );
  const settle = () =>
    page.evaluate(
      () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(true)))),
    );
  async function start(initial = 'login', options = {}) {
    await page.goto('about:blank');
    await page.setViewportSize(size);
    await page.setContent(
      androidDocument(assets, {
        lang,
        fontScale,
        initial,
        visitHistory: true,
        reducedMotion: fontScale === 2,
        ...options,
      }),
    );
    await page.waitForFunction(() => window.auth?.booting === false);
    await page.evaluate(() => document.fonts.ready);
    await settle();
  }
  async function layout(id) {
    await show(id);
    await page.waitForFunction(() => {
      const title = document.querySelector('[data-testid="auth-title"]');
      if (!title) return false;
      for (let node = title; node; node = node.parentElement)
        if (Number(getComputedStyle(node).opacity) < 1) return false;
      return true;
    });
    if (tag === 'chromium-vi-1') {
      if (!(await page.evaluate(() => !!window.axe))) await page.addScriptTag({ content: axe });
      const faults = await page.evaluate(async () =>
        (
          await window.axe.run(document, {
            runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'] },
          })
        ).violations.map((v) => [v.id, v.nodes[0].target, v.nodes[0].failureSummary]),
      );
      assert.deepEqual(faults, [], tag + ' ' + id + ' ' + JSON.stringify(faults));
    }
    for (const viewport of [{ width: 320, height: 640 }, { width: 640, height: 320 }, size]) {
      await page.setViewportSize(viewport);
      await settle();
      const faults = await page.evaluate(() => {
        const list = [];
        const header = document.querySelector('[data-testid="clinic-header"]');
        if (header) {
          const r = header.getBoundingClientRect();
          if (
            r.y !== 0 ||
            r.height >
              Math.max(...[...header.children].map((c) => c.getBoundingClientRect().height)) + 5.1
          )
            list.push('header');
        }
        for (const n of document.querySelectorAll(
          'main [role=button],main [dir=auto],main input',
        )) {
          const r = n.getBoundingClientRect(),
            key = n.dataset.testid || n.innerText.slice(0, 23);
          if (!r.height || !r.width) continue;
          if (r.x < -1 || r.right > innerWidth + 1) list.push([key, 'edge']);
          if (!n.matches('input') && n.scrollWidth > n.clientWidth + 2)
            list.push([key, 'scroll', n.scrollWidth, n.clientWidth]);
          if (n.matches('[role=button],input') && (r.width < 47.9 || r.height < 47.9))
            list.push([key, 'small']);
        }
        return list;
      });
      assert.deepEqual(
        faults,
        [],
        tag + ' ' + id + ' ' + viewport.width + ' ' + JSON.stringify(faults),
      );
    }
  }
  async function issue(id) {
    await page.setViewportSize({ width: 320, height: 360 });
    await click('auth-submit');
    await show(id + '-error');
    await page.waitForFunction((id) => document.activeElement?.dataset.testid === id, id);
    await settle();
    await page
      .waitForFunction((id) => {
        const r = (id) =>
          document.querySelector('[data-testid="' + id + '"]').getBoundingClientRect();
        const area = r('access-content');
        return r(id).top >= area.top - 1 && r(id + '-error').bottom <= area.bottom + 1;
      }, id)
      .catch(async () => {
        const boxes = await Promise.all(
          [get('access-content'), get(id), get(id + '-error')].map((n) => n.boundingBox()),
        );
        assert.fail(tag + ' ' + id + ' hidden input or error ' + JSON.stringify(boxes));
      });
    await page.setViewportSize(size);
  }
  const email = 'review@example.invalid',
    sample = 'Example' + fontScale;
  const fill = async () => {
    await get('auth-email').fill(email);
    await get('auth-password').fill(sample);
  };
  async function safe() {
    const state = await read();
    assert.deepEqual(state.cues, []);
    assert.equal(state.permissions, 0);
    assert.ok(state.unchanged);
    assert.deepEqual(errors, []);
  }
  try {
    await start();
    await layout('auth-login-form');
    await issue('auth-email');
    await get('auth-email').fill(email);
    await issue('auth-password');
    await get('auth-password').fill(sample);
    await click('auth-password-visibility');
    assert.notEqual(await get('auth-password').getAttribute('type'), 'password');
    await stage('background');
    await stage('active');
    await settle();
    assert.equal(await get('auth-password').getAttribute('type'), 'password');
    await flags({ problem: 'invalid', waitFor: 'login' });
    await click('auth-submit');
    await page.waitForFunction(() => !!window.lab.finish);
    assert.equal(await get('auth-submit').getAttribute('aria-disabled'), 'true');
    await get('auth-submit').evaluate((e) => e.click());
    await page.evaluate(() => window.lab.finish());
    await show('auth-error');
    assert.equal((await read()).calls.filter((x) => x === 'login').length, 1);
    assert.match(await get('auth-error').innerText(), /Email hoặc mật khẩu|email or password/);
    assert.equal(await get('auth-password-error').count(), 0);
    assert.equal(await get('auth-email-error').count(), 0);
    await click('auth-forgot');
    await layout('auth-reset-form');
    assert.equal(await get('auth-email').inputValue(), email);
    assert.equal(await get('auth-password').count(), 0);
    await flags({ problem: 'offline' });
    await click('auth-submit');
    await show('auth-error');
    await flags({ problem: 'unknown' });
    await click('auth-submit');
    await layout('auth-reset-sent');
    const anonymous = await get('auth-reset-sent').innerText();
    await click('auth-reset-edit');
    await flags({ problem: '' });
    await click('auth-submit');
    await show('auth-reset-sent');
    assert.equal(await get('auth-reset-sent').innerText(), anonymous);
    await click('auth-reset-return');
    assert.equal(await get('auth-password').inputValue(), '');
    await click('auth-create');
    await layout('auth-register-form');
    await get('auth-password').fill('abc');
    await issue('auth-password');
    await get('auth-password').fill(sample);
    await get('auth-confirm').fill(sample + 'x');
    await issue('auth-confirm');
    assert.equal(await get('auth-password').inputValue(), sample);
    await get('auth-confirm').fill(sample);
    await show('auth-confirm-hint');
    await click('auth-confirm-visibility');
    await click('auth-password-visibility');
    assert.equal(await get('auth-confirm').getAttribute('type'), 'password');
    await flags({ problem: 'unsent' });
    await click('auth-submit');
    await show('auth-error');
    await layout('auth-verification');
    const firstEmailAction = () =>
      get('auth-verification').getByRole('button').first().getAttribute('data-testid');
    assert.equal(await firstEmailAction(), 'auth-resend');
    assert.equal(await page.locator('input').count(), 0);
    assert.equal(await get('home-records').count(), 0);
    await flags({ problem: 'offline' });
    await click('auth-resend');
    await show('auth-error');
    assert.equal(await firstEmailAction(), 'auth-resend');
    await flags({ problem: '' });
    await click('auth-resend');
    await show('auth-info');
    assert.equal(await firstEmailAction(), 'auth-verify');
    await click('auth-verify');
    await show('auth-error');
    assert.equal((await read()).status, 'verify-email');
    await flags({ confirmed: true });
    await click('auth-verify');
    await show('home-records');
    await safe();
    await start('quick');
    await layout('auth-locked');
    await flags({ problem: 'cancel' });
    await click('auth-unlock');
    await show('auth-error');
    assert.equal((await read()).status, 'biometric-lock');
    await flags({ problem: '', failSession: true });
    await click('auth-unlock');
    await page.getByText(/Chưa lưu được lựa chọn|Could not save your choice/).waitFor();
    assert.equal(await get('home-records').count(), 0);
    await flags({ failSession: false });
    await click('auth-unlock');
    await show('home-records');
    await safe();
    await start('quick');
    await click('auth-exit');
    await show('auth-password');
    assert.equal(await get('auth-email').inputValue(), '');
    await fill();
    await click('auth-submit');
    await show('home-records');
    await show('quick-offer');
    await flags({ problem: 'cancel' });
    await click('quick-enable');
    await show('quick-error');
    assert.equal((await read()).quick, false);
    await flags({ problem: '', failSession: true });
    await click('quick-later');
    await page.getByText(/Chưa lưu được lựa chọn|Could not save your choice/).waitFor();
    assert.equal(await get('quick-saved').count(), 0);
    await flags({ failSession: false });
    await click('quick-enable');
    await show('quick-saved');
    assert.equal((await read()).quick, true);
    await safe();
    await start('locked');
    await layout('records-locked');
    await click('records-retry');
    await show('records-locked');
    assert.equal(await get('home-records').count(), 0);
    assert.match(await get('records-locked').innerText(), /gỡ ứng dụng|uninstalling/);
    await flags({ diskError: false });
    await click('records-retry');
    await show('home-records');
    await safe();
    await start('expired');
    await show('auth-notice');
    assert.match(await get('auth-notice').innerText(), /15/);
    assert.equal((await read()).status, 'signed-out');
    await click('auth-language');
    await settle();
    assert.match(await get('auth-notice').innerText(), lang === 'vi' ? /minutes/ : /phút/);
    await click('auth-create');
    await keyBack();
    await gone('auth-confirm');
    await safe();
    await start('unconfigured');
    await layout('auth-unavailable');
    assert.equal(await page.locator('input').count(), 0);
    if (fontScale === 1) {
      // A leftover local session alone must never open the chart when the
      // account listener fires before the replacement session is durable.
      await start('login', { storedOnly: true });
      await fill();
      await flags({ failSession: true, waitFor: 'save' });
      await click('auth-submit');
      await page.waitForFunction(() => !!window.lab.finish);
      await settle();
      assert.equal((await read()).status, 'signed-out');
      assert.equal(await get('home-records').count(), 0);
      await page.evaluate(() => window.lab.finish());
      await show('auth-error');
      assert.equal((await read()).status, 'signed-out');
      assert.equal(await page.evaluate(() => window.lab.session), null);
      assert.equal(await get('home-records').count(), 0);
      await flags({ failSession: false });
      await click('auth-submit');
      await show('home-records');
      await safe();
      await start();
      await click('auth-create');
      await fill();
      await get('auth-confirm').fill(sample);
      await flags({ failSession: true });
      await click('auth-submit');
      await show('auth-created');
      assert.equal(await get('auth-submit').count(), 0);
      await click('auth-created-login');
      assert.equal(await get('auth-email').inputValue(), email);
      assert.equal(await get('auth-password').inputValue(), '');
      assert.equal((await read()).status, 'signed-out');
      await safe();
      await start('quick');
      await flags({ waitFor: 'prompt' });
      await click('auth-unlock');
      await page.waitForFunction(() => !!window.lab.finish);
      await page.evaluate(() => {
        const before = Date.now();
        Date.now = () => before + 16 * 60000;
        window.lab.finish();
      });
      await show('auth-notice');
      await page.waitForFunction(() => window.lab.session === null);
      assert.equal(await get('home-records').count(), 0);
      await safe();
      await start('locked');
      await click('records-signout');
      await show('auth-login-form');
      await safe();
    }
    console.log(
      tag,
      'passed credentials, recovery, verification, idle expiry, quick sign-in and record locks',
    );
  } finally {
    await page.close();
  }
}
for (const engine of [chromium, webkit]) {
  const browser = await engine.launch({ timeout: 120000 });
  try {
    for (const scale of [1, 2])
      await Promise.all(['vi', 'en'].map((lang) => check(browser, lang, scale)));
  } finally {
    await browser.close();
  }
}
