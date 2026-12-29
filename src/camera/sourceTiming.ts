import { minimumSecond } from './frameAudit';
import { WEB_CAMERA_TARGET_FPS } from './frameRate';
import type { FixedMode } from './fixedModes';
import type { PreviewRecordingReport } from './livePreview';
import type { FramePipelineReport } from './framePipeline';

export const SOURCE_BUILD = '0.5.1-26';
export const NATIVE_TARGET = 240;
export const PROBE_SECONDS = 10;
export const FACE_SAMPLES = 10;
export function rearProbeMode(mode: FixedMode) {
  return (
    mode.lensFacing === 'BACK' &&
    mode.width === 1280 &&
    mode.height === 720 &&
    mode.fpsMin === NATIVE_TARGET &&
    mode.fpsMax === NATIVE_TARGET &&
    [0, 90, 180, 270].includes(mode.sensorOrientation ?? -1)
  );
}

function timeline(raw: readonly number[], unitsPerMs: number) {
  const count = raw.length;
  if (
    count < 2 ||
    raw.some((v, i) => !Number.isSafeInteger(v) || v < 0 || (i > 0 && raw[i - 1] >= v))
  )
    return null;
  const times = raw.map((t) => t - raw[0]);
  const spanMs = times[count - 1] / unitsPerMs;
  let longestGapMs = 0;
  for (let i = 1; i < count; i++)
    longestGapMs = Math.max(longestGapMs, (times[i] - times[i - 1]) / unitsPerMs);
  // Interior windows only. Device time is checked separately from both
  // media clocks. No extrapolation between the file and the sensor.
  return {
    count,
    spanMs,
    rate: ((count - 1) * 1000) / spanMs,
    longestGapMs,
    minimumInteriorSecond: minimumSecond(
      times.slice(0, -1),
      0,
      times[count - 1],
      unitsPerMs * 1000,
    ),
  };
}
const validNumber = (v: unknown): v is number => Number.isSafeInteger(v) && Number(v) >= 0;
const consecutive = (array: number[]) =>
  array.length > 1 && array.every((n, i) => validNumber(n) && (!i || n === array[i - 1] + 1));
type Counters = ReturnType<typeof timeline>;
function supports(stats: Counters, limit: number) {
  return (
    !!stats &&
    stats.rate >= limit &&
    stats.minimumInteriorSecond >= limit &&
    stats.longestGapMs <= 1500 / limit
  );
}
function thermal(value: unknown) {
  return validNumber(value) && value <= 6 ? value : null;
}
function eyesInSample(analysis: FramePipelineReport, mode: FixedMode) {
  const indices = new Set<number>();
  let usable = 0;
  for (const [k, sample] of analysis.faceSamples.entries()) {
    const index = sample.frameIndex;
    if (
      !validNumber(index) ||
      indices.has(index) ||
      index >= analysis.decodedPtsUs.length ||
      index !== Math.floor((k * (analysis.decodedFrameCount - 1)) / (FACE_SAMPLES - 1)) ||
      sample.ptsUs !== analysis.decodedPtsUs[index] ||
      sample.rotationApplied !== mode.sensorOrientation
    )
      continue;
    indices.add(index);
    const { leftEye: l, rightEye: r, faceBox: face } = sample;
    if (
      !sample.faceDetected ||
      sample.independentFaceCount !== 1 ||
      sample.error ||
      !l ||
      !r ||
      !face ||
      ![l, r].every((e) => e.usable === true && e.estimated === false) ||
      ![l, r, face].every(
        (e) =>
          [e.x, e.y, e.width, e.height].every(validNumber) &&
          e.width >= 30 &&
          e.height >= 30 &&
          e.x + e.width <= mode.width &&
          e.y + e.height <= mode.height,
      )
    )
      continue;
    // Rear image, upright portrait, no mirror. In a face looking at the lens
    // the subject's left is on the viewer's right. Never swap labels by guessing.
    const separated =
      mode.sensorOrientation === 90
        ? l.y + l.height <= r.y
        : mode.sensorOrientation === 270
          ? r.y + r.height <= l.y
          : mode.sensorOrientation === 180
            ? l.x + l.width <= r.x
            : r.x + r.width <= l.x;
    if (
      separated &&
      [l, r].every(
        (e) =>
          e.x + e.width / 2 >= face.x &&
          e.x + e.width / 2 <= face.x + face.width &&
          e.y + e.height / 2 >= face.y &&
          e.y + e.height / 2 <= face.y + face.height,
      )
    )
      usable++;
  }
  return usable;
}

