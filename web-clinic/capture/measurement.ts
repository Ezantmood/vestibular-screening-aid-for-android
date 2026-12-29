import { stimulusAt, type DisplaySample } from '../../src/clinic/assessment';
import { metricFitsMapping, protocolRows } from '../../src/clinic/rules';
import { BATTERY, type ClinicTestId } from '../../src/clinic/types';

import type { EyeMode } from '../../src/camera/landmarkFrame';
import {
  auditCapture,
  continuousFrames,
  MAX_CLOCK_DRIFT_MS,
  MAX_FRAME_INTERVAL_MS,
  meetsTarget,
  validSensor,
} from '../../src/camera/frameAudit';
import {
  FrameRateMeter,
  WEB_CAMERA_TARGET_FPS as TARGET,
  type CameraEvidence,
} from '../../src/camera/frameRate';
import { hasPairedEyes, summarizeEyeSignal } from '../../src/clinic/trace';
import { hasPursuitWindow, RECORD_MS } from '../../src/clinic/protocols';
import { TEST_POLICY } from '../../src/tests/metrics/quality';
import type { Result } from '../records';
import type { Visit, Tape } from './liveStream';

export const STALE_ANALYSIS_MS = 400;
export function freshAnalysis(frame: Visit) {
  return (
    !!frame.eyes &&
    !frame.repeated &&
    frame.hint !== 'STALE' &&
    frame.latencyMs !== undefined &&
    frame.latencyMs >= 0 &&
    frame.latencyMs <= STALE_ANALYSIS_MS
  );
}

export function matched(frame: Visit, mode: EyeMode = 'both') {
  const sides = mode === 'both' ? ['left', 'right'] : [mode];
  return (
    freshAnalysis(frame) &&
    frame.repeated === false &&
    !!frame.hint &&
    frame.hint !== 'MULTIPLE' &&
    frame.hint !== 'ORDER' &&
    frame.eyes?.length === sides.length &&
    frame.eyes.every(
      (eye, index) =>
        eye.eyeSide === sides[index] &&
        !eye.estimated &&
        eye.frameIndex === frame.frameIndex &&
        eye.decodedPtsUs === frame.decodedPtsUs,
    )
  );
}

// Called at completion BEFORE generating metric rows, including manual NPC.
// A 'candidate' is necessary but is never a transferable source attestation.
export function verifyTake(
  { frames, evidence }: Tape,
  start: number,
  stoppedAt: number,
  mode: EyeMode = 'both',
) {
  if (!frames.every((f) => matched(f, mode))) return null;
  return auditCapture(frames, evidence, start, RECORD_MS, stoppedAt);
}

export type Readiness = 'checking' | 'below-target' | 'unconfirmed' | 'analysis' | 'verified';

// Bounded preflight, independent of the lifetime counters shown in Diagnostics.
// No image, track ID or raw face data ever leaves this capture session.
export class Preflight {
  private history: Visit[] = [];
  get latest() {
    return this.history.at(-1);
  }
  reset() {
    this.history = [];
  }
  add(frame: Visit) {
    const last = this.history.at(-1);
    if (!validSensor(frame)) {
      this.reset();
      return;
    }
    if (last && !continuousFrames(last, frame)) this.reset();
    this.history.push(frame);
    while (this.history.length > 1 && frame.receivedMs - this.history[0].receivedMs > 3600)
      this.history.shift();
  }
  status(e: CameraEvidence, now: number, mode: EyeMode = 'both'): Readiness {
    if (e.elapsedMs < 3100) return 'checking';
    if (e.result === 'below-target') return 'below-target';
    if (!meetsTarget(e) || !this.history.length) return 'unconfirmed';
    const frames = this.history;
    const first = frames[0],
      last = frames[frames.length - 1];
    if (!first.sensor || now - last.receivedMs > MAX_FRAME_INTERVAL_MS || last.receivedMs > now)
      return 'unconfirmed';
    // Allow only a still-in-flight suffix. An unanalysed frame followed
    // by a completed one was dropped, not pending.
    let complete = frames.length;
    while (complete && frames[complete - 1].latencyMs === undefined) complete--;
    if (!complete || now - frames[complete - 1].receivedMs > STALE_ANALYSIS_MS) return 'analysis';
    const ready = frames.slice(0, complete);
    if (!ready.every((f) => matched(f, mode))) return 'analysis';
    const tail = ready[complete - 1];
    // Use the next arrival as the exclusive end, or the current clock.
    const end = frames[complete]?.receivedMs ?? now;
    const begin = first.sensor.localExposureMs;
    if (end - begin < 3100 || end <= tail.receivedMs) return 'checking';
    const meter = new FrameRateMeter();
    for (const f of ready) if (!meter.add(f.decodedPtsUs, f.receivedMs)) return 'unconfirmed';
    const candidate = meter.report(e.path, e.configured, end);
    return auditCapture(ready, candidate, begin, end - begin, end) ? 'verified' : 'unconfirmed';
  }
}

