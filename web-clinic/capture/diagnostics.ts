import type { StageTime } from './framePixels';
import { FrameRateMeter, type CapturePath } from '../../src/camera/frameRate';
import { minimumSecond } from '../../src/camera/frameAudit';
import { RECORD_MS } from '../../src/clinic/protocols';

type Mode = 'input' | 'tracking';
type Counter = {
  start: number;
  meter: FrameRateMeter;
  arrivals: number[];
  presentations: number[];
  fresh: number[];
  latencies: number[];
  stages: (StageTime & { outsideWorkerMs: number })[];
  same: number;
  processed: number;
};
function counter(start: number): Counter {
  return {
    start,
    meter: new FrameRateMeter(),
    arrivals: [],
    presentations: [],
    fresh: [],
    latencies: [],
    stages: [],
    same: 0,
    processed: 0,
  };
}
function longest(t: number[], start: number, end: number) {
  let last = start,
    worst = 0;
  for (const v of t) {
    worst = Math.max(worst, v - last);
    last = v;
  }
  return Math.max(worst, end - last);
}

function summarise(
  data: Counter,
  end: number,
  phase: Mode,
  path: CapturePath,
  configured: number | null,
  display: boolean,
  previous: { fresh: number[]; last?: number; lastDelivery?: number } | undefined,
) {
  const { start, meter, arrivals, presentations, fresh, latencies, processed, same } = data;
  const elapsedMs = end - start;
  const observed = meter.report(path, configured, end, same);
  const freshGap = longest(fresh, previous?.last ?? start, end);
  // A stall can straddle a logging boundary. Carry just the final 2 s of
  // prior timestamps, never the previous images or analysis values.
  const minFresh = previous
    ? minimumSecond([...previous.fresh, ...fresh], start - 2000, end, 2000)
    : minimumSecond(fresh, start, end, 2000);
  const worstAfter = fresh.findIndex(
    (t, i) => t - (fresh[i - 1] ?? previous?.last ?? start) === freshGap,
  );
  const hz = (count: number) => (count * 1000) / elapsedMs;
  const phaseTimes = (stage: keyof Counter['stages'][number]) => {
    const sample = data.stages.map((s) => s[stage]).sort((a, b) => a - b);
    if (!sample.length) return null;
    return {
      median: sample[Math.ceil(sample.length * 0.5) - 1],
      p95: sample[Math.ceil(sample.length * 0.95) - 1],
      max: sample.at(-1),
    };
  };
  const sorted = latencies.slice().sort((a, b) => a - b);
  const percentile = (q: number) => sorted[Math.ceil(q * sorted.length) - 1] ?? null;
  return {
    phase,
    elapsedMs,
    source: path,
    configuredFps: configured,
    sensorFps: null,
    timestampedFrames: arrivals.length,
    framesAfterKnownRepeats: observed.frames,
    rejectedOrRepeated: observed.duplicates,
    observedFps: observed.received,
    mediaCadenceFps: observed.mediaCadence,
    timestampedPerSecond: hz(arrivals.length),
    minTimestampedPerSecond: minimumSecond(arrivals, start, end),
    longestDeliveryGapMs: longest(arrivals, previous?.lastDelivery ?? start, end),
    longestMediaGapMs: observed.longestGapMs,
    mediaGapsOver12_5ms: observed.gaps,
    displayCallbacks: display ? presentations.length : null,
    displayCallbackFps: display ? hz(presentations.length) : null,
    longestDisplayGapMs: display ? longest(presentations, start, end) : null,
    tracking:
      phase === 'tracking'
        ? {
            completed: processed,
            fresh: fresh.length,
            freshPerSecond: hz(fresh.length),
            fewestFreshInTwoSeconds: minFresh,
            missingOrLate: arrivals.length - fresh.length,
            repeatedThumbnails: same,
            longestFreshGapMs: freshGap,
            firstFreshMs: fresh.length ? fresh[0] - start : null,
            longestFreshGapStartsMs:
              (worstAfter === -1
                ? (fresh.at(-1) ?? previous?.last ?? start)
                : (fresh[worstAfter - 1] ?? previous?.last ?? start)) - start,
            firstLatencyMs: latencies[0] ?? null,
            latencyMedianMs: percentile(0.5),
            latencyP95Ms: percentile(0.95),
            latencyMaxMs: percentile(1),
            stagesMs: {
              prepare: phaseTimes('drawMs'),
              model: phaseTimes('inferenceMs'),
              eyePixels: phaseTimes('inspectMs'),
              // Overlap is intentional. Round trip contains inference, worker
              // time includes both, and the remainder is observed on the page.
              detectorRoundTrip: phaseTimes('detectorRoundTripMs'),
              worker: phaseTimes('workerMs'),
              outsideWorker: phaseTimes('outsideWorkerMs'),
            },
          }
        : null,
  };
}
export type DiagnosticWindow = ReturnType<typeof summarise>;
export type DiagnosticStatus = {
  phase: Mode | 'complete';
  remaining: number;
  windows: DiagnosticWindow[];
  channel: { sent: number; replies: number; maxRoundTripMs: number | null };
};

