import assert from './assert';
import { PreviewMarkers } from '../web-clinic/capture/previewMarkers';
import {
  CHECK_INDICES,
  canReuse,
  directSamples,
  validateQuickCheck,
  withinSession,
  assessDot,
  permitsSessionTake,
} from '../src/eyetracking/calibration/session';
import { percentileValue } from '../src/eyetracking/pupil/detectors';
import { formatMetric } from '../src/clinic/rules';
import { hasPursuitWindow, longestPursuitIntervalMs } from '../src/clinic/protocols';
import { BATTERY, type ClinicTestId } from '../src/clinic/types';
import { FrameRateMeter } from '../src/camera/frameRate';
import {
  apertureMask,
  eyelidIndices,
  marker,
  relativeFeature,
  readPupil,
  selectEyes,
} from '../src/camera/landmarkFrame';
import {
  syntheticCalibrationTakes,
  SYNTHETIC_CONTEXT,
  syntheticEyeContour,
} from '../src/tests/validation/selfChecks';
import { alignmentRate, checkFixations, mapperFor } from '../web-clinic/capture/calibration';
import { analyseRecording, analyseSamples, noteRuler } from '../web-clinic/capture/analyse';
import {
  AnalysisPace,
  clocksAgree,
  freshAnalysis,
  MIN_ANALYSED_PER_SECOND,
  PursuitReadiness,
  queuedFrame,
  STALE_ANALYSIS_MS,
  type Visit,
} from '../web-clinic/capture/liveStream';
import { simulateTrial } from '../src/clinic/simulation';

for (const value of [0.94499999999999984, 0.945, 0.94500000000000117]) {
  assert.equal(formatMetric(value), '0.95');
  assert.equal(formatMetric(-value), '-0.95');
}
assert.equal(formatMetric(0.944999), '0.94');
assert.equal(formatMetric(0.965), '0.97');
assert.equal(formatMetric(null), '—');
assert.equal(formatMetric(NaN), '—');
// Chromium recalculates the setting of a generated 120 Hz video track.
// A fractional metadata fluctuation must not cancel the nine-point sequence.
const initialRate = 120.00102329389117;
assert.equal(alignmentRate(initialRate), initialRate);
assert.equal(alignmentRate(120.0009237287837, initialRate), initialRate);
assert.equal(alignmentRate(119.9994256494102, initialRate), initialRate);
assert.equal(alignmentRate(119.97, initialRate), 119.97);
assert.equal(alignmentRate(60, initialRate), 60);
assert.equal(alignmentRate(0, initialRate), 0);
assert.equal(alignmentRate(undefined, initialRate), 0);
assert.equal(alignmentRate(120, 0), 120);
assert.throws(() => alignmentRate(Number.NaN, 120));
assert.throws(() => alignmentRate(-1, 120));
const actualCadence = new FrameRateMeter();
for (let i = 0; i <= 1200; i++)
  actualCadence.add(Math.round((i * 1e6) / 120), (i * 1000) / 119.999);
