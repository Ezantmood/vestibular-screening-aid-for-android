import { strict as assert } from 'node:assert';
import { setup } from './clinicHarness.mjs';
import {
  cameraFixture,
  cameraLoad,
  interruptClock,
  confirmLoad,
  tapWhenReady,
  setInput,
  stopped,
  installDrawnLandmarks,
  installReplyFault,
} from './cameraFixture.mjs';
import {
  checkSyntheticFaults,
  expectTrial,
  loadFixtures,
  seedDraft,
} from './cameraCheckpoints.mjs';
// A canvas cannot supply independent exposures. Never turn the old positive
// --strict take test into a green check on a rejected preview.
for (const option of process.argv.slice(2)) {
  assert.match(
    option,
    /^--(model|offline|full|relative|npc|30fps|replay|failed-retake|clock-jump|wrong-frame|freeze-end|lost-countdown|load|heavy-load|sustained|preflight|webkit)$/,
    'This fixture only checks rejection and recovery. It cannot certify a successful live take. Use test:camera-pace to test cadence.',
  );
}
assert.ok(
  ['--wrong-frame', '--lost-countdown', '--clock-jump', '--freeze-end'].filter((a) =>
    process.argv.includes(a),
  ).length <= 1,
  'Inject one fault per attempt',
);
const flag = (name) => process.argv.includes('--' + name);
const actualModel = flag('model'),
  offline = flag('offline'),
  full = flag('full') || flag('relative'),
  npc = flag('npc');
const workers = flag('heavy-load') ? 4 : flag('load') ? 2 : 0;
if (offline && !actualModel) throw Error('Offline checks must use the unmodified model');
if (flag('sustained') && (!workers || !actualModel))
  throw Error('Sustained checks require the packaged model and competing workers');
