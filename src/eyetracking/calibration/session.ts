import {
  CALIBRATION_POLICY as policy,
  calibrationUsable,
  createCalibrationMapper,
  gazeFeature,
  inspectHold,
  median,
  roiCompatible,
  sameCalibrationContext,
  validHold,
} from './calibration';
import { CALIBRATION_TARGETS } from './protocol';
import type {
  CalibrationContext,
  CalibrationResult,
  CalibrationTake,
  EyeObservation,
} from './types';

// Centre and two non-collinear, held-out positions. Never feed these samples back into fitting.
export const CHECK_INDICES = [4, 9, 10] as const;
export const CHECK_TARGETS = CHECK_INDICES.map((i) => CALIBRATION_TARGETS[i]);
export const SESSION_RESERVE_MS = 10_000;
export function withinSession(created: number, now: number, reserve = SESSION_RESERVE_MS) {
  return (
    Number.isFinite(created) &&
    Number.isFinite(now) &&
    now >= created &&
    reserve >= 0 &&
    now - created + reserve <= policy.maxAgeMs
  );
}
export function canReuse(
  result: CalibrationResult | null | undefined,
  context: CalibrationContext,
  now: number,
) {
  return (
    !!result && withinSession(result.createdAtMs, now) && calibrationUsable(result, context, now)
  );
}

export type FaceBox = EyeObservation['roi'];
export function sameFraming(face: FaceBox | null | undefined, reference: FaceBox) {
  return !!face && roiCompatible(face, reference);
}

// Only consecutive unique, measured observations of the chosen side count.
// Gaps in a moving stimulus are never spliced. This check is for stationary dots only.
export function directSamples(take: CalibrationTake, side: 'left' | 'right') {
  let time = -1,
    frame = -1;
  const samples: EyeObservation[] = [];
  for (const s of take.samples) {
    if (s.eyeSide !== side) continue;
    if (
      s.decodedPtsUs === null ||
      !Number.isFinite(s.decodedPtsUs) ||
      s.decodedPtsUs <= time ||
      !Number.isSafeInteger(s.frameIndex) ||
      s.frameIndex <= frame
    )
      return [];
    time = s.decodedPtsUs;
    frame = s.frameIndex;
    if (!s.estimated && s.confidence >= policy.minConfidence && s.confidence <= 1 && gazeFeature(s))
      samples.push(s);
  }
  return samples;
}

export function enoughSpan(good: EyeObservation[], minimum: number) {
  return (
    good.length >= minimum &&
    good[good.length - 1].decodedPtsUs! - good[0].decodedPtsUs! >= policy.minSpanUs
  );
}

// Classify acquisition quality only. A held-out target's numerical error
// must never influence which frames or which take we keep.
export function assessDot(take: CalibrationTake, sides: readonly ('left' | 'right')[]) {
  if (!validHold(take) || !sides.length) return 'clock';
  let limited = false;
  for (const side of sides) {
    const { quality, accepted } = inspectHold(take, side);
    if (quality.reasons.some((reason) => reason.includes('PTS'))) return 'clock';
    const good = directSamples(take, side);
    if (!enoughSpan(good, 3) || quality.reasons.includes('HEAD_OR_ROI_MOVED')) return 'retry';
    // Require support at both ends as well as inside the stationary window.
    // Compare media PTS with media PTS, never with wall time.
    const samples = take.samples.filter((s) => s.eyeSide === side);
    if (
      good[0].decodedPtsUs! - samples[0].decodedPtsUs! > 350_000 ||
      samples.at(-1)!.decodedPtsUs! - good.at(-1)!.decodedPtsUs! > 350_000 ||
      good.some((s, i) => i > 0 && s.decodedPtsUs! - good[i - 1].decodedPtsUs! > 350_000)
    )
      return 'retry';
    if (quality.reasons.length || !accepted.length) limited = true;
  }
  return limited ? 'limited' : 'complete';
}

// A previously accepted map can only be vetoed by this check. Do not refit,
// extend its lifetime, or replace an original observation with three dots.
export function validateQuickCheck(
  result: CalibrationResult,
  context: CalibrationContext,
  takes: CalibrationTake[],
  now: number,
) {
  if (!canReuse(result, context, now) || takes.length !== CHECK_TARGETS.length) return false;
  const map = createCalibrationMapper(result, context, now);
  return takes.every((take, i) => {
    const { target } = take,
      expected = CHECK_TARGETS[i];
    if (
      !take.completed ||
      target.id !== expected.id ||
      target.x !== expected.x ||
      target.y !== expected.y ||
      target.role !== expected.role ||
      assessDot(take, ['left', 'right']) !== 'complete' ||
      (i > 0 && take.recordStartNativeUs <= takes[i - 1].recordEndNativeUs)
    )
      return false;
    return (['left', 'right'] as const).every((side) => {
      const total = take.samples.filter((s) => s.eyeSide === side).length;
      const good: EyeObservation[] = [];
      const errors: number[] = [];
      for (const s of directSamples(take, side)) {
        const p = map(s);
        if (!p) continue;
        good.push(s);
        errors.push(Math.hypot(p.x - target.x, p.y - target.y));
      }
      if (
        !enoughSpan(good, policy.minSamples) ||
        good.length / total < policy.minCoverage ||
        good.at(-1)!.decodedPtsUs! - good[0].decodedPtsUs! >
          take.recordEndNativeUs - take.recordStartNativeUs + 100_000
      )
        return false;
      const rms = Math.sqrt(errors.reduce((sum, e) => sum + e * e, 0) / errors.length);
      const p95 = errors.sort((a, b) => a - b)[Math.ceil(0.95 * errors.length) - 1];
      return (
        rms <= policy.maxValidationFrameRmse &&
        p95 <= policy.maxValidationFrameP95Error &&
        median(errors) <= policy.maxValidationRmse
      );
    });
  });
}

// The active native camera is checked separately against the selected mode.
// Neither a relative take nor a retake may outlive the original alignment.
export function permitsSessionTake(
  original: CalibrationContext | undefined,
  current: CalibrationContext,
  started: number | undefined,
  model: CalibrationResult | null,
  now: number,
) {
  return (
    !!original &&
    started !== undefined &&
    sameCalibrationContext(original, current) &&
    withinSession(started, now) &&
    (!model || (model.createdAtMs === started && canReuse(model, current, now)))
  );
}