export function presentationGap(id: ClinicTestId, display: DisplaySample[], elapsed: number) {
  if (
    ![...BATTERY, 'npc'].includes(id) ||
    !Array.isArray(display) ||
    !display.length ||
    !Number.isFinite(elapsed) ||
    elapsed < RECORD_MS
  )
    return null;
  let last = -1,
    requested = -1,
    max = 0;
  for (const f of display) {
    const time = f?.requestedMs ?? f?.tMs;
    if (
      !f ||
      !Number.isFinite(f.tMs) ||
      !Number.isFinite(time) ||
      time < 0 ||
      time <= requested ||
      time > f.tMs ||
      f.tMs <= last ||
      f.tMs >= RECORD_MS ||
      f.tMs - time > TEST_POLICY.maxPresentationGapMs
    )
      return null;
    const position = stimulusAt(id, time);
    if (f.x !== position.x || f.y !== position.y || f.stripe !== position.stripe) return null;
    max = Math.max(max, f.tMs - Math.max(0, last));
    last = f.tMs;
    requested = time;
  }
  max = Math.max(max, elapsed - last);
  return max <= TEST_POLICY.maxPresentationGapMs ? max : null;
}

// Do not accept labels for the opposite eye or substitute angular units for
// viewport and relative measurements in a new result, history or report.
function validRows({ testId, rows, normGroup, mapping }: Result) {
  if (
    ![...BATTERY, 'npc'].includes(testId) ||
    (normGroup !== 'adult' && normGroup !== 'older-adult')
  )
    return false;
  const aligned = mapping === 'checked';
  const required = new Map<string, string>();
  const optional = new Map<string, string>();
  const relative = new Set<string>();
  if (testId === 'smooth-pursuit' || testId === 'horizontal-saccades') {
    if (aligned) {
      for (const side of ['left', 'right']) {
        if (testId === 'smooth-pursuit') {
          required.set('gain-' + side, 'ratio');
          required.set('catch-' + side, 'count');
        } else {
          required.set('lat-' + side, 'ms');
          required.set('acc-' + side, 'ratio');
          required.set('vel-' + side, 'viewport/s');
        }
      }
    } else {
      if (testId === 'smooth-pursuit') required.set('relative-follow', 'ratio');
      else {
        required.set('relative-latency', 'ms');
        required.set('relative-peak', 'eye-width/s');
        required.set('relative-steps', 'count');
      }
      for (const key of required.keys()) if (key !== 'relative-latency') relative.add(key);
    }
  } else {
    const spec = protocolRows(testId, normGroup, {
      velocityUnit: aligned ? 'viewport/s' : 'eye-region/s',
    });
    for (const row of spec) required.set(row.id, row.unit);
    if (testId === 'anti-saccade') optional.set('anti-support', 'count');
    if (!aligned && testId === 'okn') {
      optional.set('okn-left', 'eye-region/s');
      optional.set('okn-right', 'eye-region/s');
    }
    for (const key of optional.keys()) relative.add(key);
  }
  for (const row of rows) {
    if (
      !row ||
      row.flag !== 'unscored' ||
      typeof row.value !== 'string' ||
      typeof row.label !== 'string' ||
      !metricFitsMapping(row, aligned) ||
      (!required.has(row.id) && !optional.has(row.id)) ||
      row.unit !== (required.get(row.id) ?? optional.get(row.id)) ||
      row.source !==
        (relative.has(row.id)
          ? 'relative'
          : row.id === 'relative-latency'
            ? 'estimated'
            : undefined)
    )
      return false;
    if (
      aligned &&
      (testId === 'smooth-pursuit' || testId === 'horizontal-saccades') &&
      !row.label.endsWith('(' + row.id.split('-').pop() + ')')
    )
      return false;
    if (row.value !== '—') {
      if (row.id === 'direction') {
        if (!['left', 'right', 'up', 'down'].includes(row.value)) return false;
      } else if (
        !/^-?\d+(\.\d+)?$/.test(row.value) ||
        !Number.isFinite(Number(row.value)) ||
        (row.unit === 'count' &&
          (!Number.isSafeInteger(Number(row.value)) || Number(row.value) < 0))
      )
        return false;
    }
    required.delete(row.id);
    optional.delete(row.id);
  }
  return required.size === 0;
}

