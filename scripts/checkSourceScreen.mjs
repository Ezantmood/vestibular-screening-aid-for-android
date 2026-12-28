import { strict as assert } from 'node:assert';
import { androidBundle, fixture } from './androidFixture.mjs';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from 'playwright';

const bundle = await androidBundle();
const root = resolve('artifacts/browser/source-check');
await mkdir(root, { recursive: true });
const browser = await chromium.launch({ timeout: 120000 });
try {
  for (const lang of ['en', 'vi', 'demo']) {
    const vi = lang === 'vi';
    const page = await browser.newPage({
      viewport: vi ? { width: 320, height: 640 } : { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
    });
    page.setDefaultTimeout(18000);
    const errors = [],
      requests = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    await page.route('**/*', (route) => {
      requests.push(route.request().url());
      return route.abort();
    });
    const get = (id) => page.getByTestId(id),
      click = async (id) => {
        if (/^(source|capture)-/.test(id)) {
          assert.equal(await get(id).getAttribute('data-quiet'), 'yes', id);
        }
        await get(id).click();
      };
    const read = () => page.evaluate(() => window.lab);
    const variant = (name) =>
      page.evaluate((v) => {
        window.lab.variant = v;
      }, name);
    const fullyVisible = async (id) => {
      const button = get(id);
      await button.waitFor();
      const rect = await button.boundingBox();
      const size = page.viewportSize();
      assert.ok(
        rect &&
          rect.height >= 48 &&
          rect.width >= 48 &&
          rect.y >= 0 &&
          rect.y + rect.height <= size.height + 1 &&
          rect.x >= 0 &&
          rect.x + rect.width <= size.width + 1,
        id + ' outside ' + JSON.stringify(size) + ': ' + JSON.stringify(rect),
      );
    };
    const expectedCues = [];
    const assertSafe = async () => {
      assert.deepEqual(errors, []);
      assert.deepEqual(requests, []);
      assert.deepEqual((await read()).cues, expectedCues);
      assert.ok(await page.evaluate(() => window.old === JSON.stringify(window.data.sessions)));
      assert.doesNotMatch(
        await page.locator('body').innerText(),
        /98491|do-not-display|never-render|\.mp4|private-(front|rear)/,
      );
      assert.ok(
        await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
      );
    };
    const enter = async () => {
      if (await get('home-settings').count()) {
        await click('home-settings');
        if (lang !== 'en') expectedCues.push('navigate');
      }
      await click('source-settings');
      await get('source-check').waitFor();
      await get('native-lock').waitFor();
      assert.doesNotMatch(
        await page.locator('body').innerText(),
        /review@example|Sign out|Đăng xuất/i,
      );
    };
    try {
      await page.setContent(
        '<meta name="viewport" content="width=device-width,initial-scale=1"><style>body{margin:0}main{display:flex;flex-direction:column;height:100dvh}</style><main></main>',
      );
      await page.evaluate(
        ({ lang, vi }) => {
          window.lang = vi ? 'vi' : 'en';
          window.demo = lang === 'demo';
        },
        { lang, vi },
      );
      await page.addScriptTag({ content: fixture });
      await page.addScriptTag({ content: bundle });
      await get('home-camera').waitFor();
      await assertSafe();
      assert.equal(await get('home-records').count(), 1);
      assert.equal(
        await page.evaluate(() => window.data.settingsByUid.test?.demoMode ?? false),
        false,
      );
      if (lang !== 'demo') {
        await click('home-history');
        const oldVisit = get('session-row').first();
        assert.match(await oldVisit.innerText(), vi ? /Chưa xác minh/ : /Unverified/);
        await oldVisit.click();
        await get('native-legacy').waitFor();
        assert.match(await page.locator('body').innerText(), /Fictional note stays/);
        assert.equal(await page.getByRole('button', { name: /PDF|Share|Chia sẻ/ }).count(), 0);
        await assertSafe();
        await page
          .getByRole('button', { name: vi ? /Quay lại|Trở lại/ : /Back/ })
          .first()
          .click();
        await get('session-row').waitFor();
        await click('page-back');
      }
      // Enable and verify both sounds before testing the camera, including timing export.
      // The English pass also covers opt-out with no interaction in Settings.
      if (lang !== 'en') {
        await click('home-settings');
        await click('settings-navigation');
        await click('settings-confirmation');
        await click('page-back');
        await get('home-camera').waitFor();
        expectedCues.push('navigate', 'saved', 'navigate');
        await assertSafe();
      }
      await enter();
      assert.equal((await read()).permissions, 0);
      await page.screenshot({ path: root + '/' + lang + '-start.png' });
      await page.evaluate(() => {
        window.lab.grant = false;
      });
      await click('source-rear');
      await page.getByText(vi ? /Cần cấp quyền/ : /permission is required/).waitFor();
      await page.evaluate(() => {
        window.lab.blocked = true;
      });
      await click('source-front');
      await page.getByText(vi ? /Cài đặt ứng dụng/ : /app settings/).waitFor();
      assert.equal((await read()).opened.length, 0);
      await page.evaluate(() => {
        window.lab.grant = true;
      });
      await variant('variable');
      await click('source-rear');
      await page.getByText(vi ? /Không xác định được/ : /Cannot identify/).waitFor();
      assert.equal((await read()).opened.length, 0);
      await variant('normal');
      await click('source-front');
      assert.equal(await get('source-lens').innerText(), vi ? 'Camera trước' : 'Front camera');
      assert.equal(await get('source-state').innerText(), vi ? 'Không ghi' : 'No recording');
      assert.match(
        await get('source-mirror').innerText(),
        vi ? /Chỉ căn mắt.*chưa xác minh bên mắt/i : /Alignment only.*eye sides unverified/i,
      );
      await page.waitForFunction(() => window.lab.opened.length === 1);
      assert.equal(await get('capture-start').count(), 0);
      assert.equal((await read()).recorded, 0);
      await page.evaluate(() =>
        window.dispatchEvent(new CustomEvent('stage', { detail: 'background' })),
      );
      await page.evaluate(() =>
        window.dispatchEvent(new CustomEvent('stage', { detail: 'active' })),
      );
      await get('source-rear').waitFor();
      assert.equal((await read()).opened.length, 1);
      await variant('changed');
      await click('source-rear');
      await page.waitForFunction(() => window.lab.opened.length === 2);
      await get('source-close').waitFor();
      assert.equal(await get('capture-start').count(), 0);
      await click('source-close');
      if (lang === 'en') {
        for (const reason of ['switch', 'detached', 'missing', 'stale']) {
          await variant('normal');
          await click('source-rear');
          await get('capture-start').waitFor();
          await variant(reason);
          await page.getByText(/disconnected or changed/).waitFor();
          await get('source-rear').waitFor();
          assert.equal(await get('capture-start').count(), 0);
          assert.equal((await read()).recorded, 0);
        }
        await variant('normal');
        await click('source-rear');
        await click('capture-start');
        await get('capture-stop').waitFor();
        await variant('switch');
        await get('source-rear').waitFor();
        assert.equal((await read()).recorded, 0);
      }
      await variant('normal');
      await click('source-rear');
      await get('capture-start').waitFor();
      await fullyVisible('source-close');
      await fullyVisible('capture-start');
      await assertSafe();
      assert.equal(await get('source-state').innerText(), vi ? 'Chưa ghi' : 'Not recording');
      assert.match(
        await get('source-consent').innerText(),
        vi ? /không tiếng.*Xóa khi xong hoặc hủy/ : /Silent video.*Deleted when done or cancelled/,
      );
      await page.screenshot({ path: root + '/' + lang + '-rear.png' });
      assert.equal((await read()).recorded, 0);
      if (vi)
        await page.addStyleTag({
          content: '[dir="auto"]{font-size:29px!important;line-height:36px!important}',
        });
      await fullyVisible('capture-start');
      await fullyVisible('source-close');
      await click('capture-start');
      await fullyVisible('capture-stop');
      assert.equal(await get('source-state').innerText(), vi ? 'Đếm ngược' : 'Countdown');
      assert.match(await get('capture-preview-box').innerText(), /^\s*[123]\s*$/);
      await page.screenshot({ path: root + '/' + lang + '-stop.png' });
      await click('capture-stop');
      await get('source-rear').waitFor();
      assert.match(await get('source-notice').innerText(), vi ? /Đã dừng/ : /Stopped/);
      assert.equal((await read()).recorded, 0);
      if (lang === 'en') {
        for (const kind of [
          'manual',
          'background',
          'recorder-error',
          'decode-error',
          'delay',
          'background-decode',
        ]) {
          await variant(kind);
          await click('source-rear');
          await click('capture-start');
          if (kind === 'manual') {
            await page.waitForFunction(() => window.lab.files.length === 1);
            await get('source-recorder-status').waitFor();
            assert.equal(await get('source-state').innerText(), 'Recording');
            await fullyVisible('capture-stop');
            await click('capture-stop');
          }
          if (kind.startsWith('background')) {
            if (kind === 'background')
              await page.waitForFunction(() => window.lab.files.length === 1);
            else await get('source-discard').waitFor();
            const { interrupts: before, cancels } = await read();
            await page.evaluate(() =>
              window.dispatchEvent(new CustomEvent('stage', { detail: 'background' })),
            );
            await page.waitForFunction(() => window.lab.files.length === 0);
            assert.ok((await read()).interrupts > before);
            assert.ok((await read()).cancels > cancels);
            if (kind === 'background-decode') await page.evaluate(() => window.finishInspect());
            await page.evaluate(() =>
              window.dispatchEvent(new CustomEvent('stage', { detail: 'active' })),
            );
          }
          if (kind === 'delay') {
            await get('source-discard').waitFor();
            await click('source-discard');
            await page.waitForFunction(() => window.lab.files.length === 0);
            await get('source-busy')
              .getByText(/Discarding/)
              .waitFor();
            assert.equal(await get('source-rear').count(), 0);
            await page.evaluate(() => window.finishInspect());
            await get('source-notice')
              .getByText(/Stopped/)
              .waitFor();
            assert.equal(await get('native-home-lock').count(), 0);
          }
          await get('source-rear').waitFor();
          assert.equal(await get('source-results').count(), 0);
          assert.equal((await read()).files.length, 0);
          await assertSafe();
        }
        await variant('incomplete');
        await click('source-rear');
        await click('capture-start');
        await get('source-results').waitFor();
        assert.equal(await get('source-file-rate').innerText(), '—');
        assert.match(await get('source-results').innerText(), /missing timestamps/i);
        assert.equal((await read()).files.length, 0);
        assert.equal((await read()).exports.length, 0);
        await assertSafe();
      }
      await variant('normal');
      await click('source-rear');
      await click('capture-start');
      await get('source-results').waitFor();
      assert.equal((await read()).files.length, 0);
      assert.equal((await read()).exports.length, 0);
      assert.equal(await get('source-details').getAttribute('aria-expanded'), 'false');
      assert.equal(await get('source-save').count(), 0);
      assert.match(
        await get('source-results').innerText(),
        vi ? /Đã xóa video tạm/ : /Temporary video deleted/,
      );
      assert.match(await get('source-results').innerText(), /—/);
      await click('source-details');
      await get('source-timings').waitFor();
      if (!vi) {
        await page.waitForFunction(
          () =>
            document.querySelector('[data-testid="source-save"]').getBoundingClientRect().bottom <=
            innerHeight + 1,
        );
        await fullyVisible('source-save');
        await fullyVisible('source-details');
      }
      await click('source-details');
      assert.equal(await get('source-save').count(), 0);
      await click('source-details');
      if (lang === 'en') {
        await variant('export-error');
        await click('source-save');
        await page.getByText(/Could not save the timing file/).waitFor();
        await assertSafe();
        await variant('export-cancel');
        await click('source-save');
        await page.getByText(/Save cancelled/).waitFor();
        assert.equal((await read()).exports.length, 0);
        await variant('normal');
      }
      await click('source-save');
      await page.waitForFunction(() => window.lab.exports.length === 1);
      await page.getByText(vi ? /Đã lưu tệp số liệu/ : /Timing file saved/).waitFor();
      await page.waitForFunction(
        () =>
          document.querySelector('[data-testid="source-notice"]').getBoundingClientRect().bottom <=
          innerHeight + 1,
      );
      const {
        exports: [report],
      } = await read();
      assert.equal(report.webReceivedFps, null);
      assert.equal(report.measurementAllowed, false);
      assert.equal(report.lanAllowed, false);
      assert.equal(report.noRepeatFlags, false);
      assert.equal(report.nearDuplicateCandidates, 1);
      assert.doesNotMatch(
        JSON.stringify(report),
        /review@example|fixture|private|filePath|\buid\b|cameraId|data:|blob:|\.mp4/i,
      );
      await assertSafe();
      await page.screenshot({ path: root + '/' + lang + '-results.png' });
      if (lang === 'en') {
        await click('source-rear');
        await page.evaluate(() => {
          window.lab.deleteError = true;
        });
        await click('capture-start');
        await page.getByText(/Could not verify removal/).waitFor();
        assert.equal(await get('source-results').count(), 0);
        assert.equal(await get('source-save').count(), 0);
        assert.equal(await get('source-rear').count(), 0);
        assert.equal((await read()).files.length, 1);
        await click('source-back');
        await enter();
        const num = (await read()).opened.length;
        await click('source-rear');
        await page.getByText(/Could not verify removal/).waitFor();
        assert.equal((await read()).opened.length, num);
        await click('source-back');
        await page.evaluate(() => {
          window.lab.deleteError = false;
          window.lab.files.push('file:///private/cache/highspeed/retained.mp4');
        });
        await enter();
        await click('source-rear');
        await get('capture-start').waitFor();
        assert.deepEqual((await read()).files, ['file:///private/cache/highspeed/retained.mp4']);
        await click('source-close');
        await get('source-rear').waitFor();
      }
      await click('source-back');
      await click('page-back');
      if (lang !== 'en') expectedCues.push('navigate');
      await get('home-camera').waitFor();
      await assertSafe();
      console.log(
        lang,
        'Android UI simulation passed. Separate diagnostics, permission, source selection, cancellation, local summary, prior records intact.',
      );
    } catch (e) {
      console.error(errors, (await page.locator('body').innerText()).slice(0, 600));
      throw e;
    } finally {
      await page.close();
    }
  }
} finally {
  await browser.close();
}
