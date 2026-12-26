import assert from './assert';
import { plotTrace, tracePath } from '../src/clinic/design';
import { FrameRateMeter, WEB_CAMERA_TARGET_FPS } from '../src/camera/frameRate';
import { simulateTrial } from '../src/clinic/simulation';
import { stimulusAt } from '../src/clinic/assessment';
import { defaultStimulus, targetAt } from '../src/tests/stimulus/engine';

assert.equal(WEB_CAMERA_TARGET_FPS, 120);
for (const hz of [30, 60, 119, 120, 240]) {
  const meter = new FrameRateMeter();
  for (let i = 0; i <= hz * 4; i++) meter.add(Math.round((i * 1e6) / hz), (i * 1000) / hz);
  const report = meter.report('track-processor', 240);
  assert.equal(report.received, hz);
  assert.equal(report.result, hz < 120 ? 'below-target' : 'candidate');
  assert.ok(meter.report('video-presentation', 240).result !== 'candidate');
  if (hz === 120) assert.equal(meter.report('track-processor', 120, 4500).result, 'below-target');
  assert.equal(meter.add(4e6, 4000), false);
  assert.ok(meter.report('track-processor', 240).result !== 'candidate');
}
const noSignal = new FrameRateMeter();
assert.equal(noSignal.report('track-processor', 120).received, null);
assert.equal(noSignal.add(NaN, 1), false);
assert.equal(noSignal.report('track-processor', 120).result, 'unconfirmed');
for (let ms = 0; ms < 10000; ms += 13) {
  assert.equal(
    stimulusAt('smooth-pursuit', ms).x,
    targetAt(defaultStimulus('smooth-pursuit'), ms * 1000)?.x,
  );
}
for (const scenario of ['complete', 'gap', 'lost'] as const) {
  const run = simulateTrial('smooth-pursuit', scenario);
  assert.equal(run.fps, null);
  assert.equal(run.source, 'simulation');
  assert.equal(run.patientId, null);
  assert.equal(run.trace.length, 2);
  assert.equal(
    run.signal.observedFrames,
    scenario === 'complete' ? 1200 : scenario === 'lost' ? 0 : 972,
  );
  assert.equal(
    run.quality,
    scenario === 'complete' ? 'GOOD_DATA' : scenario === 'gap' ? 'POOR_DATA' : 'INVALID',
  );
  if (scenario === 'lost') assert.equal(run.rows.length, 0);
  else {
    assert.ok(Number(run.rows[0].value) > 0.85);
    assert.ok(Number(run.rows[2].value) < 0.95);
  }
}
console.log('Browser camera timing and pursuit reference checks passed (synthetic only).');

{
  const times = [10, 20, 30, 40, 50, 300, 310, 320];
  const series = times.map((tMs, i) => ({ x: i === 2 ? null : i / 8, y: 0.3, tMs }));
  const parts = plotTrace(series, 'x', 320);
  assert.equal(parts.length, 3);
  assert.equal(parts[1].length, 2);
  assert.equal(tracePath(parts, 300, 130).split('M').length, 4);
  assert.equal(plotTrace(series, 'y', 320).length, 2);
}