const id = npc ? 'npc' : 'smooth-pursuit';
const t = await setup({ context: { serviceWorkers: offline ? 'allow' : 'block' } });
const { page, get, click, shot } = t;
let loaded = false;
let savedTrial = false;
try {
  if (!actualModel) await installDrawnLandmarks(t);
  await cameraFixture(t);
  await loadFixtures(t);
  await checkSyntheticFaults(t, id);
  if (flag('failed-retake')) {
    await seedDraft(t, [id]);
    await get('lab-result').waitFor();
    assert.equal(await get('trial-note').inputValue(), 'NoteOnlyOnDevice ' + id);
    await click('retake-live');
  } else {
    await click('test-' + id);
  }
  if (offline) {
    try {
      await page.waitForFunction(() => !!navigator.serviceWorker.controller);
    } catch (error) {
      // Diagnose setup independently of the subsequent camera load trial.
      console.log(
        'Before camera start',
        await page.evaluate(async () => {
          const registration = await navigator.serviceWorker.getRegistration().catch(() => null);
          return {
            controlled: !!navigator.serviceWorker.controller,
            active: registration?.active?.state,
            installing: registration?.installing?.state,
            waiting: registration?.waiting?.state,
            online: navigator.onLine,
          };
        }),
      );
      throw error;
    }
    await t.context.setOffline(true);
    assert.equal(await page.evaluate(() => navigator.onLine), false);
    console.log('Offline before starting the camera');
  }
  await page.evaluate(
    ({ hd, low }) => {
      window.fixtureCamera.hd = hd;
      window.fixtureCamera.limitTo30 = low;
    },
    { hd: actualModel, low: flag('30fps') },
  );
  if (flag('wrong-frame')) await installReplyFault(t);
  if (full) await page.evaluate(() => (window.fixtureCamera.reportMode = true));
  await setInput(t, 'eye');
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
  assert.deepEqual(
    await page
      .locator('.eye-mark')
      .evaluateAll((marks) => marks.map((m) => getComputedStyle(m).borderTopColor)),
    ['rgb(131, 244, 223)', 'rgb(131, 244, 223)'],
  );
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
    await click('cancel');
    await get('start').waitFor();
    assert.match(await get('camera-error').innerText(), /No new recording was saved/);
    assert.ok(await stopped(t));
    await click('start');
    await hint('Tracking');
  } else if (npc) assert.equal(await get('eye-mode').count(), 0);
  await get('eye-confirm').check();
  if (full) {
    await click('alignment-options');
    await get('full-check').check();
    await click('confirm-alignment');
  }
  assert.equal(await get('want-video').count(), 0);
  if (workers) {
    await cameraLoad(t, false, workers);
    loaded = true;
    if (flag('sustained')) await page.waitForTimeout(65000);
    assert.ok(!(await stopped(t)));
    assert.equal(await get('camera-error').count(), 0);
    t.assertClean();
  }
  if (flag('preflight')) {
    await page.evaluate(() => {
      window.fixtureCamera.slow = true;
    });
    await page.waitForTimeout(3400);
    assert.match(await get('rate-label').innerText(), /below target|not verified|Limited tracking/);
    await page.evaluate(() => {
      window.fixtureCamera.slow = false;
    });
  }
  await tapWhenReady(t, 'calibrate');
  await get('alignment').waitFor();
  if (flag('relative')) {
    await page.waitForFunction(
      () => document.querySelector('.timer')?.textContent === '10/14',
      null,
      { timeout: 60000 },
    );
    await page.evaluate(() => (window.fixtureCamera.drift = true));
    await get('check-summary').waitFor({ timeout: 40000 });
    await setInput(t, 'lost');
    await page.waitForTimeout(1600);
    assert.equal(await get('allow-relative').isChecked(), false);
    assert.ok(await get('allow-relative').isDisabled());
    assert.ok(await get('begin-live').isDisabled());
    await page.evaluate(() => (window.fixtureCamera.drift = false));
    await setInput(t, 'eye');
    await page.waitForSelector('[data-testid=allow-relative]:enabled');
    assert.ok(await get('begin-live').isDisabled());
    assert.equal(await get('lab-result').count(), 0);
    console.log(
      'Rejected a drifting fit and rechecked eyes before offering an explicit relative trial',
    );
  }
  if (flag('clock-jump')) await interruptClock(t, -2000);
  else if (flag('lost-countdown')) {
    await setInput(t, 'lost');
    await get('eye-recovery').waitFor();
    await page.waitForTimeout(4100);
    assert.equal(await stopped(t), false);
    await click('cancel');
    await get('start').waitFor();
  } else if (flag('wrong-frame') || flag('freeze-end')) {
    if (flag('wrong-frame'))
      await page.evaluate(() => {
        window.fixtureCamera.fault = 'time';
      });
    else if (flag('freeze-end')) {
      await page.waitForFunction(() =>
        ['8/9', '13/14'].includes(document.querySelector('.stage .timer')?.innerText),
      );
      await setInput(t, 'frozen');
    }
    await get('camera-error').waitFor({ timeout: 14000 });
    assert.match(
      await get('camera-error').innerText(),
      /did not match|did not stabilise|stopped|ended|interrupted|updating/i,
    );
  } else {
    savedTrial = !flag('failed-retake') && !loaded;
    await expectTrial(t, savedTrial, flag('replay'));
    if (savedTrial) {
      if (npc) {
        await t.fill('ruler', '4.7');
        await click('apply-ruler');
      }
      await t.fill('trial-note', 'Low rate camera trial');
      await shot('trial-result');
      await click('save-live');
      await get('lab-result').waitFor({ state: 'detached' });
    }
  }
  if (loaded) {
    loaded = false;
    const load = await confirmLoad(t, workers);
    assert.equal(load.recordings, 0);
  }
  assert.ok(await stopped(t));
  assert.equal(await get('lab-result').count(), 0);
  assert.equal(await get('replay').count(), 0);
  if (savedTrial && flag('replay')) {
    await page.waitForFunction(
      () => {
        const { clipUrls, purged } = window.fixtureCamera;
        return clipUrls.length === 1 && clipUrls.every((url) => purged.includes(url));
      },
      undefined,
      { timeout: 4500 },
    );
  } else assert.equal(await page.evaluate(() => window.fixtureCamera.clipUrls.length), 0);
  if (offline) await t.context.setOffline(false);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await get('create').waitFor();
  if (flag('failed-retake')) {
    await click('drafts');
    await click('resume-draft');
    assert.equal(await get('trial-note').inputValue(), 'NoteOnlyOnDevice ' + id);
    assert.equal(await get('replay').count(), 0);
    if (npc) assert.equal(await get('ruler').inputValue(), '4.7');
    await click('save-live');
    await get('lab-result').waitFor({ state: 'detached' });
    await page.reload({ waitUntil: 'domcontentloaded' });
  }
  await click('tab-history');
  assert.equal(await get('drafts').count(), 0);
  assert.equal(await get('resume-draft').count(), 0);
  assert.equal(
    await page.locator('button.entry').count(),
    flag('failed-retake') || savedTrial ? 1 : 0,
  );
  if (flag('failed-retake')) {
    await page.locator('button.entry').first().click();
    await get('lab-result').waitFor();
    assert.equal(await get('session-note').inputValue(), 'NoteOnlyOnDevice ' + id);
  }
  if (savedTrial) {
    await loadFixtures(t);
    const code = await page.evaluate(async () =>
      (await window.fixtureCamera.cases.run(null)).sessions[0].id.slice(-8),
    );
    assert.ok(code);
    if (flag('relative')) {
      const entry = await page.evaluate(
        async () => (await window.fixtureCamera.cases.run(null)).sessions[0],
      );
      assert.equal(entry.mapping, 'relative');
      assert.ok(entry.trial);
      assert.ok(entry.rows.every((r) => r.flag === 'unscored' && r.source !== 'screen'));
      assert.match(await page.locator('button.entry').first().innerText(), /Relative trial/);
    }
    assert.ok(!(await page.locator('body').ariaSnapshot()).includes(code));
    await get('history-filter').selectOption('anonymous');
    await t.fill('history-search', 'zzzzzzzz');
    assert.equal(await page.locator('button.entry').count(), 0);
    await t.fill('history-search', code.toUpperCase());
    await get('clear-reference').waitFor();
    assert.equal(await get('history-search').inputValue(), '');
    assert.ok(!(await page.locator('body').ariaSnapshot()).toLowerCase().includes(code));
    await page.locator('button.entry').first().click();
    await get('lab-result').waitFor();
    await click('result-details');
    if (flag('relative')) assert.match(await get('result-facts').innerText(), /Relative trial/);
    assert.match(await get('rate-result').innerText(), /Trial .*FPS/);
    assert.ok(!(await page.locator('body').ariaSnapshot()).toLowerCase().includes(code));
    await page.keyboard.press('Escape');
    assert.equal(await get('session-note').inputValue(), 'Low rate camera trial');
    await get('export').waitFor();
  }
  t.assertClean();
  console.log(
    t.name,
    id,
    savedTrial
      ? 'Drawn camera trial saved and reopened without verified status.'
      : 'Interrupted/cancelled trial discarded, previous draft preserved.',
  );
} catch (e) {
  if (loaded) await confirmLoad(t, workers).catch((error) => console.error(error.message));
  await t.debug();
  throw e;
} finally {
  await t.finish();
}