// Same track and clocks in both windows, with the detector parked only in the
// first one. No image buffers, pupil values, frame IDs or wall dates are kept.
// Late completions are not credited to a subsequent window.
export class Diagnostics {
  private channel: DiagnosticStatus['channel'] = { sent: 0, replies: 0, maxRoundTripMs: null };
  private pingAt?: number;
  // A control message measures handoff latency without any pixels or call
  // to the detector. It never enters either frame counter or the watchdog.
  ping(now: number) {
    if (!this.inputOnly || this.pingAt !== undefined) return false;
    this.pingAt = now;
    this.channel.sent++;
    return true;
  }
  pong(sent: number, now: number) {
    if (sent !== this.pingAt || !Number.isFinite(now) || now < sent) return;
    this.pingAt = undefined;
    this.channel.replies++;
    this.channel.maxRoundTripMs = Math.max(this.channel.maxRoundTripMs ?? 0, now - sent);
  }
  private window: Counter;
  private previous?: { fresh: number[]; last?: number; lastDelivery?: number };
  private windows: DiagnosticWindow[] = [];
  private phase: DiagnosticStatus['phase'] = 'input';
  constructor(
    start: number,
    private path: CapturePath,
    private configured: number | null,
    private display: boolean,
    private continuous = false,
  ) {
    if (continuous) this.phase = 'tracking';
    this.window = counter(start);
  }
  get active() {
    return this.phase !== 'complete';
  }
  get inputOnly() {
    return this.phase === 'input';
  }
  tick(now: number) {
    if (!this.active || now - this.window.start < RECORD_MS) return;
    const phase = this.phase;
    if (phase === 'complete') return;
    this.windows.push(
      summarise(this.window, now, phase, this.path, this.configured, this.display, this.previous),
    );
    if (this.continuous) {
      this.previous = {
        fresh: this.window.fresh.filter((t) => t >= now - 2000),
        last: this.window.fresh.at(-1) ?? this.previous?.last,
        lastDelivery: this.window.arrivals.at(-1) ?? this.previous?.lastDelivery,
      };
      // Up to 4 min of aggregate counters. No frames or absolute times.
      if (this.windows.length > 24) this.windows.shift();
    } else this.phase = phase === 'input' ? 'tracking' : 'complete';
    this.window = counter(now);
  }
  received(us: number, ms: number) {
    this.tick(ms);
    if (!this.active || ms < this.window.start) return;
    if (this.window.meter.add(us, ms)) this.window.arrivals.push(ms);
  }
  presented(ms: number) {
    if (this.active && ms >= this.window.start) this.window.presentations.push(ms);
  }
  analysed(receivedMs: number, latency: number, fresh: boolean, same: boolean, cost?: StageTime) {
    const w = this.window;
    if (this.phase !== 'tracking' || receivedMs < w.start || receivedMs >= w.start + RECORD_MS)
      return;
    if (!Number.isFinite(latency) || latency < 0) return;
    if (
      cost &&
      [
        cost.drawMs,
        cost.inferenceMs,
        cost.inspectMs,
        cost.workerMs,
        cost.detectorRoundTripMs,
      ].every((v) => Number.isFinite(v) && v >= 0)
    )
      w.stages.push({ ...cost, outsideWorkerMs: Math.max(0, latency - cost.workerMs) });
    w.processed++;
    if (same) w.same++;
    if (fresh && !same) w.fresh.push(receivedMs);
    w.latencies.push(latency);
  }
  status(now: number): DiagnosticStatus {
    return {
      phase: this.phase,
      windows: [...this.windows],
      channel: { ...this.channel },
      remaining: this.active
        ? Math.max(0, Math.ceil((RECORD_MS + this.window.start - now) / 1000))
        : 0,
    };
  }
}
