import assert from './assert';
import { formatMetric } from '../src/clinic/rules';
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
import { analyseRecording, noteRuler } from '../web-clinic/capture/analyse';
import type { Visit } from '../web-clinic/capture/liveStream';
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
  const request: Parameters<typeof analyseRecording>[0] = {
    tape: { frames, evidence: meter.report('track-processor', 120) },
    testId: id,
    check,
    mapper,
    selection: { mode: 'both', inputMirrored: false },
    display: sample.display,
    start: 200,
    group: 'adult',
    ownerUid: 'synthetic',
    patientId: null,
    facing: 'user',
  };
  return { sample, request };
}
for (const id of [...BATTERY, 'npc'] as ClinicTestId[]) {
  const { sample, request } = reference(id);
  const result = analyseRecording(request);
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
    assert.equal(noteRuler(result, '4,7').npcCm, 4.7);
    assert.throws(() => noteRuler(result, ''));
    assert.throws(() => noteRuler(result, '41'));
    assert.throws(() =>
      analyseRecording({ ...request, selection: { mode: 'left', inputMirrored: false } }),
    );
  }
  const loss = analyseRecording(reference(id, 'lost').request);
  assert.equal(loss.quality, 'INVALID');
  assert.equal(loss.rows.length, 0);
  const gap = analyseRecording(reference(id, 'gap').request);
  assert.ok(gap.signal!.observedMs < 8500);
  assert.notEqual(gap.capture?.invalidReason, 'interruption');
  assert.ok(gap.trace.every((t) => t.points.some((p) => p.x === null)));
  const interrupted = analyseRecording({ ...request, display: request.display.slice(9) });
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
    return analyseRecording({ ...request, mapper: null, tape: { frames, evidence } });
  }
  const raw = request.tape.frames;
  const middle = (i: number) => i >= 610 && i < 690;
  for (const frames of [
    raw.slice(84),
    raw.slice(0, 894),
    raw.filter((_, i) => !middle(i)),
    raw.map((v, i) => (middle(i) ? { ...v, eyes: undefined } : v)),
    raw.map((v, i) => (middle(i) ? { ...v, repeated: true } : v)),
    raw.map((v, i) => (middle(i) ? { ...v, latencyMs: 500 } : v)),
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
  const mappedStop = analyseRecording({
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
  assert.equal(analyseRecording({ ...request, tape: late }).capture?.invalidReason, 'clock');
}
console.log(
  'Browser alignment, eye identity, direct pixels, all seven replayed protocols and loss gates passed. Synthetic only.',
  'Camera and detector interruptions, duplicate frames and 299 versus 300 fresh analyses verified.',
);
