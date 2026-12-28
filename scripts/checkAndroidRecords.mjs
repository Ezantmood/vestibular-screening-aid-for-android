import assert from 'node:assert/strict';
import { chromium, webkit } from 'playwright';
import { androidDocument, androidUiAssets } from './androidUiFixture.mjs';

const assets = await androidUiAssets();
async function check(browser, lang, scale) {
  const vi = lang === 'vi';
  const page = await browser.newPage({
    viewport: { width: scale === 1 ? 390 : 320, height: scale === 1 ? 844 : 640 },
    hasTouch: true,
    permissions: [],
  });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.route('**/*', (r) => {
    errors.push('Network request');
    return r.abort();
  });
  page.setDefaultTimeout(10000);
  const get = (id) => page.getByTestId(id);
  const click = (id) => get(id).click();
  const ready = (id) => get(id).first().waitFor();
  const back = () => click('page-back');
  const keyBack = () => page.evaluate(() => window.dispatchEvent(new Event('goback')));
  const chart = (code) => get('patient-row').filter({ hasText: code });
  const text = () => page.locator('main').innerText();
  const read = () =>
    page.evaluate(() => ({
      cues: window.lab.cues,
      patients: window.data.patients,
      visitsIntact: window.old === JSON.stringify(window.data.sessions),
      permissions: window.lab.permissions,
    }));
  const saved = async () => (await read()).cues.filter((c) => c === 'saved').length;
  async function visibleError(id) {
    await page.waitForFunction((id) => {
      const input = document.activeElement;
      if (input?.dataset.testid !== id) return false;
      const bounds = document.querySelector('[data-testid=clinic-page]').getBoundingClientRect();
      const issue = input.parentElement.querySelector('[role=alert]')?.getBoundingClientRect();
      return (
        issue &&
        input.getBoundingClientRect().top >= bounds.top - 1 &&
        issue.bottom <= bounds.bottom + 1
      );
    }, id);
  }
  const disk = (fail) =>
    page.evaluate((value) => {
      window.lab.diskError = value;
    }, fail);
  async function start(admin = false) {
    await page.goto('about:blank');
    await page.setContent(
      androidDocument(assets, {
        lang,
        fontScale: scale,
        admin,
        visitHistory: true,
        reducedMotion: scale === 2,
        fixtureSettings: { navigationSound: true, confirmationSound: true },
      }),
    );
    await click('home-records');
    await ready('patient-row');
  }
  async function layout(label) {
    const faults = await page.evaluate(async () => {
      await document.fonts.ready;
      await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
      const problems = [];
      const bar = document.querySelector('[data-testid=clinic-header]').getBoundingClientRect();
      if (bar.y !== 0) problems.push('header');
      for (const item of document.querySelectorAll(
        'main [role=button],main [dir=auto],main [role=switch]',
      )) {
        const rect = item.getBoundingClientRect();
        if (!rect.height || !rect.width) continue;
        const key = item.dataset.testid || item.innerText.slice(0, 35);
        if (
          item.matches('[role=button],[role=switch]') &&
          (rect.width < 47.9 || rect.height < 47.9)
        )
          problems.push([key, 'tap']);
        if (rect.x < -1 || rect.right > innerWidth + 1) problems.push([key, 'edge']);
        if (
          !item.matches('input,textarea') &&
          item.scrollWidth > item.clientWidth + 2 &&
          getComputedStyle(item).textOverflow !== 'ellipsis'
        )
          problems.push([key, 'overflow', item.clientWidth, item.scrollWidth]);
      }
      return problems;
    });
    assert.deepEqual(faults, [], label + ' ' + lang + ' ' + scale + ' ' + JSON.stringify(faults));
  }
  try {
    await start();
    await get('patient-search').fill('ma026');
    await chart('MA-026').click();
    await ready('visit-position');
    assert.match(await get('visit-position').innerText(), /1 \/ 8/);
    assert.match(await get('patient-inline').innerText(), /MA-026/);
    assert.equal(await get('session-row').count(), 1);
    const initial = (await read()).cues;
    await layout('inline');
    await click('visit-older');
    assert.match(await get('visit-position').innerText(), /2 \/ 8/);
    assert.doesNotMatch(await get('patient-inline').innerText(), /MA-026/);
    assert.deepEqual((await read()).cues, [...initial, 'navigate']);
    await click('session-row');
    await ready('visit-note-empty');
    assert.doesNotMatch(await text(), /98491|do-not-display|Example note|Ghi chú mẫu/);
    await click('visit-lock-info');
    await ready('visit-explanation');
    assert.match(await get('visit-explanation').innerText(), /240/);
    assert.equal(await page.getByRole('button', { name: /PDF|Share|Chia sẻ/ }).count(), 0);
    await layout('visit');
    await keyBack();
    await ready('visit-position');
    assert.match(await get('visit-position').innerText(), /2 \/ 8/);
    await click('visit-newer');
    await click('patient-details');
    await ready('record-detail');
    await layout('record');
    assert.equal(await get('session-row').count(), 5);
    await click('history-more');
    assert.equal(await get('session-row').count(), 8);
    await get('session-row').last().click();
    assert.match(await get('visit-note').innerText(), /Buổi đầu|First visit/);
    await back();
    await page.waitForFunction(
      () =>
        document.activeElement ===
        Array.from(document.querySelectorAll('[data-testid=session-row]')).at(-1),
    );
    await click('history-notes');
    assert.equal(await get('session-row').count(), 5);
    await get('session-row').nth(2).click();
    assert.match(await get('visit-note').innerText(), /\n/);
    await keyBack();
    await ready('history-all');
    assert.equal(await get('history-more').count(), 0);
    await click('history-all');
    await click('patient-edit');
    assert.equal(await get('patient-birth').inputValue(), vi ? '18/05/1992' : '1992-05-18');
    await get('patient-notes').fill('  A\nB  ');
    await keyBack();
    await ready('record-confirmation');
    await layout('discard');
    await click('record-continue');
    assert.equal(await get('patient-notes').inputValue(), '  A\nB  ');
    await get('patient-id').fill('ma025');
    await click('patient-save');
    await ready('duplicate-warning');
    await layout('possible duplicate');
    assert.equal(await saved(), 0);
    await click('record-continue');
    await get('patient-id').fill('MA-026');
    await disk(true);
    await click('patient-save');
    await ready('record-failed');
    assert.equal(await saved(), 0);
    assert.equal(await get('patient-notes').inputValue(), '  A\nB  ');
    await disk(false);
    await click('patient-save');
    await ready('saved-notice');
    assert.equal(await saved(), 1);
    assert.equal((await read()).patients.find((item) => item.id === 'item-1').notes, '  A\nB  ');
    await click('patient-remove');
    await layout('delete');
    await keyBack();
    await ready('patient-remove');
    assert.equal(await get('patient-confirm').count(), 0);
    await click('patient-remove');
    await click('patient-confirm');
    await ready('patient-undo');
    assert.match(await get('record-notice').innerText(), /MA-026/);
    assert.equal(await get('patient-row').count(), 0);
    assert.equal(await saved(), 2);
    await layout('undo');
    await disk(true);
    await click('patient-undo');
    await ready('action-error');
    assert.equal(await saved(), 2);
    assert.ok((await read()).patients.find((item) => item.id === 'item-1').deletedAt);
    await disk(false);
    await click('patient-undo');
    await ready('patient-restored-open');
    assert.equal(await saved(), 3);
    await click('patient-restored-open');
    await ready('record-detail');
    assert.equal(await get('session-row').count(), 5);
    await back();
    await click('patient-clear');
    await chart('PT-090').click();
    await click('patient-details');
    await click('record-notes-toggle');
    await layout('long record');
    assert.match(await get('record-notes').innerText(), /Dòng cuối|End of/);
    await back();
    await click('patient-deleted');
    await ready('deleted-row');
    await layout('deleted records');
    assert.match(await get('deleted-row').innerText(), /2 ng|2 days/);
    await click('patient-restore');
    await ready('deleted-empty');
    await back();
    await chart('HA-039').waitFor();
    await click('patient-new');
    // Simulate the reduced viewport above an open keyboard on a small phone.
    const viewport = page.viewportSize();
    await page.setViewportSize({ width: 320, height: 360 });
    await click('patient-save');
    await visibleError('patient-name');
    await page.setViewportSize(viewport);
    await get('patient-name').fill('Minh Anh');
    await get('patient-birth').fill(vi ? '18051992' : '19920518');
    assert.equal(await get('patient-birth').inputValue(), vi ? '18/05/1992' : '1992-05-18');
    await click('patient-save');
    await ready('duplicate-warning');
    assert.equal((await read()).patients.length, 11);
    await click('record-continue');
    await get('patient-birth').fill(vi ? '29022023' : '20230229');
    await page.setViewportSize({ width: 320, height: 360 });
    await click('patient-save');
    await visibleError('patient-birth');
    await page.setViewportSize(viewport);
    assert.equal((await read()).patients.length, 11);
    await get('patient-birth').fill('1992-05-18');
    await click('patient-save');
    await click('record-separate');
    await ready('record-detail');
    const result = await read();
    assert.equal(result.patients.length, 12);
    assert.equal(result.patients.at(-1).birthDate, '1992-05-18');
    assert.equal(await get('session-row').count(), 0);
    assert.ok(result.visitsIntact);
    assert.equal(result.permissions, 0);
    assert.equal(await saved(), 5);
    if (scale === 1) {
      await start(true);
      await chart('MA-026').click();
      await click('patient-details');
      await click('patient-edit');
      await get('patient-notes').fill('Earlier draft');
      await page.evaluate(() => {
        window.data = structuredClone(window.data);
        window.data.patients[1].notes = 'Later note';
      });
      await click('patient-save');
      await ready('record-changed');
      assert.equal(await get('patient-notes').inputValue(), 'Earlier draft');
      await back();
      await click('record-discard');
      assert.match(await get('record-notes').innerText(), /Later note/);
      await click('patient-remove');
      await page.evaluate(() => {
        window.data = structuredClone(window.data);
        window.data.patients[1].name = 'Changed';
      });
      await click('patient-confirm');
      await ready('home-records');
      assert.equal(await saved(), 0);
      assert.equal((await read()).patients[1].deletedAt, null);
      await click('home-records');
      await chart('MA-028').click();
      await click('patient-details');
      await click('patient-edit');
      await get('patient-name').fill('Rejected');
      await page.evaluate(() => {
        window.data = structuredClone(window.data);
        window.data.profiles[0].role = 'clinician';
      });
      await click('patient-save');
      await ready('home-records');
      assert.equal(await saved(), 0);
      await click('home-records');
      assert.equal(await chart('MA-028').count(), 0);
      assert.ok((await read()).visitsIntact);
    }
    assert.deepEqual(errors, []);
    console.log(
      browser.browserType().name(),
      lang,
      scale,
      'passed visit history, notes, drafts, duplicates, deletion, undo and chart access',
    );
  } finally {
    await page.close();
  }
}
for (const engine of [chromium, webkit]) {
  const browser = await engine.launch({ timeout: 120000 });
  try {
    await Promise.all([check(browser, 'vi', 1), check(browser, 'en', 1)]);
    await Promise.all([check(browser, 'vi', 2), check(browser, 'en', 2)]);
  } finally {
    await browser.close();
  }
}
