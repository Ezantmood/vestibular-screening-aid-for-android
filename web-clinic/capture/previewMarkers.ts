import { marker } from '../../src/camera/landmarkFrame';
import { EyeTracker } from '../../src/eyetracking/tracking/pupilTracker';
import type { EyeObservation } from '../../src/eyetracking/calibration/types';
import { CALIBRATION_POLICY } from '../../src/eyetracking/calibration/calibration';

type Marker = NonNullable<ReturnType<typeof marker>>;
type Prior = { point: Marker; pts: number; moving: boolean };

// Preview only. Never write a filtered or predicted position to the tape,
// calibration samples, replay, chart or a report.
export class PreviewMarkers {
  private readonly gates = { left: new EyeTracker(), right: new EyeTracker() };
  private readonly last = new Map<EyeObservation['eyeSide'], Prior>();
  reset() {
    this.last.clear();
    this.gates.left.reset();
    this.gates.right.reset();
  }
  read(s: EyeObservation, width: number, height: number, mirror: boolean): Marker | null {
    const { frameIndex, decodedPtsUs: pts, eyeSide, roi, x, y, confidence } = s;
    const gate = this.gates[eyeSide];
    const previous = this.last.get(eyeSide);
    const drop = () => {
      this.last.delete(eyeSide);
      gate.reset();
      return null;
    };
    const raw = marker(s, width, height, mirror);
    if (
      !raw ||
      x === null ||
      y === null ||
      s.estimated ||
      pts === null ||
      !Number.isFinite(pts) ||
      pts < 0 ||
      !Number.isFinite(confidence) ||
      confidence < CALIBRATION_POLICY.minConfidence ||
      confidence > 1 ||
      ![x, y, raw.x, raw.y].every((v) => v >= 0 && v <= 1) ||
      (previous && pts <= previous.pts)
    )
      return drop();
    const dt = previous ? (pts - previous.pts) / 1000 : Infinity;
    if (dt > 100) gate.reset();
    const tracked = gate.step({
      frameIndex,
      decodedPtsUs: pts,
      eyeSide,
      detectorId: 'percentile-dark',
      roiX: roi.x,
      roiY: roi.y,
      roiWidth: roi.width,
      roiHeight: roi.height,
      centroidXInRoi: x * roi.width,
      centroidYInRoi: y * roi.height,
      centroidXInFrame: roi.x + x * roi.width,
      centroidYInFrame: roi.y + y * roi.height,
      normalizedX: x,
      normalizedY: y,
      candidateWidth: null,
      candidateHeight: null,
      confidence,
      failureReason: null,
    });
    if (tracked.trackedCentroidX === null || tracked.trackedCentroidY === null) return drop();
    // Dampen only sub-pixel jitter during fixation. Pass the very first
    // sample after a gap and both the jump and landing of a step unchanged.
    let point = raw;
    let moving = false;
    if (previous && dt <= 100) {
      const distance = Math.hypot(
        (previous.point.x - raw.x) * width,
        (previous.point.y - raw.y) * height,
      );
      moving = distance > Math.min(1.25, 0.012 * roi.width);
      if (!moving && !previous.moving) {
        const weight = Math.exp(-dt / 24);
        point = {
          eyeSide,
          x: raw.x + (previous.point.x - raw.x) * weight,
          y: raw.y + (previous.point.y - raw.y) * weight,
        };
      }
    }
    this.last.set(eyeSide, { point, pts, moving });
    return point;
  }
}
