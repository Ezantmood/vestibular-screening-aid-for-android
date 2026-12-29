import type { StageTime } from './framePixels';
import { Diagnostics, type DiagnosticStatus } from './diagnostics';
import {
  continuousFrames,
  MAX_FRAME_INTERVAL_MS,
  MAX_CLOCK_DRIFT_MS,
  validSensor,
  type SensorStamp,
} from '../../src/camera/frameAudit';
import {
  Preflight,
  freshAnalysis,
  matched,
  STALE_ANALYSIS_MS,
  type Readiness,
} from './measurement';
import { browserCamera } from '../../src/camera/browserCamera';
import { CONTINUOUS_GAP_MS, RECORD_MS, RELATIVE_PURSUIT_MIN_MS } from '../../src/clinic/protocols';
import type { CameraFeed } from '../../src/camera/CameraService';
import type { BrowserFrame, Subscription } from '../../src/camera/browserFrames';
import {
  FrameRateMeter,
  WEB_CAMERA_TARGET_FPS,
  type CameraEvidence,
} from '../../src/camera/frameRate';
import {
  selectEyes,
  missingEye,
  type FrameResult,
  type Stamp,
  type EyeMode,
  type LiveHint,
} from '../../src/camera/landmarkFrame';
import type { EyeObservation } from '../../src/eyetracking/calibration/types';

export { freshAnalysis, STALE_ANALYSIS_MS, MAX_CLOCK_DRIFT_MS };

// A result must not rely on frames older than the preview accepts.
export const MIN_ANALYSED_PER_SECOND = 30;
const TRACKING_BUDGET_MS = 33;
const MAX_QUEUE_MS = 12.5;
export const PACE_WINDOW_SECONDS = 2;
export const PACE_REQUIRED = MIN_ANALYSED_PER_SECOND * PACE_WINDOW_SECONDS;

// The monotonic clock can pause while the computer sleeps. Wall time is
// only a veto. It must never supply camera or presentation timestamps.
const clockOffset = () => Date.now() - performance.now();
export function clocksAgree(initial: number, current: number) {
  return Math.abs(current - initial) <= MAX_CLOCK_DRIFT_MS;
}

export type LiveFailure =
  | 'rate'
  | 'trial-incomplete'
  | 'permission'
  | 'engine'
  | 'identity'
  | 'no-device'
  | 'interrupted'
  | 'alignment'
  | 'clock'
  | 'countdown'
  | 'unsupported'
  | 'busy'
  | 'geometry'
  | 'multiple'
  | 'stalled';
export type Visit = Stamp & {
  sensor?: SensorStamp;
  receivedMs: number;
  latencyMs?: number;
  eyes?: EyeObservation[];
  repeated?: boolean;
  hint?: LiveHint;
};

// Always budget the full worker time, even if the pixels are already drawn.
// This only authorises scheduling. It cannot establish a valid sample.
export function queuedFrame(age: number, fullMs: number) {
  return (
    age >= 0 &&
    age <= MAX_QUEUE_MS &&
    fullMs >= 0 &&
    fullMs < TRACKING_BUDGET_MS &&
    age + fullMs <= TRACKING_BUDGET_MS
  );
}

function timely(latency: number) {
  return latency >= 0 && latency <= STALE_ANALYSIS_MS;
}

// The oldest of the last 60 fresh analyses must be inside the preceding
// two seconds. Keep only timestamps. The take starts with an empty tape.
export class AnalysisPace {
  private readonly arrivals = new Float64Array(PACE_REQUIRED).fill(-Infinity);
  private next = 0;
  add(frame: Visit) {
    const time = frame.receivedMs;
    if (!Number.isFinite(time) || !freshAnalysis(frame)) return;
    this.arrivals[this.next] = time;
    this.next = (this.next + 1) % this.arrivals.length;
  }
  ready(now: number) {
    return this.arrivals[this.next] > now - PACE_WINDOW_SECONDS * 1000;
  }
  // Only shown below the start threshold. This buffer holds at most 60
  // samples and cannot measure the camera's full frame rate.
  progress(now: number) {
    const cutoff = now - PACE_WINDOW_SECONDS * 1000;
    let count = 0;
    for (const time of this.arrivals) if (time > cutoff) count++;
    return count;
  }
}
// Keep timestamps only. Each eye has its own short, unbroken run. Remember
// the latest possible start of a qualifying interval, never combine eyes or
// use preview observations as test samples.
type Time = Pick<Visit, 'decodedPtsUs' | 'receivedMs'>;
export class PursuitReadiness {
  private readonly runs: Record<'left' | 'right', Time[]> = { left: [], right: [] };
  private lastStart = -Infinity;

