import { strict as assert } from 'node:assert';
import { setup } from './clinicHarness.mjs';
import {
  cameraFixture,
  cameraLoad,
  interruptClock,
  checkCameraLoad,
  slowCountdown,
  tapWhenReady,
  setInput,
  stopped,
  installDrawnLandmarks,
  installReplyFault,
} from './cameraFixture.mjs';
const offline = process.argv.includes('--offline');
if (offline && !process.argv.includes('--model'))
  throw Error('Offline checks must use the unmodified model');
const actualModel = process.argv.includes('--model');
const strict = process.argv.includes('--strict');
const faults = [
  ['--freeze-end', 'freeze', /No fresh camera analysis/],
  ['--stall-start', 'stall', /Target animation was interrupted|Camera and target clocks drifted/],
  ['--stall-end', 'late-end', /Target animation was interrupted|Camera and target clocks drifted/],
  ['--slow-take', 'slow', /Fewer than 30 new frames/],
  ['--fragmented', 'fragmented', /No continuous 1\.8 seconds/],
].filter(([flag]) => process.argv.includes(flag));
if (faults.length > 1 || (faults.length && process.argv.includes('--failed-retake')))
  throw Error('Test each interruption or failed retake separately');
const [, scenario = 'complete', expectedFailure] = faults[0] ?? [];
const freezeEnd = scenario === 'freeze';
const stallStart = scenario === 'stall';
const stallEnd = scenario === 'late-end';
const slowTake = scenario === 'slow';
const fragmented = scenario === 'fragmented';
if (fragmented && (process.argv.includes('--npc') || process.argv.includes('--full')))
  throw Error('Check fragmentation on relative smooth pursuit');
const workers = process.argv.includes('--heavy-load') ? 4 : 2;
const load =
  workers === 4 ||
  stallStart ||
  stallEnd ||
  slowTake ||
  fragmented ||
  process.argv.includes('--load');
const preflight = process.argv.includes('--preflight');
const sustained = process.argv.includes('--sustained');
if (sustained && (!actualModel || !load))
  throw Error('Use --sustained with --model and --load or --heavy-load');
const interruptions = ['--clock-jump', '--wrong-frame', '--lost-countdown'].filter((flag) =>
  process.argv.includes(flag),
);
if (interruptions.length > 1 || (interruptions.length && !process.argv.includes('--failed-retake')))
  throw Error('Test each interruption separately with --failed-retake.');
