import { WEB_CAMERA_TARGET_FPS as TARGET, type CameraEvidence } from './frameRate';

// An adapter can supply this only after matching the original sensor exposure
// to this decoded frame and independently synchronising the two clocks.
// VideoFrame.timestamp, a configured rate and the display callback cannot do it.
// The in-memory identity changes on every new connection or change of lens.
export interface SensorStamp {
  readonly source: object;
  readonly sequence: number;
  readonly exposureUs: number;
  readonly localExposureMs: number;
  readonly uncertaintyMs: number;
}
export interface ClockFrame {
  frameIndex: number;
  decodedPtsUs: number;
  receivedMs: number;
  sensor?: SensorStamp;
}

export const RATE_WINDOW_MS = 3000;
export const MAX_FRAME_INTERVAL_MS = 1500 / TARGET;
export const MAX_CLOCK_DRIFT_MS = 100;

export type CaptureProof = {
  version: 1;
  sensorHz: number;
  wallHz: number;
  mediaHz: number;
  elapsedMs: number;
  minimumInSecond: number;
  largestGapMs: number;
  maxClockErrorMs: number;
  frames: number;
};

const positive = (value: number) => Number.isFinite(value) && value > 0;
export function validSensor(frame: ClockFrame): frame is ClockFrame & { sensor: SensorStamp } {
  const s = frame.sensor;
  return (
    !!s &&
    !!s.source &&
    typeof s.source === 'object' &&
    Number.isSafeInteger(s.sequence) &&
    s.sequence >= 0 &&
    Number.isSafeInteger(s.exposureUs) &&
    s.exposureUs >= 0 &&
    Number.isFinite(s.localExposureMs) &&
    s.localExposureMs >= 0 &&
    s.localExposureMs <= frame.receivedMs &&
    Number.isFinite(s.uncertaintyMs) &&
    s.uncertaintyMs >= 0 &&
    frame.receivedMs - s.localExposureMs + s.uncertaintyMs <= MAX_CLOCK_DRIFT_MS &&
    Number.isSafeInteger(frame.decodedPtsUs) &&
    frame.decodedPtsUs >= 0 &&
    Number.isFinite(frame.receivedMs) &&
    frame.receivedMs >= 0 &&
    Number.isSafeInteger(frame.frameIndex) &&
    frame.frameIndex >= 0
  );
}

// All clocks are checked independently. Never backfill an absent exposure
// with the time the main thread happened to receive the frame.
export function continuousFrames(previous: ClockFrame, next: ClockFrame) {
  if (!validSensor(previous) || !validSensor(next)) return false;
  if (
    previous.sensor.source !== next.sensor.source ||
    previous.sensor.sequence + 1 !== next.sensor.sequence ||
    previous.frameIndex + 1 !== next.frameIndex
  )
    return false;
  const deltas = [
    next.receivedMs - previous.receivedMs,
    (next.decodedPtsUs - previous.decodedPtsUs) / 1000,
    (next.sensor.exposureUs - previous.sensor.exposureUs) / 1000,
    next.sensor.localExposureMs - previous.sensor.localExposureMs,
  ];
  return deltas.every((dt) => positive(dt) && dt <= MAX_FRAME_INTERVAL_MS);
}

// Minimum number of arrivals in ANY one-second half-open interval.
// The count can only fall when a left edge passes an existing sample.
// Include the very first and very last window, even if callbacks stopped.
export function minimumSecond(times: readonly number[], start: number, end: number, span = 1000) {
  if (
    !Number.isFinite(start) ||
    !Number.isFinite(end) ||
    !Number.isFinite(span) ||
    span <= 0 ||
    end - start < span ||
    !times.length
  )
    return 0;
  let right = 0;
  while (right < times.length && times[right] < start + span) right++;
  let min = right;
  for (let i = 0; i < times.length; i++) {
    const t = times[i];
    if (!Number.isFinite(t) || t < start || t >= end || (i && t <= times[i - 1])) return 0;
    if (t >= end - span) continue;
    while (right < times.length && times[right] <= t + span) right++;
    min = Math.min(min, right - i - 1);
  }
  return min;
}

