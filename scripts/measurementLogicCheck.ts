import { Diagnostics } from '../web-clinic/capture/diagnostics';
import assert from './assert';
import { fixture, rateOf, start, stoppedAt, syntheticRecord } from './measurementFixture';
import { meetsTarget, minimumSecond } from '../src/camera/frameAudit';
import { FrameRateMeter } from '../src/camera/frameRate';
import { BATTERY, type ClinicTestId } from '../src/clinic/types';
import { analyseRecording, noteRuler } from '../web-clinic/capture/analyse';
import { measured, Preflight, verifyTake } from '../web-clinic/capture/measurement';
import { applyChange, decodeChart, emptyChart, type Result } from '../web-clinic/records';
import type { Visit } from '../web-clinic/capture/liveStream';

for (const hz of [29.97, 30, 60, 119.5, 119.999, 120, 125, 240]) {
  const meter = new FrameRateMeter();
  for (let i = 0; i <= 1200; i++) meter.add(Math.round((1e6 * i) / hz), (1000 * i) / hz);
  assert.equal(
    meetsTarget(meter.report('track-processor', 240)),
    hz >= 120,
    'Unrounded rate ' + hz,
  );
  assert.equal(meetsTarget(meter.report('video-presentation', 240)), false);
}
const request = fixture();
const { frames, evidence } = request.tape;
assert.equal(verifyTake(request.tape, start, stoppedAt)?.minimumInSecond, 125);
// Exactly 120 wall-clock intervals per second with a slightly faster sensor.
const boundary = frames.slice(0, 1201).map((f, i) => {
  const decodedPtsUs = i * 8333 + 1000000,
    receivedMs = start + (i * 8333) / 1000;
  return {
    ...f,
    receivedMs,
    decodedPtsUs,
    sensor: { ...f.sensor!, exposureUs: decodedPtsUs, localExposureMs: receivedMs },
    eyes: f.eyes!.map((eye) => ({ ...eye, decodedPtsUs })),
  };
});
const exact = verifyTake({ frames: boundary, evidence: rateOf(boundary) }, start, stoppedAt);
assert.equal(exact?.wallHz, 120);
assert.equal(exact?.minimumInSecond, 120);
assert.equal(
  verifyTake(
    { frames: boundary, evidence: rateOf(boundary, stoppedAt + 0.001) },
    start,
    stoppedAt + 0.001,
  ),
  null,
);
assert.equal(verifyTake(request.tape, start, stoppedAt - 0.0001), null);
assert.equal(verifyTake(request.tape, start, stoppedAt + 6), null);
assert.equal(
  verifyTake(fixture('okn', 120).tape, start, stoppedAt),
  null,
  '1199 intervals over the real elapsed window',
);
assert.equal(minimumSecond([0, 500, 1300, 1600, 1900], 0, 2000), 1);
assert.equal(minimumSecond([0, 500, 800, 999, 1200], 0, 2000), 1);
assert.equal(minimumSecond([0, 500, 500, 1900], 0, 2000), 0);
for (const mode of ['left', 'right'] as const) {
  const single = frames.map((f) => ({ ...f, eyes: f.eyes!.filter((e) => e.eyeSide === mode) }));
  const tape = { frames: single, evidence };
  assert.equal(verifyTake(tape, start, stoppedAt, mode)?.frames, 1250);
  assert.equal(verifyTake(tape, start, stoppedAt), null);
  assert.equal(verifyTake(tape, start, stoppedAt, mode === 'left' ? 'right' : 'left'), null);
}
const comparison = new Diagnostics(0, 'track-processor', 240, true);
assert.equal(comparison.ping(1), true);
assert.equal(comparison.ping(2), false);
comparison.pong(2, 10);
comparison.pong(1, 13);
assert.equal(comparison.status(63).channel.maxRoundTripMs, 12);
assert.equal(comparison.status(63).channel.replies, 1);
for (let i = 0; i < 2500; i++) {
  comparison.received(i * 8000, i * 8);
  if (i % 2 === 0) comparison.presented(i * 8);
  if (i !== 1875) comparison.analysed(i * 8, 5, i !== 1350, i === 1350);
}
comparison.tick(20000);
comparison.received(20000000, 20000);
assert.equal(comparison.active, false);
assert.equal(comparison.ping(20001), false);
assert.equal(comparison.status(20002).channel.sent, 1);
const [input, tracking] = comparison.status(20005).windows;
assert.equal(input.timestampedFrames, 1250);
assert.equal(input.tracking, null);
assert.equal(input.displayCallbacks, 625);
assert.equal(tracking.tracking?.fresh, 1248);
assert.equal(tracking.tracking?.longestFreshGapMs, 16);
assert.equal(tracking.tracking?.fewestFreshInTwoSeconds, 249);
assert.equal(tracking.tracking?.missingOrLate, 2);
assert.equal(tracking.tracking?.repeatedThumbnails, 1);
assert.equal(tracking.framesAfterKnownRepeats, 1249);
assert.equal(tracking.sensorFps, null);
const noData = new Diagnostics(0, 'video-presentation', null, false);
noData.tick(11000);
noData.tick(21500);
assert.equal(noData.status(22000).windows[1].tracking?.longestFreshGapMs, 10500);
assert.equal(noData.status(22000).windows[0].observedFps, null);
assert.equal(noData.status(22000).windows[0].displayCallbackFps, null);
const continuous = new Diagnostics(0, 'track-processor', 30, false, true);
for (let i = 0; i <= 2500; i++) {
  continuous.received(i * 8000, i * 8);
  continuous.analysed(i * 8, 4, true, false, {
    drawMs: 1,
    inferenceMs: 2,
    inspectMs: 1,
    workerMs: 4,
    detectorRoundTripMs: 2,
  });
}
const complete = continuous.status(20000).windows;
assert.equal(complete.length, 2);
assert.equal(complete[1].tracking?.fresh, 1250);
assert.equal(complete[1].tracking?.stagesMs.model?.p95, 2);
assert.equal(complete[0].tracking?.fewestFreshInTwoSeconds, 250);
const boundaryStall = new Diagnostics(0, 'video-presentation', 60, false, true);
for (let t = 0; t <= 20000; t += 25) {
  boundaryStall.received(t * 1000, t);
  if (t < 9700 || t >= 10300) boundaryStall.analysed(t, 4, true, false);
}
const afterBoundary = boundaryStall.status(20000).windows[1].tracking;
assert.equal(afterBoundary?.longestFreshGapMs, 625);
assert.equal(afterBoundary?.fewestFreshInTwoSeconds, 56);
const preflight = new Preflight();
for (const f of frames.slice(0, 440)) preflight.add(f);
const now = frames[440].receivedMs;
const report = rateOf(frames.slice(0, 440), now);
assert.equal(preflight.status(report, now), 'verified');
assert.equal(preflight.status(report, now + 6), 'unconfirmed');
assert.equal(preflight.status({ ...report, result: 'below-target' }, now), 'below-target');
preflight.add({ ...frames[440], sensor: undefined });
assert.equal(preflight.status(report, now), 'unconfirmed');
const changed: Record<string, (f: Visit) => Visit> = {
  noClock: (f) => ({ ...f, sensor: undefined }),
  changedCamera: (f) => ({ ...f, sensor: { ...f.sensor!, source: {} } }),
  missingSequence: (f) => ({ ...f, sensor: { ...f.sensor!, sequence: f.frameIndex + 1 } }),
  future: (f) => ({ ...f, sensor: { ...f.sensor!, localExposureMs: f.receivedMs + 0.001 } }),
  clockSkew: (f) => ({ ...f, sensor: { ...f.sensor!, uncertaintyMs: 99.01 } }),
  arrivalGap: (f) => ({ ...f, receivedMs: f.receivedMs + 4.51 }),
  order: (f) => ({ ...f, hint: 'ORDER' }),
  multiple: (f) => ({ ...f, hint: 'MULTIPLE' }),
  stale: (f) => ({ ...f, latencyMs: 400.01 }),
  repeat: (f) => ({ ...f, repeated: true }),
  duplicate: (f) => ({ ...f, decodedPtsUs: f.decodedPtsUs - 8000 }),
  skipped: (f) => ({ ...f, eyes: undefined }),
  swapped: (f) => ({ ...f, eyes: [...f.eyes!].reverse() }),
  wrongImage: (f) => ({ ...f, eyes: f.eyes!.map((e) => ({ ...e, frameIndex: e.frameIndex + 1 })) }),
};
for (const [key, change] of Object.entries(changed)) {
  const series = frames.slice();
  series[500] = change(series[500]);
  assert.equal(verifyTake({ frames: series, evidence }, start, stoppedAt), null, key);
}
for (const partial of [frames.slice(2), frames.slice(0, -1), frames.filter((_, i) => i !== 9)]) {
  assert.equal(verifyTake({ frames: partial, evidence: rateOf(partial) }, start, stoppedAt), null);
}
assert.equal(analyseRecording({ ...request, display: request.display.slice(0, -20) }), null);
for (const delta of [{ x: -1 }, { stripe: 'left' as const }, { tMs: 0 }, { requestedMs: 3000 }]) {
  const display = request.display.slice();
  display[10] = { ...display[10], ...delta };
  assert.equal(analyseRecording({ ...request, display }), null);
}
const entries = ([...BATTERY, 'npc'] as ClinicTestId[]).map(syntheticRecord);
assert.ok(entries.every(measured));
const npc = entries[6];
assert.equal(npc.npcCm, 4.7);
assert.equal(npc.rows.find((r) => r.id === 'npc')?.value, '4.7');
assert.throws(() => noteRuler({ ...npc, proof: undefined }, '4.7'));
assert.throws(() => noteRuler(npc, '41'));
const original = { ...entries[0], clinicianNote: 'Keep this note' };
const who = { uid: 'synthetic', email: 'synthetic@example.test', emailVerified: true };
const chart = emptyChart();
applyChange(chart, who, { type: 'open', lang: 'vi', login: true });
const checkpoint = {
  id: 'active',
  patientId: null,
  plan: [original.testId],
  skipped: [],
  entries: [original],
};
applyChange(chart, who, { type: 'checkpoint', value: checkpoint });
const invalid: Partial<Result>[] = [
  { proof: undefined },
  { testId: 'okn' },
  { rows: original.rows.slice(0, -1) },
  { rows: [...original.rows, original.rows[0]] },
  ...[
    { unit: 'deg/s' },
    { label: 'Gain (right)' },
    { value: 'NaN' },
    { source: 'relative' as const },
  ].map((change) => ({ rows: original.rows.map((m, i) => (i === 0 ? { ...m, ...change } : m)) })),
  { display: original.display?.map((p, i) => (i === 53 ? { ...p, x: 1 } : p)) },
  { capture: { ...original.capture!, maxDisplayGapMs: 0 } },
  { calibration: undefined },
  { trace: original.trace.slice(1) },
  { trace: [...original.trace].reverse() },
  { signal: { ...original.signal!, observedFrames: 0 } },
  { capture: { ...original.capture!, p95LatencyMs: 401 } },
  { fps: 119.999 },
  { analysedFrames: 1249 },
  { durationMs: 9999 },
  { quality: 'INVALID' },
  { proof: { ...original.proof!, minimumInSecond: 119 } },
  { evidence: { ...evidence, path: 'video-presentation' } },
  { evidence: { ...evidence, received: 119.999 } },
  { capture: { ...original.capture!, sameImages: 1 } },
  { capture: { ...original.capture!, maxDisplayGapMs: 100.01 } },
];
for (const delta of invalid) {
  const item = { ...original, ...delta, clinicianNote: 'Replacement' };
  assert.equal(measured(item), false);
  assert.throws(() =>
    applyChange(chart, who, { type: 'checkpoint', value: { ...checkpoint, entries: [item] } }),
  );
  assert.throws(() =>
    applyChange(chart, who, { type: 'results', entries: [item], draftId: 'active' }),
  );
  assert.equal(chart.sessions.length, 0);
  assert.equal(chart.drafts[0].entries[0].clinicianNote, original.clinicianNote);
}
assert.throws(() =>
  applyChange(chart, who, { type: 'results', entries: [entries[1]], draftId: 'active' }),
);
assert.throws(() =>
  applyChange(chart, who, {
    type: 'results',
    entries: [
      { ...original, batteryId: 'joint' },
      { ...entries[1], ownerUid: 'other', batteryId: 'joint' },
    ],
  }),
);
assert.equal(chart.sessions.length, 0);
assert.equal(chart.drafts.length, 1);
applyChange(chart, who, { type: 'results', entries: [original], draftId: 'active' });
assert.equal(chart.drafts.length, 0);
assert.ok(measured(decodeChart(JSON.stringify(chart)).sessions[0]));
const legacy: Result = {
  ...original,
  proof: undefined,
  fps: 29.97,
  evidence: { ...evidence, result: 'below-target', received: 29.97 },
};
chart.sessions[0] = legacy;
const reopened = decodeChart(JSON.stringify(chart));
assert.equal(measured(reopened.sessions[0]), false);
assert.equal(reopened.sessions[0].clinicianNote, original.clinicianNote);
console.log(
  'Synthetic capture audit PASS. All seven protocols, raw rates, identity, interruptions, draft protection and legacy recovery. No physical source evaluated.',
);
