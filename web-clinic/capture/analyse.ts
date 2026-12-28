import {
  matched,
  webTrial,
  reviewable,
  measured,
  verifyTake,
  presentationGap,
} from './measurement';
import { analyseMappedTrial, coreTest, type DisplaySample } from '../../src/clinic/assessment';
import {
  extendedRows,
  hasPursuitWindow,
  relativeCoreRows,
  RECORD_MS,
  parseNpcCm,
} from '../../src/clinic/protocols';
import { median, newId } from '../../src/clinic/rules';
import { summarizeEyeSignal } from '../../src/clinic/trace';
import type { ClinicTestId, EyeTrace, NormGroup, MetricRow } from '../../src/clinic/types';
import { relativeFeature } from '../../src/camera/landmarkFrame';
import type { CalibrationMapper } from '../../src/eyetracking/calibration/calibration';
import { processTrajectory } from '../../src/signals/processing';
import { TEST_POLICY } from '../../src/tests/metrics/quality';
import type { Result } from '../records';
import {
  freshAnalysis,
  MAX_CLOCK_DRIFT_MS,
  MIN_ANALYSED_PER_SECOND,
  STALE_ANALYSIS_MS,
  type Selection,
  type Tape,
} from './liveStream';
import { readEye, selectedSides, type Check } from './calibration';

type Request = {
  tape: Tape;
  selection: Selection;
  testId: ClinicTestId;
  check: Check;
  mapper: CalibrationMapper | null;
  start: number;
  stoppedAt: number;
  display: DisplaySample[];
  group: NormGroup;
  ownerUid: string;
  patientId: string | null;
  batteryId?: string;
  facing: 'user' | 'environment' | 'unknown';
};
const neutral = (rows: MetricRow[]) => rows.map((row) => ({ ...row, flag: 'unscored' as const }));
export function noteRuler(entry: Result, value: string): Result {
  const cm = parseNpcCm(value);
  if (
    !reviewable(entry) ||
    entry.testId !== 'npc' ||
    entry.mode !== 'both' ||
    entry.quality === 'INVALID' ||
    cm === null
  )
    throw Error('Manual ruler value required.');
  const rows = entry.rows.map((r) => (r.id === 'npc' ? { ...r, value: cm.toFixed(1) } : r));
  return { ...entry, rows, npcCm: cm };
}

/** Live callers must pass the original full take. Never compute metrics on a rejected clock. */
export function analyseRecording(req: Request): Result | null {
  const proof = verifyTake(req.tape, req.start, req.stoppedAt, req.selection.mode);
  if (!proof || presentationGap(req.testId, req.display, proof.elapsedMs) === null) return null;
  const result = { ...analyseSamples(req), proof };
  return measured(result) ? result : null;
}

// Pure signal analysis used by the deterministic regression suite. Its output
// carries no capture proof and is not eligible for storage, export or scoring.
export function analyseSamples(req: Request): Result {
  return computeSamples(req, false);
}

