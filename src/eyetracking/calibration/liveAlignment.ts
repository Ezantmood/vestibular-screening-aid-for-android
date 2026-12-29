import type { NativeFramingSample } from '../../camera/livePreview';
import { classifyFramingState, type FramingState } from '../framing';
import { pupilPoint } from '../livePupils';
import { CALIBRATION_FRAMING_GATES } from './geometry';
import { sameFraming, type FaceBox } from './session';

export type SelectedEyes = 'left' | 'right' | 'both';
export type LiveAlignmentHint = FramingState | 'DARK' | 'MULTIPLE' | 'POSITION' | 'SIDE' | 'WAIT';
const MAX_SAMPLE_MS = 450;
const STABLE_MS = 250;

// Native contours are labelled on a display bitmap. Undo only the front
// preview mirror before comparing to the upright, unmirrored recording.
export function visibleSide(sample: NativeFramingSample, mirrored: boolean): SelectedEyes | null {
  if (!sample.faceFound || sample.sampleStatus !== 'face') return null;
  const left = pupilPoint(sample.leftPupilX, sample.leftPupilY);
  const right = pupilPoint(sample.rightPupilX, sample.rightPupilY);
  if (left && right) return 'both';
  if (left) return mirrored ? 'right' : 'left';
  if (right) return mirrored ? 'left' : 'right';
  return null;
}

// This gate owns no images, IDs or calibrated coordinates. Sequence numbers
// belong to one native view. A retry must see fresh frames of the same side.
export class LiveAlignment {
  private since = 0;
  private last = -Infinity;
  private count = 0;
  private minimumTime = -Infinity;
  private sequence = 0;
  private anchor: FaceBox | null = null;
  private latest: FaceBox | null = null;
  private latestSide: SelectedEyes | null = null;
  private selected: SelectedEyes | null = null;
  private reason: LiveAlignmentHint = 'WAIT';
  private mirrored = false;
  private blocked = false;
  private lastImage = -Infinity;

  open(mirrored: boolean) {
    this.mirrored = mirrored;
    this.sequence = 0;
    this.blocked = false;
    this.lastImage = -Infinity;
    this.releaseSelection();
  }
  releaseSelection() {
    this.selected = null;
    this.anchor = null;
    this.requireNew(-Infinity);
  }
  requireNew(now: number) {
    this.minimumTime = now;
    this.count = 0;
    this.since = 0;
    this.last = -Infinity;
    this.latest = null;
    this.latestSide = null;
    this.reason = 'WAIT';
  }
  observe(sample: NativeFramingSample, now: number) {
    const { frameSequence: id, sampleAgeMs: age } = sample;
    if (sample.sampleStatus === 'multiple-faces') {
      this.blocked = true;
      this.count = 0;
      return;
    }
    if (this.blocked || !Number.isSafeInteger(id) || id! <= this.sequence) return;
    this.sequence = id!;
    const timestamped =
      age !== undefined && Number.isFinite(age) && age >= 0 && Number.isFinite(now);
    const usable = timestamped && age <= MAX_SAMPLE_MS && sample.sampleStatus !== 'detector-error';
    if (!usable) {
      this.count = 0;
      this.latestSide = null;
      this.reason = 'WAIT';
    }
    if (!timestamped) return;
    const imageTime = now - age;
    if (imageTime <= this.minimumTime || imageTime <= this.lastImage) return;
    if (
      sample.sampleStatus !== 'face' &&
      sample.sampleStatus !== 'no-face' &&
      sample.sampleStatus !== 'detector-error'
    )
      return;
    this.lastImage = imageTime;
    // This distinct image is evidence only of camera activity at the
    // original image time. Slow or failed detections cannot start a hold.
    if (!usable) return;
    const side = visibleSide(sample, this.mirrored);
    const framing = classifyFramingState(sample, CALIBRATION_FRAMING_GATES, false);
    const box =
      framing === 'READY'
        ? {
            x: sample.faceLeft!,
            y: sample.faceTop!,
            width: sample.faceRight! - sample.faceLeft!,
            height: sample.faceBottom! - sample.faceTop!,
          }
        : null;
    const reason: LiveAlignmentHint = sample.dark
      ? 'DARK'
      : framing !== 'READY'
        ? framing
        : !side
          ? 'EYES_NOT_VISIBLE'
          : this.selected && side !== 'both' && this.selected !== side
            ? 'SIDE'
            : this.anchor && !sameFraming(box, this.anchor)
              ? 'POSITION'
              : 'READY';
    this.reason = reason;
    if (reason !== 'READY' || !box || !side) {
      this.count = 0;
      this.latestSide = null;
      return;
    }
    if (
      imageTime - this.last > MAX_SAMPLE_MS ||
      (!this.selected && side !== this.latestSide) ||
      (this.latest && !sameFraming(box, this.latest))
    )
      this.count = 0;
    if (this.count++ === 0) this.since = imageTime;
    this.latest = box;
    this.latestSide = side;
    this.last = imageTime;
  }
  get lastImageTime() {
    return this.lastImage;
  }
  hint(now: number): LiveAlignmentHint {
    return this.blocked ? 'MULTIPLE' : now - this.lastImage > MAX_SAMPLE_MS ? 'WAIT' : this.reason;
  }
  ready(now: number) {
    return (
      this.hint(now) === 'READY' &&
      this.count >= 3 &&
      this.last - this.since >= STABLE_MS &&
      now >= this.last &&
      now - this.last <= MAX_SAMPLE_MS
    );
  }
  available(now: number) {
    return this.ready(now) ? (this.selected ?? this.latestSide) : null;
  }
  choose(side: SelectedEyes, now: number) {
    if (this.available(now) !== side || !this.latest) return false;
    this.selected = side;
    this.anchor ??= { ...this.latest };
    return true;
  }
  get selection() {
    return this.selected;
  }
  get unsafe() {
    return this.blocked;
  }
}
