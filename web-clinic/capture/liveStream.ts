import { browserCamera } from '../../src/camera/browserCamera';
import { CONTINUOUS_GAP_MS, RECORD_MS, RELATIVE_PURSUIT_MIN_MS } from '../../src/clinic/protocols';
import type { CameraFeed } from '../../src/camera/CameraService';
import type { BrowserFrame, Subscription } from '../../src/camera/browserFrames';
import { FrameRateMeter, type CameraEvidence } from '../../src/camera/frameRate';
import {
  selectEyes,
  missingEye,
  type FrameResult,
  type Stamp,
  type EyeMode,
  type LiveHint,
} from '../../src/camera/landmarkFrame';
import type { EyeObservation } from '../../src/eyetracking/calibration/types';

// A result must not rely on frames older than the preview accepts.
export const STALE_ANALYSIS_MS = 400;
export const MIN_ANALYSED_PER_SECOND = 30;
export const MAX_CLOCK_DRIFT_MS = 100;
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

export function freshAnalysis(frame: Visit) {
  return (
    !!frame.eyes &&
    !frame.repeated &&
    frame.hint !== 'STALE' &&
    frame.latencyMs !== undefined &&
    timely(frame.latencyMs)
  );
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
  | { kind: 'error'; where: 'model' | 'frame' | 'identity' }
  | (Stamp & { kind: 'inferred' })
  | (Stamp & { kind: 'frame'; frame: FrameResult; same: boolean });
export type Status = {
  hint: LiveHint;
  eyes: EyeObservation[];
  stable: boolean;
  measured: CameraEvidence;
  analysed: number;
  analysisReady: boolean;
  pursuitReady: boolean;
  paceProgress: number;
  sameImages: number;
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
  private analysed = 0;
  private recent: Visit | null = null;
  private lastSeen = 0;
  private lastAnalysis = 0;
  private initialOffset = 0;
  private index = 0;
  private stableSince = 0;
  private stableCount = 0;
  private previous: Position | null = null;
  private lastTime = -1;
  private repeatedImages = 0;
  private collecting = false;
  private readonly previewMeter = new FrameRateMeter();
  private readonly pace = new AnalysisPace();
  private window: { frames: Visit[]; meter: FrameRateMeter; start: number } | null = null;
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
    this.pending = null;
    this.admitted = null;
    this.window = null;
  }
  private fail(reason: LiveFailure) {
    if (this.signal.aborted) return;
    this.close();
    this.failed(reason);
  }
  private clockOK() {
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
          const cost = performance.now() - this.dispatched;
          this.workerTime = this.analysed ? 0.8 * this.workerTime + 0.2 * cost : cost;
          this.analysed++;
          this.accept(item, e.data.frame, e.data.same);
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
      this.initialOffset = clockOffset();
      feed.signal.addEventListener('abort', () => this.fail('interrupted'), { once: true });
      this.lastAnalysis = this.lastSeen = performance.now();
      this.sub = feed.subscribe(
        (frame) => this.receive(frame),
        () => this.fail('interrupted'),
      );
      this.timer = setInterval(() => {
        if (!this.clockOK()) return;
        const now = performance.now();
        if (now - this.lastSeen > 2800 || now - this.lastAnalysis > 5000) this.fail('stalled');
      }, 450);
    } catch (e) {
      this.fail(failureFor(e));
    }
  }
  select(next: Selection) {
    if (this.window) throw Error('Cannot switch eyes during a take');
    this.releaseLatest();
    this.selection = next;
    if (this.pursuit) this.pursuit = new PursuitReadiness();
    this.stableCount = 0;
    this.recent = null;
    this.previous = null;
  }
  private receive(frame: BrowserFrame) {
    const { image, timestampUs, receivedMs, width, height } = frame;
    if (!width || !height || this.signal.aborted) return;
    this.dims ??= { width, height };
    if (width !== this.dims.width || height !== this.dims.height) {
      this.fail('geometry');
      return;
    }
    const unique = this.previewMeter.add(timestampUs, receivedMs);
    const tape = this.window;
    if (tape && receivedMs >= tape.start) tape.meter.add(timestampUs, receivedMs);
    if (!unique || timestampUs <= this.lastTime) return;
    this.lastTime = timestampUs;
    this.lastSeen = receivedMs;
    const item: Visit = { frameIndex: this.index++, decodedPtsUs: timestampUs, receivedMs };
    if (tape && receivedMs >= tape.start) tape.frames.push(item);
    if (!this.worker) return;
    if (this.pending && this.workerTime >= TRACKING_BUDGET_MS) return;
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
      if (this.pending || this.snapshot) return;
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
        return;
      }
    } catch {
      pixels.close();
      this.fail('engine');
      return;
    }
    this.latest = { item, pixels };
    if (!this.pending) this.flush(false);
  }
  private schedulePrepared(stamp: Stamp) {
    // This advisory can arrive after the result on the other channel.
    // Ignore it unless both the detector job and a waiting surface match.
    if (
      !this.preparation ||
      this.admitted ||
      !this.pending ||
      this.pending.frameIndex !== stamp.frameIndex ||
      this.pending.decodedPtsUs !== stamp.decodedPtsUs ||
      !this.latest ||
      this.latest.pixels
    )
      return;
    const { item } = this.latest;
    const now = performance.now();
    const forecast = Math.max(this.workerTime, now - this.dispatched);
    if (!queuedFrame(now - item.receivedMs, forecast)) return;
    this.latest = null;
    this.admitted = { item, dispatched: now };
    const { frameIndex, decodedPtsUs } = item;
    try {
      this.preparation.postMessage({ use: { frameIndex, decodedPtsUs } });
    } catch {
      this.fail('engine');
    }
  }
  private flush(queued: boolean) {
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
      return;
    }
    this.preparing = false;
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
        return;
      }
      this.fail('engine');
    }
  }
  private accept(item: Visit, raw: FrameResult, repeated: boolean) {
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
    if (frame.hint === 'MULTIPLE' && this.collecting) {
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
    this.pace.add(item);
    this.pursuit?.add(item);
    if (frame.hint !== 'READY' || !this.recent || time - this.recent.receivedMs > 350)
      this.stableCount = 0;
    if (frame.hint === 'READY') {
      if (this.stableCount === 0) this.stableSince = time;
      this.stableCount++;
    }
    this.recent = item;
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
  status(): Status {
    const now = performance.now();
    return {
      ...this.tracking(now),
      paceProgress: this.pace.progress(now),
      analysed: this.analysed,
      sameImages: this.repeatedImages,
      measured: this.previewMeter.report(
        this.path,
        this.configured,
        undefined,
        this.repeatedImages,
      ),
    };
  }
  begin(start: number, phase: 'alignment' | 'test' = 'alignment') {
    if (!this.clockOK() || !this.dims || this.window) throw timeout();
    this.releaseLatest();
    if (phase === 'test') this.pursuit = undefined;
    this.collecting = true;
    this.window = { frames: [], meter: new FrameRateMeter(), start };
  }
  end(): Tape {
    // The final callback after resuming can run before the watchdog.
    if (!this.clockOK() || !this.window) throw timeout();
    this.releaseLatest();
    const { frames, meter } = this.window;
    this.window = null;
    return {
      frames,
      evidence: meter.report(
        this.path,
        this.configured,
        performance.now(),
        frames.filter((f) => f.repeated).length,
      ),
    };
  }
}
