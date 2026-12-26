import { browserCamera } from '../../src/camera/browserCamera';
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

export type LiveFailure =
  | 'permission'
  | 'engine'
  | 'no-device'
  | 'interrupted'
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
export type Tape = {
  frames: Visit[];
  evidence: CameraEvidence;
};
type WorkerMessage =
  | { kind: 'ready' | 'error' }
  | { kind: 'frame'; frame: FrameResult; frameIndex: number; same: boolean };
export type Status = {
  hint: LiveHint;
  eyes: EyeObservation[];
  stable: boolean;
  measured: CameraEvidence;
  analysed: number;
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

// Only one analysis frame in flight. Count every delivered source timestamp
// independently, including intervals where the landmark detector was busy.
export class LiveStream {
  private readonly control = new AbortController();
  private worker: Worker | null = null;
  private feed: CameraFeed | null = null;
  private sub: Subscription | null = null;
  private pending: Visit | null = null;
  // Retain only the newest frame for a busy worker. Replaced frames are
  // closed immediately and still counted as received without analysis.
  private latest: { item: Visit; pixels: VideoFrame | ImageBitmap } | null = null;
  private snapshot = false;
  private bitmapFallback = false;
  private dispatched = 0;
  private workerTime = 0;
  private analysed = 0;
  private recent: Visit | null = null;
  private lastSeen = 0;
  private lastAnalysis = 0;
  private index = 0;
  private stableSince = 0;
  private stableCount = 0;
  private previous: Position | null = null;
  private lastTime = -1;
  private repeatedImages = 0;
  private collecting = false;
  private readonly previewMeter = new FrameRateMeter();
  private window: { frames: Visit[]; meter: FrameRateMeter; start: number } | null = null;
  private selection: Selection = { mode: 'both', inputMirrored: false };
  private dims: { width: number; height: number } | null = null;
  private timer?: ReturnType<typeof setInterval>;
  constructor(private readonly failed: (reason: LiveFailure) => void) {}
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
    this.worker?.terminate();
    this.control.abort();
    this.feed?.close();
    this.feed = null;
    this.worker = null;
    this.recent = null;
    this.pending = null;
    this.window = null;
  }
  private fail(reason: LiveFailure) {
    if (this.signal.aborted) return;
    this.close();
    this.failed(reason);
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
        } else if (e.data.kind === 'frame') {
          const item = this.pending;
          if (!item || e.data.frameIndex !== item.frameIndex) {
            error();
            return;
          }
          this.pending = null;
          const cost = performance.now() - this.dispatched;
          this.workerTime = this.analysed ? 0.8 * this.workerTime + 0.2 * cost : cost;
          this.analysed++;
          this.accept(item, e.data.frame, e.data.same);
          this.flush();
        } else error();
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
      feed.signal.addEventListener('abort', () => this.fail('interrupted'), { once: true });
      this.lastAnalysis = this.lastSeen = performance.now();
      this.sub = feed.subscribe(
        (frame) => this.receive(frame),
        () => this.fail('interrupted'),
      );
      this.timer = setInterval(() => {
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
    if (this.pending && this.workerTime >= 33) return;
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
    this.latest?.pixels.close();
    this.latest = null;
  }
  private offer(item: Visit, pixels: VideoFrame | ImageBitmap) {
    this.releaseLatest();
    this.latest = { item, pixels };
    if (!this.pending) this.flush(false);
  }
  private flush(queued = true) {
    if (!this.latest) return;
    const { item, pixels } = this.latest;
    this.latest = null;
    // Queue no more than one short interval. Shrink this allowance on
    // slower devices to avoid using up the 33 ms tracking latency budget.
    const maxWait = Math.min(12.5, Math.max(0, 33 - this.workerTime));
    if (
      this.signal.aborted ||
      !this.worker ||
      !this.dims ||
      (queued && performance.now() - item.receivedMs > maxWait)
    ) {
      pixels.close();
      return;
    }
    this.pending = item;
    this.dispatched = performance.now();
    try {
      this.worker.postMessage(
        {
          image: pixels,
          ...this.dims,
          frameIndex: item.frameIndex,
          decodedPtsUs: item.decodedPtsUs,
        },
        [pixels],
      );
    } catch {
      pixels.close();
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
    if (
      (repeated && (frame.hint === 'READY' || frame.hint === 'ONE_EYE')) ||
      latency > STALE_ANALYSIS_MS
    )
      frame.hint = 'STALE';
    item.latencyMs = latency;
    item.repeated = repeated;
    item.hint = frame.hint;
    item.eyes = frame.eyes.map((e) =>
      frame.hint === 'READY' || frame.hint === 'ONE_EYE' ? e : missingEye(e.eyeSide, item),
    );
    if (frame.hint !== 'READY' || !this.recent || time - this.recent.receivedMs > 350)
      this.stableCount = 0;
    if (frame.hint === 'READY') {
      if (this.stableCount === 0) this.stableSince = time;
      this.stableCount++;
    }
    this.recent = item;
  }
  status(): Status {
    const now = performance.now();
    const latest = this.recent;
    const stale = !latest || now - latest.receivedMs > STALE_ANALYSIS_MS;
    return {
      stable: !stale && this.stableCount >= 4 && latest.receivedMs - this.stableSince >= 350,
      hint: stale ? 'STALE' : (latest.hint ?? 'STALE'),
      eyes: stale ? [] : (latest.eyes ?? []),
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
  begin(start: number) {
    if (this.signal.aborted || !this.dims || this.window) throw timeout();
    this.releaseLatest();
    this.collecting = true;
    this.window = { frames: [], meter: new FrameRateMeter(), start };
  }
  end(): Tape {
    if (!this.window) throw timeout();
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
