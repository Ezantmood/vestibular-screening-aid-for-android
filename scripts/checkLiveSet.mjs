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
  await setInput(t, 'eye');
  await click('start');
  await hint('Tracking');
  await get('eye-confirm').check();
}
async function run(id, repeat = false, attempt = 0) {
  const recover = process.argv.includes('--recover');
  const interrupted = recover && id === 'anti-saccade' && attempt === 0;
  await setupCamera();
  if (id === 'vertical-saccades') {
    await get('eye-mode').selectOption('right');
    await hint('Tracking');
    await get('eye-confirm').check();
    await get('one-only').check();
  }
  if (id === 'horizontal-saccades') await get('full-check').check();
  await tapWhenReady(t, 'calibrate');
  await get('alignment').waitFor();
  await get('check-summary').waitFor({ timeout: 58000 });
  const configured = await page.evaluate(
    () => window.fixtureCamera.streams.at(-1).getVideoTracks()[0].getSettings().frameRate,
  );
  if (id === 'horizontal-saccades' && !configured) {
    assert.match(await get('check-summary').innerText(), /Camera or timing information is missing/);
    assert.ok(await get('begin-live').isDisabled());
    console.log(
      t.name,
      'No configured rate. Mapping rejected and explicit relative mode required.',
    );
  }
  if (await get('allow-relative').count()) await get('allow-relative').check();
  await tapWhenReady(t, 'begin-live');
  await get('board').waitFor();
  if (id === 'smooth-pursuit' && !repeat) {
    await page.waitForFunction(() =>
      document.querySelector('.stage .timer')?.innerText.startsWith('9 '),
    );
    await setInput(t, 'lost');
    await get('live-status')
      .filter({ hasText: /eyes|eye|lighting/i })
      .waitFor();
  }
  if (id === 'anti-saccade') {
    await page.waitForFunction(() =>
      document.querySelector('.stage .timer')?.innerText.startsWith('8 '),
    );
    await setInput(t, 'lost');
    await get('live-status')
      .filter({ hasText: /eyes|lighting/i })
      .waitFor();
    await setInput(t, 'eye');
    await get('live-status').filter({ hasText: 'Tracking' }).waitFor();
    if (interrupted) {
      // Simulate a missed display deadline in this isolated test tab.
      // Neither the app clock nor the quality thresholds are changed.
      await page.evaluate(() => {
        const original = window.requestAnimationFrame;
        const resume = performance.now() + 175;
        window.requestAnimationFrame = (fn) => {
          function wait(stamp) {
            if (stamp >= resume) {
              fn(stamp);
              return;
            }
            original.call(window, wait);
          }
          return original.call(window, wait);
        };
        setTimeout(() => {
          window.requestAnimationFrame = original;
        }, 200);
      });
    }
  }
  await get('lab-result').waitFor({ timeout: 26000 });
  assert.ok(await stopped(t));
  const content = await get('lab-result').innerText();
  if (id === 'vertical-saccades') assert.match(content, /Right eye only/);
  if (id === 'smooth-pursuit' && !repeat) {
    assert.equal(await page.locator('[data-metric]').count(), 0);
    assert.match(content, /Recording unsuitable/);
  }
  await page.locator('.diagnostics summary').click();
  console.log(
    t.name,
    id,
    repeat || attempt ? 'retake' : 'first',
    content.includes('Recording unsuitable') ? 'withheld' : 'processed',
    await page.locator('[data-metric]').count(),
    content.match(/Recording details[^\n]*/)?.[0],
  );
  if (interrupted)
    assert.match(content, /Target animation was interrupted|Camera and target clocks drifted/);
  if (content.includes('Recording unsuitable')) {
    assert.equal(await page.locator('[data-metric]').count(), 0);
    console.log('Withheld', id, await get('lab-result').locator('[role=alert]').allTextContents());
    if (recover && (id !== 'smooth-pursuit' || repeat) && attempt < 2) {
      await shot('series-' + id + '-withheld-' + attempt);
      await get('checkpoint').filter({ hasText: 'Draft saved' }).waitFor({ timeout: 10000 });
      await click('retake-live');
      return run(id, repeat, attempt + 1);
    }
    if (process.argv.includes('--strict') && (id !== 'smooth-pursuit' || repeat))
      assert.fail('Take withheld due to insufficient quality: ' + content.slice(0, 365));
  }
  if (!content.includes('Recording unsuitable') && id === 'horizontal-saccades') {
    assert.match(content, configured ? /Checked screen mapping/ : /Relative positions only/);
    assert.match(content, configured ? /Estimated latency/ : /Estimated response latency/);
  }
  await shot('series-' + id + (repeat ? '-retake' : ''));
  assert.equal(await get('replay').count(), 0);
  await t.fill('trial-note', 'NoteOnlyOnDevice ' + id + (repeat ? '-second' : ''));
  await get('checkpoint').filter({ hasText: 'Draft saved' }).waitFor({ timeout: 10000 });
  await click('next-live');
  if (id === 'vertical-saccades') {
    await page.reload({ waitUntil: 'domcontentloaded' });
    await click('resume-draft');
    await click('resume-live');
    console.log(t.name, 'Resumed after third test');
  }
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
  await get('camera-error').filter({ hasText: 'did not stabilise' }).waitFor({ timeout: 12000 });
  assert.ok(await stopped(t));
  assert.equal(await get('lab-result').count(), 0);
  assert.equal(await get('begin-live').count(), 0);
  console.log(t.name, 'Persistent tracking loss stopped alignment without a result.');
  await setupCamera();
  await tapWhenReady(t, 'calibrate');
  await get('alignment').waitFor();
  await interruptClock(t, -2000);
  await page.waitForFunction(() => window.fixtureCamera.screen.released === 3);
  await page.evaluate(() => {
    delete navigator.wakeLock;
  });
  console.log(t.name, 'A clock change stopped alignment and released the camera.');
  for (const id of tests) await run(id);
  await get('save-live').waitFor();
  await shot('series-before');
  await click('slot-smooth-pursuit');
  await click('retake-live');
  await run('smooth-pursuit', true);
  await get('save-live').waitFor();
  assert.match(await get('save-live').innerText(), /6\s*\/\s*6/);
  await shot('series-complete');
  const download = page.waitForEvent('download', { timeout: 85000 });
  await click('export');
  await (await download).saveAs(t.output + '/set-live.pdf');
  await click('save-live');
  await get('save-live').waitFor({ state: 'detached' });
  await page.reload({ waitUntil: 'domcontentloaded' });
  await click('tab-history');
  await page.locator('button.entry').first().waitFor();
  assert.equal(await page.locator('button.entry').count(), 6);
  await shot('series-saved');
  assert.equal(await page.evaluate(() => window.fixtureCamera.clipUrls.length), 0);
  t.assertClean();
  console.log(
    'Six separate live paths, multiple faces, losing/regaining signal, one-eye modes, retake slot, notes, report and reload passed on synthetic input.',
    t.name,
  );
} catch (e) {
  await t.debug();
  throw e;
} finally {
  await t.finish();
}