// Camera2 may reconstruct intermediate timestamps for batched requests.
// Neither those values nor a normal sequence of MP4 timestamps proves optical
// uniqueness. This aggregate can reject a route. It cannot authorise a take.
export function sourceTiming(
  mode: FixedMode,
  capture: PreviewRecordingReport,
  analysis: FramePipelineReport,
) {
  if (
    !rearProbeMode(mode) ||
    capture.cameraId !== mode.cameraId ||
    capture.lensFacing !== 'BACK' ||
    mode.fpsMin !== capture.fpsMin ||
    mode.fpsMax !== capture.fpsMax ||
    capture.width !== mode.width ||
    capture.height !== mode.height ||
    capture.recordingStatus !== 'SUCCESS' ||
    capture.sessionState !== 'CONFIGURED' ||
    capture.manualStop ||
    capture.error ||
    !capture.filePath ||
    analysis.filePath !== capture.filePath ||
    !validNumber(capture.fileSizeBytes) ||
    capture.fileSizeBytes === 0 ||
    capture.fileSizeBytes !== analysis.fileSizeBytes ||
    analysis.width !== mode.width ||
    analysis.height !== mode.height ||
    analysis.requestedFaceRotation !== mode.sensorOrientation ||
    analysis.savedFramePaths.length ||
    analysis.savedCropPaths.length ||
    !validNumber(capture.testStartNs) ||
    !validNumber(capture.testEndNs) ||
    capture.testEndNs <= capture.testStartNs
  )
    throw Error('Invalid source probe');
  const elapsedMs = (capture.testEndNs - capture.testStartNs) / 1e6;
  const encodedPts = analysis.encodedPtsUs ?? [];
  const decodedPts = analysis.decodedPtsUs;
  const callbackArrival = timeline(capture.callbackArrivalNs ?? [], 1e6);
  const reported = timeline(capture.sensorTimestampsNs, 1e6);
  const encoded = timeline(encodedPts, 1000);
  const decoded = timeline(decodedPts, 1000);
  const measuredOnDevice =
    !!decoded && decoded.count === analysis.decodedFrameCount
      ? ((decoded.count - 1) * 1000) / elapsedMs
      : null;
  const clocksAgree =
    capture.sensorClock === 'realtime' &&
    !!reported &&
    !!callbackArrival &&
    reported.count === callbackArrival.count &&
    capture.missingSensorTimestamps === 0 &&
    !!capture.callbackArrivalNs &&
    capture.callbackArrivalNs.every(
      (arrival, i) =>
        arrival >= capture.sensorTimestampsNs[i] &&
        arrival <= capture.testEndNs &&
        capture.sensorTimestampsNs[i] >= capture.testStartNs,
    );
  const matches =
    !!encoded &&
    !!decoded &&
    encoded.count === analysis.encodedSampleCount &&
    encoded.count === capture.extractorSampleCount &&
    encoded.count === decoded.count &&
    decoded.count === analysis.decodedFrameCount &&
    encodedPts.every((pts, i) => pts === decodedPts[i]) &&
    analysis.encodedFirstPtsUs === encodedPts[0] &&
    analysis.encodedLastPtsUs === encodedPts.at(-1) &&
    analysis.decodedFirstPtsUs === decodedPts[0] &&
    analysis.decodedLastPtsUs === decodedPts.at(-1) &&
    analysis.encodedDurationUs === encodedPts[encodedPts.length - 1] - encodedPts[0] &&
    analysis.decodedDurationUs === analysis.encodedDurationUs;
  const countsMatch =
    !!reported &&
    !!callbackArrival &&
    consecutive(capture.frameNumbers) &&
    capture.missingSensorTimestamps === 0 &&
    callbackArrival.count === reported.count &&
    capture.frameNumbers.length === reported.count &&
    reported.count === encoded?.count;
  const compared = analysis.frameMad.filter((v) => Number.isFinite(v) && v >= 0 && v <= 255);
  const near = compared.filter((v) => v <= 1.5).length;
  const pairs =
    analysis.frameMad.length === decodedPts.length - 1 &&
    compared.length === analysis.frameMad.length &&
    analysis.nearDuplicateThresholdMad === 1.5 &&
    near === analysis.nearDuplicateCount;
  const usable = eyesInSample(analysis, mode);
  const eyes =
    analysis.faceDetectorStatus === 'AVAILABLE' &&
    analysis.faceSamples.length === FACE_SAMPLES &&
    usable === FACE_SAMPLES &&
    analysis.bothEyesUsableRate === 1;
  // Only the two information messages about the explicitly requested
  // fixed rotation are expected. Every other native warning is a veto.
  const notes = [
    'Face orientation fixed at ' +
      mode.sensorOrientation +
      'deg from portrait camera metadata; no per-frame fallback.',
    'Face analysis used ' +
      mode.sensorOrientation +
      '°-rotated frames (portrait grip on a landscape sensor); boxes mapped back.',
  ];
  const fileOK =
    matches &&
    analysis.error === null &&
    analysis.warnings.every((v) => notes.includes(v)) &&
    analysis.nonMonotonicPtsCount === 0 &&
    analysis.duplicatePtsCount === 0 &&
    analysis.largeGapThresholdUs === 6250 &&
    analysis.largeGapCount === 0 &&
    validNumber(capture.extractorDurationUs) &&
    capture.extractorDurationUs > 0 &&
    analysis.encodedDurationUs !== null &&
    capture.extractorDurationUs >= analysis.encodedDurationUs;
  const thermalBefore = thermal(capture.thermalBefore),
    thermalAfter = thermal(capture.thermalAfter);
  const checks = (limit: number) =>
    elapsedMs >= PROBE_SECONDS * 1000 &&
    measuredOnDevice !== null &&
    measuredOnDevice >= limit &&
    supports(reported, limit) &&
    supports(encoded, limit) &&
    supports(decoded, limit);
  return {
    format: 'vestibular-source-timing-1',
    build: SOURCE_BUILD,
    mode: 'rear-1280x720-240',
    elapsedMs,
    callbackClock: capture.sensorClock === 'realtime' ? 'realtime' : 'unknown',
    camera2Reported: reported,
    callbackArrival,
    encoded,
    decoded,
    thermalBefore,
    thermalAfter,
    decodedIntervalsPerDeviceSecond: measuredOnDevice,
    matchedMediaTimestamps: matches,
    cameraCountsAgree: countsMatch,
    withinDeviceClock: clocksAgree,
    comparedPairs: compared.length,
    nearDuplicateCandidates: near,
    completePairEvidence: pairs,
    noRepeatFlags: pairs && near === 0,
    mediaConsistent: fileOK,
    sampledEyes: { usable, total: analysis.faceSamples.length, complete: eyes },
    rateBelowOrUnknown120: !checks(WEB_CAMERA_TARGET_FPS),
    rateBelowOrUnknown240: !checks(NATIVE_TARGET),
    independentExposureEvidence: false,
    eyeIdentityVerified: false,
    webReceivedFps: null,
    measurementAllowed: false,
    lanAllowed: false,
  } as const;
}

export type SourceTiming = ReturnType<typeof sourceTiming>;