  add(frame: Visit) {
    const { decodedPtsUs, receivedMs } = frame;
    const fresh =
      freshAnalysis(frame) && Number.isFinite(decodedPtsUs) && Number.isFinite(receivedMs);
    for (const side of ['left', 'right'] as const) {
      const run = this.runs[side];
      const eye = frame.eyes?.find((e) => e.eyeSide === side);
      if (!fresh || !eye || eye.estimated || !Number.isFinite(eye.x) || !Number.isFinite(eye.y)) {
        run.length = 0;
        continue;
      }
      const previous = run.at(-1);
      if (
        previous &&
        (decodedPtsUs <= previous.decodedPtsUs ||
          decodedPtsUs - previous.decodedPtsUs > CONTINUOUS_GAP_MS * 1000)
      )
        run.length = 0;
      run.push({ decodedPtsUs, receivedMs });
      const cutoff = decodedPtsUs - RELATIVE_PURSUIT_MIN_MS * 1000;
      while (run.length > 1 && run[1].decodedPtsUs <= cutoff) run.shift();
      if (run[0].decodedPtsUs <= cutoff)
        this.lastStart = Math.max(this.lastStart, run[0].receivedMs);
    }
  }
  ready(now: number) {
    return this.lastStart >= now - RECORD_MS;
  }
}
export type Tape = {
  frames: Visit[];
  evidence: CameraEvidence;
};
type WorkerMessage =
  | { kind: 'ready' }
  | { kind: 'pong'; ping: number }
  | { kind: 'error'; where: 'model' | 'frame' | 'identity' }
  | (Stamp & { kind: 'inferred' })
  | (Stamp & { kind: 'frame'; frame: FrameResult; same: boolean; cost?: StageTime });
export type Status = {
  hint: LiveHint;
  eyes: EyeObservation[];
  stable: boolean;
  measured: CameraEvidence;
  readiness: Readiness;
  diagnostic?: DiagnosticStatus;
  continuous?: DiagnosticStatus['windows'];
  freshCount: number;
  analysed: number;
  analysisReady: boolean;
  pursuitReady: boolean;
  paceProgress: number;
  sameImages: number;
  previewStats?: ReturnType<LiveStream['previewStats']>;
};
export type Selection = { mode: EyeMode; inputMirrored: boolean };
type Position = { x: number; y: number; time: number };
const timeout = () => new DOMException('Camera interrupted', 'AbortError');

function failureFor(e: unknown): LiveFailure {
  if (e instanceof DOMException) {
    if (['NotAllowedError', 'SecurityError'].includes(e.name)) return 'permission';
    if (e.name === 'NotFoundError') return 'no-device';
    if (e.name === 'NotReadableError') return 'busy';
    if (e.name === 'NotSupportedError') return 'unsupported';
    if (e.name === 'AbortError') return 'interrupted';
  }
  return 'engine';
}

// One detector input at a time. Count every delivered source timestamp
// independently, including intervals where the landmark detector was busy.
export class LiveStream {
  private readonly control = new AbortController();
  private worker: Worker | null = null;
  private preparation: Worker | null = null;
  private preparing = false;
  private feed: CameraFeed | null = null;
  private sub: Subscription | null = null;
  private pending: Visit | null = null;
  // The detector may finish before the matching native eye pixels are read.
  // Retire that result in full before accepting the next one.
  private admitted: { item: Visit; dispatched: number } | null = null;
  // Retain only the newest frame for a busy worker. Replaced frames are
  // closed immediately and still counted as received without analysis.
  // A null pixel handle means that the preparation worker owns this image.
  private latest: { item: Visit; pixels: VideoFrame | ImageBitmap | null } | null = null;
  private snapshot = false;
  private bitmapFallback = false;
  private dispatched = 0;
  private workerTime = 0;
  private inferred?: Stamp;
  private analysed = 0;
  private freshCount = 0;
  private diagnostics?: Diagnostics;
  private continuous?: Diagnostics;
  private detachDisplay?: () => void;
  private video?: HTMLVideoElement;
  private resetIndex = 0;
  private recent: Visit | null = null;
  private lastSeen = 0;
  private lastAnalysis = 0;
  private initialOffset = 0;
  private index = 0;
  private stableSince = 0;
  private lastReady = -Infinity;
  gapSinceReady(now: number) {
    return now - this.lastReady;
  }
  private stableCount = 0;
  private previous: Position | null = null;
  private lastTime = -1;
  private repeatedImages = 0;
  private collecting = false;
  private sessionLocked = false;
  private alignmentActive = false;
  private lastPaintedIndex = -1;
  private usableSamples = 0;
  private readonly markerDelay: number[] = [];
  private lostAt: number | null = null;
  private readonly recoveryDelay: number[] = [];
  private repeatedHolds = 0;
  private markerUpdates = 0;
  private readonly dotDurations: number[] = [];
  // Includes settling, interruptions and all retries of this position.
  noteCompletedDot(started: number, now: number) {
    if (!this.alignmentActive || !Number.isFinite(now - started) || now < started) return;
    if (this.dotDurations.length >= 120) this.dotDurations.shift();
    this.dotDurations.push(now - started);
  }