function consistentSignal(r: Result) {
  const { mode, trace, analysedFrames: count, calibration, signal, capture, display } = r;
  if (
    !capture ||
    !calibration ||
    !signal ||
    !Array.isArray(trace) ||
    !Array.isArray(r.rows) ||
    !r.rows.length ||
    !validRows(r) ||
    !['GOOD_DATA', 'POOR_DATA', 'RECORDED'].includes(r.quality) ||
    !['both', 'left', 'right'].includes(mode) ||
    !['checked', 'relative'].includes(r.mapping) ||
    ![9, 14].includes(calibration.points) ||
    !Number.isFinite(Date.parse(calibration.recordedAt)) ||
    !Number.isSafeInteger(calibration.frames) ||
    calibration.frames < 27 ||
    !Number.isSafeInteger(capture.width) ||
    !Number.isSafeInteger(capture.height) ||
    capture.width < 1 ||
    capture.height < 1 ||
    capture.medianLatencyMs === null ||
    capture.p95LatencyMs === null ||
    !Number.isFinite(capture.medianLatencyMs) ||
    capture.medianLatencyMs < 0 ||
    !Number.isFinite(capture.p95LatencyMs) ||
    capture.p95LatencyMs < capture.medianLatencyMs ||
    capture.p95LatencyMs > STALE_ANALYSIS_MS ||
    (r.mapping === 'checked' && (calibration.points !== 14 || mode !== 'both' || !display)) ||
    (r.mapping === 'relative' && r.quality !== 'POOR_DATA') ||
    trace.length !== (mode === 'both' ? 2 : 1)
  )
    return false;
  if (
    display &&
    (!r.proof ||
      display.length !== capture.displayFrames ||
      presentationGap(r.testId, display, r.proof.elapsedMs) !== capture.maxDisplayGapMs)
  )
    return false;
  if (r.mapping === 'relative' && r.testId === 'smooth-pursuit' && !hasPursuitWindow(trace))
    return false;
  for (let side = 0; side < trace.length; side++) {
    const t = trace[side];
    if (
      t.eyeSide !== (mode === 'both' ? (side ? 'right' : 'left') : mode) ||
      !Array.isArray(t.points) ||
      t.points.length !== count
    )
      return false;
    let previous = -1;
    for (let i = 0; i < count; i++) {
      const { x, y, tMs } = t.points[i];
      if (
        !Number.isFinite(tMs) ||
        tMs < 0 ||
        tMs >= RECORD_MS ||
        tMs <= previous ||
        (side && tMs !== trace[0].points[i].tMs) ||
        (x === null) !== (y === null) ||
        (x !== null && (!Number.isFinite(x) || !Number.isFinite(y)))
      )
        return false;
      previous = tMs;
    }
    const eye = summarizeEyeSignal([t]);
    if (
      eye.observedFrames < count * TEST_POLICY.minCoverage ||
      eye.observedMs < RECORD_MS * TEST_POLICY.minTemporalCoverage
    )
      return false;
  }
  const summary = summarizeEyeSignal(trace);
  if (summary.observedFrames !== signal.observedFrames || summary.observedMs !== signal.observedMs)
    return false;
  if (r.testId !== 'npc') return r.npcCm === null;
  const ruler = r.rows.filter((m) => m.id === 'npc');
  return (
    mode === 'both' &&
    !r.batteryId &&
    ruler.length === 1 &&
    ruler[0].unit === 'cm' &&
    (r.npcCm === null
      ? ruler[0].value === '—'
      : Number.isFinite(r.npcCm) &&
        r.npcCm >= 0 &&
        r.npcCm <= 40 &&
        ruler[0].value === r.npcCm.toFixed(1))
  );
}

