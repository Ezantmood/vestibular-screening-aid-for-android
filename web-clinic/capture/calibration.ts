import { CALIBRATION_TARGETS } from '../../src/eyetracking/calibration/protocol';
import {
  fitCalibration,
  calibrationUsable,
  sameCalibrationContext,
  createCalibrationMapper,
  CALIBRATION_POLICY,
  type CalibrationMapper,
} from '../../src/eyetracking/calibration/calibration';
import {
  CALIBRATION_COORDINATE_VERSION,
  type CalibrationContext,
  type CalibrationResult,
  type CalibrationTake,
} from '../../src/eyetracking/calibration/types';
import { missingEye, type EyeMode } from '../../src/camera/landmarkFrame';
import type { CalibrationObservation } from '../../src/clinic/types';
import type { Tape, Visit, LiveStream } from './liveStream';

export type Board = Pick<
  CalibrationContext,
  'viewportLeft' | 'viewportTop' | 'viewportWidth' | 'viewportHeight'
>;
export type Check = {
  context: CalibrationContext;
  observation: CalibrationObservation;
  result?: CalibrationResult;
  failedPoints: number;
  valid: boolean;
  reason: 'coverage' | 'movement' | 'accuracy' | 'context' | null;
};
export function viewport(board: HTMLElement): Board {
  const rect = board.getBoundingClientRect();
  return {
    viewportWidth: board.clientWidth,
    viewportHeight: board.clientHeight,
    viewportLeft: rect.left,
    viewportTop: rect.top,
  };
}
// Some browsers continually re-estimate getSettings().frameRate. Compare that
// metadata with the original alignment, never the previous frame. This is
// strictly a configuration identity check, not a frame count or a quality gate.
export function alignmentRate(reported: number | undefined, initial?: number): number {
  if (reported === undefined) return 0;
  if (!Number.isFinite(reported) || reported < 0) throw Error('Invalid camera rate');
  if (initial !== undefined && initial > 0 && reported > 0 && Math.abs(reported - initial) < 0.01)
    return initial;
  return reported;
}

// This id is ephemeral and only refers to the open track. Do not persist a
// camera ID, face box, geometry or regression in a browser chart.
export function contextFor(
  stream: LiveStream,
  board: HTMLElement,
  initial?: CalibrationContext,
): CalibrationContext {
  const track = stream.stream?.getVideoTracks()[0];
  if (!stream.size || !track || track.readyState !== 'live') throw Error('No live stream');
  const v = window.visualViewport;
  const settings = track.getSettings();
  const cameraId = [
    track.id,
    settings.facingMode,
    devicePixelRatio,
    v?.scale,
    v?.offsetLeft,
    v?.offsetTop,
  ].join('/');
  return {
    ...stream.size,
    cameraId,
    fps: alignmentRate(settings.frameRate, initial?.fps),
    ...viewport(board),
    detectorId: 'percentile-dark',
    faceRotationDegrees: 0,
    coordinateVersion: CALIBRATION_COORDINATE_VERSION,
  };
}
export function selectedSides(mode: EyeMode) {
  return mode === 'both' ? (['left', 'right'] as const) : [mode];
}
export function readEye(item: Visit, side: 'left' | 'right') {
  return (
    item.eyes?.find((s) => s.eyeSide === side) ??
    missingEye(side, { decodedPtsUs: item.decodedPtsUs, frameIndex: item.frameIndex })
  );
}
export function hold(
  index: number,
  mode: EyeMode,
  tape: Tape,
  shown: number,
  start: number,
  end: number,
  released: number,
): CalibrationTake {
  const samples = tape.frames
    .filter((f) => f.receivedMs >= start && f.receivedMs <= end)
    .flatMap((f) => selectedSides(mode).map((side) => readEye(f, side)));
  return {
    target: { ...CALIBRATION_TARGETS[index] },
    presentedJsUs: Math.round(shown * 1000),
    releasedJsUs: Math.round(released * 1000),
    recordStartNativeUs: Math.round(start * 1000),
    recordEndNativeUs: Math.round(end * 1000),
    bridge: { nativeMinusJsUs: 0, roundTripUs: 0 },
    completed: true,
    samples,
    filePath: '',
  };
}
export function checkFixations(
  takes: CalibrationTake[],
  context: CalibrationContext,
  mode: EyeMode,
): Check {
  const now = Date.now();
  const full = takes.length === CALIBRATION_TARGETS.length;
  const sides = selectedSides(mode);
  // The short nine-position observation is not a fitted screen calibration.
  // Require direct measurements at every position, even in relative mode.
  const failedPoints =
    takes.slice(0, 9).filter(
      (take, i) =>
        !take.completed ||
        take.target.id !== CALIBRATION_TARGETS[i].id ||
        take.recordStartNativeUs - take.presentedJsUs < CALIBRATION_POLICY.settleUs ||
        take.recordEndNativeUs > take.releasedJsUs ||
        sides.some((side) => {
          const good = take.samples.filter(
            (s) =>
              s.eyeSide === side &&
              s.x !== null &&
              s.y !== null &&
              !s.estimated &&
              s.confidence >= CALIBRATION_POLICY.minConfidence &&
              s.decodedPtsUs !== null,
          );
          return (
            good.length < 3 ||
            good[good.length - 1].decodedPtsUs! - good[0].decodedPtsUs! <
              CALIBRATION_POLICY.minSpanUs
          );
        }),
    ).length + Math.max(0, 9 - takes.length);
  const result =
    full && mode === 'both'
      ? fitCalibration({ id: crypto.randomUUID(), createdAtMs: now, context, takes })
      : undefined;
  const valid = !!result && calibrationUsable(result, context, now);
  const issues = result?.reasons.join(' ') ?? '';
  const reason = failedPoints
    ? 'coverage'
    : !full || valid
      ? null
      : /CONTEXT|ORIENTATION|CLOCK|PTS/.test(issues)
        ? 'context'
        : /COVERAGE|SAMPLES/.test(issues)
          ? 'coverage'
          : /MOVED|UNSTABLE/.test(issues)
            ? 'movement'
            : 'accuracy';
  return {
    context,
    result,
    valid,
    reason,
    failedPoints,
    observation: {
      recordedAt: new Date(now).toISOString(),
      points: takes.length,
      frames: takes.reduce((sum, t) => sum + t.samples.length / sides.length, 0),
    },
  };
}
export function mapperFor(
  check: Check,
  context: CalibrationContext,
  checked: boolean,
): CalibrationMapper | null {
  const time = Date.now();
  const age = time - Date.parse(check.observation.recordedAt);
  if (
    check.failedPoints ||
    !sameCalibrationContext(context, check.context) ||
    !Number.isFinite(age) ||
    age < 0 ||
    age > CALIBRATION_POLICY.maxAgeMs
  )
    throw Error('Calibration context changed');
  if (!checked) return null;
  if (!check.result || !calibrationUsable(check.result, context, time))
    throw Error('Mapping unavailable');
  return createCalibrationMapper(check.result, context, time);
}
