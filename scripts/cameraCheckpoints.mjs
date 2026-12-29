// Tests only. Keep the drawn input and the deterministic clock examples
// separate. The latter pass through the production analyser and vault API.
import { strict as assert } from 'node:assert';
import { build } from 'esbuild';
import { resolve } from 'node:path';
import { projectId } from './clinicHarness.mjs';
import { stopped, tapWhenReady } from './cameraFixture.mjs';

export async function loadFixtures(t) {
  assert.ok(t.root.startsWith(resolve('artifacts/test-clinic') + '/'));
  await build({
    stdin: {
      contents: `
      export {chartCommand} from './web-clinic/storage';
      export {fixture,syntheticRecord} from './scripts/measurementFixture';
      export {analyseRecording,analyseTrial} from './web-clinic/capture/analyse';
      export {Preflight} from './web-clinic/capture/measurement';
      export {LiveStream} from './web-clinic/capture/liveStream';
      export {TemporaryVideo} from './web-clinic/capture/Replay';
    `,
      resolveDir: process.cwd(),
    },
    platform: 'browser',
    format: 'esm',
    bundle: true,
    outfile: t.root + '/test-only.js',
  });
  await t.page.evaluate(async (name) => {
    const helpers = await import(new URL('/test-only.js', location.href).href);
    const actor = { uid: 'a', email: 'staff-a@example.invalid', emailVerified: true };
    window.fixtureCamera.cases = {
      ...helpers,
      run: (change) => helpers.chartCommand(name, actor, () => true, change),
    };
  }, 'vsa-clinic-' + projectId);
}

export async function seedDraft(t, plan) {
  await t.page.evaluate(async (plan) => {
    const { run, syntheticRecord } = window.fixtureCamera.cases;
    const id = 'isolated-draft';
    const entries = plan.map((testId) => ({
      ...syntheticRecord(testId),
      ownerUid: 'a',
      batteryId: plan.length > 1 ? id : undefined,
      clinicianNote: 'NoteOnlyOnDevice ' + testId,
    }));
    await run({ type: 'checkpoint', value: { id, plan, patientId: null, entries, skipped: [] } });
  }, plan);
  await t.page.reload({ waitUntil: 'domcontentloaded' });
  await t.click('drafts');
  await t.click('resume-draft');
}

export async function checkSyntheticFaults(t, id) {
  const rejections = await t.page.evaluate(async (id) => {
    const { fixture, analyseRecording, Preflight, TemporaryVideo } = window.fixtureCamera.cases;
    const full = fixture(id);
    const series = full.tape.frames;
    const tests = {};
    // Test scheduling on a deterministic clock. No camera or model and no
    // frame ever enters a take. Both event orders must preserve the veto.
    const { LiveStream } = window.fixtureCamera.cases;
    const originalClock = Object.getOwnPropertyDescriptor(performance, 'now');
    let clock = 120;
    try {
      Object.defineProperty(performance, 'now', { configurable: true, value: () => clock });
      const schedule = (age, forecast, mismatch = false, late = false, transfer = 0) => {
        clock = 120;
        const calls = [];
        const stream = new LiveStream(() => {
          throw Error('unexpected failure');
        });
        const current = { frameIndex: 1, decodedPtsUs: 1000000, receivedMs: 100 };
        const incoming = { frameIndex: 2, decodedPtsUs: 1016000, receivedMs: clock - age };
        const stamp = { ...current, decodedPtsUs: current.decodedPtsUs + (mismatch ? 1 : 0) };
        const worker = {
          postMessage(data) {
            if (data.image) {
              clock += transfer;
              calls.push('prepare' + data.frameIndex);
            } else calls.push('use' + data.use.frameIndex);
          },
          terminate() {},
        };
        Object.assign(stream, {
          worker,
          preparation: worker,
          dims: { width: 1280, height: 960 },
          pending: current,
          dispatched: 100,
          workerTime: forecast,
        });
        if (late) stream.schedulePrepared(stamp);
        stream.offer(incoming, { close() {} });
        stream.schedulePrepared(stamp);
        stream.schedulePrepared(stamp);
        const use = calls.filter((c) => c === 'use2').length;
        const ok = stream.analysed === 0 && stream.freshCount === 0 && current.eyes === undefined;
        stream.close();
        if (!ok) throw Error('Scheduling changed sample counts');
        return use;
      };
      tests.adviceFirst = schedule(5, 23, false, true) === 1;
      tests.frameFirst = schedule(5, 23) === 1;
      tests.staleAdvice = schedule(5, 23, true) === 0;
      tests.transferDeadline = schedule(5, 23, false, true, 6) === 0;
      tests.expiredQueue = schedule(12.501, 20) === 0;
      tests.budget = schedule(7, 26) === 1 && schedule(7.01, 26) === 0 && schedule(0, 33) === 0;
    } finally {
      if (originalClock) Object.defineProperty(performance, 'now', originalClock);
      else delete performance.now;
    }
    const bad = { ...full, tape: { ...full.tape, frames: series.slice(0, -65) } };
    tests.freezeEnd = !analyseRecording(bad);
    tests.stallStart = !analyseRecording({ ...full, display: full.display.slice(12) });
    tests.stallEnd = !analyseRecording({ ...full, stoppedAt: full.stoppedAt + 180 });
    for (const [name, corrupt] of Object.entries({
      slow: (f, i) => (i % 5 ? { ...f, eyes: undefined } : f),
      fragmented: (f, i) =>
        i % 125 < 12
          ? { ...f, eyes: f.eyes.map((e) => ({ ...e, x: null, y: null, confidence: 0 })) }
          : f,
      time: (f, i) =>
        i === 320 ? { ...f, sensor: { ...f.sensor, localExposureMs: f.receivedMs + 1000 } } : f,
      identity: (f, i) => (i === 710 ? { ...f, eyes: f.eyes.slice().reverse() } : f),
      oldFrame: (f, i) => (i === 855 ? { ...f, repeated: true } : f),
      lost: (f) => ({ ...f, eyes: f.eyes.map((e) => ({ ...e, x: null, y: null, confidence: 0 })) }),
    })) {
      const tape = { ...full.tape, frames: series.map(corrupt) };
      if (name === 'fragmented') {
        if (id !== 'smooth-pursuit') continue;
        tests.fragmented = !analyseRecording({ ...full, tape, mapper: null });
      } else tests[name] = !analyseRecording({ ...full, tape });
    }
    const preflight = new Preflight();
    for (const frame of series.slice(0, 450)) preflight.add(frame);
    const now = series[450].receivedMs;
    tests.initiallyReady = preflight.status(full.tape.evidence, now) === 'verified';
    tests.expired = preflight.status(full.tape.evidence, now + 3000) !== 'verified';
    preflight.add({ ...series[450], repeated: true });
    tests.lostBeforeCountdown = preflight.status(full.tape.evidence, now + 8) !== 'verified';
    tests.positive = !!analyseRecording(full);
    // Isolated recorder double. No track, microphone or real video.
    const original = window.MediaRecorder;
    let starts = 0,
      stops = 0,
      failStop = false;
    try {
      window.MediaRecorder = class {
        static isTypeSupported() {
          return true;
        }
        state = 'inactive';
        start() {
          starts++;
          this.state = 'recording';
        }
        stop() {
          this.state = 'inactive';
          stops++;
          if (failStop) throw Error('Simulated stop failure');
          this.ondataavailable({ data: new Blob(['mock'], { type: 'video/webm' }) });
          this.onstop();
        }
      };
      const silent = { getAudioTracks: () => [] };
      try {
        new TemporaryVideo({ getAudioTracks: () => [{}] });
        tests.silent = false;
      } catch {
        tests.silent = true;
      }
      const before = new TemporaryVideo(silent);
      before.discard();
      tests.countdown = starts === 0 && stops === 0 && (await before.finish()) === null;
      const partial = new TemporaryVideo(silent);
      partial.start();
      partial.discard();
      tests.partial = (await partial.finish()) === null && starts === 1 && stops === 1;
      const hidden = new TemporaryVideo(silent);
      hidden.start();
      const finishing = hidden.finish();
      hidden.discard();
      tests.hidden = (await finishing) === null;
      const good = new TemporaryVideo(silent);
      good.start();
      tests.complete = (await good.finish())?.size === 4 && starts === 3 && stops === 3;
      try {
        good.start();
        tests.once = false;
      } catch {
        tests.once = true;
      }
      failStop = true;
      const broken = new TemporaryVideo(silent);
      broken.start();
      tests.codecError = (await broken.finish()) === null;
    } finally {
      window.MediaRecorder = original;
    }

    return tests;
  }, id);
  console.log(t.name, 'Isolated clock and signal examples', rejections);
  assert.ok(Object.values(rejections).every(Boolean));
}

