import { strict as assert } from 'node:assert';
import { readFile, writeFile } from 'node:fs/promises';
import { setup } from './clinicHarness.mjs';
import { checkFramePipeline, checkDetectorTransfer } from './framePipelineCheck.mjs';
import { cameraFixture, setInput, stopped, installReplyFault } from './cameraFixture.mjs';
const t = await setup({ context: { serviceWorkers: 'block' } });
try {
  await cameraFixture(t);
  await checkFramePipeline(t.page);
  await checkDetectorTransfer(t.page);
  await t.click('individual');
  await t.click('test-smooth-pursuit');
  await t.shot('intro-camera');
  assert.equal(
    await t.page.locator('.workspace').evaluate((el) => getComputedStyle(el, '::before').content),
    'none',
  );
  assert.equal(await t.page.evaluate(() => window.fixtureCamera.requests.length), 0);
  for (const mode of ['deny', 'absent']) {
    await setInput(t, mode);
    await t.click('start');
    await t.get('camera-error').waitFor();
    assert.match(
      await t.get('camera-error').textContent(),
      mode === 'deny' ? /access is blocked/ : /video input/,
    );
    assert.ok(await stopped(t));
  }
  if (process.argv.includes('--sustained')) {
    await t.page.evaluate(() => {
      window.fixtureCamera.hd = true;
    });
  }
  await setInput(t, 'blank');
  await t.click('start');
  const hint = async (text) => t.get('hint').filter({ hasText: text }).waitFor({ timeout: 30000 });
  await hint('Face the camera');
  await t
    .get('rate-label')
    .filter({ hasText: /target|not verified/ })
    .waitFor();
  assert.ok(await t.get('calibrate').isDisabled());
  await t.shot('blank-camera');
  await t.click('preview-timing');
  const downloading = t.page.waitForEvent('download');
  await t.click('save-timing');
  const file = await downloading;
  assert.equal(file.suggestedFilename(), 'vestibular-camera-timing.json');
  const raw = await readFile(await file.path(), 'utf8');
  const stats = JSON.parse(raw);
  assert.ok(
    stats.durationMs >= 10000 &&
      stats.framesAnalysed > 0 &&
      stats.distinctFramesAfterKnownRepeats > 0,
  );
  assert.equal(stats.hardwareVerified, false);
  assert.match(stats.clientBuild, /^[a-f0-9]{16}$/);
  assert.equal(stats.requestedFps, 120);
  assert.ok(['below-target', 'unconfirmed'].includes(stats.targetStatus));
  assert.doesNotMatch(
    raw,
    /local-test-only|@example|blob:|data:|test-app|landmarks|clinician|patient|deviceId|trackId|ownerUid/i,
  );
  await writeFile(t.output + '/synthetic-timing.json', raw);
  console.log('Preview timing export', stats.source, stats.targetStatus);
  await t.shot('camera-timing');
  if (process.argv.includes('--sustained')) {
    // Keep the same detector alive beyond its first 60-second diagnostics
    // interval. The harness rejects external requests and CSP violations.
    await t.page.waitForTimeout(61000);
    assert.equal(await stopped(t), false);
    await hint('Face the camera');
    t.assertClean();
    console.log('Long preview stayed active without external requests or CSP violations.');
  }
  await setInput(t, 'dark');
  await hint('Increase the lighting');
  await setInput(t, 'blank');
  await hint('Face the camera');
  await t.page.evaluate(() => window.dispatchEvent(new Event('orientationchange')));
  await t.get('camera-error').waitFor();
  assert.ok(await stopped(t));
  // Corrupt the very first reply after each restart. The main thread must
  // reject it even if the other eye and all the other fields look correct.
  await installReplyFault(t);
  for (const fault of ['time', 'index', 'side', 'stamp', 'missing', 'repeat']) {
    await t.page.evaluate((fault) => {
      window.fixtureCamera.hd = ['time', 'stamp', 'missing'].includes(fault);
      window.fixtureCamera.fault = fault;
    }, fault);
    await t.click('start');
    await t.get('camera-error').filter({ hasText: 'did not match' }).waitFor();
    assert.equal(await t.page.evaluate(() => window.fixtureCamera.fault), null);
    assert.ok(await stopped(t));
  }
  await t.page.evaluate(() => {
    window.fixtureCamera.hd = false;
  });
  console.log('Rejected mismatched or incomplete frame, eye and repeat data with camera release.');
  for (const failure of ['mute', 'ended', 'hidden', 'pagehide']) {
    await t.click('start');
    await hint('Face the camera');
    await t.page.evaluate((reason) => {
      if (reason === 'pagehide') window.dispatchEvent(new Event('pagehide'));
      else if (reason === 'hidden') {
        Object.defineProperty(document, 'hidden', { configurable: true, value: true });
        document.dispatchEvent(new Event('visibilitychange'));
        delete document.hidden;
        document.dispatchEvent(new Event('visibilitychange'));
      } else
        window.fixtureCamera.streams.at(-1).getVideoTracks()[0].dispatchEvent(new Event(reason));
    }, failure);
    await t.get('camera-error').waitFor({ state: failure === 'pagehide' ? 'attached' : 'visible' });
    assert.ok(await stopped(t));
    console.log('Track released on', failure);
  }
  const requests = await t.page.evaluate(() => window.fixtureCamera.requests);
  assert.ok(
    requests.every(
      (r) =>
        r.video.frameRate.ideal === 120 &&
        r.video.advanced[0].facingMode.exact === 'user' &&
        r.video.advanced[1].frameRate.min === 120 &&
        !r.audio,
    ),
  );
  t.assertClean();
  console.log(
    'Real face model on blank/dark synthetic input, blocked/absent camera, rotation and track cleanup passed',
    t.name,
  );
} catch (error) {
  await t.debug();
  throw error;
} finally {
  await t.finish();
}