assert.equal(actualCadence.report('track-processor', initialRate).result, 'below-target');
const context = { ...SYNTHETIC_CONTEXT, viewportWidth: 360 };
const takes = syntheticCalibrationTakes();
const short = checkFixations(takes.slice(0, 9), context, 'both');
const check = checkFixations(takes, context, 'both');
assert.equal(short.failedPoints, 0);
assert.equal(short.valid, false);
assert.equal(check.valid, true);
const mapEvidence = check.result!;
const quick = CHECK_INDICES.map((index) => takes[index]);
const instant = mapEvidence.createdAtMs + 1;
const fingerprint = JSON.stringify(mapEvidence);
// Shift only the held-out boxes, enough to bias an all-dot median.
// Neither the stored reference nor the fitted predictions may move.
for (const validationX of [90, 110]) {
  const jittered = takes.map((take, i) => ({
    ...take,
    samples: take.samples.map((s) => ({
      ...s,
      face: { ...s.face!, x: i < 9 ? 96 + i : validationX },
    })),
  }));
  const isolated = checkFixations(jittered, context, 'both');
  assert.ok(isolated.valid);
  for (const side of ['left', 'right'] as const) {
    assert.equal(isolated.result!.models[side]!.referenceRoi.x, 100);
    assert.equal(
      JSON.stringify(isolated.result!.models[side]),
      JSON.stringify(mapEvidence.models[side]),
    );
  }
}
assert.ok(
  !canReuse(
    Object.assign({}, mapEvidence, { modelVersion: 'target-cv-ridge-v1' }),
    context,
    instant,
  ),
);
assert.ok(validateQuickCheck(mapEvidence, context, quick, instant));
assert.ok(permitsSessionTake(context, context, mapEvidence.createdAtMs, mapEvidence, instant));
assert.ok(!permitsSessionTake(context, context, mapEvidence.createdAtMs + 1, mapEvidence, instant));
assert.ok(
  !permitsSessionTake(
    { ...context, cameraId: 'other' },
    context,
    mapEvidence.createdAtMs,
    null,
    instant,
  ),
);
assert.ok(!permitsSessionTake(context, context, instant - 900_000, null, instant));
for (const cut of [0, 34, 72]) {
  const clipped = {
    ...takes[0],
    samples: takes[0].samples.map((s) =>
      s.eyeSide === 'left' && s.frameIndex >= cut && s.frameIndex < cut + 48
        ? { ...s, x: null }
        : s,
    ),
  };
  assert.equal(assessDot(clipped, ['left', 'right']), 'retry');
  assert.equal(assessDot(clipped, ['right']), 'complete');
}
assert.equal(JSON.stringify(mapEvidence), fingerprint);
assert.equal(withinSession(0, 890_000), true);
for (const t of [-1, 890_001, NaN, Infinity]) assert.equal(withinSession(0, t), false);
assert.equal(canReuse(mapEvidence, context, instant + 900_000), false);
for (const modified of [
  { cameraId: 'changed' },
  { viewportWidth: 720 },
  { fps: 25 },
  { faceRotationDegrees: 90 },
])
  assert.equal(validateQuickCheck(mapEvidence, { ...context, ...modified }, quick, instant), false);
for (const changed of [
  quick.slice(0, 1),
  [quick[0], quick[1], quick[1]],
  [quick[0], { ...quick[1], recordStartNativeUs: quick[0].recordEndNativeUs }, quick[2]],
  [quick[0], quick[1], { ...quick[2], samples: quick[1].samples }],
  [
    quick[0],
    quick[1],
    { ...quick[2], samples: quick[2].samples.filter((s) => s.eyeSide === 'left') },
  ],
  [
    quick[0],
    quick[1],
    { ...quick[2], samples: quick[2].samples.map((s) => ({ ...s, estimated: true })) },
  ],
  [
    quick[0],
    quick[1],
    { ...quick[2], samples: quick[2].samples.map((s) => ({ ...s, decodedPtsUs: 0 })) },
  ],
  [quick[0], quick[1], { ...quick[2], samples: quick[2].samples.map((s) => ({ ...s, x: 0.5 })) }],
])
  assert.equal(validateQuickCheck(mapEvidence, context, changed, instant), false);
assert.equal(
  directSamples({ ...takes[0], samples: takes[0].samples.slice().reverse() }, 'right').length,
  0,
);
// Compare exact luminances, including fractional blur values sharing a bin.
for (const n of [0, 1, 99, 2000, 3729]) {
  const values = Float64Array.from({ length: n }, (_, i) =>
    i % 3 ? ((i * 1237) % 2296) / 9 : 255,
  );
  const sorted = values.slice().sort();
  for (const q of [-1, 0, 0.01, 0.04, 0.15, 0.855, 1, 2]) {
    assert.equal(
      percentileValue(values, q),
      n ? sorted[Math.max(0, Math.min(n - 1, Math.floor(q * n)))] : 0,
    );
  }
}
const marks = new PreviewMarkers();
const normal = takes[4].samples[0];
const preview = (
  t: number,
  x: number | null,
  confidence = 0.92,
  eyeSide: 'left' | 'right' = 'left',
) =>
  marks.read(
    { ...normal, x, y: 0.5, eyeSide, confidence, frameIndex: t, decodedPtsUs: t * 16_000 },
    400,
    400,
    false,
  );
