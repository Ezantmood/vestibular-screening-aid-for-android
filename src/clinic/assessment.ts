import { processTrajectory } from '../signals/processing';
import { analyzeEyeTest } from '../tests/metrics/analysis';
import { TEST_POLICY } from '../tests/metrics/quality';
import {
  beginStimulus,
  defaultStimulus,
  finishStimulus,
  recordPresentation,
  targetAt,
} from '../tests/stimulus/engine';
import type { MvpTestId } from '../tests/types';
import { RECORD_MS, positionAt, type PresentedPosition } from './protocols';
import { rowsFromEyeTest } from './rules';
import { summarizeEyeSignal } from './trace';
import type { ClinicTestId, EyeTrace, ExamSession, NormGroup } from './types';

export type TrialSource = 'simulation' | 'android-camera' | 'browser-camera';
export type DisplaySample = PresentedPosition & { requestedMs?: number };
export interface Trial {
  source: TrialSource;
  testId: ClinicTestId;
  eyes: EyeTrace[];
  display: DisplaySample[];
  group: NormGroup;
  width: number;
  cm: number | null;
}

export type Assessment = Pick<ExamSession, 'rows' | 'quality' | 'trace'> & {
  signal: ReturnType<typeof summarizeEyeSignal>;
  display: DisplaySample[];
  source: TrialSource;
};

export function coreTest(id: ClinicTestId): id is MvpTestId {
  return id === 'smooth-pursuit' || id === 'horizontal-saccades';
}

export function stimulusAt(id: ClinicTestId, timeMs: number) {
  const ms = Math.max(0, Math.min(RECORD_MS - 0.001, timeMs));
  if (!coreTest(id)) return positionAt(id, ms);
  const { x, y } = targetAt(defaultStimulus(id), Math.round(ms * 1000))!;
  return { x, y, stripe: null, phase: 0, scale: 1 };
}

// Use the Android signal processor, per-eye quality policy and metric rules.
// A virtual clock has a known offset only for deterministic fixtures. Browsers
// report received frames, not a measured exposure-to-display time.
export function analyseMappedTrial(
  trial: Trial & { testId: MvpTestId },
  calibrationId: string,
  confidence?: (eye: EyeTrace['eyeSide'], index: number) => number,
): Assessment {
  const session = beginStimulus(defaultStimulus(trial.testId), 0);
  for (const point of trial.display) {
    const requested = Math.round((point.requestedMs ?? point.tMs) * 1000);
    const target = targetAt(session.config, requested);
    if (!target) continue;
    recordPresentation(
      session,
      { ...target, x: point.x, y: point.y },
      requested,
      Math.round(point.tMs * 1000),
    );
  }
  finishStimulus(session, RECORD_MS * 1000, false);
  const signals = trial.eyes.map(({ eyeSide, points }) => ({
    eyeSide,
    calibrated: processTrajectory(
      points.map(({ x, y, tMs }, frameIndex) => ({
        eyeSide,
        frameIndex,
        x,
        y,
        decodedPtsUs: Math.round(tMs * 1000),
        confidence:
          x === null || y === null
            ? 0
            : trial.source === 'simulation'
              ? 1
              : (confidence?.(eyeSide, frameIndex) ?? 0),
      })),
      { coordinateSpace: 'screen-normalized' },
    ),
  }));
  const virtual = trial.source === 'simulation';
  const result = analyzeEyeTest({
    session,
    bridge: { nativeMinusJsUs: 0, roundTripUs: 0 },
    anchor: {
      source: virtual ? 'measured-frame' : 'record-start-estimate',
      mediaPtsUs: 0,
      nativeElapsedUs: 0,
      uncertaintyUs: virtual ? 0 : null,
    },
    calibration: calibrationId ? { id: calibrationId } : null,
    calibrationValid: Boolean(calibrationId),
    signals,
  });
  const trace = signals.map(({ eyeSide, calibrated }) => ({
    eyeSide,
    points: calibrated.samples.map((s) => ({
      tMs: s.raw.decodedPtsUs! / 1000,
      x: s.processedX,
      y: s.processedY,
    })),
  }));
  const signal = summarizeEyeSignal(trace);
  const quality =
    signal.observedMs < RECORD_MS * TEST_POLICY.minTemporalCoverage ? 'INVALID' : result.status;
  return {
    quality,
    signal,
    trace,
    source: trial.source,
    display: trial.display,
    rows: quality === 'INVALID' ? [] : rowsFromEyeTest(result, trial.group),
  };
}
