import assert from 'node:assert/strict';
import { chromium, webkit } from 'playwright';
import { androidDocument, androidUiAssets } from './androidUiFixture.mjs';

const assets = await androidUiAssets();
for (const engine of [chromium, webkit]) {
  const browser = await engine.launch({ timeout: 120000 });
  try {
    const page = await browser.newPage({
      viewport: { width: 360, height: 690 },
      hasTouch: true,
      permissions: [],
    });
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.route('**/*', (r) => {
      errors.push('Unexpected network request');
      return r.abort();
    });
    page.setDefaultTimeout(10000);
    const get = (id) => page.getByTestId(id);
    const click = async (id) => {
      assert.equal(await get(id).getAttribute('data-quiet'), 'yes', id);
      await get(id).click();
    };
    const back = () => click('page-back');
    const hardware = () => page.evaluate(() => window.dispatchEvent(new Event('goback')));
    const settings = () => page.evaluate(() => window.data.settingsByUid.test);
    const cues = () => page.evaluate(() => window.lab.cues);
    const latest = async () => (await cues()).at(-1);
    const flags = (patch) => page.evaluate((p) => Object.assign(window.lab, p) && true, patch);
    const stage = (state) =>
      page.evaluate((detail) => window.dispatchEvent(new CustomEvent('stage', { detail })), state);
    const wait = () =>
      page.evaluate(
        () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(true)))),
      );
    await page.setContent(
      androidDocument(assets, { lang: 'vi', admin: true, allowMockWipe: true }),
    );
    await click('home-settings');
    assert.deepEqual(await cues(), []);
    assert.deepEqual(await page.evaluate(() => window.lab.audioMode), {
      playsInSilentMode: false,
      shouldPlayInBackground: false,
      interruptionMode: 'mixWithOthers',
    });
    await flags({ diskError: true });
    await click('settings-navigation');
    await get('sound-error').waitFor();
    assert.equal((await settings()).navigationSound, undefined);
    assert.deepEqual(await cues(), []);
    await flags({ diskError: false });
    await click('settings-navigation');
    await click('settings-navigation-play');
    await click('settings-navigation-play');
    assert.deepEqual(await cues(), ['navigate', 'navigate', 'navigate']);
    await click('settings-confirmation');
    await click('settings-confirmation-play');
    assert.equal(await latest(), 'saved');
    await flags({ audioError: true });
    await click('settings-navigation-play');
    await get('sound-unavailable').waitFor();
    await flags({ audioError: false });
    await click('settings-navigation-play');
    await get('sound-unavailable').waitFor({ state: 'detached' });
    // Stop an active confirmation clip on entry, even if the user immediately leaves.
    await click('settings-confirmation-play');
    const active = await page.evaluate(() => ({
      stops: window.lab.stopped,
      cues: window.lab.cues,
    }));
    await click('source-settings');
    await get('source-front').waitFor();
    assert.equal(await page.evaluate(() => window.lab.stopped), active.stops + 1);
    await click('source-back');
    await get('settings-home').waitFor();
    assert.deepEqual(await cues(), active.cues);
    // One unresolved native seek must not make a sound on the camera page or after returning.
    for (const interrupt of ['camera', 'background', 'mute']) {
      const before = await cues();
      await flags({ deferSound: true, releaseSound: null });
      await click('settings-navigation-play');
      await page.waitForFunction(() => !!window.lab.releaseSound);
      if (interrupt === 'camera') {
        await click('source-settings');
        await get('source-front').waitFor();
        await click('source-back');
        await get('settings-home').waitFor();
      } else if (interrupt === 'background') {
        await stage('background');
        await stage('active');
      } else await click('settings-navigation');
      await page.evaluate(() => window.lab.releaseSound());
      await wait();
      assert.deepEqual(await cues(), before, interrupt);
    }
    assert.equal((await settings()).confirmationSound, true);
    let before = await cues();
    await click('settings-account');
    await get('profile-name').fill('Bình An');
    await hardware();
    await click('profile-continue');
    assert.equal(await get('profile-name').inputValue(), 'Bình An');
    await flags({ diskError: true });
    await click('save-profile');
    await get('profile-error').waitFor();
    assert.deepEqual(await cues(), before);
    await flags({ diskError: false });
    await click('save-profile');
    await get('profile-saved').waitFor();
    assert.deepEqual(await cues(), [...before, 'saved']);
    await flags({ logoProblem: 'size' });
    await click('logo-pick');
    await get('logo-notice').waitFor();
    assert.match(await get('logo-notice').innerText(), /1,5 MB/);
    await flags({ logoProblem: null });
    await click('logo-pick');
    await get('profile-logo').waitFor();
    await click('logo-remove');
    await click('logo-cancel');
    await get('profile-logo').waitFor();
    await click('logo-remove');
    await click('logo-confirm');
    await get('profile-logo').waitFor({ state: 'detached' });
    await get('profile-workplace').fill('Bản nháp');
    await back();
    await click('profile-discard');
    assert.equal(await page.evaluate(() => window.data.profiles[0].workplace), '');
    await click('settings-confirmation');
    await click('settings-navigation');
    await click('settings-preferences');
    assert.equal(await latest(), 'navigate');
    await click('language-en');
    await get('norm-adult').waitFor();
    assert.equal((await settings()).language, 'en');
    await click('norm-older-adult');
    await click('settings-motion');
    assert.equal((await settings()).reduceMotion, true);
    await click('language-vi');
    await back();
    await back();
    await click('home-guide');
    await click('guide-toggle');
    await click('guide-smooth-pursuit');
    await get('guide-step').waitFor();
    assert.equal(await get('guide-step-mode').count(), 0);
    await back();
    await back();
    await click('home-records');
    const chart = get('patient-row').filter({ hasText: 'MA-026' });
    before = await cues();
    await get('patient-search').fill('Minh');
    assert.deepEqual(await cues(), before);
    await chart.click();
    await get('patient-inline').waitFor();
    await chart.click();
    assert.deepEqual(await cues(), [...before, 'navigate', 'navigate']);
    await back();
    before = await cues();
    await click('home-camera');
    await click('source-front');
    await get('source-close').waitFor();
    await click('source-close');
    await get('source-back').waitFor();
    await hardware();
    await get('home-settings').waitFor();
    assert.deepEqual(await cues(), before);
    await click('home-settings');
    await click('settings-privacy');
    await click('settings-backup');
    await click('backup-restore');
    assert.match(await get('backup-notice').innerText(), /Chưa có/);
    await flags({ offline: true });
    await click('backup-save');
    await get('backup-error').waitFor();
    await flags({ offline: false });
    await click('backup-save');
    await click('backup-restore');
    await get('backup-result').waitFor();
    await click('settings-backup');
    await get('backup-result').waitFor({ state: 'detached' });
    await click('settings-wipe');
    await get('wipe-warning').waitFor();
    await back();
    await click('settings-logout');
    await get('logout-cancel').waitFor();
    await hardware();
    await get('logout-confirm').waitFor({ state: 'detached' });
    assert.ok(await page.evaluate(() => window.old === JSON.stringify(window.data.sessions)));
    await click('settings-roles');
    assert.equal(await get('role-edit').count(), 1);
    await click('role-edit');
    await click('role-cancel');
    assert.equal(await page.evaluate(() => window.data.profiles[1].role), 'clinician');
    await click('role-edit');
    await click('role-confirm');
    await get('role-updated').waitFor();
    assert.equal(await page.evaluate(() => window.data.profiles[1].role), 'admin');
    await click('role-edit');
    await click('role-confirm');
    await back();
    await page.evaluate(() =>
      window.data.audit.push({
        uid: 'other',
        action: 'logout',
        at: new Date().toISOString(),
        detail: 'hidden-note',
      }),
    );
    await click('settings-audit');
    assert.equal(await get('log-event').count(), 2);
    await click('log-mine');
    assert.equal(await get('log-event').count(), 1);
    await click('log-all');
    assert.doesNotMatch(await page.locator('main').innerText(), /hidden-note/);
    await back();
    await click('open-feedback');
    await click('feedback-bug');
    await click('feedback-send');
    assert.equal(await page.evaluate(() => window.lab.sent), 0);
    await get('feedback-message').fill('Ví dụ thử giao diện');
    await get('feedback-steps').fill('Chuyển màn');
    await back();
    await click('feedback-continue');
    await flags({ offline: true });
    await click('feedback-send');
    await get('feedback-failed').waitFor();
    const ticket = await page.evaluate(() => window.lab.ticket);
    assert.equal(await get('feedback-message').inputValue(), 'Ví dụ thử giao diện');
    await flags({ offline: false });
    await click('feedback-send');
    await get('feedback-sent').waitFor();
    assert.equal(await page.evaluate(() => window.lab.ticket), ticket);
    assert.equal(await page.evaluate(() => window.lab.sent), 1);
    await click('feedback-done');
    await get('settings-home').waitFor();
    assert.equal((await settings()).normGroup, 'older-adult');
    before = await cues();
    // Swap accounts while an option write is pending. Only a fresh actor can change it.
    await flags({ pauseNextWrite: true });
    await click('settings-navigation');
    await page.waitForFunction(() => !!window.lab.resumeWrite);
    await hardware();
    await get('settings-home').waitFor();
    await page.evaluate(() => window.switchUser('other'));
    await get('home-settings').waitFor();
    await page.evaluate(() => window.lab.resumeWrite());
    await wait();
    assert.equal((await settings()).navigationSound, true);
    await click('home-settings');
    assert.equal(await get('settings-roles').count(), 0);
    assert.equal(await get('settings-navigation').getAttribute('aria-checked'), 'false');
    assert.deepEqual(await cues(), before);
    await click('settings-audit');
    assert.equal(await get('log-event').count(), 1);
    await page.evaluate(() => window.switchUser('test'));
    await click('home-settings');
    assert.equal(await get('settings-navigation').getAttribute('aria-checked'), 'true');
    assert.equal(await get('settings-confirmation').getAttribute('aria-checked'), 'false');
    await flags({ diskError: true });
    await click('settings-logout');
    await click('logout-confirm');
    await page.getByText(/Chưa thực hiện được/).waitFor();
    assert.ok(await page.evaluate(() => window.old === JSON.stringify(window.data.sessions)));
    await flags({ diskError: false, removeLogoError: true });
    await click('logout-confirm');
    await get('auth-email').waitFor();
    await page.getByText(/chưa xóa được logo/).waitFor();
    assert.equal(await page.evaluate(() => window.lab.wiped), true);
    assert.equal(
      await page.evaluate(() => window.data.patients.every((p) => p.ownerUid === 'other')),
      true,
    );
    assert.deepEqual(errors, []);
    console.log(
      engine.name(),
      'passed sound replay and cancellation, camera silence, preferences, profile, privacy, permissions, audit, feedback and account changes',
    );
  } finally {
    await browser.close();
  }
}