let jitter = 0;
for (let i = 0; i < 20; i++) {
  const p = preview(i, i % 2 ? 0.505 : 0.495)!;
  jitter += Math.abs(p.x * 400 - 150);
  assert.equal(preview(i, 0.8, 0.9, 'right')?.x, 0.45);
}
assert.ok(jitter / 20 < 0.25);
assert.equal(preview(20, 0.9)?.x, 0.475);
assert.equal(preview(21, 0.1)?.x, 0.275);
assert.equal(preview(22, 0.9, 0.5), null);
assert.equal(preview(23, 0.9, 0.5)?.x, 0.475);
assert.equal(preview(24, null), null);
assert.equal(preview(25, 0.6)?.x, 0.4);
assert.equal(preview(26, 0.55, 0.2), null);
assert.equal(preview(73, 0.3, 0.55)?.x, 0.325);
assert.equal(preview(74, 0.8, 0.55, 'right')?.x, 0.45);
assert.equal(preview(74, 0.8, 0.55, 'right'), null);
assert.equal(JSON.stringify(mapEvidence), fingerprint);
const mapper = mapperFor(check, context, true);
assert.ok(mapper);
assert.throws(() => mapperFor(short, context, true));
assert.throws(() => mapperFor(check, { ...context, fps: context.fps / 2 }, true));
assert.throws(() => mapperFor(check, { ...context, cameraId: 'second' }, true));
assert.throws(() => mapperFor(check, { ...context, viewportTop: context.viewportTop + 1 }, true));
assert.throws(() =>
  mapperFor(check, { ...context, viewportHeight: context.viewportHeight - 1 }, true),
);
assert.throws(() =>
  mapperFor(
    { ...short, observation: { ...short.observation, recordedAt: new Date(0).toISOString() } },
    context,
    false,
  ),
);
assert.equal(
  checkFixations(
    takes.map((t, i) => (i === 3 ? { ...t, samples: [] } : t)),
    context,
    'both',
  ).failedPoints,
  1,
);
assert.equal(
  checkFixations(
    takes.map((t, i) => (i === 9 ? { ...t, samples: [] } : t)),
    context,
    'both',
  ).valid,
  false,
);
assert.equal(checkFixations(takes, context, 'right').valid, false);