export function meetsTarget(e: CameraEvidence) {
  return (
    e.result === 'candidate' &&
    e.path === 'track-processor' &&
    e.requested === TARGET &&
    Number.isFinite(e.received) &&
    (e.received ?? 0) >= TARGET &&
    Number.isFinite(e.mediaCadence) &&
    (e.mediaCadence ?? 0) >= TARGET &&
    Number.isFinite(e.elapsedMs) &&
    e.elapsedMs >= RATE_WINDOW_MS &&
    Number.isSafeInteger(e.frames) &&
    e.frames >= (TARGET * RATE_WINDOW_MS) / 1000 &&
    e.duplicates === 0 &&
    e.gaps === 0 &&
    positive(e.longestGapMs) &&
    e.longestGapMs <= MAX_FRAME_INTERVAL_MS
  );
}

// Evaluate the declared interval, never a cropped suffix beginning with
// the first convenient camera frame. Keep the original stop-time veto too.
export function auditCapture(
  frames: readonly ClockFrame[],
  evidence: CameraEvidence,
  start: number,
  duration: number,
  stoppedAt: number,
): CaptureProof | null {
  const end = start + duration;
  if (
    !meetsTarget(evidence) ||
    !Number.isFinite(start) ||
    !Number.isFinite(duration) ||
    duration < RATE_WINDOW_MS ||
    !Number.isFinite(stoppedAt) ||
    stoppedAt < end ||
    frames.length !== evidence.frames ||
    frames.length * 1000 < duration * TARGET
  )
    return null;
  const first = frames[0],
    last = frames[frames.length - 1];
  if (
    !validSensor(first) ||
    !validSensor(last) ||
    first.receivedMs < start ||
    last.receivedMs >= end ||
    first.sensor.localExposureMs < start ||
    last.sensor.localExposureMs >= end
  )
    return null;
  const n = frames.length - 1;
  const wallSpan = stoppedAt - first.receivedMs;
  const mediaSpan = (last.decodedPtsUs - first.decodedPtsUs) / 1000;
  const sourceSpan = (last.sensor.exposureUs - first.sensor.exposureUs) / 1000;
  if (Math.min(wallSpan, mediaSpan, sourceSpan) < RATE_WINDOW_MS) return null;
  const wallHz = (n * 1000) / wallSpan;
  const mediaHz = (n * 1000) / mediaSpan;
  const sensorHz = (n * 1000) / sourceSpan;
  if (
    Math.min(wallHz, mediaHz, sensorHz) < TARGET ||
    evidence.received !== wallHz ||
    evidence.mediaCadence !== mediaHz ||
    evidence.elapsedMs !== wallSpan
  )
    return null;
  let largestGapMs = Math.max(
    first.receivedMs - start,
    stoppedAt - last.receivedMs,
    first.sensor.localExposureMs - start,
    stoppedAt - last.sensor.localExposureMs,
  );
  let maxClockErrorMs = 0;
  const arrivals: number[] = [],
    exposures: number[] = [];
  for (let i = 0; i < frames.length; i++) {
    const f = frames[i],
      prev = frames[i - 1];
    if (!validSensor(f)) return null;
    if (i) {
      if (!continuousFrames(prev, f) || !prev.sensor) return null;
      largestGapMs = Math.max(
        largestGapMs,
        f.receivedMs - prev.receivedMs,
        (f.decodedPtsUs - prev.decodedPtsUs) / 1000,
        (f.sensor.exposureUs - prev.sensor.exposureUs) / 1000,
        f.sensor.localExposureMs - prev.sensor.localExposureMs,
      );
    }
    const mediaTime = (f.decodedPtsUs - first.decodedPtsUs) / 1000;
    const sensorTime = (f.sensor.exposureUs - first.sensor.exposureUs) / 1000;
    maxClockErrorMs = Math.max(
      maxClockErrorMs,
      Math.abs(f.receivedMs - first.receivedMs - mediaTime),
      Math.abs(sensorTime - mediaTime),
      Math.abs(f.sensor.localExposureMs - first.sensor.localExposureMs - sensorTime) +
        f.sensor.uncertaintyMs,
      f.receivedMs - f.sensor.localExposureMs + f.sensor.uncertaintyMs,
    );
    arrivals.push(f.receivedMs);
    exposures.push(f.sensor.localExposureMs);
  }
  if (largestGapMs > MAX_FRAME_INTERVAL_MS || maxClockErrorMs > MAX_CLOCK_DRIFT_MS) return null;
  const minimumInSecond = Math.min(
    minimumSecond(arrivals, start, end),
    minimumSecond(exposures, start, end),
  );
  if (minimumInSecond < TARGET) return null;
  return {
    version: 1,
    sensorHz,
    wallHz,
    mediaHz,
    minimumInSecond,
    largestGapMs,
    maxClockErrorMs,
    elapsedMs: stoppedAt - start,
    frames: frames.length,
  };
}
