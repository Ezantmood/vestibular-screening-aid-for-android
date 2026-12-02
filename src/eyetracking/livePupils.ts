export const LIVE_PUPIL_EXPIRY_MS = 1300;
const MAX_PROCESSING_MS = 950;
const MIN_STABLE_FRAMES = 2;

export type LivePupilStatus = 'waiting' | 'none' | 'one' | 'two';
export type EyeMinimum = 'one' | 'both';
export type EyePhase = 'preview' | 'countdown' | 'recording';

export interface LivePupilSample {
  frameSequence?: number;
  sampleStatus?: string;
  sampleAgeMs?: number;
  leftPupilX?: number | null;
  leftPupilY?: number | null;
  rightPupilX?: number | null;
  rightPupilY?: number | null;
  leftPupilStatus?: string;
  rightPupilStatus?: string;
  bitmapWidth: number;
  bitmapHeight: number;
  faceFound: boolean;
}

export interface EyePhaseCounts {
  two: number;
  one: number;
  none: number;
  unavailable: number;
  maxGapMs: number;
  maxLossMs: number;
  width: number;
  height: number;
  failures: Record<string, number>;
}
export type EyeDiagnostics = Record<EyePhase, EyePhaseCounts>;

const emptyCounts = (): EyePhaseCounts => ({
  two: 0,
  one: 0,
  none: 0,
  unavailable: 0,
  maxGapMs: 0,
  maxLossMs: 0,
  width: 0,
  height: 0,
  failures: {},
});
const emptyDiagnostics = (): EyeDiagnostics => ({
  preview: emptyCounts(),
  countdown: emptyCounts(),
  recording: emptyCounts(),
});

export function pupilPoint(x?: number | null, y?: number | null): [number, number] | null {
  return x != null &&
    y != null &&
    Number.isFinite(x) &&
    Number.isFinite(y) &&
    x >= 0 &&
    x <= 1 &&
    y >= 0 &&
    y <= 1
    ? [x, y]
    : null;
}

export function permitsEyeCapture(readiness: EyeMinimum | null, minimum: EyeMinimum) {
  return readiness === 'both' || (readiness === 'one' && minimum === 'one');
}

/** Accept only new camera images and count a stable run of the same visible eyes. */
export class LivePupils {
  private sequence = 0;
  private lastFrameAt: number | null = null;
  private mask = 0;
  private consecutive = 0;
  private phase: EyePhase = 'preview';
  private counts = emptyDiagnostics();
  private lastPhaseFrameAt: number | null = null;
  private lossStartedAt: number | null = null;
  private sawPupilsThisPhase = false;

  constructor(private readonly collectDiagnostics = false) {}

  reset(newView = false) {
    this.lastFrameAt = null;
    this.mask = 0;
    this.consecutive = 0;
    if (newView) this.sequence = 0;
  }

  beginPhase(phase: EyePhase, now: number) {
    this.phase = phase;
    this.lastPhaseFrameAt = now;
    this.lossStartedAt = null;
    this.sawPupilsThisPhase = false;
    if (phase === 'preview') this.counts = emptyDiagnostics();
    else this.counts[phase] = emptyCounts();
  }

  resumePreview(now: number) {
    this.phase = 'preview';
    this.lastPhaseFrameAt = now;
    this.lossStartedAt = null;
    this.sawPupilsThisPhase = false;
  }

  diagnostics(): EyeDiagnostics | undefined {
    if (!this.collectDiagnostics) return undefined;
    const copy = (phase: EyePhase): EyePhaseCounts => ({
      ...this.counts[phase],
      failures: { ...this.counts[phase].failures },
    });
    return { preview: copy('preview'), countdown: copy('countdown'), recording: copy('recording') };
  }

  observe(sample: LivePupilSample, now: number): boolean {
    const id = sample.frameSequence;
    const age = sample.sampleAgeMs;
    const counts = this.counts[this.phase];
    if (id === undefined || !Number.isSafeInteger(id) || id <= this.sequence) {
      this.noteUnavailable(
        now,
        id != null ? 'repeated-frame' : (sample.sampleStatus ?? 'missing-frame-id'),
      );
      return false;
    }
    this.sequence = id;
    if (
      age === undefined ||
      !Number.isFinite(age) ||
      age < 0 ||
      age > MAX_PROCESSING_MS ||
      (sample.sampleStatus !== 'face' && sample.sampleStatus !== 'no-face')
    ) {
      this.noteUnavailable(
        now,
        sample.sampleStatus === 'face' ? 'late-frame' : (sample.sampleStatus ?? 'late-frame'),
      );
      return false;
    }
    if (!this.fresh(now)) this.reset();
    const left = sample.faceFound && pupilPoint(sample.leftPupilX, sample.leftPupilY) !== null;
    const right = sample.faceFound && pupilPoint(sample.rightPupilX, sample.rightPupilY) !== null;
    const mask = (left ? 1 : 0) | (right ? 2 : 0);
    this.consecutive = mask === this.mask ? this.consecutive + 1 : 1;
    this.mask = mask;
    this.lastFrameAt = now - age;
    if (this.collectDiagnostics) {
      if (mask) {
        if (this.lossStartedAt !== null) {
          counts.maxLossMs = Math.max(counts.maxLossMs, Math.round(now - this.lossStartedAt));
          this.lossStartedAt = null;
        }
        this.sawPupilsThisPhase = true;
      } else if (this.sawPupilsThisPhase) {
        this.lossStartedAt ??= now;
      }
      counts[mask === 3 ? 'two' : mask ? 'one' : 'none']++;
      counts.width = sample.bitmapWidth;
      counts.height = sample.bitmapHeight;
      this.noteGap(now);
      this.lastPhaseFrameAt = now;
      if (sample.faceFound) {
        if (!left) this.noteFailure(sample.leftPupilStatus);
        if (!right) this.noteFailure(sample.rightPupilStatus);
      }
    }
    return true;
  }

  status(now: number): LivePupilStatus {
    if (!this.fresh(now)) return 'waiting';
    return this.mask === 3 ? 'two' : this.mask ? 'one' : 'none';
  }

  readiness(now: number): EyeMinimum | null {
    if (this.consecutive < MIN_STABLE_FRAMES) return null;
    const status = this.status(now);
    return status === 'two' ? 'both' : status === 'one' ? 'one' : null;
  }

  private fresh(now: number) {
    return this.lastFrameAt !== null && now - this.lastFrameAt < LIVE_PUPIL_EXPIRY_MS;
  }

  private noteUnavailable(now: number, reason: string) {
    if (!this.collectDiagnostics) return;
    this.counts[this.phase].unavailable++;
    this.noteGap(now);
    this.noteFailure(reason);
  }

  private noteFailure(reason?: string) {
    if (!reason) return;
    const failures = this.counts[this.phase].failures;
    failures[reason] = (failures[reason] ?? 0) + 1;
  }

  private noteGap(now: number) {
    if (this.lastPhaseFrameAt === null) return;
    const counts = this.counts[this.phase];
    counts.maxGapMs = Math.max(counts.maxGapMs, Math.round(now - this.lastPhaseFrameAt));
  }
}