// Separate from legacy schema validation: older vaults must remain readable.
// Only summaries produced by the complete frame audit may be written or exported.
export function measured(r: Result) {
  if (r.trial !== undefined) return false;
  const p = r.proof,
    e = r.evidence,
    c = r.capture;
  if (
    !p ||
    !e ||
    !c ||
    !meetsTarget(e) ||
    p.version !== 1 ||
    r.source !== 'browser-camera' ||
    r.durationMs !== RECORD_MS ||
    r.fps !== e.received ||
    r.quality === 'INVALID' ||
    c.invalidReason ||
    c.sameImages !== 0 ||
    c.dropped !== 0 ||
    !Number.isFinite(c.maxDisplayGapMs) ||
    c.maxDisplayGapMs < 0 ||
    c.maxDisplayGapMs > TEST_POLICY.maxPresentationGapMs ||
    !Number.isSafeInteger(c.displayFrames) ||
    c.displayFrames < 1 ||
    r.analysedFrames !== e.frames ||
    e.frames !== p.frames ||
    p.frames * 1000 < RECORD_MS * TARGET ||
    !Number.isSafeInteger(p.minimumInSecond) ||
    p.minimumInSecond < TARGET ||
    p.minimumInSecond * 10 > p.frames ||
    !Number.isFinite(p.elapsedMs) ||
    p.elapsedMs < RECORD_MS ||
    p.elapsedMs < e.elapsedMs ||
    p.elapsedMs - e.elapsedMs > MAX_FRAME_INTERVAL_MS ||
    p.elapsedMs > RECORD_MS + MAX_FRAME_INTERVAL_MS ||
    p.wallHz !== e.received ||
    p.mediaHz !== e.mediaCadence ||
    p.wallHz !== ((p.frames - 1) * 1000) / e.elapsedMs ||
    !Number.isFinite(p.sensorHz) ||
    p.sensorHz < TARGET ||
    !Number.isFinite(p.largestGapMs) ||
    p.largestGapMs < e.longestGapMs ||
    p.largestGapMs > MAX_FRAME_INTERVAL_MS ||
    !Number.isFinite(p.maxClockErrorMs) ||
    p.maxClockErrorMs < 0 ||
    p.maxClockErrorMs > MAX_CLOCK_DRIFT_MS
  )
    return false;
  return consistentSignal(r);
}