export function analyseTrial(req: Request): Result | null {
  if (
    !Number.isFinite(req.stoppedAt) ||
    req.stoppedAt - req.start < RECORD_MS ||
    !Number.isFinite(req.start) ||
    (req.testId === 'npc' && req.selection.mode !== 'both') ||
    // The rate meter removes repeated content. The tape retains its position
    // so charts can break the trace without shortening the test.
    req.tape.frames.filter((frame) => !frame.repeated).length !== req.tape.evidence.frames ||
    !req.tape.frames.length ||
    req.tape.frames.some(
      (f) =>
        f.hint === 'MULTIPLE' ||
        f.hint === 'ORDER' ||
        (freshAnalysis(f) && !matched(f, req.selection.mode)),
    )
  )
    return null;
  const r = computeSamples(req, true);
  r.trial = 'web-v1';
  r.quality = 'RECORDED';
  if (r.evidence.result === 'candidate') r.evidence = { ...r.evidence, result: 'unconfirmed' };
  return webTrial(r) ? r : null;
}
function computeSamples(req: Request, trial: boolean): Result {
  const begin = performance.now();
  const { tape, selection, testId, display, group, check, start, mapper } = req;
  const width = check.context.viewportWidth;
  const mapped = !!mapper;
  if (testId === 'npc' && selection.mode !== 'both') throw Error('Two eyes required for NPC');
  if (check.failedPoints || (mapped && (!check.valid || selection.mode !== 'both')))
    throw Error('Calibration required');
  const { frames, evidence } = tape;
  const first = frames[0];
  // Certified inputs use the mapped exposure. The PTS-only fallback belongs
  // to unverified trials and replays. It is never independent exposure evidence.
  const anchor = first ? first.receivedMs - start - first.decodedPtsUs / 1000 : 0;
  const timed = frames.map((f) => ({
    f,
    tMs: f.sensor ? f.sensor.localExposureMs - start : f.decodedPtsUs / 1000 + anchor,
  }));
  const drift = timed.some(
    ({ f, tMs }, i) =>
      !Number.isFinite(tMs) ||
      !Number.isFinite(f.receivedMs) ||
      (i > 0 &&
        (f.decodedPtsUs <= frames[i - 1].decodedPtsUs ||
          f.receivedMs < frames[i - 1].receivedMs)) ||
      Math.abs(f.receivedMs - start - tMs) > MAX_CLOCK_DRIFT_MS,
  );
  const observed = timed
    .filter((p) => p.f.eyes && p.tMs >= 0 && p.tMs < RECORD_MS)
    .map(({ f, tMs }) => {
      const arrival = f.receivedMs - start;
      const fresh = freshAnalysis(f) && arrival >= 0 && arrival < RECORD_MS;
      return { f, tMs, arrival, fresh };
    });
  // The live watchdog may fire after the ten-second take has already ended.
  // Check the leading and trailing intervals as well as the gaps between
  // analyses on both clocks. A blink on a fresh frame is handled separately
  // by the eye-signal coverage checks.
  let previousPts = 0;
  let previousArrival = 0;
  let freshCount = 0;
  let interrupted = false;
  for (const { fresh, tMs, arrival } of observed) {
    if (!fresh) continue;
    if (tMs - previousPts > STALE_ANALYSIS_MS || arrival - previousArrival > STALE_ANALYSIS_MS)
      interrupted = true;
    previousPts = tMs;
    previousArrival = arrival;
    freshCount++;
  }
  if (RECORD_MS - Math.min(previousPts, previousArrival) > STALE_ANALYSIS_MS) interrupted = true;
  const latencies = observed.flatMap(({ f }) => f.latencyMs ?? []).sort((a, b) => a - b);
  const traces = selectedSides(selection.mode).map((eyeSide) => {
    const samples = observed.map(({ f, tMs, fresh }, frameIndex) => {
      const eye = readEye(f, eyeSide);
      const measured = !fresh
        ? null
        : mapper
          ? mapper(eye)
          : relativeFeature(eye, selection.inputMirrored);
      return {
        eyeSide,
        frameIndex,
        decodedPtsUs: Math.round(tMs * 1000),
        x: measured?.x ?? null,
        y: measured?.y ?? null,
        confidence: measured
          ? 'confidence' in measured
            ? Number(measured.confidence)
            : eye.confidence
          : 0,
      };
    });
    return { eyeSide, samples };
  });
  const mappedCore = mapped && coreTest(testId);
  const eyes: EyeTrace[] = traces.map(({ eyeSide, samples }) => {
    if (mappedCore)
      return {
        eyeSide,
        points: samples.map((s) => ({ x: s.x, y: s.y, tMs: s.decodedPtsUs / 1000 })),
      };
    const data = processTrajectory(samples, {
      coordinateSpace: mapped ? 'screen-normalized' : 'eye-roi-normalized',
    });
    return {
      eyeSide,
      points: data.samples.map((s) => ({
        tMs: s.raw.decodedPtsUs! / 1000,
        x: trial && s.raw.x === null ? null : s.processedX,
        y: trial && s.raw.y === null ? null : s.processedY,
      })),
    };
  });
  const signal = summarizeEyeSignal(eyes);
  const gaps = display.map((p, i) => p.tMs - (i ? display[i - 1].tMs : 0));
  // The callback ending the trial can itself be delayed. Keep that gap
  // even though the ten-second sample window must never be extended.
  const lastDisplay = display.at(-1)?.tMs ?? 0;
  gaps.push(RECORD_MS - lastDisplay, req.stoppedAt - start - lastDisplay);
  const maxDisplayGapMs = Math.max(...gaps);
  const tooLittle = eyes.some((eye) => {
    const available = summarizeEyeSignal([eye]);
    return (
      available.observedMs < TEST_POLICY.minTemporalCoverage * RECORD_MS ||
      available.observedFrames < Math.max(8, TEST_POLICY.minCoverage * observed.length)
    );
  });
  let invalidReason: NonNullable<Result['capture']>['invalidReason'];
  if (trial && presentationGap(testId, display, req.stoppedAt - start) === null)
    invalidReason = 'display';
  else if (drift) invalidReason = 'clock';
  else if (
    gaps.some((ms) => !Number.isFinite(ms) || ms < 0) ||
    maxDisplayGapMs > TEST_POLICY.maxPresentationGapMs
  )
    invalidReason = 'display';
  else if (interrupted) invalidReason = 'interruption';
  else if (!trial && freshCount * 1000 < MIN_ANALYSED_PER_SECOND * RECORD_MS)
    invalidReason = 'slow';
  else if (tooLittle) invalidReason = mapped ? 'calibration' : 'signal';
  else if (!mapped && testId === 'smooth-pursuit' && !hasPursuitWindow(eyes))
    invalidReason = 'fragmented';
  let rows: MetricRow[] = [];
  let trace = eyes;
  let quality: Result['quality'] = 'RECORDED';
  if (!invalidReason) {
    if (coreTest(testId) && mapper) {
      const trial = analyseMappedTrial(
        { testId, source: 'browser-camera', eyes, group, display, width, cm: null },
        check.result?.id ?? '',
        (side, i) => traces.find((t) => t.eyeSide === side)?.samples[i]?.confidence ?? 0,
      );
      if (trial.quality === 'INVALID') invalidReason = 'signal';
      trace = trial.trace;
      quality = trial.quality;
      rows = trial.rows;
    } else {
      const changes = display.filter((f, i) => {
        const p = display[i - 1];
        return !p || p.x !== f.x || p.y !== f.y || p.stripe !== f.stripe;
      });
      rows = coreTest(testId)
        ? relativeCoreRows(testId, eyes, display)
        : extendedRows(
            testId,
            eyes,
            group,
            { cm: null, breakMs: null, recoveryMs: null },
            mapped,
            changes,
            width,
          );
    }
  }
  if (trial && !invalidReason && !rows.length) invalidReason = 'signal';
  const sameImages = frames.filter((f) => f.repeated).length;
  const fpsEligible =
    evidence.result === 'candidate' &&
    !sameImages &&
    evidence.path === 'track-processor' &&
    freshCount === frames.length;
  if (invalidReason) quality = 'INVALID';
  else if (
    !fpsEligible ||
    signal.observedMs < RECORD_MS * TEST_POLICY.goodTemporalCoverage ||
    !mapped
  )
    quality = 'POOR_DATA';
  // Never convert an unverified recording into a red/green clinical flag.
  // No face mesh, landmark pixels, camera identifier, video or calibration is saved.
  return {
    id: newId(),
    testId,
    patientId: req.patientId,
    ownerUid: req.ownerUid,
    batteryId: req.batteryId,
    source: 'browser-camera',
    mode: selection.mode,
    quality,
    mapping: mapped ? 'checked' : 'relative',
    createdAt: new Date().toISOString(),
    normGroup: group,
    fps: evidence.received,
    deviceModel: 'Browser',
    durationMs: RECORD_MS,
    trace: trial ? eyes : trace,
    signal: summarizeEyeSignal(trial ? eyes : trace),
    rows: invalidReason ? [] : neutral(rows),
    display: mapped ? display : undefined,
    clinicianNote: '',
    npcCm: null,
    calibration: check.observation,
    analysedFrames: freshCount,
    processingMs: performance.now() - begin,
    evidence:
      evidence.result === 'candidate' && !fpsEligible
        ? { ...evidence, result: 'unconfirmed' }
        : evidence,
    capture: {
      width: check.context.width,
      height: check.context.height,
      facing: req.facing,
      medianLatencyMs: median(latencies),
      p95LatencyMs: latencies[Math.ceil(0.95 * latencies.length) - 1] ?? null,
      sameImages,
      displayFrames: display.length,
      maxDisplayGapMs,
      dropped: Math.max(0, frames.length - observed.length),
      invalidReason,
    },
  };
}
