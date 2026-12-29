import { strict as assert } from 'node:assert';
import { readFile } from 'node:fs/promises';
import { setup } from './clinicHarness.mjs';
import { cameraFixture, setInput, cameraLoad, confirmLoad, stopped } from './cameraFixture.mjs';

const flag = (arg) => process.argv.includes('--' + arg);
const workers = flag('heavy-load') ? 4 : flag('load') ? 2 : 0;
const rounds = Number(process.argv.find((a) => a.startsWith('--rounds='))?.split('=')[1] ?? 1);
assert.ok(Number.isInteger(rounds) && rounds > 0 && rounds <= 16);
for (const arg of process.argv.slice(2))
  assert.match(arg, /^--(rounds=\d+|webkit|continuous|cancel-check|sustained|load|heavy-load)$/);
assert.ok(!flag('continuous') || !flag('cancel-check'), 'Use a separate run for cancellation');
const t = await setup({ context: { serviceWorkers: 'block' } });
const { page, get, click } = t;
const failures = [];
let loaded = false;
try {
  await cameraFixture(t);
  await page.evaluate(() => {
    const fixture = window.fixtureCamera;
    fixture.hd = true;
    fixture.timing = { sent: 0, pipelined: 0, admitted: 0, done: 0, durations: [], finishes: [] };
    const dispatch = new Map();
    window.Worker = class extends Worker {
      constructor(url, ...args) {
        super(url, ...args);
        if (url === '/vision/worker.js' || url === '/vision/prepare.js') {
          this.addEventListener('message', ({ data }) => {
            const stats = fixture.timing;
            const started = dispatch.get(data.frameIndex);
            if (started === undefined) return;
            if (data.kind === 'inferred') stats.durations.push(performance.now() - started);
            if (data.kind === 'frame') {
              stats.done++;
              stats.finishes.push(performance.now() - started);
              dispatch.delete(data.frameIndex);
            }
          });
        }
      }
      postMessage(data, ...rest) {
        const stats = fixture.timing;
        if (data?.image) {
          fixture.firstDispatch ??= performance.now();
          stats.sent++;
          if (data.prepare) stats.pipelined++;
          dispatch.set(data.frameIndex, performance.now());
        }
        if (data?.use) stats.admitted++;
        if (dispatch.size > 32) dispatch.delete(dispatch.keys().next().value);
        super.postMessage(data, ...rest);
      }
    };
  });
  await setInput(t, 'eye');
  await click('test-smooth-pursuit');
  await click('start');
  await get('hint')
    .filter({ hasText: 'Tracking' })
    .or(get('camera-error'))
    .first()
    .waitFor({ timeout: 35000 });
  if (await get('camera-error').count()) throw Error(await get('camera-error').innerText());
  await click('preview-timing');
  if (workers) {
    await cameraLoad(t, false, workers);
    loaded = true;
  }
  const start = Date.now();
  if (flag('sustained')) await page.waitForTimeout(65000);
  const beforeRounds = await page.evaluate(
    () => performance.now() - window.fixtureCamera.firstDispatch,
  );
  let attempted = 0;
  const checkCadence = (window) => {
    attempted++;
    const track = window.tracking;
    assert.ok(
      Number.isFinite(window.observedFps) && window.observedFps > 0 && window.observedFps < 120,
    );
    if (
      track.fresh < 300 ||
      track.freshPerSecond < 30 ||
      track.fewestFreshInTwoSeconds < 60 ||
      track.longestFreshGapMs > 400 ||
      window.longestDeliveryGapMs > 400 ||
      window.longestMediaGapMs > 400
    )
      failures.push(attempted);
  };
  const clean = async () => {
    for (const id of [
      'begin-live',
      'lab-result',
      'checkpoint',
      'ruler',
      'export',
      'want-video',
      'board',
    ]) {
      assert.equal(await get(id).count(), 0, 'An unqualified camera must not expose ' + id);
    }
    assert.ok(!(await stopped(t)));
    assert.equal(await page.evaluate(() => window.fixtureCamera.requests.length), 1);
    assert.equal(await page.evaluate(() => window.fixtureCamera.clipUrls.length), 0);
    t.assertClean();
  };
  await clean();
  if (flag('cancel-check')) {
    await click('run-probe');
    await get('probe-progress').waitFor();
    await click('run-probe');
    await get('probe-progress').waitFor({ state: 'detached' });
    await click('run-probe');
    await get('probe-progress').waitFor();
    await page.keyboard.press('Escape');
    await get('eye-confirm').waitFor();
    assert.equal(await get('probe-result').count(), 0);
    assert.ok(!(await get('eye-confirm').isChecked()));
    await click('preview-timing');
    assert.equal(await get('probe-progress').count(), 0);
    assert.equal(await get('probe-result').count(), 0);
  }
  const saveReport = async () => {
    if (await get('camera-error').count())
      throw Error('Preview stopped: ' + (await get('camera-error').innerText()));
    await clean();
    await get('save-timing').waitFor({ timeout: 5000 });
    const [file] = await Promise.all([page.waitForEvent('download'), click('save-timing')]);
    const raw = await readFile(await file.path(), 'utf8');
    assert.doesNotMatch(
      raw,
      /local-test-only|@example|blob:|data:|test-app|landmarks|clinician|patient|deviceId|trackId|ownerUid/i,
    );
    const data = JSON.parse(raw);
    assert.match(data.clientBuild, /^[0-9a-f]{16}$/);
    const { markerUpdates, marker, usableSamples } = data.previewTiming;
    assert.ok(usableSamples > 0 && usableSamples <= data.freshAnalyses);
    assert.ok(markerUpdates > 0 && markerUpdates <= data.freshAnalyses);
    assert.equal(marker.count, Math.min(markerUpdates, 600));
    assert.ok(marker.medianMs >= 0 && marker.p95Ms >= marker.medianMs && marker.p95Ms <= 400);
    console.log('Preview markers', JSON.stringify(data.previewTiming));
    return data;
  };
  if (flag('continuous')) {
    // No detector pause or warm-up exclusion. Include every complete
    // interval from the first camera timestamp, including any preheat.
    // Wait through the next boundary. Demand full intervals that actually
    // started after preheat, as well as auditing the earlier intervals.
    const extra = 10000 - (beforeRounds % 10000);
    await page.waitForTimeout(rounds * 10000 + extra + 2000);
    const data = await saveReport();
    assert.equal(data.width, 1280);
    assert.equal(data.height, 960);
    const logs = data.continuousTracking;
    console.log('Camera clock', {
      beforeRounds,
      duration: data.durationMs,
      elapsed: Date.now() - start,
    });
    assert.ok(logs.length >= rounds);
    assert.equal(data.hardwareVerified, false);
    assert.equal(data.comparison, undefined);
    assert.ok(data.durationMs - logs.reduce((a, w) => a + w.elapsedMs, 0) < 10100);
    let elapsed = 0,
      afterPreheat = 0;
    for (const [index, live] of logs.entries()) {
      if (elapsed >= beforeRounds) afterPreheat++;
      elapsed += live.elapsedMs;
      console.log(
        'Continuous',
        JSON.stringify({ engine: t.name, workers, round: index + 1, live }),
      );
      assert.ok(live.elapsedMs >= 10000);
      assert.equal(live.sensorFps, null);
      checkCadence(live);
    }
    assert.ok(
      afterPreheat >= rounds,
      'Incomplete recording windows following the start of load or preheat',
    );
    await clean();
  } else
    for (let i = 0; i < rounds; i++) {
      await click('run-probe');
      await get('probe-progress').waitFor();
      assert.equal(await get('calibrate').count(), 0);
      await page.evaluate(() => {
        window.fixtureCamera.timing = {
          sent: 0,
          pipelined: 0,
          admitted: 0,
          done: 0,
          durations: [],
          finishes: [],
        };
      });
      await get('probe-result').or(get('camera-error')).first().waitFor({ timeout: 40000 });
      if (await get('camera-error').count()) throw Error(await get('camera-error').innerText());
      const stats = await page.evaluate(() => {
        const { durations, finishes, ...rest } = window.fixtureCamera.timing;
        const percentiles = (values) => {
          values.sort((a, b) => a - b);
          return [0.5, 0.95, 0.99, 1].map((q) => values[Math.ceil(q * values.length) - 1] ?? null);
        };
        return {
          ...rest,
          dispatchToInference: percentiles(durations),
          dispatchToCompletion: percentiles(finishes),
        };
      });
      const report = await saveReport();
      assert.equal(report.hardwareVerified, false);
      assert.equal(report.sensorFps, null);
      assert.equal(report.requestedFps, 120);
      assert.ok(
        report.detectorControl.sent > 0 &&
          report.detectorControl.sent === report.detectorControl.replies,
      );
      assert.ok(Number.isFinite(report.detectorControl.maxRoundTripMs));
      assert.equal(report.width, 1280);
      assert.equal(report.height, 960);
      const [idle, live] = report.comparison;
      console.log(
        'Timing',
        JSON.stringify({
          engine: t.name,
          workers,
          hd: report.width === 1280,
          round: i + 1,
          model: true,
          idle,
          live,
          control: report.detectorControl,
          stats,
        }),
      );
      assert.equal(idle.phase, 'input');
      assert.equal(live.phase, 'tracking');
      assert.equal(idle.tracking, null);
      assert.ok(idle.elapsedMs >= 10000 && live.elapsedMs >= 10000);
      assert.ok(idle.timestampedFrames > 0 && live.timestampedFrames > 0);
      assert.equal(live.tracking.fresh + live.tracking.missingOrLate, live.timestampedFrames);
      assert.equal(live.sensorFps, null);
      assert.ok(
        Number.isFinite(idle.observedFps) && idle.observedFps > 0 && idle.observedFps < 120,
      );
      await clean();
      checkCadence(live);
      if (
        (idle.longestDeliveryGapMs > 400 || idle.longestMediaGapMs > 400) &&
        !failures.includes(attempted)
      )
        failures.push(attempted);
    }
  if (flag('sustained'))
    assert.ok(Date.now() - start >= 65000 + rounds * (flag('continuous') ? 10000 : 20000));
  if (loaded) {
    loaded = false;
    const check = await confirmLoad(t, workers);
    assert.equal(check.recordings, 0);
  }
  await click('back-to-alignment');
  await click('close-camera');
  assert.ok(await stopped(t));
  t.assertClean();
  console.log(
    'Synthetic preview only. Source remained unverified. Tracking windows below existing cadence or continuity requirements:',
    failures.length,
    'of',
    attempted,
    failures,
  );
  assert.deepEqual(failures, [], 'Tracking performance failed. Preserve this log.');
} catch (error) {
  if (loaded) await confirmLoad(t, workers).catch((e) => console.error(e.message));
  await t.debug();
  throw error;
} finally {
  await t.finish();
}