// A separately typed, unscored camera trial. Legacy rows have no trial
// discriminator and must never gain write/export privileges on upgrade.
export function webTrial(r: Result) {
  const e = r.evidence,
    c = r.capture;
  if (
    r.trial !== 'web-v1' ||
    r.proof !== undefined ||
    r.source !== 'browser-camera' ||
    r.ownerUid === 'simulation' ||
    !r.ownerUid ||
    !r.id ||
    !e ||
    !c ||
    !r.calibration ||
    ![9, 14].includes(r.calibration.points) ||
    (r.mapping === 'checked' && (r.calibration.points !== 14 || r.mode !== 'both')) ||
    !Number.isFinite(Date.parse(r.createdAt)) ||
    r.durationMs !== RECORD_MS ||
    r.quality !== 'RECORDED' ||
    !['relative', 'checked'].includes(r.mapping) ||
    !['both', 'left', 'right'].includes(r.mode) ||
    ![...BATTERY, 'npc'].includes(r.testId) ||
    !Number.isSafeInteger(e.frames) ||
    e.frames < 2 ||
    e.requested !== TARGET ||
    !['below-target', 'unconfirmed'].includes(e.result) ||
    !['track-processor', 'video-presentation'].includes(e.path) ||
    !Number.isFinite(e.elapsedMs) ||
    e.elapsedMs <= 0 ||
    !Number.isFinite(e.received) ||
    r.fps !== e.received ||
    e.received !== ((e.frames - 1) * 1000) / e.elapsedMs ||
    !Number.isSafeInteger(r.analysedFrames) ||
    r.analysedFrames < 1 ||
    r.analysedFrames > e.frames ||
    !Array.isArray(r.trace) ||
    !Array.isArray(r.rows) ||
    !r.signal ||
    !Number.isSafeInteger(r.calibration.frames) ||
    r.calibration.frames < 1 ||
    !Number.isFinite(Date.parse(r.calibration.recordedAt)) ||
    !Number.isSafeInteger(r.signal.observedFrames) ||
    r.signal.observedFrames < 1 ||
    !['user', 'environment', 'unknown'].includes(c.facing) ||
    ![c.width, c.height].every((n) => Number.isSafeInteger(n) && n > 0) ||
    ![c.dropped, c.sameImages, e.duplicates].every((n) => Number.isSafeInteger(n) && n >= 0) ||
    c.sameImages > e.duplicates ||
    c.dropped > e.frames + c.sameImages ||
    (c.invalidReason !== undefined &&
      !['signal', 'clock', 'display', 'calibration', 'slow', 'interruption', 'fragmented'].includes(
        c.invalidReason,
      )) ||
    r.trace.length !== (r.mode === 'both' ? 2 : 1) ||
    (c.invalidReason ? r.rows.length !== 0 : !validRows(r))
  )
    return false;
  for (const [i, eye] of r.trace.entries()) {
    if (
      eye.eyeSide !== (r.mode === 'both' ? (i === 0 ? 'left' : 'right') : r.mode) ||
      !Array.isArray(eye.points)
    )
      return false;
    if (
      eye.points.length !== e.frames + c.sameImages - c.dropped ||
      (i > 0 && eye.points.some((p, j) => p.tMs !== r.trace[0].points[j]?.tMs))
    )
      return false;
    let last = -1;
    for (const point of eye.points) {
      if (!point || (point.x === null) !== (point.y === null)) return false;
      if (
        !Number.isFinite(point.tMs) ||
        point.tMs < 0 ||
        point.tMs <= last ||
        point.tMs >= RECORD_MS ||
        (point.x !== null && !Number.isFinite(point.x)) ||
        (point.y !== null && !Number.isFinite(point.y))
      )
        return false;
      last = point.tMs;
    }
  }
  const signal = summarizeEyeSignal(r.trace);
  if (
    signal.observedFrames !== r.signal.observedFrames ||
    signal.observedMs !== r.signal.observedMs
  )
    return false;
  if (signal.observedFrames > r.analysedFrames) return false;
  if (r.testId !== 'npc') return r.npcCm === null;
  return (
    r.mode === 'both' &&
    hasPairedEyes(r.trace) &&
    !r.batteryId &&
    (r.npcCm === null ||
      (Number.isFinite(r.npcCm) &&
        r.npcCm >= 0 &&
        r.npcCm <= 40 &&
        (c.invalidReason !== undefined ||
          r.rows.find((x) => x.id === 'npc')?.value === r.npcCm.toFixed(1))))
  );
}

export function reviewable(r: Result) {
  return r.trial === undefined ? measured(r) : webTrial(r);
}
