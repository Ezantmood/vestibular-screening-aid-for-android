import { expectTrial, loadFixtures, seedDraft } from './cameraCheckpoints.mjs';
import { strict as assert } from 'node:assert';
import { setup } from './clinicHarness.mjs';
import {
  cameraFixture,
  interruptClock,
  tapWhenReady,
  setInput,
  stopped,
  installDrawnLandmarks,
} from './cameraFixture.mjs';
for (const option of process.argv.slice(2)) {
  assert.ok(
    ['--webkit', '--recover'].includes(option),
    'This drawing checks unverified trials and recovery. It cannot certify a live battery.',
  );
}
const t = await setup({ context: { serviceWorkers: 'block' } });
const { page, click, get, shot } = t;
const tests = [
  'smooth-pursuit',
  'horizontal-saccades',
  'vertical-saccades',
  'anti-saccade',
  'gaze-nystagmus',
  'okn',
];
const hint = async (text) => get('hint').filter({ hasText: text }).waitFor({ timeout: 17000 });
async function setupCamera() {
  await page.evaluate(() => (window.fixtureCamera.reportMode = true));
  await setInput(t, 'eye');
  await click('start');
  await hint('Tracking');
  await get('eye-confirm').check();
  // This suite exercises fresh alignment and manual camera close on each take.
  await click('alignment-options');
  await get('full-check').uncheck();
  await click('confirm-alignment');
}
async function interruptLastCountdown() {
  await get('check-summary').waitFor({ timeout: 65000 });
  if (await get('allow-relative').count()) await get('allow-relative').check();
  await tapWhenReady(t, 'begin-live');
  await setInput(t, 'lost');
  await get('retry-start').waitFor();
  assert.equal(await stopped(t), false);
  assert.ok(await get('begin-live').isDisabled());
  await setInput(t, 'eye');
  await hint('Tracking');
  assert.equal(await get('alignment').count(), 0);
  await click('close-camera');
  await get('start').waitFor();
  assert.ok(await stopped(t));
  assert.equal(await get('lab-result').count(), 0);
  assert.equal(await get('save-pdf').count(), 0);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await click('drafts');
  assert.match(await get('resume-draft').innerText(), /5\s*\/\s*6/);
  await click('resume-draft');
  assert.match(await get('slot-okn').innerText(), /Not started/);
  for (const completed of tests.slice(0, -1)) {
    await click('slot-' + completed);
    assert.equal(await get('trial-note').inputValue(), 'Trial only ' + completed);
    await page.locator('.back').click();
  }
  await click('resume-live');
  await get('start').waitFor();
  assert.match(await page.locator('h1').innerText(), /OKN/);
  console.log(t.name, 'Lost OKN countdown, restored only five completed trials and their notes.');
}
try {
  await installDrawnLandmarks(t);
  await cameraFixture(t);
  await click('battery');
  // Denied and late screen locks must never keep the session alive.
  await page.evaluate(() => {
    const probe = { requested: 0, released: 0 };
    window.fixtureCamera.screen = probe;
    Object.defineProperty(navigator, 'wakeLock', {
      configurable: true,
      value: {
        async request(kind) {
          if (kind !== 'screen') throw Error('Unexpected wake lock');
          if (++probe.requested === 1) throw new DOMException('Denied', 'NotAllowedError');
          if (probe.requested === 2)
            await new Promise((resolve) => {
              probe.grant = resolve;
            });
          return {
            release: async () => {
              probe.released++;
            },
          };
        },
      },
    });
  });
  // Simulate a change of rate on the same synthetic track. Tiny fluctuations
  // may be reported while the video mode and the 9-point view remain fixed.
  await setupCamera();
  await page.evaluate(() => {
    const track = window.fixtureCamera.streams.at(-1).getVideoTracks()[0];
    const settings = track.getSettings.bind(track);
    window.fixtureCamera.reported = 120.00102329389117;
    Object.defineProperty(track, 'getSettings', {
      value: () => ({ ...settings(), frameRate: window.fixtureCamera.reported }),
    });
  });
  await tapWhenReady(t, 'calibrate');
  await get('alignment').waitFor();
  await page.waitForFunction(() => document.querySelector('.dot')?.style.visibility === 'visible');
  await page.evaluate(() => {
    window.fixtureCamera.reported = 119.9994256494102;
  });
  await page.evaluate(
    () =>
      new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))),
      ),
  );
  assert.equal(await get('alignment').count(), 1);
  assert.equal(await get('camera-error').count(), 0);
  await page.evaluate(() => {
    window.fixtureCamera.reported = 60;
  });
  await get('camera-error').filter({ hasText: 'steady frame rate' }).waitFor({ timeout: 10000 });
  assert.ok(await stopped(t));
  assert.equal(await get('lab-result').count(), 0);
  assert.equal(await page.evaluate(() => window.fixtureCamera.screen.requested), 1);
  console.log(t.name, 'Kept alignment for metadata jitter, stopped on a change from 120 to 60.');
  // A second face while collecting must end the take and release camera access.
  await setupCamera();
  await tapWhenReady(t, 'calibrate');
  await get('alignment').waitFor();
  await setInput(t, 'multiple');
  await get('camera-error').filter({ hasText: 'More than one face' }).waitFor({ timeout: 14000 });
  assert.ok(await stopped(t));
  await page.evaluate(() => window.fixtureCamera.screen.grant());
  await page.waitForFunction(() => window.fixtureCamera.screen.released === 1);
  console.log(t.name, 'Second face discarded');
  await setupCamera();
  await tapWhenReady(t, 'calibrate');
  await setInput(t, 'lost');
  await get('eye-recovery').waitFor({ timeout: 12000 });
  await page.waitForTimeout(4100);
  assert.equal(await stopped(t), false);
  assert.equal(await page.locator('.timer').innerText(), '1/9');
  await setInput(t, 'eye');
  await page.waitForFunction(() => document.querySelector('.timer')?.textContent === '2/9');
  await click('cancel');
  await get('start').waitFor();
  assert.ok(await stopped(t));
  assert.equal(await get('lab-result').count(), 0);
  assert.equal(await get('begin-live').count(), 0);
  console.log(
    t.name,
    'Alignment resumed at the same dot after persistent loss. Manual cancel discarded the take.',
  );
  await setupCamera();
  await tapWhenReady(t, 'calibrate');
  await get('alignment').waitFor();
  await interruptClock(t, -2000);
  await page.waitForFunction(() => window.fixtureCamera.screen.released === 3);
  await page.evaluate(() => {
    delete navigator.wakeLock;
  });
  console.log(t.name, 'A clock change stopped alignment and released the camera.');

  for (const id of tests) {
    await setupCamera();
    if (id === 'vertical-saccades') {
      await get('eye-mode').selectOption('right');
      await hint('Tracking');
      assert.ok(!(await get('eye-confirm').isChecked()));
      await get('eye-confirm').check();
      await get('one-only').check();
    }
    if (id === 'horizontal-saccades') {
      await click('alignment-options');
      await get('full-check').check();
      await click('confirm-alignment');
    }
    if (id === 'anti-saccade') {
      await setInput(t, 'lost');
      await hint('lighting');
      assert.ok(await get('calibrate').isDisabled());
      await setInput(t, 'eye');
      await hint('Tracking');
    }
    await tapWhenReady(t, 'calibrate');
    await get('alignment').waitFor();
    if (id === 'okn' && process.argv.includes('--recover')) {
      // Exercise a second, intentional interruption without retrying unexpected failures.
      await interruptLastCountdown();
      await setupCamera();
      await tapWhenReady(t, 'calibrate');
      await get('alignment').waitFor();
    }
    await expectTrial(t, true);
    console.log(t.name, id, 'low-rate trial completed');
    await t.fill('trial-note', 'Trial only ' + id);
    await get('checkpoint').filter({ hasText: 'Draft saved' }).waitFor({ timeout: 15000 });
    await click('next-live');
  }
  await get('slot-okn').waitFor();
  assert.match(await get('save-live').innerText(), /6\s*\/\s*6/);
  const [trialDownload] = await Promise.all([
    page.waitForEvent('download', { timeout: 85000 }),
    click('save-pdf'),
  ]);
  await trialDownload.saveAs(t.output + '/trial-battery.pdf');
  assert.equal(await get('include-set').isChecked(), true);
  await page.locator('a.open-pdf').waitFor();
  await get('save-live').waitFor({ state: 'detached' });
  await page.reload({ waitUntil: 'domcontentloaded' });
  await get('create').waitFor();
  assert.equal(await get('drafts').count(), 0);
  await click('tab-history');
  await get('history-filter').selectOption('anonymous');
  assert.equal(await get('history-item').count(), 6);
  await get('history-filter').selectOption('prior');
  assert.equal(await get('history-item').count(), 0);
  await get('history-filter').selectOption('all');
  await shot('trial-history');
  // Independent 125 Hz mathematical examples go through the real analysis,
  // storage, resume, history and PDF. They never open a camera.
  await loadFixtures(t);
  await seedDraft(t, tests);
  await get('save-live').waitFor();
  for (const id of tests) {
    await click('slot-' + id);
    await get('lab-result').waitFor();
    assert.equal(await get('trial-note').inputValue(), 'NoteOnlyOnDevice ' + id);
    await click('result-details');
    assert.match(await get('rate-result').innerText(), /frame checks passed/i);
    if (id === 'horizontal-saccades')
      assert.match(await get('result-facts').innerText(), /Checked screen mapping/);
    await page.keyboard.press('Escape');
    await t.fill('trial-note', 'Updated ' + id);
    await get('checkpoint').filter({ hasText: 'Draft saved' }).waitFor({ timeout: 15000 });
    await click('next-live');
    if (id === 'vertical-saccades') {
      await page.reload({ waitUntil: 'domcontentloaded' });
      await click('drafts');
      await click('resume-draft');
    }
  }
  await shot('series-before');
  await click('slot-smooth-pursuit');
  await click('result-details');
  const readings = await page.locator('[data-metric]').allInnerTexts();
  assert.ok(readings.length);
  await page.keyboard.press('Escape');
  await click('retake-live');
  await setupCamera();
  await tapWhenReady(t, 'calibrate');
  await get('alignment').waitFor();
  await interruptClock(t, 2000);
  assert.match(await get('camera-error').innerText(), /prior result and note/);
  await page.locator('.back').click();
  assert.match(await get('slot-smooth-pursuit').innerText(), /Earlier result/);
  assert.doesNotMatch(await get('slot-okn').innerText(), /Earlier result/);
  await click('slot-smooth-pursuit');
  assert.match(await get('kept-previous').innerText(), /earlier result and note/);
  assert.equal(await get('trial-note').inputValue(), 'Updated smooth-pursuit');
  await click('result-details');
  assert.deepEqual(await page.locator('[data-metric]').allInnerTexts(), readings);
  await page.keyboard.press('Escape');
  await click('next-live');
  await get('save-live').waitFor();
  assert.match(await get('save-live').innerText(), /6\s*\/\s*6/);
  await shot('series-complete');
  const [download] = await Promise.all([
    page.waitForEvent('download', { timeout: 85000 }),
    click('save-pdf'),
  ]);
  await download.saveAs(t.output + '/set-live.pdf');
  assert.equal(await get('include-set').isChecked(), true);
  await page.locator('a.open-pdf').waitFor();
  await get('save-live').waitFor({ state: 'detached' });
  await page.reload({ waitUntil: 'domcontentloaded' });
  await click('tab-history');
  await page.locator('button.entry').first().waitFor();
  assert.equal(await page.locator('button.entry').count(), 12);
  await get('history-filter').selectOption('trial');
  assert.equal(await get('history-item').count(), 6);
  await get('history-filter').selectOption('prior');
  assert.equal(await get('history-item').count(), 6);
  await shot('series-saved');
  assert.equal(await page.evaluate(() => window.fixtureCamera.clipUrls.length), 0);
  t.assertClean();
  console.log(
    t.name,
    'Six unverified camera trials and PDF plus separate synthetic draft, interrupted retake, notes, report and history passed.',
  );
} catch (e) {
  await t.debug();
  throw e;
} finally {
  await t.finish();
}
