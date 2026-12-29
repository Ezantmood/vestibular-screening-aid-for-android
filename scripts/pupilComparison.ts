// Offline only. An unvalidated candidate must never change a saved measurement.
import { leastSquares } from '../src/eyetracking/calibration/regression';
import {
  boxBlur,
  detectDark,
  percentileDarkDetector,
  percentileValue,
  type GrayImage,
  type DetectorOutcome,
} from '../src/eyetracking/pupil/detectors';
import { CALIBRATION_POLICY } from '../src/eyetracking/calibration/calibration';

type Position = { x: number; y: number };
function centre(seed: DetectorOutcome): Position | null {
  return seed.success &&
    seed.confidence >= CALIBRATION_POLICY.minConfidence &&
    seed.centroidXInRoi != null &&
    seed.centroidYInRoi != null
    ? { x: seed.centroidXInRoi + 0.5, y: seed.centroidYInRoi + 0.5 }
    : null;
}
export function compareCentres(gray: GrayImage, mask?: Uint8Array) {
  const base = percentileDarkDetector.detect(gray);
  const smooth = boxBlur(gray.data, gray.width, gray.height, 1);
  const inside = mask ? smooth.filter((_, i) => mask[i] === 1) : smooth;
  const inner = detectDark(gray, smooth, percentileValue(inside, 0.04));
  // Prefer a boundary that survives several independent starting levels.
  // Fit criteria are fixed before looking at any label. No best-of-label selection.
  const proposals = [
    base,
    ...[0.01, 0.025, 0.065, 0.1, 0.14, 0.19, 0.23].map((q) =>
      detectDark(gray, smooth, percentileValue(inside, q)),
    ),
  ];
  const fits = proposals.map((seed) => edgeCentre(gray, seed, mask));
  const agreed = fits.filter((p): p is Position => p !== null);
  let consensus: Position | null = null;
  if (agreed.length >= 3) {
    const median = (positions: number[]) =>
      positions.sort((a, b) => a - b)[Math.floor(positions.length / 2)];
    const point = { x: median(agreed.map((p) => p.x)), y: median(agreed.map((p) => p.y)) };
    const close = agreed.filter((p) => Math.hypot(p.x - point.x, p.y - point.y) <= 1);
    if (close.length >= 3 && close.length >= 0.8 * agreed.length) {
      consensus = {
        x: close.reduce((v, p) => v + p.x, 0) / close.length,
        y: close.reduce((v, p) => v + p.y, 0) / close.length,
      };
    }
  }
  return { original: centre(base), inside: centre(inner), edge: fits[0], consensus };
}

// Find outward gradients in polar coordinates. Unsupported sectors, clipped
// contours, near-lines and unstable fits produce no measured centre.
function edgeCentre(gray: GrayImage, seed: DetectorOutcome, mask?: Uint8Array): Position | null {
  const initial = centre(seed);
  if (!initial || !seed.candidateWidth || !seed.candidateHeight) return null;
  const { data, width: w, height: h } = gray;
  function sample(x: number, y: number) {
    const ix = Math.floor(x),
      iy = Math.floor(y),
      i = iy * w + ix;
    if (
      ix < 0 ||
      iy < 0 ||
      ix >= w - 1 ||
      iy >= h - 1 ||
      (mask && (!mask[i] || !mask[i + 1] || !mask[i + w] || !mask[i + w + 1]))
    )
      return NaN;
    const dx = x - ix,
      dy = y - iy;
    return (
      (1 - dy) * ((1 - dx) * data[i] + dx * data[i + 1]) +
      dy * ((1 - dx) * data[i + w] + dx * data[i + w + 1])
    );
  }
  const sx = seed.candidateWidth / 2,
    sy = seed.candidateHeight / 2;
  const rows: number[][] = [];
  const sectors = new Set<number>();
  for (let j = 0; j < 48; j++) {
    const angle = (j * Math.PI) / 24,
      x = Math.cos(angle),
      y = Math.sin(angle);
    const r = 1 / Math.hypot(x / sx, y / sy);
    const read = (t: number) => sample(initial!.x - 0.5 + x * t, initial!.y - 0.5 + y * t);
    let best = 12,
      radius = 0;
    for (let t = 0.52 * r; t <= 1.6 * r; t += 0.5) {
      const slope = read(t + 0.85) - read(t - 0.85);
      if (slope > best) {
        best = slope;
        radius = t;
      }
    }
    if (!radius) continue;
    const a = (x * radius) / sx,
      b = (y * radius) / sy;
    rows.push([a * a, 2 * a * b, b * b, a, b]);
    sectors.add(Math.floor(j / 6));
  }
  if (rows.length < 30 || sectors.size < 7) return null;
  function fit(points: number[][]) {
    const result = leastSquares(
      points,
      points.map(() => 1),
      0,
    );
    if (!result) return null;
    const [a, b, c, d, e] = result;
    const det = a * c - b * b;
    if (a <= 0 || c <= 0 || det < 0.06) return null;
    const x = (b * e - c * d) / (2 * det),
      y = (b * d - a * e) / (2 * det);
    if (Math.hypot(x, y) > 0.4) return null;
    const residual = (row: number[]) =>
      Math.abs(row.reduce((sum, v, i) => sum + v * result[i], 0) - 1);
    return { x, y, residual };
  }
  const first = fit(rows);
  if (!first) return null;
  const kept = rows.filter((row) => first.residual(row) < 0.28);
  if (kept.length < Math.max(28, rows.length * 0.8)) return null;
  const last = fit(kept);
  if (!last || Math.hypot((first.x - last.x) * sx, (first.y - last.y) * sy) > 0.55) return null;
  return { x: initial.x + last.x * sx, y: initial.y + last.y * sy };
}

