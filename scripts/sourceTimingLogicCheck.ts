import { runSourceProbe, ProbeCleanupFailure, selectSource } from '../src/camera/sourceProbe';
import {
  eligibleNativeResult,
  nativeMeasurementAvailable,
  requiresNativeMeasurement,
} from '../src/clinic/nativeMeasurement';
import type { ExamSession } from '../src/clinic/types';
import assert from './assert';
import { fileRate, fileRateText } from '../src/camera/fileRate';
import { rearProbeMode, sourceTiming, FACE_SAMPLES } from '../src/camera/sourceTiming';
import type { PreviewRecordingReport } from '../src/camera/livePreview';
import type { FramePipelineReport } from '../src/camera/framePipeline';
import type { FixedMode } from '../src/camera/fixedModes';

const mode: FixedMode = {
  cameraId: 'sensitive-identifier',
  lensFacing: 'BACK',
  width: 1280,
  height: 720,
  fpsMin: 240,
  fpsMax: 240,
  sensorOrientation: 90,
  label: 'rear',
};
assert.ok(rearProbeMode(mode));
for (const partial of [
  { fpsMin: 30 },
  { fpsMax: 120 },
  { lensFacing: 'FRONT' },
  { width: 1920 },
  { sensorOrientation: null },
]) {
  assert.ok(!rearProbeMode({ ...mode, ...partial }));
}
function sample(hz: number) {
  const count = Math.floor(hz * 10) + 1;
  const us = Array.from({ length: count }, (_, i) => Math.floor((i * 1000000) / hz));
  const indices = us.map((_, i) => i);
  const start = 10000000000;
  const recording: PreviewRecordingReport = {
    ...mode,
    sessionState: 'CONFIGURED',
    previewActive: true,
    deviceModel: 'private-device',
    androidRelease: 'private-release',
    apiLevel: 33,
    testStartNs: start,
    testEndNs: start + 1e10,
    frameNumbers: indices,
    sensorTimestampsNs: us.map((v) => start + v * 1000),
    sensorClock: 'realtime',
    callbackArrivalNs: us.map((v) => start + v * 1000),
    missingSensorTimestamps: 0,
    thermalBefore: 0,
    thermalAfter: 1,
    previewResumed: true,
    manualStop: false,
    recordingStatus: 'SUCCESS',
    filePath: '/cache/never-export.mp4',
    fileSizeBytes: 125000,
    extractorSampleCount: count,
    extractorDurationUs: 1e7,
    sessionEvents: ['sensitive-event'],
    error: null,
  };
  const eye = { usable: true, estimated: false, width: 75, height: 34, x: 470, y: 211 };
  const analysis: FramePipelineReport = {
    filePath: recording.filePath!,
    fileSizeBytes: recording.fileSizeBytes,
    mime: 'video/avc',
    width: 1280,
    height: 720,
    requestedFaceRotation: 90,
    encodedSampleCount: count,
    encodedFirstPtsUs: 0,
    encodedLastPtsUs: us.at(-1)!,
    encodedDurationUs: us.at(-1)!,
    encodedPtsUs: us,
    decodedFrameCount: count,
    decodedFirstPtsUs: 0,
    decodedLastPtsUs: us.at(-1)!,
    decodedDurationUs: us.at(-1)!,
    decodedPtsUs: us,
    meanIntervalUs: null,
    medianIntervalUs: null,
    minIntervalUs: null,
    maxIntervalUs: null,
    p95IntervalUs: null,
    effectiveFps: 240,
    nonMonotonicPtsCount: 0,
    duplicatePtsCount: 0,
    largeGapCount: 0,
    largeGapThresholdUs: 6250,
    nearDuplicateThresholdMad: 1.5,
    lowMotionThresholdMad: 5,
    frameMad: us.slice(1).map(() => 2),
    nearDuplicateCount: 0,
    nearDuplicatePct: 0,
    longestDuplicateRun: 0,
    lowMotionCount: 0,
    madMean: null,
    madMedian: null,
    madMin: null,
    madMax: null,
    faceDetectorStatus: 'AVAILABLE',
    faceDetectorDetail: 'sensitive-face',
    faceSamples: Array.from({ length: FACE_SAMPLES }, (_, i) => {
      const index = Math.floor(((count - 1) * i) / (FACE_SAMPLES - 1));
      return {
        frameIndex: index,
        ptsUs: us[index],
        faceDetected: true,
        independentFaceCount: 1,
        faceBox: { x: 300, y: 125, width: 600, height: 430 },
        leftEye: eye,
        rightEye: { ...eye, y: 345 },
        rotationApplied: 90,
        headPose: null,
        error: null,
      };
    }),
    faceDetectionRate: 1,
    bothEyesUsableRate: 1,
    savedFramePaths: [],
    savedCropPaths: [],
    warnings: [],
    error: null,
  };
  return { recording, analysis };
}
const fixture = sample(250);
const check = (a: Partial<FramePipelineReport> = {}, c: Partial<PreviewRecordingReport> = {}) =>
  sourceTiming(mode, { ...fixture.recording, ...c }, { ...fixture.analysis, ...a });