  // Bounded, anonymous preview statistics. Paint means the marker was
  // submitted to the DOM, not a camera exposure or a display timestamp.
  noteMarker(frameIndex: number, now: number) {
    const item = this.recent;
    if (
      !item ||
      frameIndex !== item.frameIndex ||
      this.lastPaintedIndex >= frameIndex ||
      now < item.receivedMs ||
      now - item.receivedMs > STALE_ANALYSIS_MS
    )
      return;
    this.lastPaintedIndex = frameIndex;
    this.markerUpdates++;
    if (this.markerDelay.length >= 600) this.markerDelay.shift();
    this.markerDelay.push(now - item.receivedMs);
  }
  private markerListener?: (item: Visit | null) => void;
  watchMarkers(listener: (item: Visit | null) => void) {
    this.markerListener = listener;
    listener(this.markerFrame(performance.now()));
    return () => {
      if (this.markerListener === listener) this.markerListener = undefined;
    };
  }
  private markerFrame(now: number) {
    const current = this.recent;
    return current && now - current.receivedMs <= STALE_ANALYSIS_MS ? current : null;
  }
  alignmentStarted() {
    this.sessionLocked = true;
    this.alignmentActive = true;
    this.collecting = true;
  }
  alignmentEnded() {
    this.alignmentActive = false;
    this.collecting = false;
    this.lostAt = null;
  }
  retryDot() {
    this.repeatedHolds++;
    this.forgetCue();
  }
  private forgetCue() {
    this.releaseLatest();
    this.resetIndex = this.index;
    this.stableCount = 0;
    this.lastReady = -Infinity;
    this.previous = null;
    this.recent = null;
    this.markerListener?.(null);
  }
  nextAttempt(pursuit: boolean) {
    if (this.signal.aborted || this.window || !this.feed?.connected() || !this.clockOK())
      throw timeout();
    this.ending = false;
    this.alignmentEnded();
    this.pursuit = pursuit ? new PursuitReadiness() : undefined;
    this.select(this.selection);
    this.lastAnalysis = this.lastSeen = performance.now();
  }
  // Detach the tape at the fixed end. Later frames cannot be appended.
  // Await only the two possible in-flight jobs in this interval, never a skipped frame.
  async finishDot(stoppedAt: number) {
    if (!this.window || this.window.measuring) throw timeout();
    const tape = this.end(stoppedAt);
    const limit = stoppedAt + Math.min(STALE_ANALYSIS_MS, 120);
    const inFlight = () =>
      [this.pending, this.admitted?.item].some((v) => v && tape.frames.includes(v));
    while (!this.signal.aborted && inFlight() && performance.now() < limit)
      await new Promise((resolve) => setTimeout(resolve, 4));
    if (this.signal.aborted || !this.clockOK()) throw timeout();
    // Do not admit a late reply as fresh evidence for the next dot.
    this.forgetCue();
    return tape;
  }
  previewStats() {
    const summary = (times: number[]) => {
      const sorted = [...times].sort((a, b) => a - b);
      return {
        count: times.length,
        medianMs: sorted[Math.ceil(times.length * 0.5) - 1] ?? null,
        p95Ms: sorted[Math.ceil(times.length * 0.95) - 1] ?? null,
      };
    };
    return {
      usableSamples: this.usableSamples,
      markerUpdates: this.markerUpdates,
      marker: summary(this.markerDelay),
      completedDots: summary(this.dotDurations),
      recovery: summary(this.recoveryDelay),
      repeatedHolds: this.repeatedHolds,
    };
  }
  private readonly preflight = new Preflight();
  private rateWatch?: ReturnType<typeof setInterval>;
  private readonly previewMeter = new FrameRateMeter();
  private ending = false;
  private pace = new AnalysisPace();
  private window: {
    frames: Visit[];
    meter: FrameRateMeter;
    start: number;
    measuring: boolean;
    trial: boolean;
    origin?: object;
    predecessor?: Visit;
  } | null = null;
  private selection: Selection = { mode: 'both', inputMirrored: false };
  private dims: { width: number; height: number } | null = null;
  private timer?: ReturnType<typeof setInterval>;
  private pursuit?: PursuitReadiness;
  constructor(
    private readonly failed: (reason: LiveFailure) => void,
    checkPursuit = false,
  ) {
    if (checkPursuit) this.pursuit = new PursuitReadiness();
  }
  get signal() {
    return this.control.signal;
  }
  get stream() {
    return this.feed?.stream;
  }
  get size() {
    return this.dims;
  }
  get configured() {
    // A newly opened source may initially report a placeholder rate.
    // Keep the current setting independent from timestamp-based measurements.
    const rate = this.stream?.getVideoTracks()[0]?.getSettings().frameRate;
    return rate !== undefined && Number.isFinite(rate) && rate > 0 ? rate : null;
  }
  get path() {
    return this.sub?.path ?? 'video-presentation';
  }
  close() {
    if (this.signal.aborted) return;
    clearInterval(this.timer);
    this.detachDisplay?.();
    this.video = undefined;
    this.continuous = undefined;
    this.diagnostics = undefined;
    clearInterval(this.rateWatch);
    this.preflight.reset();
    this.sub?.stop();
    this.releaseLatest();
    this.preparation?.terminate();
    this.preparation = null;
    this.worker?.terminate();
    this.control.abort();
    this.feed?.close();
    this.feed = null;
    this.worker = null;
    this.recent = null;
    this.markerListener?.(null);
    this.pending = null;
    this.admitted = null;
    this.window = null;
  }
  private fail(reason: LiveFailure) {
    if (this.signal.aborted) return;
    this.close();
    this.failed(reason);
  }
  clockOK() {
    if (!clocksAgree(this.initialOffset, clockOffset())) this.fail('clock');
    return !this.signal.aborted;
  }
  private async prepare() {
    if (
      !window.isSecureContext ||
      !navigator.mediaDevices?.getUserMedia ||
      !window.OffscreenCanvas ||
      !window.Worker
    )
      throw new DOMException('Unsupported', 'NotSupportedError');
    const worker = new Worker('/vision/worker.js');
    this.worker = worker;
    await new Promise<void>((resolve, reject) => {
      const cancel = () => reject(timeout());
      const timer = setTimeout(() => error(), 45000);
      const clear = () => {
        clearTimeout(timer);
        this.signal.removeEventListener('abort', abort);
      };
      const abort = () => {
        clear();
        cancel();
      };
      this.signal.addEventListener('abort', abort, { once: true });
      const error = () => {
        clear();
        reject(Error('Vision unavailable'));
        this.fail('engine');
      };
      worker.onerror = error;
      worker.onmessageerror = error;
      worker.onmessage = (e: MessageEvent<WorkerMessage>) => {
        if (this.signal.aborted) return;
        if (e.data.kind === 'pong') {
          this.diagnostics?.pong(e.data.ping, performance.now());
          return;
        }
        if (e.data.kind === 'ready') {
          clear();
          resolve();
        } else if (e.data.kind === 'inferred') {
          this.schedulePrepared(e.data);
        } else if (e.data.kind === 'frame') {
          const item = this.pending;
          const eyes = e.data.frame?.eyes;
          if (
            !item ||
            e.data.frameIndex !== item.frameIndex ||
            e.data.decodedPtsUs !== item.decodedPtsUs ||
            typeof e.data.same !== 'boolean' ||
            !Array.isArray(eyes) ||
            eyes.length !== 2 ||
            eyes[0]?.eyeSide !== 'left' ||
            eyes[1]?.eyeSide !== 'right' ||
            eyes.some(
              (eye) => eye.frameIndex !== item.frameIndex || eye.decodedPtsUs !== item.decodedPtsUs,
            )
          ) {
            this.fail('identity');
            return;
          }
          this.pending = null;
          this.inferred = undefined;
          const cost = performance.now() - this.dispatched;
          this.workerTime = this.analysed ? 0.8 * this.workerTime + 0.2 * cost : cost;
          this.analysed++;
          this.accept(item, e.data.frame, e.data.same, e.data.cost);
          if (this.signal.aborted) return;
          if (this.admitted) {
            this.pending = this.admitted.item;
            this.dispatched = this.admitted.dispatched;
            this.admitted = null;
            this.preparing = false;
          } else this.flush(true);
        } else if (e.data.where === 'identity') this.fail('identity');
        else error();
      };
    });
  }
  async open(video: HTMLVideoElement, facing: 'user' | 'environment') {
    try {
      await this.prepare();
      if (this.signal.aborted) return;
      const feed = await browserCamera.open(video, this.signal, facing);
      if (this.signal.aborted || feed.signal.aborted) {
        feed.close();
        this.fail('interrupted');
        return;
      }
      this.feed = feed;
      this.video = video;
      this.initialOffset = clockOffset();
      feed.signal.addEventListener('abort', () => this.fail('interrupted'), { once: true });
      this.lastAnalysis = this.lastSeen = performance.now();
      this.sub = feed.subscribe(
        (frame) => this.receive(frame),
        () => this.fail('interrupted'),
      );
      this.timer = setInterval(() => {
        if (!this.clockOK()) return;
        if (!feed.connected()) {
          this.fail('interrupted');
          return;
        }
        const now = performance.now();
        if (this.diagnostics?.ping(now)) {
          try {
            (this.preparation ?? this.worker)?.postMessage({ ping: now });
          } catch {
            this.fail('engine');
            return;
          }
        }
        if (
          now - this.lastSeen > 2800 ||
          (!this.diagnostics?.inputOnly && now - this.lastAnalysis > 5000)
        )
          this.fail('stalled');
      }, 450);
    } catch (e) {
      this.fail(failureFor(e));
    }
  }
  startDiagnostics() {
    const video = this.video;
    if (
      this.window ||
      this.ending ||
      !video ||
      this.diagnostics?.active ||
      this.signal.aborted ||
      !this.dims
    )
      return false;
    this.select(this.selection);
    const display = typeof video.requestVideoFrameCallback === 'function';
    const probe = new Diagnostics(performance.now(), this.path, this.configured, display);
    this.diagnostics = probe;
    this.continuous = undefined;
    if (display) {
      let handle: number;
      const tick = () => {
        if (this.signal.aborted || this.diagnostics !== probe || !probe.active) return;
        probe.presented(performance.now());
        handle = video.requestVideoFrameCallback(tick);
      };
      handle = video.requestVideoFrameCallback(tick);
      this.detachDisplay = () => video.cancelVideoFrameCallback(handle);
    }
    return true;
  }
  stopDiagnostics() {
    if (!this.diagnostics?.active) return;
    this.detachDisplay?.();
    this.diagnostics = undefined;
    this.lastAnalysis = performance.now();
    this.select(this.selection);
  }
  select(next: Selection) {
    if (this.window || this.diagnostics?.active) throw Error('Cannot switch eyes during a take');
    this.releaseLatest();
    this.resetIndex = this.index;
    this.selection = next;
    this.pace = new AnalysisPace();
    this.preflight.reset();
    if (this.pursuit) this.pursuit = new PursuitReadiness();
    this.stableCount = 0;
    this.lastReady = -Infinity;
    this.recent = null;
    this.markerListener?.(null);
    this.previous = null;
  }
  private receive(frame: BrowserFrame) {
    const { image, timestampUs, receivedMs, width, height } = frame;
    if (this.ending || this.signal.aborted) return;
    if (!width || !height) {
      if (this.window?.measuring) this.fail('geometry');
      return;
    }
    this.dims ??= { width, height };
    if (width !== this.dims.width || height !== this.dims.height) {
      this.fail('geometry');
      return;
    }
    if (this.window?.measuring && receivedMs >= this.window.start + RECORD_MS) return;
    if (this.diagnostics?.active) {
      const parked = this.diagnostics.inputOnly;
      this.diagnostics.received(timestampUs, receivedMs);
      if (parked && !this.diagnostics.inputOnly) this.lastAnalysis = receivedMs;
      if (!this.diagnostics.active) {
        this.detachDisplay?.();
        this.select(this.selection);
      }
    }
    if (!this.diagnostics?.active && !this.window?.measuring) {
      this.continuous ??= new Diagnostics(receivedMs, this.path, this.configured, false, true);
      this.continuous.received(timestampUs, receivedMs);
    }
    const unique = this.previewMeter.add(timestampUs, receivedMs);
    const tape = this.window;
    if (tape && receivedMs >= tape.start && (!tape.trial || unique))
      tape.meter.add(timestampUs, receivedMs);
    if (!unique || timestampUs <= this.lastTime) {
      this.preflight.reset();
      if (tape?.measuring && !tape.trial) this.fail('rate');
      return;
    }
    this.lastTime = timestampUs;
    this.lastSeen = receivedMs;
    const item: Visit = { frameIndex: this.index++, decodedPtsUs: timestampUs, receivedMs };
    if (frame.sensor) item.sensor = frame.sensor;
    if (this.diagnostics?.inputOnly) return;
    this.preflight.add(item);
    if (tape && receivedMs >= tape.start) {
      if (tape.measuring && !tape.trial) {
        const prev = tape.frames.at(-1) ?? tape.predecessor;
        const priorSecond = tape.frames.at(-WEB_CAMERA_TARGET_FPS);
        if (
          !validSensor(item) ||
          item.sensor.source !== tape.origin ||
          item.sensor.localExposureMs < tape.start ||
          !prev ||
          !continuousFrames(prev, item) ||
          (!tape.frames.length && receivedMs - tape.start > MAX_FRAME_INTERVAL_MS) ||
          (priorSecond?.sensor &&
            (receivedMs - priorSecond.receivedMs > 1000 ||
              timestampUs - priorSecond.decodedPtsUs > 1e6 ||
              item.sensor.exposureUs - priorSecond.sensor.exposureUs > 1e6 ||
              item.sensor.localExposureMs - priorSecond.sensor.localExposureMs > 1000))
        ) {
          this.fail('rate');
          return;
        }
      }
      tape.frames.push(item);
    }
    if (!this.worker || (this.pending && this.workerTime >= TRACKING_BUDGET_MS)) {
      this.skipped(item);
      return;
    }
    if (image instanceof HTMLVideoElement) {
      // Capture the pixels at this presentation. Never read the element
      // again when a queued frame is eventually dispatched.
      if (!this.bitmapFallback && typeof VideoFrame === 'function') {
        try {
          this.offer(item, new VideoFrame(image, { timestamp: timestampUs }));
          return;
        } catch {
          this.bitmapFallback = true;
        }
      }
      // Older engines copy the entire image. Only take this expensive
      // snapshot when the detector can use it straight away.
      if (this.pending || this.snapshot) {
        this.skipped(item);
        return;
      }
      this.snapshot = true;
      void createImageBitmap(image).then(
        (pixels) => {
          this.snapshot = false;
          this.offer(item, pixels);
        },
        () => this.fail('engine'),
      );
    } else this.offer(item, this.pending ? image.clone() : image);
  }
  private skipped(item: Visit) {
    if (this.window?.measuring && !this.window.trial && item.receivedMs >= this.window.start)
      this.fail('rate');
  }
  private releaseLatest() {
    this.latest?.pixels?.close();
    this.latest = null;
  }
  private preparePresentationFrames() {
    // Choose once before the first analysis. Only the reduced detector
    // input is transferred. Bound the two native surfaces to full HD.
    const detector = this.worker;
    if (
      !detector ||
      !this.dims ||
      this.path !== 'video-presentation' ||
      typeof MessageChannel === 'undefined'
    )
      return;
    const { width, height } = this.dims;
    if (Math.max(width, height) <= 640 || width * height > 1920 * 1080) return;
    const { port1, port2 } = new MessageChannel();
    const preparation = new Worker('/vision/prepare.js');
    this.preparation = preparation;
    preparation.onmessage = detector.onmessage;
    preparation.onerror = detector.onerror;
    preparation.onmessageerror = detector.onmessageerror;
    preparation.postMessage({ port: port1 }, [port1]);
    detector.postMessage({ port: port2 }, [port2]);
  }
  private sendFrame(item: Visit, pixels: VideoFrame | ImageBitmap, prepare: boolean) {
    const worker = this.preparation ?? this.worker;
    if (!worker || !this.dims) throw timeout();
    worker.postMessage(
      {
        image: pixels,
        ...this.dims,
        frameIndex: item.frameIndex,
        decodedPtsUs: item.decodedPtsUs,
        prepare,
      },
      [pixels],
    );
  }
  private offer(item: Visit, pixels: VideoFrame | ImageBitmap) {
    if (this.latest) this.skipped(this.latest.item);
    if (this.signal.aborted) {
      pixels.close();
      return;
    }
    if (item.frameIndex < this.resetIndex) {
      pixels.close();
      return;
    }
    this.releaseLatest();
    try {
      if (item.frameIndex === 0 && typeof VideoFrame === 'function' && pixels instanceof VideoFrame)
        this.preparePresentationFrames();
      const expectedWait = this.workerTime - (performance.now() - this.dispatched);
      if (
        this.preparation &&
        this.pending &&
        !this.preparing &&
        expectedWait >= 0 &&
        expectedWait <= MAX_QUEUE_MS
      ) {
        this.sendFrame(item, pixels, true);
        this.preparing = true;
        this.latest = { item, pixels: null };
        if (this.inferred) this.schedulePrepared(this.inferred);
        return;
      }
    } catch {
      pixels.close();
      this.fail('engine');
      return;
    }
    this.latest = { item, pixels };
    if (!this.pending) this.flush(false);
    else if (this.inferred) this.schedulePrepared(this.inferred);
  }
  private schedulePrepared(stamp: Stamp) {
    // This advisory can arrive after the result on the other channel.
    // A fresh presentation may arrive after the detector becomes idle
    // but before the preceding eye pixels return. Retain only the matching
    // notice. It cannot change the worker estimate, clock or sample count.
    if (
      !this.preparation ||
      this.admitted ||
      !this.pending ||
      this.pending.frameIndex !== stamp.frameIndex ||
      this.pending.decodedPtsUs !== stamp.decodedPtsUs
    )
      return;
    this.inferred = stamp;
    if (!this.latest) return;
    const { item, pixels } = this.latest;
    const canQueue = (now: number) =>
      queuedFrame(now - item.receivedMs, Math.max(this.workerTime, now - this.dispatched));
    if (pixels) {
      if (!canQueue(performance.now())) return;
      try {
        this.sendFrame(item, pixels, true);
        this.preparing = true;
        this.latest = { item, pixels: null };
      } catch {
        this.fail('engine');
        return;
      }
    }
    const now = performance.now();
    if (!canQueue(now)) return;
    this.latest = null;
    this.admitted = { item, dispatched: now };
    this.inferred = undefined;
    const { frameIndex, decodedPtsUs } = item;
    try {
      this.preparation.postMessage({ use: { frameIndex, decodedPtsUs } });
    } catch {
      this.fail('engine');
    }
  }
  private flush(queued: boolean) {
    this.preparing = false;
    if (!this.latest) return;
    const { item, pixels } = this.latest;
    this.latest = null;
    if (
      this.signal.aborted ||
      !this.worker ||
      !this.dims ||
      (queued && !queuedFrame(performance.now() - item.receivedMs, this.workerTime))
    ) {
      pixels?.close();
      this.skipped(item);
      return;
    }
    this.pending = item;
    this.dispatched = performance.now();
    try {
      if (pixels) this.sendFrame(item, pixels, false);
      else if (this.preparation) {
        const { frameIndex, decodedPtsUs } = item;
        this.preparation.postMessage({ use: { frameIndex, decodedPtsUs } });
      } else throw timeout();
    } catch {
      pixels?.close();
      this.pending = null;
      if (
        this.path === 'video-presentation' &&
        typeof VideoFrame === 'function' &&
        pixels instanceof VideoFrame
      ) {
        this.bitmapFallback = true;
        this.skipped(item);
        return;
      }
      this.fail('engine');
    }
  }
  private accept(item: Visit, raw: FrameResult, repeated: boolean, cost?: StageTime) {
    if (item.frameIndex < this.resetIndex) {
      if (raw.hint === 'ORDER' && this.sessionLocked) this.fail('identity');
      if (raw.hint === 'MULTIPLE' && (this.collecting || this.sessionLocked)) this.fail('multiple');
      return;
    }
    const { mode, inputMirrored } = this.selection;
    const frame = selectEyes(raw, mode, inputMirrored);
    const time = item.receivedMs;
    const previous = this.previous;
    if (frame.centre) {
      const dx = previous
        ? Math.hypot(frame.centre.x - previous.x, frame.centre.y - previous.y)
        : 0;
      if (previous && time - previous.time < 200 && dx > 0.045) frame.hint = 'MOVING';
      this.previous = { ...frame.centre, time };
    }
    if (frame.hint === 'ORDER' && this.sessionLocked) {
      this.fail('identity');
      return;
    }
    if (frame.hint === 'MULTIPLE' && (this.collecting || this.sessionLocked)) {
      this.fail('multiple');
      return;
    }
    this.lastAnalysis = performance.now();
    const latency = this.lastAnalysis - time;
    // A repeated thumbnail is a warning, never proof of a new eye position.
    if (repeated) this.repeatedImages++;
    if ((repeated && (frame.hint === 'READY' || frame.hint === 'ONE_EYE')) || !timely(latency))
      frame.hint = 'STALE';
    item.latencyMs = latency;
    item.repeated = repeated;
    item.hint = frame.hint;
    item.eyes = frame.eyes.map((e) =>
      frame.hint === 'READY' || frame.hint === 'ONE_EYE' ? e : missingEye(e.eyeSide, item),
    );
    if (
      this.window?.measuring &&
      !this.window.trial &&
      item.receivedMs >= this.window.start &&
      !matched(item, mode)
    ) {
      this.fail('rate');
      return;
    }
    const fresh = freshAnalysis(item);
    if (fresh) this.freshCount++;
    this.diagnostics?.analysed(item.receivedMs, latency, fresh, repeated, cost);
    this.continuous?.analysed(item.receivedMs, latency, fresh, repeated, cost);
    this.pace.add(item);
    this.pursuit?.add(item);
    if (frame.hint !== 'READY' || !this.recent || time - this.recent.receivedMs > 350)
      this.stableCount = 0;
    if (frame.hint === 'READY') {
      if (this.stableCount === 0) this.stableSince = time;
      this.stableCount++;
      this.lastReady = time;
    }
    this.recent = item;
    this.markerListener?.(item);
    if (frame.hint === 'READY' && fresh) this.usableSamples++;
    if (this.alignmentActive) {
      if (frame.hint !== 'READY') this.lostAt ??= time;
      else if (this.lostAt !== null && this.stableCount >= 4 && time - this.stableSince >= 350) {
        if (this.recoveryDelay.length >= 60) this.recoveryDelay.shift();
        this.recoveryDelay.push(this.lastAnalysis - this.stableSince);
        this.lostAt = null;
      }
    }
  }
  tracking(
    now = performance.now(),
  ): Pick<Status, 'stable' | 'hint' | 'eyes' | 'analysisReady' | 'pursuitReady'> {
    const latest = this.recent;
    const stale = !latest || now - latest.receivedMs > STALE_ANALYSIS_MS;
    return {
      stable: !stale && this.stableCount >= 4 && latest.receivedMs - this.stableSince >= 350,
      hint: stale ? 'STALE' : (latest.hint ?? 'STALE'),
      eyes: stale ? [] : (latest.eyes ?? []),
      analysisReady: this.pace.ready(now),
      pursuitReady: this.pursuit?.ready(now) ?? true,
    };
  }
  status(includeTiming = false): Status {
    const now = performance.now();
    const measured = this.previewMeter.report(this.path, this.configured, now, this.repeatedImages);
    return {
      readiness: this.diagnostics?.active
        ? 'checking'
        : this.preflight.status(measured, now, this.selection.mode),
      diagnostic: this.diagnostics?.status(now),
      continuous: this.continuous?.status(now).windows,
      freshCount: this.freshCount,
      ...this.tracking(now),
      paceProgress: this.pace.progress(now),
      analysed: this.analysed,
      sameImages: this.repeatedImages,
      previewStats: includeTiming ? this.previewStats() : undefined,
      measured,
    };
  }
  begin(start: number, phase: 'alignment' | 'test' | 'trial' = 'alignment') {
    if (
      !this.clockOK() ||
      !this.feed?.connected() ||
      !this.dims ||
      this.window ||
      this.ending ||
      this.diagnostics?.active
    )
      throw timeout();
    this.releaseLatest();
    const trial = phase === 'trial';
    const measuring = phase !== 'alignment';
    if (measuring) {
      // An eye sample can expire while layout or the mapping is being checked.
      // Nothing has been drawn or recorded yet. Keep the session for another tap.
      if (!this.tracking().stable) return false;
      if (!trial) {
        const status = this.status();
        if (
          !status.stable ||
          !status.analysisReady ||
          status.readiness !== 'verified' ||
          !this.recent?.sensor
        )
          return false;
      }
      this.continuous = undefined;
      this.pursuit = undefined;
      if (!trial)
        this.rateWatch = setInterval(() => {
          const w = this.window;
          if (!w?.measuring) return;
          const now = performance.now();
          const last = w.frames.at(-1)?.receivedMs ?? w.start;
          const oldest = w.frames.at(-WEB_CAMERA_TARGET_FPS);
          if (
            now - last > MAX_FRAME_INTERVAL_MS ||
            now - this.lastAnalysis > STALE_ANALYSIS_MS ||
            (now >= w.start + 1000 && (!oldest || now - oldest.receivedMs > 1000))
          )
            this.fail('rate');
        }, 8);
    }
    this.collecting = true;
    this.window = {
      frames: [],
      meter: new FrameRateMeter(),
      start,
      measuring,
      trial,
      origin: this.recent?.sensor?.source,
      predecessor: measuring ? this.preflight.latest : undefined,
    };
    return true;
  }
  async finishTake(stoppedAt: number): Promise<Tape> {
    const take = this.window;
    if (!take?.measuring || this.ending) throw timeout();
    // No new inputs after the display stops. Finish only work already
    // received during the fixed window, without extending any deadline.
    this.ending = true;
    clearInterval(this.rateWatch);
    const last = take.frames.at(-1);
    if (!last) throw timeout();
    // A trial can have unanalysed frames. Do not turn them into eye samples
    // or wait indefinitely for a frame which the busy worker skipped.
    if (take.trial) {
      const until = Math.min(
        last.receivedMs + STALE_ANALYSIS_MS,
        performance.now() + STALE_ANALYSIS_MS,
      );
      while (this.pending && !this.signal.aborted && performance.now() < until)
        await new Promise((resolve) => setTimeout(resolve, 4));
      if (this.signal.aborted || take !== this.window) throw timeout();
      return this.end(stoppedAt);
    }
    if (stoppedAt - last.receivedMs > MAX_FRAME_INTERVAL_MS) throw timeout();
    while (!this.signal.aborted && last.latencyMs === undefined) {
      if (performance.now() - last.receivedMs > STALE_ANALYSIS_MS) throw timeout();
      await new Promise((resolve) => setTimeout(resolve, 2));
    }
    if (this.signal.aborted || take !== this.window) throw timeout();
    return this.end(stoppedAt);
  }
  end(stoppedAt = performance.now()): Tape {
    clearInterval(this.rateWatch);
    // The final callback after resuming can run before the watchdog.
    if (!this.clockOK() || !this.feed?.connected() || !this.window) throw timeout();
    this.releaseLatest();
    const { frames, meter } = this.window;
    this.window = null;
    return {
      frames,
      evidence: meter.report(
        this.path,
        this.configured,
        stoppedAt,
        frames.filter((f) => f.repeated).length,
      ),
    };
  }
}
