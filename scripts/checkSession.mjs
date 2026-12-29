import { readFile } from 'node:fs/promises';
import { strict as assert } from 'node:assert';
import { setup } from './clinicHarness.mjs';
import {
  cameraFixture,
  installDrawnLandmarks,
  stopped,
  setInput,
  tapWhenReady,
} from './cameraFixture.mjs';

const mobile = process.argv.includes('--mobile');
const desktop = process.argv.includes('--desktop');
const t = await setup({
  context: {
    serviceWorkers: 'block',
    ...(mobile || desktop
      ? {
          isMobile: mobile,
          hasTouch: mobile,
          viewport: mobile ? { width: 390, height: 844 } : { width: 1380, height: 920 },
        }
      : {}),
  },
});
const { get, page, click } = t;
const until = (value, phase) =>
  page.waitForFunction(
    ({ value, phase }) =>
      document.querySelector('.timer')?.textContent === value &&
      (!phase || document.querySelector('[data-testid="alignment"]')?.dataset.phase === phase),
    { value, phase },
    { timeout: 65000 },
  );
try {
  await installDrawnLandmarks(t);
  await cameraFixture(t);
  await page.evaluate(() => (window.fixtureCamera.reportMode = true));
  await setInput(t, 'eye');
  await click('battery');
  await click('start');
  await get('hint').filter({ hasText: 'Tracking' }).waitFor();
  await get('eye-confirm').check();
  await tapWhenReady(t, 'calibrate');
  if (process.argv.includes('--stress')) {
    const samples = [],
      completions = [];
    for (const point of [1, 2, 3, 5, 7, 8, 9, 10, 12, 14]) {
      const v = point + '/14';
      for (const phase of ['settle', 'settle', 'record']) {
        await until(v, phase);
        if (samples.length % 3 === 1) await page.waitForTimeout(265);
        await setInput(t, 'lost');
        await get('live-status')
          .filter({ hasNotText: /Tracking|Hold still/ })
          .waitFor({ timeout: 5000 });
        await get('eye-recovery').waitFor({ timeout: 5000 });
        if (point === 1 && samples.length === 0) await page.waitForTimeout(4100);
        assert.equal(await page.locator('.timer').innerText(), v);
        assert.equal(await stopped(t), false);
        const delay = await page.evaluate(async () => {
          const start = performance.now();
          window.fixtureCamera.mode = 'eye';
          while (performance.now() - start < 4500) {
            await new Promise((r) => requestAnimationFrame(r));
            if (document.querySelector('.live-status.steady')) return performance.now() - start;
          }
          return null;
        });
        assert.ok(delay !== null);
        samples.push(delay);
        if (phase === 'record') {
          const resumed = await page.evaluate(() => performance.now());
          await page.waitForFunction(
            (v) => document.querySelector('.timer')?.textContent !== v,
            v,
            { timeout: 10000 },
          );
          const fullTime = (await page.evaluate((t) => performance.now() - t, resumed)) + delay;
          completions.push(Math.round(fullTime));
          assert.ok(fullTime >= 1500);
        }
        console.log(t.name, point, phase, Math.round(delay));
      }
    }
    const sorted = samples.slice().sort((a, b) => a - b);
    console.log(
      t.name,
      'Recoveries',
      samples.length,
      'p50',
      sorted[14],
      'p95',
      sorted[28],
      'max',
      sorted.at(-1),
    );
    console.log(t.name, 'Full hold after interrupted capture, in ms', completions.join(','));
    assert.equal(completions.length, 10);
    assert.equal(samples.length, 30);
    assert.ok(sorted[28] < 1000);
  } else if (!process.argv.includes('--skip-loss')) {
    for (const point of [1, 7, 9, 10, 14]) {
      const v = point + '/14';
      await until(v, point === 1 ? 'settle' : 'record');
      await setInput(t, 'lost');
      await get('eye-recovery').waitFor({ timeout: 6000 });
      if (point === 1) await page.waitForTimeout(4100);
      assert.equal(await page.locator('.timer').textContent(), v);
      assert.equal(await stopped(t), false);
      await setInput(t, 'eye');
      await until(v, 'record');
      console.log(t.name, 'recovered', v);
    }
  }
  if (process.argv.includes('--stall')) {
    await until('1/14', 'record');
    await page.evaluate(async () => {
      await new Promise((resolve) => setTimeout(resolve, 1370));
      const end = performance.now() + 285;
      while (performance.now() < end) {
        /* Deliberate UI stall across the first stationary hold boundary. */
      }
    });
    await get('eye-recovery').waitFor({ timeout: 2500 });
    assert.equal(await page.locator('.timer').innerText(), '1/14');
    await until('1/14', 'record');
    assert.equal(await stopped(t), false);
    console.log('Discarded a hold after a delayed paint, reacquired the same dot.');
  }
  for (let i = 0; i < 7; i++) {
    if (i > 0) {
      await click(i === 2 ? 'retake-live' : 'next-live');
      if (i === 2 && process.argv.includes('--drift'))
        await page.evaluate(() => (window.fixtureCamera.drift = true));
      await click('start');
      await until('1/3');
      if (i === 2 && process.argv.includes('--drift')) {
        await get('drift').waitFor({ timeout: 30000 });
        assert.equal(await get('begin-live').count(), 0);
        assert.equal(await get('eye-confirm').isChecked(), false);
        await page.evaluate(() => (window.fixtureCamera.drift = false));
        await get('eye-confirm').check();
        await tapWhenReady(t, 'calibrate');
        await until('1/14');
      }
    }
    await get('check-summary')
      .or(get('camera-error'))
      .or(get('drift'))
      .first()
      .waitFor({ timeout: 80000 });
    assert.equal(await get('camera-error').count(), 0);
    assert.equal(await get('drift').count(), 0);
    const summary = await get('check-summary').innerText();
    console.log(t.name, i + 1, summary);
    assert.match(
      summary,
      i === 0 || (i === 2 && process.argv.includes('--drift'))
        ? /Mapping passed/
        : /Quick check passed/,
    );
    if (i === 0 && process.argv.includes('--timing')) {
      await click('preview-timing');
      await get('save-timing').waitFor();
      assert.equal(await get('run-probe').count(), 0);
      const [file] = await Promise.all([page.waitForEvent('download'), click('save-timing')]);
      const raw = await readFile(await file.path(), 'utf8');
      assert.doesNotMatch(
        raw,
        /local-test-only|@example|blob:|data:|landmarks|clinician|patient|deviceId|trackId|ownerUid/i,
      );
      const diagnostics = JSON.parse(raw).previewTiming;
      assert.equal(diagnostics.completedDots.count, 14);
      assert.ok(diagnostics.completedDots.medianMs >= 2100);
      assert.ok(diagnostics.markerUpdates > 0 && diagnostics.usableSamples > 0);
      if (process.argv.includes('--stall')) assert.ok(diagnostics.repeatedHolds >= 1);
      if (!process.argv.includes('--skip-loss')) assert.ok(diagnostics.recovery.count > 0);
      await click('back-to-alignment');
      assert.match(await get('check-summary').innerText(), /Mapping passed/);
      console.log('Timing after alignment', diagnostics);
    }
    await tapWhenReady(t, 'begin-live');
    await get('lab-result').or(get('camera-error')).first().waitFor({ timeout: 25000 });
    assert.equal(await get('camera-error').count(), 0);
    await get('session-camera').waitFor({ timeout: 3000 });
    assert.ok(!(await stopped(t)));
    assert.equal(await page.evaluate(() => window.fixtureCamera.requests.length), 1);
    if (i === 2) assert.equal(await get('trial-note').inputValue(), 'Session test 1');
    await t.fill('trial-note', 'Session test ' + i);
    await get('checkpoint').filter({ hasText: 'Draft saved' }).waitFor();
  }
  await click('next-live');
  await get('slot-okn').waitFor();
  assert.ok(!(await stopped(t)));
  await get('session-camera').waitFor();
  assert.match(await get('save-live').innerText(), /6\s*\/\s*6/);
  if (process.argv.includes('--parked-conflict')) {
    await setInput(t, 'multiple');
    await get('session-ended').waitFor({ timeout: 5000 });
    assert.match(await get('session-ended').innerText(), /another face/);
    await get('session-camera').waitFor({ state: 'detached' });
    assert.ok(await stopped(t));
    assert.match(await get('save-live').innerText(), /6\s*\/\s*6/);
    console.log(t.name, 'Another face closed the idle camera, preserving all six trials.');
  }
  await click('save-live');
  await get('tab-history').waitFor();
  assert.ok(await stopped(t));
  await click('tab-history');
  await get('history-filter').selectOption('trial');
  assert.equal(await get('history-item').count(), 6);
  t.assertClean();
  console.log(t.name, 'One camera, six saved trials including one retake.');
} catch (e) {
  await t.debug();
  throw e;
} finally {
  await t.finish();
}