if (preflight && !load) throw Error('Use --preflight with --load');
if (load && !strict) throw Error('Load tests require --strict');
const t = await setup({ context: { serviceWorkers: offline ? 'allow' : 'block' } });
const { page, click, get, shot } = t;
// A countdown can return to alignment when the signal degrades. Treat
// that as a failed load trial and report the real reason immediately.
async function recordingAt(seconds) {
  const outcome = await page.waitForFunction((value) => {
    const alert = document.querySelector(
      '[data-testid="analysis-busy"], [data-testid="retry-start"], [data-testid="camera-error"]',
    );
    if (alert) return alert.textContent || 'Recording blocked';
    return document.querySelector('.stage .timer')?.textContent?.startsWith(value + ' ');
  }, seconds);
  const status = await outcome.jsonValue();
  await outcome.dispose();
  if (status !== true) throw Error('No recording at ' + seconds + ' s. ' + status);
}
const npc = process.argv.includes('--npc');
const full = process.argv.includes('--full');
const id = npc ? 'npc' : 'smooth-pursuit';
try {
  if (!actualModel) await installDrawnLandmarks(t);
  await cameraFixture(t);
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
  if (actualModel)
    await page.evaluate(() => {
      window.fixtureCamera.hd = true;
      const stats = (window.fixtureCamera.pipeline = {
        frames: 0,
        prepared: 0,
        used: 0,
        inferred: 0,
      });
      window.Worker = class extends Worker {
        constructor(url, ...options) {
          super(url, ...options);
          this.pipeline = url === '/vision/prepare.js';
          if (url === '/vision/worker.js')
            this.addEventListener('message', ({ data }) => {
              if (data.kind === 'inferred') stats.inferred++;
            });
        }
        postMessage(data, ...rest) {
          if (this.pipeline) {
            if (data.image) stats.frames++;
            if (data.prepare) stats.prepared++;
            if (data.use) stats.used++;
          }
          return super.postMessage(data, ...rest);
        }
      };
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
  if (load) {
    assert.ok(replay);
    await cameraLoad(t, stallStart, workers);
    if (sustained) {
      // Keep the same model and competing workers through the first minute,
      // all nine holds, the countdown and the original ten-second recording.
      await page.waitForTimeout(65000);
      assert.ok(!(await stopped(t)));
      assert.equal(await get('camera-error').count(), 0);
      assert.equal(await page.evaluate(() => window.fixtureCamera.load.started.length), 0);
      t.assertClean();
      console.log('65 seconds of HD preview under load before alignment, no recording yet.');
    }
  }
  await tapWhenReady(t, 'calibrate');
  await get('alignment').waitFor();
  await page.waitForFunction(() => document.querySelector('.dot')?.style.visibility === 'visible');
  if (preflight) {
    // A transient loss before the first hold must not consume that hold.
    await setInput(t, 'lost');
    await page.waitForTimeout(2250);
    assert.match(await page.locator('.stage .timer').innerText(), /^1\//);
    await setInput(t, 'eye');
    await page.waitForTimeout(1450);
    assert.match(await page.locator('.stage .timer').innerText(), /^1\//);
    console.log('Held the first alignment point through a transient tracking loss.');
  }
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
  if (preflight) await slowCountdown(t);
  if (fragmented) {
    // Keep the mean high while forcing regular gaps. No preview image may
    // contribute to the eventual trial. Recovery must require a fresh tap.
    await page.evaluate(() => {
      window.fixtureCamera.fragmentedAt = performance.now();
    });
    await get('pursuit-busy').waitFor({ timeout: 16000 });
    assert.ok(await get('begin-live').isDisabled());
    assert.equal(await get('board').count(), 0);
    assert.equal(await page.evaluate(() => window.fixtureCamera.load.started.length), 0);
    await shot('pursuit-busy');
    await page.evaluate(() => {
      window.fixtureCamera.fragmentedAt = 0;
    });
    await get('pursuit-busy').waitFor({ state: 'hidden' });
    assert.equal(await get('board').count(), 0);
    console.log('Fragmented preview blocked, smooth input restored the start button.');
  }
  await tapWhenReady(t, 'begin-live');
  await get('board').waitFor();
  if (fragmented) {
    await recordingAt(9);
    await page.evaluate(() => {
      window.fixtureCamera.fragmentedAt = performance.now();
    });
  }
  await recordingAt(8);
  assert.ok(
    await page.locator('.stage progress').evaluate((p) => p.value >= 2000 && p.value < p.max),
  );
  if (slowTake)
    await page.evaluate(() => {
      window.fixtureCamera.slow = true;
    });
  if (process.argv.includes('--visual')) await shot('trial');
  if (stallEnd) {
    // Stall after the last nominal 100 ms starts, so clipping the final
    // interval to exactly ten seconds would silently hide the interruption.
    await page.waitForFunction(() => {
      const progress = document.querySelector('.stage progress');
      if (!progress || progress.value < 9930) return false;
      const end = performance.now() + 180;
      while (performance.now() < end) {
        // Real elapsed time. No modification of any clocks.
      }
      return true;
    });
  }
  if (freezeEnd) {
    await recordingAt(1);
    await setInput(t, 'frozen');
  }
  await get('lab-result').waitFor({ timeout: 23000 });
  assert.ok(await stopped(t));
  assert.match(await get('rate-result').innerText(), /Below 120|unverified/);
  const report = await get('lab-result').innerText();
  const withheld = report.includes('Recording unsuitable');
  const longest = report.match(/Longest uninterrupted interval in one eye was (\d+) ms/);
  if (fragmented) assert.ok(longest && Number(longest[1]) > 0 && Number(longest[1]) < 1800);
  console.log(report.slice(0, 470));
  await page.locator('.diagnostics summary').click();
  console.log(await page.locator('.diagnostics').innerText());
  if (load) await checkCameraLoad(t, preflight, workers);
  if (actualModel && t.name === 'webkit') {
    const pipeline = await page.evaluate(() => window.fixtureCamera.pipeline);
    console.log('HD frame preparation', pipeline);
    assert.ok(pipeline.frames > 0 && pipeline.used <= pipeline.prepared && pipeline.inferred > 0);
  }
  if (withheld) {
    assert.equal(await page.locator('[data-metric]').count(), 0);
    assert.equal(await get('ruler').count(), 0);
    assert.equal(await get('replay').count(), 0);
    assert.equal(await page.evaluate(() => window.fixtureCamera.clipUrls.length), 0);
    console.log('Signal withheld. No metric or NPC input offered.');
  }
  if (expectedFailure) {
    assert.equal(withheld, true, 'Unsafe take was accepted: ' + scenario);
    assert.match(await get('lab-result').innerText(), expectedFailure);
    console.log('Withheld without metrics, manual entry or replay', scenario);
  } else if (strict) {
    assert.equal(withheld, false, 'Hardware or display timing invalidated this take');
    if (full) assert.match(report, /Checked screen mapping/);
    if (!npc) assert.ok(await page.locator('[data-metric]').count());
    else assert.equal(await get('ruler').count(), 1);
  }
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
  if (load) {
    // Exporting during the debounce used to race the chart revision change.
    await t.fill('trial-note', 'Synthetic load check');
    const checkpoint = await page.evaluate(() => ({
      saving: document
        .querySelector('[data-testid=checkpoint]')
        ?.textContent.includes('Saving draft'),
      disabled: document.querySelector('[data-testid=export]')?.disabled,
    }));
    assert.deepEqual(checkpoint, { saving: true, disabled: true });
    const download = page.waitForEvent('download', { timeout: 85000 });
    await click('export');
    await (await download).saveAs(t.output + '/load-' + id + '-' + scenario + '.pdf');
    assert.equal(await get('reload').count(), 0);
    assert.match(await get('checkpoint').innerText(), /Draft saved/);
    console.log('Export waited for the current draft. No chart revision conflict.');
  }
  await t.fill('trial-note', 'NoteOnlyOnDevice');
  await get('checkpoint').filter({ hasText: 'Draft saved' }).waitFor({ timeout: 8000 });
  if (process.argv.includes('--failed-retake')) {
    assert.equal(withheld, false);
    const before = await page.locator('[data-metric]').allInnerTexts();
    await click('retake-live');
    const clockJump = process.argv.includes('--clock-jump');
    const wrongFrame = process.argv.includes('--wrong-frame');
    if (interruptions.length) {
      if (wrongFrame) await installReplyFault(t);
      await click('start');
      await hint('Tracking');
      await get('eye-confirm').check();
      if (replay) {
        await get('want-video').check();
        await page.evaluate(() => {
          const start = MediaRecorder.prototype.start;
          window.fixtureCamera.starts = 0;
          MediaRecorder.prototype.start = function (...args) {
            window.fixtureCamera.starts++;
            return start.apply(this, args);
          };
        });
      }
      await tapWhenReady(t, 'calibrate');
      await get('check-summary').waitFor({ timeout: 55000 });
      await tapWhenReady(t, 'begin-live');
      if (clockJump || wrongFrame) {
        await recordingAt(9);
        if (wrongFrame) {
          await page.evaluate(() => {
            window.fixtureCamera.fault = 'time';
          });
          await get('camera-error').filter({ hasText: 'did not match' }).waitFor();
          assert.equal(await page.evaluate(() => window.fixtureCamera.fault), null);
          assert.ok(await stopped(t));
          assert.equal(await get('lab-result').count(), 0);
        } else await interruptClock(t, 2000);
        if (replay) {
          assert.equal(await page.evaluate(() => window.fixtureCamera.starts), 1);
          assert.equal(await page.evaluate(() => window.fixtureCamera.clipUrls.length), 1);
        }
        console.log(interruptions[0], 'discarded the active recording and its clip.');
      } else {
        await setInput(t, 'lost');
        await get('camera-error').filter({ hasText: 'countdown' }).waitFor({ timeout: 10000 });
        assert.ok(await stopped(t));
        if (replay) assert.equal(await page.evaluate(() => window.fixtureCamera.starts), 0);
        assert.equal(await get('lab-result').count(), 0);
        await setInput(t, 'eye');
        console.log('Lost countdown discarded before capture, returning to the same draft.');
      }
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
    await recordingAt(9);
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
  if (longest) assert.ok((await get('lab-result').innerText()).includes(longest[0]));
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
  if (withheld) {
    assert.match(await get('lab-result').innerText(), /Recording unsuitable/);
    assert.equal(await page.locator('[data-metric]').count(), 0);
    assert.equal(await get('ruler').count(), 0);
  }
  if (expectedFailure) assert.match(await get('lab-result').innerText(), expectedFailure);
  if (longest) assert.ok((await get('lab-result').innerText()).includes(longest[0]));
  if (offline) console.log('Saved and reopened without network');
  t.assertClean();
  console.log('Synthetic live flow passed', t.name, { npc, full, replay, actualModel });
} catch (error) {
  await t.debug();
  throw error;
} finally {
  await t.finish();
}
