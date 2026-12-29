// Fictional local chart only. No camera, real account or external traffic.
import { strict as assert } from 'node:assert';
import { readFile } from 'node:fs/promises';
import { PDFDocument } from 'pdf-lib';
import { setup } from './clinicHarness.mjs';
import { cameraFixture } from './cameraFixture.mjs';
import { loadFixtures } from './cameraCheckpoints.mjs';

const t = await setup({ context: { serviceWorkers: 'block', timezoneId: 'Asia/Ho_Chi_Minh' } });
const { page, get, click, fill, shot } = t;
const downloads = [];
page.on('download', (d) => downloads.push(d));
const code = 'b0c1c196';
const second = 'de8041ca';
const before = async () =>
  page.evaluate(async () => {
    const { run } = window.fixtureCamera.cases;
    const view = await run(null);
    return {
      notes: view.sessions.map((r) => r.clinicianNote),
      drafts: view.drafts.length,
      exports: view.activity.filter((e) => e.action === 'pdf').length,
    };
  });
async function hiddenCodes() {
  const screen =
    (await page.locator('body').ariaSnapshot()) + (await page.locator('body').innerHTML());
  for (const id of [code, second, 'ffffffff'])
    assert.ok(!screen.toLowerCase().includes(id), 'Reference leaked into web content');
}
async function paste(text) {
  await get('history-search').evaluate((el, value) => {
    const e = new Event('paste', { bubbles: true, cancelable: true });
    Object.defineProperty(e, 'clipboardData', { value: { getData: () => value } });
    if (el.dispatchEvent(e)) throw Error('PDF reference would have been inserted into the input');
  }, text);
  await get('clear-reference').waitFor();
  assert.equal(await get('history-search').inputValue(), '');
  await hiddenCodes();
}
const reload = async () => {
  await page.reload({ waitUntil: 'domcontentloaded' });
  await get('create').waitFor();
  await loadFixtures(t);
};
async function checkFit(name) {
  await page.evaluate(() => document.fonts.ready);
  const bounds = await page.evaluate(() => {
    const content = document.querySelector('dialog[open]') ?? document.documentElement;
    const off = [...content.querySelectorAll('button,label,dt,dd,select,article,h1,h2,p,small')]
      .filter(
        (el) =>
          el.scrollWidth > el.clientWidth + 2 &&
          el.clientWidth > 0 &&
          getComputedStyle(el).display !== 'inline',
      )
      .map((el) => [el.tagName, el.className, el.textContent.slice(0, 24)]);
    return { overflow: content.scrollWidth - content.clientWidth, off };
  });
  assert.ok(bounds.overflow <= 1 && !bounds.off.length, name + JSON.stringify(bounds));
}
async function checkDownload(action, name) {
  const count = downloads.length;
  const [file] = await Promise.all([page.waitForEvent('download', { timeout: 85000 }), action()]);
  await page.locator('a.open-pdf').waitFor();
  assert.ok(!file.suggestedFilename().includes(code) && !file.suggestedFilename().includes(second));
  const path = t.output + '/' + name + '.pdf';
  await file.saveAs(path);
  assert.equal(downloads.length, count + 1);
  return (await PDFDocument.load(await readFile(path))).getPageCount();
}
try {
  await cameraFixture(t);
  await click('tab-records');
  await t.add('a');
  await click('language');
  await page.locator('html[lang=vi]').waitFor();
  await loadFixtures(t);
  await page.evaluate(
    async ({ code, second }) => {
      const { run, fixture, analyseTrial } = window.fixtureCamera.cases;
      const patientId = (await run(null)).patients[0].id;
      const trial = (test, ms = 0) => {
        const req = fixture(test, 30);
        const row = analyseTrial({ ...req, ownerUid: 'a', patientId });
        if (!row) throw Error('Incomplete fixture');
        return { ...row, createdAt: new Date(1766780000000 + ms).toISOString() };
      };
      const original = trial('smooth-pursuit');
      const older = { ...original, patientId: null, id: 'old-' + code };
      await run({ type: 'results', entries: [older] });
      const lost = {
        ...trial('smooth-pursuit', 60000),
        id: 'new-' + code,
        rows: [],
        capture: { ...original.capture, invalidReason: 'fragmented' },
        clinicianNote: 'First note',
      };
      await run({
        type: 'checkpoint',
        value: { id: 'pending-case', patientId, plan: [lost.testId], entries: [lost], skipped: [] },
      });
      const plan = [
        'smooth-pursuit',
        'horizontal-saccades',
        'vertical-saccades',
        'anti-saccade',
        'gaze-nystagmus',
        'okn',
      ];
      const batteryId = 'partial-series';
      const entries = [
        { ...trial(plan[0], 240000), id: 'retake-' + second, clinicianNote: 'New take' },
        {
          ...trial(plan[2], 120000),
          id: 'original-7ba760b2',
          clinicianNote: 'Other completed test',
        },
      ].map((r) => ({ ...r, batteryId }));
      await run({
        type: 'checkpoint',
        value: {
          id: batteryId,
          patientId,
          plan,
          entries,
          skipped: plan.filter((_, i) => ![0, 2].includes(i)),
        },
      });
    },
    { code, second },
  );
  await reload();
  await click('drafts');
  await hiddenCodes();
  await get('resume-draft').filter({ hasText: 'Theo đuổi đều' }).click();
  await get('trial-note').waitFor();
  await hiddenCodes();
  assert.equal(await get('rate-result').count(), 0);
  assert.match(await get('lab-result').innerText(), /Chưa đủ dữ liệu/);
  const sizes = [
    [320, 700, 200],
    [320, 700, 100],
    [768, 1024, 100],
    [1280, 850, 100],
    [390, 844, 100],
  ];
  async function resize(width, height, scale) {
    await page.setViewportSize({ width, height });
    await page.evaluate((scale) => {
      document.documentElement.style.fontSize = scale + '%';
      window.scrollTo(0, 0);
    }, scale);
  }
  for (const [width, height, scale] of sizes) {
    await resize(width, height, scale);
    await checkFit('result-' + width);
    if ([1280, 390].includes(width)) {
      assert.ok(
        await get('retake-live').evaluate((el) => el.getBoundingClientRect().bottom <= innerHeight),
      );
      await shot('new-result-vi-' + width);
    }
    await click('result-details');
    await page.locator('dialog .diagnostics').waitFor();
    await hiddenCodes();
    await checkFit('details-' + width);
    assert.match(await get('rate-result').innerText(), /FPS/);
    assert.equal(await page.locator('[data-metric]').count(), 0);
    await page.keyboard.press('Escape');
    await page.locator('dialog').waitFor({ state: 'detached' });
    assert.equal(await get('trial-note').inputValue(), 'First note');
  }
  // Fail the save itself, leaving the note and draft intact and no export.
  await page.evaluate(() => {
    const tx = IDBDatabase.prototype.transaction;
    IDBDatabase.prototype.transaction = function (store, mode, ...rest) {
      if (mode === 'readwrite') {
        IDBDatabase.prototype.transaction = tx;
        throw new DOMException('No room', 'QuotaExceededError');
      }
      return tx.call(this, store, mode, ...rest);
    };
  });
  await click('save-pdf');
  await page.locator('.toast.problem').waitFor();
  assert.equal((await before()).notes.length, 1);
  assert.equal(await get('trial-note').inputValue(), 'First note');
  assert.equal(downloads.length, 0);
  await page.locator('.toast button').click();
  // Fail the PDF only, after a successful save with an uncheckpointed edit.
  await page.evaluate(() => {
    const orig = window.fetch;
    window.fetch = async function (url, ...rest) {
      if (String(url).endsWith('400.ttf')) {
        window.fetch = orig;
        throw Error('Test font unavailable');
      }
      return orig.call(this, url, ...rest);
    };
  });
  await fill('trial-note', '  Final note | Đã lưu  ');
  await get('save-pdf').evaluate((el) => {
    el.click();
    el.click();
  });
  await get('pdf-failed').waitFor();
  assert.equal(await get('session-note').inputValue(), 'Final note | Đã lưu');
  assert.deepEqual(await before(), { notes: ['Final note | Đã lưu', ''], drafts: 1, exports: 0 });
  assert.equal(downloads.length, 0);
  await shot('retry-pdf-vi');
  assert.equal(await checkDownload(() => click('export'), 'retried-single'), 2);
  await hiddenCodes();
  assert.deepEqual(await before(), { notes: ['Final note | Đã lưu', ''], drafts: 1, exports: 1 });
  for (const [width, height, scale] of sizes) {
    await resize(width, height, scale);
    await checkFit('saved-' + width);
    assert.equal(await get('rate-result').count(), 0);
    if ([1280, 390].includes(width)) {
      const box = await get('export').boundingBox();
      assert.ok(box && box.y >= 0 && box.y + box.height <= height, 'Download visible at ' + width);
      await shot('saved-result-vi-' + width);
    }
  }
  await click('result-details');
  await get('rate-result').waitFor();
  await hiddenCodes();
  await page.keyboard.press('Escape');
  await page.locator('dialog').waitFor({ state: 'detached' });
  assert.ok(await get('result-details').evaluate((button) => document.activeElement === button));
  assert.equal(await get('session-note').inputValue(), 'Final note | Đã lưu');
  await click('tab-history');
  await paste(' FFFFFFFF ');
  assert.equal(await get('history-item').count(), 0);
  await paste(' ' + code.toUpperCase() + ' ');
  assert.equal(await get('history-item').count(), 2);
  for (const [width, height, scale] of sizes) {
    await resize(width, height, scale);
    await checkFit('history-' + width);
    if (scale === 200) {
      const label = page.locator('.history-tools .search > span');
      assert.ok(await label.isVisible());
      assert.equal(
        await label.innerText(),
        await get('history-search').getAttribute('placeholder'),
      );
    }
    await hiddenCodes();
  }
  await shot('pdf-matches-vi');
  await get('history-filter').selectOption('anonymous');
  assert.equal(await get('history-item').count(), 1);
  await page.setViewportSize({ width: 390, height: 460 });
  const scroll = await get('history-item').evaluate((el) => {
    el.scrollIntoView({ block: 'center' });
    return window.scrollY;
  });
  assert.ok(scroll > 0);
  await get('history-item').click();
  assert.equal(await get('session-note').inputValue(), '');
  await page.locator('.back').click();
  assert.equal(await get('history-filter').inputValue(), 'anonymous');
  await hiddenCodes();
  assert.ok(await get('history-item').evaluate((el) => el === document.activeElement));
  assert.ok(Math.abs(scroll - (await page.evaluate(() => window.scrollY))) < 2);
  await page.setViewportSize({ width: 390, height: 844 });
  await click('clear-reference');
  await get('history-filter').selectOption('all');
  await fill('history-search', code.slice(0, 7));
  assert.equal(await get('history-item').count(), 0);
  // The two late-UTC visits are on the next calendar day in the local chart.
  await fill('history-search', '2025-12-26');
  assert.equal(await get('history-item').count(), 0);
  await fill('history-search', '2025-12-27');
  assert.equal(await get('history-item').count(), 2);
  await fill('history-search', '27/12/2025');
  assert.equal(await get('history-item').count(), 2);
  await fill('history-search', 'theo duoi');
  assert.equal(await get('history-item').count(), 2);
  await fill('history-search', 'PERSONALPHA');
  assert.equal(await get('history-item').count(), 1);
  const when = await get('history-item').locator('small').filter({ hasText: 'UTC' }).innerText();
  assert.match(when, /UTC\+7/);
  await fill('history-search', when.split(' | ')[0]);
  assert.equal(await get('history-item').count(), 1);
  await get('history-item').click();
  assert.match(await get('lab-result').innerText(), /UTC/);
  await page.locator('.back').click();
  assert.equal(await get('history-search').inputValue(), when.split(' | ')[0]);
  await click('drafts');
  await click('resume-draft');
  await get('save-pdf').waitFor();
  assert.match(await get('save-live').innerText(), /2\/6/);
  const pages = await checkDownload(
    () =>
      get('save-pdf').evaluate((el) => {
        el.click();
        el.click();
      }),
    'partial-set',
  );
  assert.ok(pages >= 3);
  assert.ok(await get('include-set').isChecked());
  assert.equal(await get('session-note').inputValue(), 'New take');
  assert.equal(downloads.length, 2);
  assert.deepEqual(await before(), {
    notes: ['New take', 'Other completed test', 'Final note | Đã lưu', ''],
    drafts: 0,
    exports: 2,
  });
  await click('language');
  await page.locator('html[lang=en-AU]').waitFor();
  await get('include-set').uncheck();
  assert.equal(await page.locator('a.open-pdf').count(), 0);
  assert.equal(await checkDownload(() => click('export'), 'single-from-set'), 2);
  await reload();
  assert.equal((await before()).notes.length, 4);
  assert.equal(downloads.length, 3);
  await click('tab-history');
  await paste(second);
  assert.equal(await get('history-item').count(), 1);
  await get('history-item').click();
  // Changing language during generation cancels only that file. It must
  // not leave the note editor disabled or cause an unsolicited download.
  await page.evaluate(() => {
    const orig = window.fetch;
    window.fetch = async function (url, ...rest) {
      if (String(url).endsWith('400.ttf')) {
        window.fetch = orig;
        await new Promise((resolve) => {
          window.resumeTest = resolve;
        });
      }
      return orig.call(this, url, ...rest);
    };
  });
  await click('export');
  await page.waitForFunction(() => !!window.resumeTest);
  await click('language');
  await page.locator('html[lang=vi]').waitFor();
  await page.evaluate(() => window.resumeTest());
  await page.locator('[data-testid=session-note]:enabled').waitFor();
  assert.equal(downloads.length, 3);
  // A different tab changes the chart between file preparation and audit.
  await page.evaluate(() => {
    const orig = window.fetch;
    window.fetch = async function (url, ...rest) {
      if (String(url).endsWith('400.ttf')) {
        window.fetch = orig;
        await window.fixtureCamera.cases.run({
          type: 'note',
          id: 'retake-de8041ca',
          note: 'Concurrent edit',
        });
      }
      return orig.call(this, url, ...rest);
    };
  });
  await click('export');
  await get('reload').waitFor();
  assert.equal(downloads.length, 3);
  assert.equal((await before()).exports, 3);
  await reload();
  await click('tab-history');
  await paste(second);
  await get('history-item').click();
  // The selected profile becomes unavailable while the report is in flight.
  await page.evaluate(() => {
    const orig = window.fetch;
    window.fetch = async function (url, ...rest) {
      if (String(url).endsWith('400.ttf')) {
        window.fetch = orig;
        const { run } = window.fixtureCamera.cases;
        const { patients } = await run(null);
        await run({ type: 'delete', id: patients[0].id });
      }
      return orig.call(this, url, ...rest);
    };
  });
  await click('export');
  await get('reload').waitFor();
  assert.equal(downloads.length, 3);
  await reload();
  await click('tab-history');
  await paste(second);
  assert.equal(await get('history-item').count(), 0);
  await paste(code);
  assert.equal(await get('history-item').count(), 1);
  await get('history-item').click();
  // Expire the fictional session after the click and before the audit.
  await page.evaluate(() => {
    const orig = window.fetch;
    window.fetch = async function (url, ...rest) {
      if (String(url).endsWith('400.ttf')) {
        window.fetch = orig;
        const now = Date.now;
        Date.now = () => now() + 20 * 60 * 1000;
      }
      return orig.call(this, url, ...rest);
    };
  });
  await click('export');
  await get('email').waitFor();
  assert.equal(downloads.length, 3);
  assert.equal(await page.locator('a.open-pdf').count(), 0);
  t.assertClean();
  console.log(
    t.name,
    'Masked PDF lookup, duplicate codes, saved selection, fault recovery, double tap, retake order, skipped tests and stale revision passed.',
  );
} catch (e) {
  await t.debug();
  throw e;
} finally {
  await t.finish();
}
