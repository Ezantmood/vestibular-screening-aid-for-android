export const WEB_CAMERA_TARGET_FPS = 120;

export type CapturePath = 'track-processor' | 'video-presentation';
export type CameraEvidence = {
  requested: number;
  configured: number | null;
  received: number | null;
  mediaCadence: number | null;
  elapsedMs: number;
  frames: number;
  duplicates: number;
  gaps: number;
  longestGapMs: number;
  path: CapturePath;
  result: 'below-target' | 'unconfirmed' | 'candidate';
};

// Count only distinct, forward-moving media timestamps. A display callback
// cannot establish the camera's capture rate. Exclude a partially started
// interval by timing the span from first to last accepted frame.
export class FrameRateMeter {
  private firstPts = -1;
  private lastPts = -1;
  private firstWall = 0;
  private lastWall = 0;
  private frames = 0;
  private duplicates = 0;
  private gaps = 0;
  private longest = 0;

  add(timestampUs: number, nowMs: number) {
    if (
      !Number.isFinite(timestampUs) ||
      timestampUs < 0 ||
      !Number.isFinite(nowMs) ||
      nowMs < 0 ||
      timestampUs <= this.lastPts ||
      nowMs < this.lastWall
    ) {
      this.duplicates++;
      return false;
    }
    if (!this.frames) {
      this.firstWall = nowMs;
      this.firstPts = timestampUs;
    } else {
      const delta = (timestampUs - this.lastPts) / 1000;
      if (delta > 1500 / WEB_CAMERA_TARGET_FPS) this.gaps++;
      this.longest = Math.max(this.longest, delta);
    }
    this.frames++;
    this.lastPts = timestampUs;
    this.lastWall = nowMs;
    return true;
  }

  report(
    path: CapturePath,
    configured: number | null,
    stoppedAt?: number,
    repeatedContent = 0,
  ): CameraEvidence {
    const suppressed = Math.min(this.frames, Math.max(0, Math.floor(repeatedContent)));
    const distinct = this.frames - suppressed;
    const wallSpan = Math.max(this.lastWall, stoppedAt ?? this.lastWall) - this.firstWall;
    const mediaSpan = (this.lastPts - this.firstPts) / 1000;
    const received = wallSpan > 0 && distinct > 1 ? ((distinct - 1) * 1000) / wallSpan : null;
    const mediaCadence = mediaSpan > 0 ? ((this.frames - 1) * 1000) / mediaSpan : null;
    const enough = distinct >= 2 && wallSpan >= 3000 && mediaSpan >= 3000;
    const result =
      !enough || received === null || mediaCadence === null
        ? 'unconfirmed'
        : Math.min(received, mediaCadence) < WEB_CAMERA_TARGET_FPS
          ? 'below-target'
          : path !== 'track-processor' || suppressed > 0 || this.duplicates > 0 || this.gaps > 0
            ? 'unconfirmed'
            : 'candidate';
    return {
      path,
      requested: WEB_CAMERA_TARGET_FPS,
      configured,
      received,
      mediaCadence,
      elapsedMs: wallSpan,
      frames: distinct,
      duplicates: this.duplicates + suppressed,
      gaps: this.gaps,
      longestGapMs: this.longest,
      result,
    };
  }
}