export async function expectTrial(t, record = false, replay = false) {
  const { page, get } = t;
  await get('check-summary').or(get('camera-error')).first().waitFor({ timeout: 65000 });
  if (await get('camera-error').count())
    throw Error(
      'Unexpected interruption during alignment: ' + (await get('camera-error').innerText()),
    );
  await get('begin-live').waitFor();

  assert.match(await get('begin-live').innerText(), /Start trial|Bắt đầu đo thử/);
  if (await get('allow-relative').count()) await get('allow-relative').check();
  await page.waitForSelector('[data-testid=begin-live]:enabled');
  assert.equal(await get('export').count(), 0);
  assert.equal(await get('lab-result').count(), 0);
  if (record) {
    if (replay) await get('want-video').check();
    await tapWhenReady(t, 'begin-live');
    await get('lab-result').or(get('camera-error')).first().waitFor({ timeout: 30000 });
    if (await get('camera-error').count()) throw Error(await get('camera-error').innerText());
    if (replay) {
      assert.equal(await get('play-clip').count(), 0);
      assert.equal(await page.evaluate(() => window.fixtureCamera.clipUrls.length), 0);
      await t.click('open-replay');
      await get('play-clip').waitFor();
      assert.equal(await page.evaluate(() => window.fixtureCamera.clipUrls.length), 1);
      await t.click('play-clip');
      await get('replay').locator('svg text').nth(1).waitFor({ timeout: 10000 });
      assert.deepEqual(
        await get('replay')
          .locator('svg text')
          .evaluateAll((labels) => labels.map((label) => label.getAttribute('fill').toLowerCase())),
        ['#83f4df', '#83f4df'],
      );
      await t.shot('trial-replay');
      await page.keyboard.press('Escape');
    }
    assert.equal(await get('rate-result').count(), 0);
    assert.equal(await page.locator('.chart, [data-metric], .diagnostics').count(), 0);
    assert.doesNotMatch(await page.locator('main').innerText(), /Anonymous|Ẩn danh|FPS|[·•●]/);
    await t.click('result-details');
    assert.match(await get('rate-result').innerText(), /Trial .*FPS|Thử nghiệm .*FPS/);
    assert.doesNotMatch(await get('rate-result').innerText(), /[a-f0-9]{8}/i);
    await page.keyboard.press('Escape');
    assert.doesNotMatch(
      await get('lab-result').textContent(),
      /checks passed|Đạt kiểm tra khung hình/i,
    );
  } else {
    await t.click('close-camera');
    await get('start').waitFor();
    assert.equal(await get('save-live').count(), 0);
  }
  if (record && (await get('session-camera').count())) await t.click('end-camera');
  assert.ok(await stopped(t));
}