const high = check();
assert.ok(
  high.matchedMediaTimestamps &&
    high.cameraCountsAgree &&
    high.withinDeviceClock &&
    high.completePairEvidence &&
    high.mediaConsistent,
);
assert.equal(high.sampledEyes.usable, FACE_SAMPLES);
assert.equal(high.rateBelowOrUnknown240, false);
assert.equal(high.camera2Reported?.minimumInteriorSecond, 250);
assert.equal(high.measurementAllowed, false);
assert.equal(high.thermalAfter, 1);
assert.equal(high.noRepeatFlags, true);
assert.equal(high.eyeIdentityVerified, false);
assert.equal(check({}, { thermalAfter: 9 }).thermalAfter, null);
assert.equal(check({}, { thermalBefore: undefined }).thermalBefore, null);
assert.equal(check({}, { callbackArrivalNs: [] }).withinDeviceClock, false);
assert.equal(check({}, { missingSensorTimestamps: 1 }).cameraCountsAgree, false);
assert.equal(check({ encodedFirstPtsUs: 1 }).matchedMediaTimestamps, false);
assert.equal(check({ decodedLastPtsUs: 2 }).matchedMediaTimestamps, false);
assert.equal(check({ encodedDurationUs: 2 }).matchedMediaTimestamps, false);
assert.equal(check({ largeGapThresholdUs: 12500 }).mediaConsistent, false);
assert.equal(
  check({
    warnings: [
      'Face orientation fixed at 90deg from portrait camera metadata; no per-frame fallback.',
    ],
  }).mediaConsistent,
  true,
);
assert.equal(high.lanAllowed, false);
assert.equal(high.webReceivedFps, null);
assert.equal(high.independentExposureEvidence, false);
assert.ok(
  !/sensitive|cache|private-|frameNumbers|faceBox|cameraId|filePath|\.mp4|timestamp[^"]*Ns"|arrivalNs"|startNs"|endNs"|originalPts|sessionEvents|\bptsUs\b/i.test(
    JSON.stringify(high),
  ),
);
for (const hz of [29.97, 60, 119.96, 119.999, 120, 125, 226.7, 239.999, 240]) {
  const { recording, analysis } = sample(hz);
  const result = sourceTiming(mode, recording, analysis);
  assert.equal(result.rateBelowOrUnknown120, hz < 120, '120 fps raw ' + hz);
  assert.equal(result.rateBelowOrUnknown240, hz < 240, '240 fps raw ' + hz);
  assert.ok(!result.measurementAllowed && !result.lanAllowed);
}
const ts = fixture.analysis.decodedPtsUs;
const replace = (i: number, t: number) => ts.map((v, index) => (index === i ? t : v));
assert.equal(check({ encodedPtsUs: undefined }).matchedMediaTimestamps, false);
assert.equal(check({ encodedPtsUs: replace(100, ts[100] + 1) }).matchedMediaTimestamps, false);
assert.equal(check({ encodedPtsUs: replace(10, ts[9]) }).encoded, null);
assert.equal(check({ decodedPtsUs: replace(211, ts[210] - 1) }).decoded, null);
assert.equal(
  check({ decodedPtsUs: ts.filter((_, i) => i < 1230 || i > 1235) }).rateBelowOrUnknown120,
  true,
);
assert.equal(check({ frameMad: [-1] }).completePairEvidence, false);
assert.equal(check({ nearDuplicateThresholdMad: 0 }).completePairEvidence, false);
assert.equal(
  check({ frameMad: ts.slice(1).map((_, i) => (i === 714 ? 1.5 : 3)) }).nearDuplicateCandidates,
  1,
);
assert.equal(
  check({ faceSamples: fixture.analysis.faceSamples.map((f) => ({ ...f, rightEye: null })) })
    .sampledEyes.usable,
  0,
);
assert.equal(check({ warnings: ['degraded'] }).mediaConsistent, false);
const samples = fixture.analysis.faceSamples;
for (const partial of [
  { independentFaceCount: null },
  { independentFaceCount: 2 },
  { rotationApplied: 270 },
  { faceBox: null },
  { ptsUs: 12 },
  { leftEye: samples[0].rightEye },
  { leftEye: { ...samples[0].leftEye!, estimated: true } },
  { rightEye: samples[0].leftEye, leftEye: samples[0].rightEye },
  { frameIndex: 0, ptsUs: 0 },
]) {
  assert.equal(
    check({ faceSamples: samples.map((s, i) => (i === 4 ? { ...s, ...partial } : s)) }).sampledEyes
      .complete,
    false,
  );
}
assert.equal(
  check({ frameMad: ts.slice(1).map((_, i) => (i === 714 ? 1.5 : 3)), nearDuplicateCount: 1 })
    .noRepeatFlags,
  false,
);
assert.equal(
  check({ frameMad: ts.slice(1).map((_, i) => (i === 3 ? -1 : 4)) }).completePairEvidence,
  false,
);
for (const n of [119.96, 119.999, 239.999, 119.99999999999999]) {
  assert.ok(Number(fileRateText(n)) <= n);
  assert.ok(Number(fileRateText(n)) < (n < 120 ? 120 : 240));
}
assert.equal(fileRate(2999, 25000000), 119.96);
assert.equal(fileRate(1200, 10000000), 120);
assert.equal(fileRate(0, 1000), null);
assert.equal(fileRate(1, 1000), null);
assert.equal(fileRate(10, 0), null);
assert.equal(fileRate(2, null), null);
assert.equal(fileRate(-1, 10), null);
assert.equal(fileRateText(120), '120');
assert.equal(fileRateText(NaN), '—');
assert.equal(fileRateText(null), '—');
assert.equal(check({}, { sensorClock: 'unknown' }).withinDeviceClock, false);
assert.equal(
  check({}, { frameNumbers: fixture.recording.frameNumbers.slice(1) }).cameraCountsAgree,
  false,
);
assert.equal(
  check({}, { testEndNs: fixture.recording.testStartNs + 1e10 - 1 }).rateBelowOrUnknown120,
  true,
);
assert.equal(check({}, { sensorTimestampsNs: [] }).camera2Reported, null);
for (const delta of [
  { manualStop: true },
  { lensFacing: 'FRONT' },
  { cameraId: 'other' },
  { filePath: '/other' },
  { recordingStatus: 'CANCELLED' as const },
]) {
  assert.throws(() => check({}, delta));
}
assert.throws(() => check({ savedFramePaths: ['/other'] }));
console.log(
  'Android source timing PASS. Synthetic PTS, slips, repeats, eye sample identity, permissions and privacy. No physical qualification.',
);