// Geometric side identity and direct pupil pixels, including a flat dark
// aperture, a closed eye and a deliberately malformed eyelid topology.
const box = { x: 30, y: 30, width: 100, height: 90 };
const contour = syntheticEyeContour(box);
const mask = apertureMask(contour, 0, 0, 160, 160);
for (let i = 0; i < mask.length; i++) {
  const x = (i % 160) + 0.5,
    y = Math.floor(i / 160) + 0.5;
  let inside = false;
  for (let j = 0; j < 16; j++) {
    const a = contour[j],
      b = contour[(j + 15) % 16];
    if (a.y > y !== b.y > y && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  assert.equal(mask[i], Number(inside));
}
const face = { x: 0, y: 0, width: 155, height: 155 };
const white = (x: number, y: number, w: number, h: number) => {
  const bytes = new Uint8Array(w * h * 4).fill(255);
  for (let i = 0; i < w * h; i++) {
    const level =
      Math.hypot((i % w) + x + 0.5 - 73, Math.floor(i / w) + y + 0.5 - 76) < 7 ? 15 : 195;
    bytes.fill(level, i * 4, i * 4 + 3);
  }
  return bytes;
};
const stamp = { decodedPtsUs: 100, frameIndex: 0 };
const eye = readPupil(contour, face, 'left', stamp, white, 160, 160);
assert.ok(eye.x !== null && eye.confidence >= 0.5);
const direct = marker(eye, 160, 160, false)!;
assert.ok(Math.abs(direct.x * 160 - 73) < 1 && Math.abs(direct.y * 160 - 76) < 1);
assert.ok(Math.abs(direct.x + marker(eye, 160, 160, true)!.x - 1) < 1e-6);
assert.ok(relativeFeature(eye, false)!.x > 0.5);
assert.ok(relativeFeature(eye, true)!.x < 0.5);
assert.equal(relativeFeature({ ...eye, estimated: true }, true), null);
assert.equal(
  readPupil(
    contour,
    face,
    'left',
    stamp,
    (x, y, w, h) => new Uint8Array(w * h * 4).fill(50),
    160,
    160,
  ).x,
  null,
);
assert.equal(
  readPupil(
    contour.map((p) => ({ ...p, y: 75 })),
    face,
    'left',
    stamp,
    white,
    160,
    160,
  ).x,
  null,
);
assert.throws(() => eyelidIndices([]));
const one = {
  hint: 'ONE_EYE' as const,
  eyes: [eye, { ...eye, eyeSide: 'right' as const, x: null, y: null }],
  centre: null,
};
assert.equal(selectEyes(one, 'left', false).hint, 'READY');
assert.equal(selectEyes(one, 'right', false).hint, 'EYES_NOT_VISIBLE');
assert.equal(selectEyes(one, 'right', true).hint, 'READY');
assert.equal(selectEyes(one, 'both', true).hint, 'ONE_EYE');

function reference(id: ClinicTestId, scenario: 'complete' | 'gap' | 'lost' = 'complete') {
  const sample = simulateTrial(id, scenario);
  const meter = new FrameRateMeter();
  const frames = sample.trace[0].points.map(({ tMs }, frameIndex): Visit => {
    const decodedPtsUs = Math.round(tMs * 1000);
    meter.add(decodedPtsUs, tMs);
    return {
      frameIndex,
      decodedPtsUs,
      receivedMs: tMs + 200,
      latencyMs: 10,
      eyes: sample.trace.map(({ eyeSide, points }) => {
        const { x, y } = points[frameIndex];
        return {
          ...takes[0].samples[0],
          eyeSide,
          decodedPtsUs,
          frameIndex,
          x: x === null ? null : 0.3 + 0.25 * x,
          y: y === null ? null : 0.3 + 0.25 * y,
          confidence: x === null ? 0 : 0.9,
        };
      }),
    };
  });
  const request: Parameters<typeof analyseSamples>[0] = {
    tape: { frames, evidence: meter.report('track-processor', 120) },
    testId: id,
    check,
    mapper,
    selection: { mode: 'both', inputMirrored: false },
    display: sample.display,
    start: 200,
    stoppedAt: 10200,
    group: 'adult',
    ownerUid: 'synthetic',
    patientId: null,
    facing: 'user',
  };
  return { sample, request };
}
for (const id of [...BATTERY, 'npc'] as ClinicTestId[]) {
  const { sample, request } = reference(id);
  assert.equal(
    analyseRecording(request),
    null,
    'Synthetic signal lacks an independent sensor clock',
  );
  const result = analyseSamples(request);
  assert.equal(result.source, 'browser-camera');
  assert.ok(result.quality !== 'INVALID');
  assert.ok(result.rows.every((row) => row.flag === 'unscored'));
  assert.equal(result.capture?.medianLatencyMs, 10);
  assert.ok(
    !/eyeContour|faceRotation|roiX|decodedPtsUs|landmarks|blob:/.test(JSON.stringify(result)),
  );
  // Replaying the same reference into a browser introduces an estimated clock
  // for saccade latency. Compare displayed readings, not clinical grades.
  assert.equal(result.rows.length, sample.rows.length);
  for (const row of result.rows) {
    const reference = sample.rows.find((r) => r.id === row.id)!;
    assert.ok(reference);
    assert.equal(row.unit, reference.unit);
    assert.equal(row.value, reference.value, id + ' ' + row.id + ' diverged');
  }
  if (id === 'npc') {
    assert.throws(() => noteRuler(result, '4,7'));
    assert.throws(() => noteRuler(result, ''));
    assert.throws(() => noteRuler(result, '41'));
    assert.throws(() =>
      analyseSamples({ ...request, selection: { mode: 'left', inputMirrored: false } }),
    );
  }
  const loss = analyseSamples(reference(id, 'lost').request);
  assert.equal(loss.quality, 'INVALID');
  assert.equal(loss.rows.length, 0);
  const gap = analyseSamples(reference(id, 'gap').request);
  assert.ok(gap.signal!.observedMs < 8500);
  assert.notEqual(gap.capture?.invalidReason, 'interruption');
  assert.ok(gap.trace.every((t) => t.points.some((p) => p.x === null)));
  const interrupted = analyseSamples({ ...request, display: request.display.slice(9) });
  assert.equal(interrupted.capture?.invalidReason, 'display');
  assert.equal(interrupted.rows.length, 0);
  // A result may finish before the live watchdog notices a stopped source.
  // Exercise both the media clock and the arrival clock without changing the
  // display, the configured mode, or the eye positions in the remaining frames.
  function recorded(frames: Visit[]) {
    const meter = new FrameRateMeter();
    for (const f of frames) meter.add(f.decodedPtsUs, f.receivedMs);
    const evidence = meter.report(
      'track-processor',
      120,
      request.start + 10000,
      frames.filter((f) => f.repeated).length,
    );
    return analyseSamples({ ...request, mapper: null, tape: { frames, evidence } });
  }
  const raw = request.tape.frames;
  if (id === 'smooth-pursuit') {
    const points = Array.from({ length: 41 }, (_, i) => ({ tMs: i * 45, x: i / 50, y: 0.5 }));
    assert.ok(hasPursuitWindow([{ eyeSide: 'left', points }]));
    const short = points.map((p, i) => (i === 40 ? { ...p, tMs: 1799 } : p));
    const gap = points.map((p, i) => (i === 20 ? { ...p, tMs: p.tMs + 1 } : p));
    const preview = new PursuitReadiness();
    const split = new PursuitReadiness();
    const switched = new PursuitReadiness();
    const repeated = new PursuitReadiness();
    for (let i = 0; i < points.length; i++) {
      const item = {
        ...raw[i],
        receivedMs: i * 45,
        decodedPtsUs: i * 45000,
        eyes: [{ ...eye, estimated: false, eyeSide: 'left' as const }],
      };
      preview.add(item);
      split.add({ ...item, decodedPtsUs: gap[i].tMs * 1000 });
      switched.add(i < 20 ? item : { ...item, eyes: [{ ...item.eyes[0], eyeSide: 'right' }] });
      repeated.add({ ...item, repeated: i === 20 });
      if (i < 40) assert.ok(!preview.ready(item.receivedMs));
    }
    assert.ok(preview.ready(1800));
    assert.ok(preview.ready(10000));
    assert.ok(!preview.ready(10000.001));
    for (const broken of [split, switched, repeated]) assert.ok(!broken.ready(1800));
    assert.equal(longestPursuitIntervalMs([]), null);
    assert.equal(longestPursuitIntervalMs([{ eyeSide: 'left', points: [points[0]] }]), null);
    assert.equal(longestPursuitIntervalMs([{ eyeSide: 'left', points }]), 1800);
    assert.equal(longestPursuitIntervalMs([{ eyeSide: 'left', points: gap }]), 899);
    assert.equal(
      longestPursuitIntervalMs([
        { eyeSide: 'left', points: points.slice(0, 22) },
        { eyeSide: 'right', points: points.slice(21) },
      ]),
      945,
    );
    assert.ok(!hasPursuitWindow([{ eyeSide: 'left', points: short }]));
    assert.ok(!hasPursuitWindow([{ eyeSide: 'left', points: gap }]));
    assert.ok(
      !hasPursuitWindow([
        { eyeSide: 'left', points: points.slice(0, 22) },
        { eyeSide: 'right', points: points.slice(21) },
      ]),
    );
    const fragmented = recorded(raw.filter((_, i) => i % 120 < 110));
    assert.ok(fragmented.analysedFrames > 1000);
    assert.equal(fragmented.capture?.invalidReason, 'fragmented');
    assert.equal(fragmented.quality, 'INVALID');
    assert.equal(fragmented.rows.length, 0);
  }
  if (id === 'npc') {
    assert.equal(STALE_ANALYSIS_MS, 400);
    assert.equal(MIN_ANALYSED_PER_SECOND, 30);
    for (const change of [-100, 0, 100]) assert.ok(clocksAgree(4000, 4000 + change));
    for (const change of [-101, 101, 900000, Infinity, NaN])
      assert.ok(!clocksAgree(4000, 4000 + change));
    const pace = new AnalysisPace();
    for (let i = 0; i < 59; i++) pace.add({ ...raw[i], receivedMs: i * 33 });
    const next = { ...raw[59], receivedMs: 1947 };
    assert.ok(freshAnalysis({ ...next, latencyMs: 400 }));
    assert.ok(queuedFrame(12.5, 20.5));
    assert.ok(!queuedFrame(12.5001, 15));
    assert.ok(queuedFrame(8, 25));
    assert.ok(!queuedFrame(8, 25.0001));
    assert.ok(!queuedFrame(8, 26));
    assert.ok(!queuedFrame(0, 33));
    for (const invalid of [-1, Infinity, NaN]) {
      assert.ok(!queuedFrame(invalid, 15));
      assert.ok(!queuedFrame(5, invalid));
    }
    for (const bad of [
      { ...next, latencyMs: 400.01 },
      { ...next, latencyMs: -1 },
      { ...next, latencyMs: NaN },
      { ...next, latencyMs: undefined },
      { ...next, eyes: undefined },
      { ...next, repeated: true },
      { ...next, hint: 'STALE' as const },
    ]) {
      assert.ok(!freshAnalysis(bad));
      pace.add(bad);
    }
    pace.add({ ...next, receivedMs: NaN });
    assert.ok(!pace.ready(1947));
    assert.equal(pace.progress(1947), 59);
    pace.add(next);
    assert.ok(pace.ready(1999));
    assert.equal(pace.progress(1999), 60);
    assert.ok(!pace.ready(2000));
    assert.equal(pace.progress(2000), 59);
    pace.add({ ...raw[60], receivedMs: 2001 });
    assert.ok(pace.ready(2001));
    assert.ok(!pace.ready(2033));
    assert.ok(!pace.ready(6000));
    assert.equal(pace.progress(6000), 0);

    // Use exact 25 ms steps to isolate the clocks from rounding of 120 Hz timestamps.
    const regular = raw.filter((_, i) => i % 3 === 0);
    const hold = regular.filter((_, i) => i <= 160 || i >= 176);
    assert.notEqual(recorded(hold).quality, 'INVALID');
    for (const clock of ['decodedPtsUs', 'receivedMs'] as const) {
      const gap = hold.map((v, i) =>
        i === 161 ? { ...v, [clock]: v[clock] + (clock === 'decodedPtsUs' ? 1000 : 1) } : v,
      );
      const interrupted = recorded(gap);
      assert.equal(interrupted.capture?.invalidReason, 'interruption');
      assert.equal(interrupted.quality, 'INVALID');
      assert.throws(() => noteRuler(interrupted, '4.7'));
    }
    const drift = (ms: number) =>
      recorded(regular.map((v, i) => (i < 200 ? v : { ...v, receivedMs: v.receivedMs + ms })));
    assert.notEqual(drift(100).quality, 'INVALID');
    assert.equal(drift(101).capture?.invalidReason, 'clock');

    // Commit gaps include the wait for the first target, the last frame
    // until the endpoint, and every interval in between.
    const display = Array.from({ length: 100 }, (_, i) => ({
      ...request.display[0],
      tMs: i * 100,
      requestedMs: i * 100,
    }));
    const atLimit = analyseSamples({ ...request, mapper: null, display });
    assert.equal(atLimit.capture?.maxDisplayGapMs, 100);
    assert.notEqual(atLimit.quality, 'INVALID');
    const suspendedEnd = analyseSamples({ ...request, mapper: null, display, stoppedAt: 10201 });
    assert.equal(suspendedEnd.capture?.maxDisplayGapMs, 101);
    assert.equal(suspendedEnd.capture?.invalidReason, 'display');
    assert.equal(suspendedEnd.rows.length, 0);
    assert.throws(() => noteRuler(suspendedEnd, '4.7'));
    for (const [index, delta] of [
      [1, 1],
      [46, 1],
      [99, -1],
    ]) {
      const late = display.map((d, i) => ({ ...d, tMs: d.tMs + (i === index ? delta : 0) }));
      if (index === 1) late.shift();
      const blocked = analyseSamples({ ...request, mapper: null, display: late });
      assert.equal(blocked.capture?.maxDisplayGapMs, 101);
      assert.equal(blocked.capture?.invalidReason, 'display');
      assert.equal(blocked.quality, 'INVALID');
      assert.equal(blocked.rows.length, 0);
      assert.throws(() => noteRuler(blocked, '4.7'));
    }
  }
  const middle = (i: number) => i >= 610 && i < 690;
  for (const frames of [
    raw.slice(84),
    raw.slice(0, 894),
    raw.filter((_, i) => !middle(i)),
    raw.map((v, i) => (middle(i) ? { ...v, eyes: undefined } : v)),
    raw.map((v, i) => (middle(i) ? { ...v, repeated: true } : v)),
    raw.map((v, i) => (middle(i) ? { ...v, latencyMs: 500 } : v)),
    raw.map((v, i) => (middle(i) ? { ...v, latencyMs: -1 } : v)),
    raw.map((v, i) => (middle(i) ? { ...v, latencyMs: undefined } : v)),
    raw.map((v, i) => (middle(i) ? { ...v, hint: 'STALE' as const } : v)),
  ]) {
    const dropped = recorded(frames);
    assert.equal(
      dropped.capture?.invalidReason,
      'interruption',
      id + ' accepted an interrupted camera or detector',
    );
    assert.equal(dropped.quality, 'INVALID');
    assert.equal(dropped.rows.length, 0);
    assert.equal(dropped.npcCm, null);
    if (id === 'npc') assert.throws(() => noteRuler(dropped, '4.7'));
  }
  const mappedStop = analyseSamples({
    ...request,
    tape: { ...request.tape, frames: raw.slice(0, 900) },
  });
  assert.equal(mappedStop.quality, 'INVALID');
  assert.equal(mappedStop.rows.length, 0);
  // The input remains at 120 Hz. Only one frame in four receives a fresh
  // analysis. One fewer than 300 over ten seconds misses the analysis floor.
  const exact = raw.map((v, i) => (i % 4 === 0 ? v : { ...v, eyes: undefined }));
  const atFloor = recorded(exact);
  assert.equal(atFloor.analysedFrames, 300);
  assert.ok(atFloor.quality !== 'INVALID');
  for (const sample of [
    { ...exact[200], eyes: undefined },
    { ...exact[200], repeated: true },
  ]) {
    const below = [...exact];
    below[200] = sample;
    const slow = recorded(below);
    assert.equal(slow.capture?.invalidReason, 'slow');
    assert.equal(slow.quality, 'INVALID');
    assert.equal(slow.rows.length, 0);
  }
  const late = structuredClone(request.tape);
  late.frames[200].receivedMs += 200;
  assert.equal(analyseSamples({ ...request, tape: late }).capture?.invalidReason, 'clock');
}
console.log(
  'Browser alignment, eye identity, direct pixels, all seven replayed protocols and loss gates passed. Synthetic only.',
  'Camera and detector interruptions, duplicate frames and 299 versus 300 fresh analyses verified.',
);
