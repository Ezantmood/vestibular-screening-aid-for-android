import { strict as assert } from 'node:assert';
import { setup } from './clinicHarness.mjs';
import {
  cameraFixture,
  tapWhenReady,
  setInput,
  stopped,
  installDrawnLandmarks,
} from './cameraFixture.mjs';
const offline = process.argv.includes('--offline');
if (offline && !process.argv.includes('--model'))
  throw Error('Offline checks must use the unmodified model');
const actualModel = process.argv.includes('--model');
const strict = process.argv.includes('--strict');
const freezeEnd = process.argv.includes('--freeze-end');
if (freezeEnd && process.argv.includes('--failed-retake'))
  throw Error('Test an interrupted first attempt separately from a failed retake');
const t = await setup({ context: { serviceWorkers: offline ? 'allow' : 'block' } });
const { page, click, get, shot } = t;
const npc = process.argv.includes('--npc');
const full = process.argv.includes('--full');
const id = npc ? 'npc' : 'smooth-pursuit';
try {
  if (!actualModel) await installDrawnLandmarks(t);
  await cameraFixture(t);
  if (offline) {
    await page.waitForFunction(() => !!navigator.serviceWorker.controller);
    await t.context.setOffline(true);
    assert.equal(await page.evaluate(() => navigator.onLine), false);
    console.log('Offline before starting the camera');
  }
  if (actualModel)
    await page.evaluate(() => {
      window.fixtureCamera.hd = true;
    });
  await setInput(t, 'eye');
  await click('test-' + id);
  await click('start');
  const hint = async (text) => get('hint').filter({ hasText: text }).waitFor({ timeout: 12000 });
  await hint('Tracking');
  await page.waitForFunction(
    () =>
      document.querySelectorAll('.eye-mark').length === 2 &&
      document.querySelector('[data-testid=hint]')?.innerText.includes('Tracking'),
    undefined,
    { timeout: 12000 },
  );
  await shot('eyes');
  if (!npc && !actualModel) {
    await setInput(t, 'one');
    await hint('One eye');
    assert.ok(await get('calibrate').isDisabled());
    await get('eye-mode').selectOption('left');
    await hint('Tracking');
    assert.equal(await page.locator('.eye-mark').count(), 1);
    await get('eye-confirm').check();
    assert.ok(await get('calibrate').isDisabled());
    await get('one-only').check();
    await setInput(t, 'eye');
    await tapWhenReady(t, 'calibrate');
    await get('alignment').waitFor();
    await click('pause');
    await get('camera-error').waitFor();
    assert.ok(await stopped(t));
    await click('start');
    await hint('Tracking');
  } else if (npc) assert.equal(await get('eye-mode').count(), 0);
  await get('eye-confirm').check();
  if (full) await get('full-check').check();
  const replay = !(await get('want-video').isDisabled());
  if (replay) await get('want-video').check();
  await tapWhenReady(t, 'calibrate');
  await get('alignment').waitFor();
  await page.waitForFunction(() => document.querySelector('.dot')?.style.visibility === 'visible');
  await shot('hold');
  console.log(t.name, 'Recording fixations.', id, full ? '14' : '9');
  await get('check-summary').waitFor({ timeout: 55000 });
  console.log(await get('check-summary').textContent());
  await shot('confirm');
  if (await get('allow-relative').count()) await get('allow-relative').check();
  assert.ok(
    await get('begin-live').count(),
    'Signal inadequate for the selected fixture and resolution',
  );
  await tapWhenReady(t, 'begin-live');
  await get('board').waitFor();
  await page.waitForFunction(() =>
    document.querySelector('.stage .timer')?.textContent?.startsWith('8 '),
  );
  if (process.argv.includes('--visual')) await shot('trial');
  if (freezeEnd) {
    await page.waitForFunction(() =>
      document.querySelector('.stage .timer')?.textContent?.startsWith('1 '),
    );
    await setInput(t, 'frozen');
  }
  await get('lab-result').waitFor({ timeout: 23000 });
  assert.ok(await stopped(t));
  assert.match(await get('rate-result').innerText(), /Below 120|unverified/);
  const report = await get('lab-result').innerText();
  const withheld = report.includes('Recording unsuitable');
  console.log(report.slice(0, 470));
  if (withheld) {
    assert.equal(await page.locator('[data-metric]').count(), 0);
    assert.equal(await get('ruler').count(), 0);
    console.log('Signal withheld. No metric or NPC input offered.');
  }
  if (freezeEnd) {
    assert.equal(withheld, true, 'The video stopped during the final second');
    assert.match(await get('lab-result').innerText(), /No fresh camera analysis/);
    assert.equal(await get('replay').count(), 0);
    assert.equal(await page.evaluate(() => window.fixtureCamera.clipUrls.length), 0);
    console.log('Interrupted final second withheld, no metric, manual entry or replay.');
  } else if (strict) {
    assert.equal(withheld, false, 'Hardware or display timing invalidated this take');
    if (full) assert.match(report, /Checked screen mapping/);
    if (!npc) assert.ok(await page.locator('[data-metric]').count());
    else assert.equal(await get('ruler').count(), 1);
  }
  await page.locator('.diagnostics summary').click();
  console.log(await page.locator('.diagnostics').innerText());
  await shot('trial-report');
  if (replay && !withheld) {
    await get('replay').waitFor();
    await get('speed').selectOption('0.5');
    await click('play-clip');
    await page.waitForFunction(
      () => document.querySelector('.review-video video')?.currentTime > 0.15,
    );
    await shot('replay');
    if (process.argv.includes('--hide-replay')) {
      await page.evaluate(() => {
        Object.defineProperty(document, 'hidden', { configurable: true, value: true });
        document.dispatchEvent(new Event('visibilitychange'));
        delete document.hidden;
        document.dispatchEvent(new Event('visibilitychange'));
      });
    } else await click('erase-video');
    await page.waitForFunction(
      () =>
        window.fixtureCamera.clipUrls.length === 1 &&
        window.fixtureCamera.clipUrls.every((v) => window.fixtureCamera.purged.includes(v)),
    );
    assert.equal(await get('replay').count(), 0);
  }
  if (npc && (await get('ruler').count())) {
    await t.fill('ruler', '-10');
    assert.ok(await get('save-live').isDisabled());
    await t.fill('ruler', '4,7');
    await click('apply-ruler');
    assert.match(await get('lab-result').innerText(), /4.7 cm/);
    console.log('Manual NPC validated');
  }
  await t.fill('trial-note', 'NoteOnlyOnDevice');
  await get('checkpoint').filter({ hasText: 'Draft saved' }).waitFor({ timeout: 8000 });
  if (process.argv.includes('--failed-retake')) {
    assert.equal(withheld, false);
    const before = await page.locator('[data-metric]').allInnerTexts();
    await click('retake-live');
    if (process.argv.includes('--lost-countdown')) {
      await click('start');
      await hint('Tracking');
      await get('eye-confirm').check();
      await tapWhenReady(t, 'calibrate');
      await get('check-summary').waitFor({ timeout: 55000 });
      await tapWhenReady(t, 'begin-live');
      await setInput(t, 'lost');
      await get('camera-error').filter({ hasText: 'countdown' }).waitFor({ timeout: 10000 });
      assert.ok(await stopped(t));
      assert.equal(await get('lab-result').count(), 0);
      await setInput(t, 'eye');
      console.log('Lost countdown discarded before capture, returning to the same draft.');
    }
    await click('start');
    await hint('Tracking');
    await get('eye-confirm').check();
    if (replay) await get('want-video').check();
    await tapWhenReady(t, 'calibrate');
    await get('check-summary').waitFor({ timeout: 55000 });
    if (await get('allow-relative').count()) await get('allow-relative').check();
    await tapWhenReady(t, 'begin-live');
    await get('board').waitFor();
    // Lose tracking after recording starts, rather than cancelling during countdown.
    await page.waitForFunction(() =>
      document.querySelector('.stage .timer')?.textContent?.startsWith('9 '),
    );
    await setInput(t, 'lost');
    await get('kept-previous').waitFor({ timeout: 37500 });
    assert.ok(await stopped(t));
    assert.equal(await get('trial-note').inputValue(), 'NoteOnlyOnDevice');
    assert.equal(await get('replay').count(), 0);
    assert.deepEqual(await page.locator('[data-metric]').allInnerTexts(), before);
    await shot('kept-previous');
    console.log(
      'Failed retake preserved the earlier recording and note without retaining the new clip.',
    );
  }
  await page.reload({ waitUntil: 'domcontentloaded' });
  await click('resume-draft');
  assert.equal(await get('trial-note').inputValue(), 'NoteOnlyOnDevice');
  assert.equal(await get('replay').count(), 0);
  if (npc && (await get('ruler').count())) assert.equal(await get('ruler').inputValue(), '4.7');
  await click('save-live');
  await get('lab-result').waitFor({ state: 'detached' });
  await page.reload({ waitUntil: 'domcontentloaded' });
  await click('tab-history');
  assert.equal(await get('resume-draft').count(), 0);
  await page.locator('button.entry').first().click();
  await get('lab-result').waitFor();
  assert.equal(await get('replay').count(), 0);
  assert.equal(await page.locator('.camera-frame').count(), 0);
  if (freezeEnd) {
    assert.match(await get('lab-result').innerText(), /No fresh camera analysis/);
    assert.equal(await page.locator('[data-metric]').count(), 0);
  }
  if (offline) console.log('Saved and reopened without network');
  t.assertClean();
  console.log('Synthetic live flow passed', t.name, { npc, full, replay, actualModel });
} catch (error) {
  await t.debug();
  throw error;
} finally {
  await t.finish();
}
