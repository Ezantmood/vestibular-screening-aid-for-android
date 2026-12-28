import assert from 'node:assert/strict';
import { mkdir, readFile } from 'node:fs/promises';
import { chromium, webkit } from 'playwright';
import { androidDocument, androidUiAssets } from './androidUiFixture.mjs';

const out = 'artifacts/browser/android-ui';
await mkdir(out, { recursive: true });
const assets = await androidUiAssets();
const mark = await readFile('web/symbol.svg', 'utf8');
const paths = [...mark.matchAll(/<path fill="([^"]+)" d="([^"]+)"\/>/g)].map(([, fill, d]) => ({
  fill,
  d,
}));
assert.equal(paths.length, 3);
const axes = await readFile('node_modules/axe-core/axe.min.js', 'utf8');
const exercises = [
  'smooth-pursuit',
  'horizontal-saccades',
  'vertical-saccades',
  'anti-saccade',
  'gaze-nystagmus',
  'okn',
];
const audit = [];
const configurations = [
  [320, 640],
  [390, 844],
  [768, 1024],
  [1280, 800],
  [640, 320],
  [844, 390],
  [1024, 768],
  [800, 1280],
];

async function check(browser, engine, options) {
  const { lang, fontScale } = options;
  const vi = lang === 'vi',
    big = fontScale === 2;
  const key = [engine, lang, fontScale].join('-');
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true });
  const errors = [],
    requests = [];
  page.setDefaultTimeout(18000);
  page.on('pageerror', (e) => errors.push(e.message));
  await page.route('**/*', (route) => {
    requests.push(route.request().url().slice(0, 90));
    return route.abort();
  });
  const get = (id) => page.getByTestId(id),
    click = (id) => get(id).click(),
    back = () => click('page-back');
  const hardware = () => page.evaluate(() => window.dispatchEvent(new Event('goback')));
  const text = () => page.locator('main').innerText();
  const chart = (code) => get('patient-row').filter({ hasText: code });
  const position = () => get('clinic-page').evaluate((node) => node.scrollTop);
  const active = async (id) =>
    page.waitForFunction((id) => document.activeElement?.getAttribute('data-testid') === id, id);
  const settle = () =>
    page.evaluate(
      () =>
        new Promise((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))),
        ),
    );
  async function auditScreen(id) {
    if (engine !== 'chromium' || big) return;
    const issues = await page.evaluate(async () =>
      (
        await window.axe.run(document, {
          runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'] },
        })
      ).violations.map((v) => [v.id, v.nodes.slice(0, 3).map((n) => n.target)]),
    );
    if (issues.length) audit.push([key, id, issues]);
  }
  async function shape(id, visible = []) {
    await settle();
    const broken = await page.evaluate((visible) => {
      const faults = [];
      for (const el of document.querySelectorAll(
        'main [role=button],main [role=switch],main [role=checkbox],main [role=header],main [dir=auto],main [data-testid=clinic-page],main [data-testid=source-scroll]',
      )) {
        const r = el.getBoundingClientRect(),
          key = el.getAttribute('data-testid') || el.textContent.slice(0, 42);
        if (!r.width || !r.height) continue;
        if (
          el.matches('[role=button],[role=switch],[role=checkbox]') &&
          !el.closest('[aria-hidden=true]')
        ) {
          if (r.width < 47.9 || r.height < 47.9) faults.push([key, 'target', r.width, r.height]);
          if (!el.getAttribute('aria-label') && !el.innerText.trim())
            faults.push([key, 'unlabelled']);
        }
        if (
          el.clientWidth &&
          el.scrollWidth > el.clientWidth + 2 &&
          !el.matches('input,textarea') &&
          getComputedStyle(el).textOverflow !== 'ellipsis'
        ) {
          faults.push([key, 'horizontal', el.clientWidth, el.scrollWidth]);
        }
        if (r.x < -1 || r.right > innerWidth + 1) faults.push([key, 'edge', r.x, r.right]);
      }
      for (const name of visible) {
        const el = document.querySelector('[data-testid="' + name + '"]');
        if (!el) {
          faults.push([name, 'missing']);
          continue;
        }
        const rect = el.getBoundingClientRect();
        if (rect.y < -1 || rect.bottom > innerHeight + 1)
          faults.push([name, 'clipped', rect.y, rect.bottom, innerHeight]);
        for (const y of [rect.top + 4, rect.bottom - 4]) {
          if (!el.contains(document.elementFromPoint(rect.left + rect.width / 2, y)))
            faults.push([name, 'covered', y]);
        }
      }
      return faults;
    }, visible);
    if (broken.length) audit.push([key, id, page.viewportSize(), broken.slice(0, 5)]);
    assert.doesNotMatch(await text(), /98491|do-not-display|\.mp4|private-(front|rear)/);
    assert.deepEqual(errors, []);
    assert.deepEqual(requests, []);
  }
  async function widths(id, checks = []) {
    for (const [width, height] of configurations) {
      await page.setViewportSize({ width, height });
      await shape(id, checks);
    }
    await page.setViewportSize({ width: 390, height: 844 });
    await settle();
  }
  async function eyes() {
    await page.waitForFunction(() => typeof window.frame === 'function' && window.lab.mirror);
    for (const [index, positions] of [
      [0, [0.29, 0.71]],
      [1, [0.71, 0.29]],
      [2, [0.29, null]],
      [3, [null, 0.71]],
      [4, [0.71, null]],
      [5, [null, 0.29]],
      [6, [null, null]],
    ]) {
      await page.evaluate(
        ([i, [left, right]]) => {
          window.frame({
            frameSequence: i + 1,
            sampleStatus: 'face',
            sampleAgeMs: 10,
            bitmapWidth: 180,
            bitmapHeight: 320,
            faceFound: true,
            faceLeft: 0.14,
            faceRight: 0.86,
            faceTop: 0.23,
            faceBottom: 0.77,
            leftEyeLandmark: left !== null,
            rightEyeLandmark: right !== null,
            leftEyeOpenProb: null,
            rightEyeOpenProb: null,
            leftPupilX: left,
            leftPupilY: left === null ? null : 0.45,
            rightPupilX: right,
            rightPupilY: right === null ? null : 0.45,
          });
        },
        [index, positions],
      );
      const expected = positions.filter((x) => x !== null).sort();
      await page.waitForFunction(
        (n) => document.querySelectorAll('[data-testid=source-eye-marker]').length === n,
        expected.length,
      );
      const actual = await get('source-eye-marker').evaluateAll((nodes) =>
        nodes
          .map((node) => {
            const box = node.closest('[data-testid=capture-preview-box]').getBoundingClientRect();
            const rect = node.getBoundingClientRect();
            return (rect.x + rect.width / 2 - box.x) / box.width;
          })
          .sort(),
      );
      assert.ok(
        actual.every((x, i) => Math.abs(x - expected[i]) < 0.01),
        JSON.stringify({ actual, expected }),
      );
      assert.doesNotMatch(await text(), /mắt trái|mắt phải|left eye|right eye/i);
      await get('source-mirror').waitFor();
      assert.equal(await get('capture-start').count(), 0);
    }
  }
  async function guides() {
    await click('home-guide');
    assert.equal(await get('guide-toggle').getAttribute('aria-expanded'), 'false');
    assert.equal(await get('guide-npc').count(), 1);
    for (const test of exercises) assert.equal(await get('guide-' + test).count(), 0);
    await get('guide-toggle').focus();
    await page.keyboard.press('Enter');
    await get('guide-okn').waitFor();
    await widths('guide');
    await auditScreen('guide');
    for (const test of [...exercises, 'npc']) {
      const row = 'guide-' + test;
      await get(row).scrollIntoViewIfNeeded();
      await settle();
      const old = await position();
      await click(row);
      await get('guide-detail').waitFor();
      assert.equal(await get('source-check').count(), 0);
      assert.equal(await get('capture-start').count(), 0);
      if (test === 'anti-saccade') {
        const dx = async (id) =>
          get(id).evaluate((node) => {
            const el = node.getBoundingClientRect(),
              board = document.querySelector('[data-testid=guide-board]').getBoundingClientRect();
            return Math.round(el.x + el.width / 2 - board.x - board.width / 2);
          });
        assert.equal(await dx('guide-target'), 0);
        assert.equal(await get('guide-look').count(), 0);
        await click('guide-motion');
        await get('guide-look').waitFor();
        assert.ok((await dx('guide-target')) < 0);
        assert.equal(await dx('guide-target'), -(await dx('guide-look')));
        if (big) {
          await click('guide-motion');
          assert.ok((await dx('guide-target')) > 0);
          assert.ok((await dx('guide-look')) < 0);
        }
      }
      if (test === 'okn') {
        await get('guide-left').waitFor();
        await click('guide-motion');
        if (big) {
          await get('guide-right').waitFor();
          await click('guide-motion');
          await get('guide-left').waitFor();
        } else {
          await page.waitForFunction(() => {
            const node = document.querySelector('[data-testid=guide-stripes]');
            return new DOMMatrix(getComputedStyle(node).transform).m41 < -3;
          });
          await page.evaluate(() =>
            window.dispatchEvent(new CustomEvent('reduceMotionChanged', { detail: true })),
          );
          await get('guide-left').waitFor();
          await get('guide-motion')
            .getByText(vi ? 'Xem từng bước' : 'Step through')
            .waitFor();
          await click('guide-motion');
          await get('guide-right').waitFor();
        }
      }
      await shape('detail-' + test);
      await hardware();
      await active(row);
      await settle();
      assert.equal(await get('guide-toggle').getAttribute('aria-expanded'), 'true');
      const after = await position();
      assert.ok(Math.abs(after - old) < 3, JSON.stringify({ test, old, after }));
    }
    await get('guide-toggle').focus();
    await page.keyboard.press('Space');
    await get('guide-okn').waitFor({ state: 'detached' });
    await back();
    await active('home-guide');
    assert.equal(await page.evaluate(() => window.lab.permissions), 0);
  }
  async function records() {
    await click('home-records');
    await get('patient-row').first().waitFor();
    await widths('list');
    await auditScreen('list');
    assert.equal(await chart('MA-028').count(), options.admin ? 1 : 0);
    if (options.admin) assert.match(await chart('MA-028').innerText(), /Hà An/);
    assert.match(await chart('Ngọc Hà').innerText(), /1990-12-24/);
    await chart('Ngọc Hà').click();
    assert.match(await get('record-header').innerText(), /1990-12-24/);
    await back();
    await get('patient-search').fill('zzz');
    assert.equal(await get('patient-row').count(), 0);
    await click('patient-clear');
    await chart('YN-094').scrollIntoViewIfNeeded();
    await settle();
    const before = await position();
    await chart('YN-094').click();
    await back();
    await active('patient-row');
    assert.ok(Math.abs((await position()) - before) < 3);
    await get('patient-search').fill('MA-026');
    await chart('MA-026').click();
    assert.doesNotMatch(await text(), /MA-025|MA-028/);
    assert.match(await get('record-header').innerText(), /MA-026/);
    await shape('patient', ['record-header']);
    await auditScreen('patient');
    await click('session-row');
    await get('native-legacy').waitFor();
    await get('clinic-page').evaluate((el) => {
      el.scrollTop = el.scrollHeight;
    });
    await shape('replay', ['record-header']);
    assert.match(await text(), /MA-026/);
    assert.match(await text(), /Ghi chú mẫu|Example note/);
    assert.equal(await page.getByRole('button', { name: /PDF|Share|Chia sẻ/ }).count(), 0);
    await back();
    await active('session-row');
    await click('patient-edit');
    await get('patient-name').fill('  ');
    await click('patient-save');
    await active('patient-name');
    assert.equal(await get('patient-id').inputValue(), 'MA-026');
    await get('patient-name').fill('Minh Anh An');
    await get('patient-birth').fill('2023-02-29');
    await click('patient-save');
    await active('patient-birth');
    await shape('birth-error');
    assert.equal(await get('patient-name').inputValue(), 'Minh Anh An');
    await get('patient-birth').fill('1992-05-18');
    await get('patient-id').fill('TT-037');
    await get('patient-save').scrollIntoViewIfNeeded();
    await shape('editing', ['record-header']);
    assert.match(await get('record-header').innerText(), /MA-026/);
    await page.evaluate(() => {
      window.lab.diskError = true;
    });
    await click('patient-save');
    await page
      .getByText(vi ? /Chưa thực hiện được/ : /Could not complete/i)
      .first()
      .waitFor();
    await page.evaluate(() => {
      window.lab.diskError = false;
    });
    assert.equal(await get('patient-id').inputValue(), 'TT-037');
    await click('patient-save');
    await get('patient-edit').waitFor();
    assert.match(await text(), /TT-037/);
    await click('patient-remove');
    await click('patient-cancel');
    assert.equal(await get('patient-confirm').count(), 0);
    await click('patient-remove');
    await click('patient-confirm');
    await get('patient-search').waitFor();
    assert.equal(await get('patient-search').inputValue(), 'MA-026');
    await click('patient-clear');
    assert.equal(await chart('TT-037').count(), 0);
    await click('patient-deleted');
    await page.getByRole('button', { name: /TT-037/ }).click();
    await back();
    await chart('TT-037').waitFor();
    await click('patient-new');
    await get('patient-name').fill('Hồ Sơ Mẫu');
    await get('patient-birth').fill('2000-02-29');
    await click('patient-save');
    await chart('Hồ Sơ Mẫu').waitFor();
    await back();
    await active('home-records');
    assert.ok(await page.evaluate(() => window.old === JSON.stringify(window.data.sessions)));
  }

  try {
    await page.setContent(androidDocument(assets, { ...options, reducedMotion: big }));
    if (options.firstRun) {
      await get('tutorial-done').waitFor();
      await click('guide-npc');
      await back();
      await click('tutorial-done');
    }
    if (options.signedOut) {
      await get('auth-email').waitFor();
      await widths('auth');
      await get('auth-email').fill('invalid');
      await page.evaluate(() => window.formError('Email chưa đúng định dạng.'));
      await get('auth-email-error').waitFor();
      assert.equal(await get('auth-email').inputValue(), 'invalid');
      await get('auth-email').fill('review@example.invalid');
      await get('auth-email-error').waitFor({ state: 'detached' });
      await page.evaluate(() => window.formError('Hãy nhập mật khẩu.'));
      await get('auth-password-error').waitFor();
      await page.evaluate(() => window.formError('Email hoặc mật khẩu không đúng.'));
      await get('auth-password-error').waitFor({ state: 'detached' });
      await page
        .getByText(vi ? 'Email hoặc mật khẩu không đúng.' : 'The email or password is incorrect.')
        .waitFor();
      await page.evaluate(() => window.formError(null));
      await page.getByRole('button', { name: vi ? 'Đăng nhập' : 'Sign in', exact: true }).click();
    }
    await get('home-records').waitFor();
    assert.deepEqual(await page.evaluate(() => window.brandPaths), paths);
    await page.evaluate(() => document.fonts.ready);
    if (engine === 'chromium' && !big) await page.addScriptTag({ content: axes });
    await widths('home', ['native-home-lock']);
    await auditScreen('home');
    await records();
    await guides();
    await click('home-settings');
    assert.equal(await get('settings-roles').count(), options.admin ? 1 : 0);
    await widths('settings');
    await auditScreen('settings');
    for (const item of [
      'account',
      'preferences',
      'privacy',
      'audit',
      ...(options.admin ? ['roles'] : []),
    ]) {
      await click('settings-' + item);
      await shape(item);
      await back();
      await active('settings-' + item);
    }
    assert.equal(await get('settings-training').getAttribute('aria-checked'), 'false');
    await click('settings-training');
    await page.waitForFunction(() => window.data.settingsByUid.test.demoMode);
    assert.equal(await get('settings-training').getAttribute('aria-checked'), 'true');
    await click('source-settings');
    assert.equal(await get('record-header').count(), 0);
    await widths('choose', ['native-lock']);
    await auditScreen('camera');
    await click('source-front');
    await eyes();
    await click('source-close');
    await click('source-rear');
    await get('capture-start').waitFor();
    assert.equal(await page.evaluate(() => window.lab.recorded), 0);
    await widths('consent', ['source-close']);
    await get('source-consent').waitFor();
    await page.setViewportSize({ width: 320, height: 640 });
    await get('capture-start').tap();
    await get('capture-stop').waitFor();
    await shape('during capture', ['native-lock', 'capture-stop']);
    await page.setViewportSize({ width: 640, height: 320 });
    await shape('landscape stop', ['capture-stop']);
    await click('capture-stop');
    await get('source-front').waitFor();
    await hardware();
    await active('source-settings');
    await back();
    await get('native-home-lock').waitFor();
    assert.equal(await get('home-records').count(), 0);
    assert.equal(await get('home-history').count(), 0);
    assert.equal(await page.getByRole('button', { name: /PDF|Share|Chia sẻ/ }).count(), 0);
    assert.ok(
      await page.evaluate(
        () =>
          window.old === JSON.stringify(window.data.sessions) &&
          !window.lab.files.length &&
          !window.lab.exports.length,
      ),
    );
    assert.deepEqual(errors, []);
    assert.deepEqual(requests, []);
    console.log(key, 'passed navigation, records, history, diagrams, camera and training');
  } catch (e) {
    console.error(
      key,
      errors,
      requests,
      (await text()).slice(0, 420),
      JSON.stringify(audit).slice(-1000),
    );
    await page.screenshot({ path: out + '/' + key + '-failed-' + Date.now() + '.png' });
    throw e;
  } finally {
    await page.close();
  }
}

for (const [name, engine] of [
  ['chromium', chromium],
  ['webkit', webkit],
]) {
  const browser = await engine.launch({ timeout: 120000 });
  try {
    for (const [lang, fontScale] of [
      ['vi', 1],
      ['en', 2],
      ['en', 1],
      ['vi', 2],
    ]) {
      await check(browser, name, {
        lang,
        fontScale,
        admin: lang === 'en',
        firstRun: lang === 'vi' && fontScale === 2,
        signedOut: lang === 'en' && fontScale === 1,
      });
    }
  } finally {
    await browser.close();
  }
}
assert.deepEqual(audit, []);
console.log('Android UI layout, 48 dp targets and browser accessibility checks passed.');