async function verifySourceLifecycle() {
  const front = {
    ...mode,
    lensFacing: 'FRONT',
    width: 1920,
    height: 1080,
    fpsMin: 120,
    fpsMax: 120,
  };
  assert.equal(selectSource([front, mode], 'BACK'), mode);
  assert.equal(selectSource([front, mode], 'FRONT'), front);
  for (const bad of [
    [front],
    [mode, { ...mode, cameraId: 'duplicate' }],
    [{ ...mode, fpsMin: 30 }],
    [{ ...mode, cameraId: '' }],
  ]) {
    assert.throws(() => selectSource(bad, 'BACK'));
  }
  assert.equal(nativeMeasurementAvailable(), false);
  for (const route of [
    'setup',
    'instructions',
    'calibrate',
    'run',
    'extended',
    'report',
    'battery-summary',
    'battery-item',
    'compare',
  ]) {
    assert.ok(requiresNativeMeasurement(route));
  }
  for (const route of ['home', 'settings', 'patients', 'source-check', 'replay']) {
    assert.ok(!requiresNativeMeasurement(route));
  }
  assert.equal(
    eligibleNativeResult({ quality: 'GOOD_DATA', fps: 240, proof: true } as unknown as ExamSession),
    false,
  );
  for (const scenario of [
    'complete',
    'front',
    'before',
    'capture',
    'close',
    'wrong',
    'manual',
    'during',
    'after',
    'decode',
    'onRemove',
  ]) {
    let stopped = scenario === 'before';
    const order: string[] = [];
    let rejected = false;
    let aggregate;
    try {
      aggregate = await runSourceProbe(scenario === 'front' ? front : mode, {
        cancelled: () => stopped,
        capture: async (selected, seconds) => {
          order.push('capture');
          assert.equal(selected, mode);
          assert.equal(seconds, 10);
          if (scenario === 'capture') throw Error('native unavailable');
          if (scenario === 'during') stopped = true;
          return {
            ...fixture.recording,
            manualStop: scenario === 'manual',
            cameraId: scenario === 'wrong' ? 'replacement' : selected.cameraId,
          };
        },
        close: async () => {
          order.push('close');
          if (scenario === 'close') throw Error('close');
        },
        inspect: async (path, rotation) => {
          order.push('inspect');
          assert.equal(rotation, 90);
          assert.equal(path, fixture.recording.filePath);
          if (scenario === 'after') stopped = true;
          if (scenario === 'decode') throw Error('unsupported');
          return fixture.analysis;
        },
        remove: (path) => {
          order.push(path === fixture.recording.filePath ? 'remove' : 'unexpected');
          if (scenario === 'onRemove') throw Error('disk unavailable');
        },
      });
    } catch (error) {
      rejected = true;
      assert.equal(error instanceof ProbeCleanupFailure, scenario === 'onRemove');
    }
    assert.equal(rejected, scenario !== 'complete', scenario);
    assert.equal(!!aggregate, scenario === 'complete', scenario);
    if (scenario === 'complete') assert.equal(aggregate?.measurementAllowed, false);
    const expected = ['front', 'before'].includes(scenario)
      ? ''
      : scenario === 'capture'
        ? 'capture,close'
        : ['close', 'wrong', 'manual', 'during'].includes(scenario)
          ? 'capture,close,remove'
          : 'capture,close,inspect,remove';
    assert.equal(order.join(','), expected, scenario);
  }
  console.log(
    'Source probe consent, cancellation, cleanup and locked routes passed. No real camera used.',
  );
}
void verifySourceLifecycle().catch((e: unknown) => {
  console.error(e);
  process.exitCode = 1;
});