// Only errors and counts survive between images. Keep denominators and
// matched-frame errors so missed detections cannot improve a comparison.
type ErrorPx = number | null;
type Algorithm = keyof ReturnType<typeof compareCentres>;
function summary(values: ErrorPx[]) {
  const valid = values
    .filter((v): v is number => v !== null && Number.isFinite(v))
    .sort((a, b) => a - b);
  const at = (p: number) => valid[Math.ceil(valid.length * p) - 1] ?? null;
  return {
    count: values.length,
    accepted: valid.length,
    misses: values.length - valid.length,
    medianPx: at(0.5),
    p95Px: at(0.95),
    over5px: valid.filter((v) => v > 5).length,
  };
}
export class CentreComparison {
  private readonly errors: Record<Algorithm, ErrorPx[]> = {
    original: [],
    inside: [],
    edge: [],
    consensus: [],
  };
  private readonly widths: (number | undefined)[] = [];
  private readonly falseLocks = { original: 0, inside: 0, edge: 0, consensus: 0 };
  private invisible = 0;
  add({
    gray,
    mask,
    label,
    eyeWidth,
    scale = 1,
  }: {
    gray: GrayImage;
    mask?: Uint8Array;
    label: readonly [number, number] | null;
    eyeWidth?: number;
    scale?: number;
  }) {
    const results = compareCentres(gray, mask);
    if (label) this.widths.push(eyeWidth);
    else this.invisible++;
    for (const name of Object.keys(results) as Algorithm[]) {
      const p = results[name];
      if (!label) {
        if (p) this.falseLocks[name]++;
        continue;
      }
      this.errors[name].push(p ? Math.hypot(p.x * scale - label[0], p.y * scale - label[1]) : null);
    }
  }
  stats() {
    const entry = (name: Algorithm) => {
      const errors = this.errors[name];
      const paired = (_: ErrorPx, i: number) =>
        errors[i] !== null && this.errors.original[i] !== null;
      const fraction = summary(
        errors.map((e, i) => {
          const width = this.widths[i];
          return e !== null && width && width > 0 ? e / width : null;
        }),
      );
      return {
        ...summary(errors),
        fractionOfEyeWidth: fraction.accepted
          ? { median: fraction.medianPx, p95: fraction.p95Px }
          : null,
        paired: summary(errors.filter(paired)),
        pairedOriginal: summary(this.errors.original.filter(paired)),
      };
    };
    return {
      invisible: this.invisible,
      falseLocks: { ...this.falseLocks },
      original: entry('original'),
      inside: entry('inside'),
      edge: entry('edge'),
      consensus: entry('consensus'),
    };
  }
}
