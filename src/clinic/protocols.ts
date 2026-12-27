import {
  antiSaccadeScore,
  formatMetric,
  meanOrNull,
  median,
  npcBreak,
  oknAsymmetry,
  protocolRows,
  separationSeries,
  signedPhaseVelocity,
  stepAccuracy,
} from './rules';
import type { ClinicTestId, EyeTrace, MetricRow, NormGroup, TracePoint } from './types';

export const RECORD_MS = 10_000;

/** Ruler centimetres only. Rejects empty, negative, and implausible values. */
export function parseNpcCm(value: string): number | null {
  const trimmed = value.trim();
  if (!/^\d+(?:[.,]\d+)?$/.test(trimmed)) return null;
  const parsed = Number(trimmed.replace(',', '.'));
  if (!Number.isFinite(parsed) || parsed < 0 || parsed > 40) return null;
  return Math.round(parsed * 10) / 10;
}

export type Step = { tMs: number; from: number; to: number };

function jumpSteps(amplitude: number): Step[] {
  const steps: Step[] = [];
  let from = 0.5;
  let to = 0.5 - amplitude;
  for (let index = 1; index <= 9; index += 1) {
    steps.push({ tMs: index * 1000, from, to });
    from = to;
    to = to < 0.5 ? 0.5 + amplitude : 0.5 - amplitude;
  }
  return steps;
}

export function verticalJumpSteps(): Step[] {
  return jumpSteps(0.28);
}

export function antiJumpSteps(): Step[] {
  return jumpSteps(0.35);
}

export const GAZE_POSITIONS = [
  { x: 0.5, y: 0.5 },
  { x: 0.22, y: 0.5 },
  { x: 0.78, y: 0.5 },
  { x: 0.5, y: 0.22 },
  { x: 0.5, y: 0.78 },
] as const;
export type PresentedPosition = {
  tMs: number;
  x: number;
  y: number;
  stripe: 'left' | 'right' | null;
};

export const OKN_WINDOWS = {
  left: [800, 4500] as const,
  right: [5800, 9500] as const,
};

export function positionAt(
  testId: ClinicTestId,
  elapsedMs: number,
): { x: number; y: number; stripe: 'left' | 'right' | null; phase: number; scale: number } {
  const elapsed = Math.max(0, Math.min(elapsedMs, RECORD_MS));
  if (testId === 'vertical-saccades') {
    let y = 0.5;
    for (const step of verticalJumpSteps()) if (elapsed >= step.tMs) y = step.to;
    return { x: 0.5, y, stripe: null, phase: 0, scale: 1 };
  }
  if (testId === 'anti-saccade') {
    let x = 0.5;
    for (const step of antiJumpSteps()) if (elapsed >= step.tMs) x = step.to;
    return { x, y: 0.5, stripe: null, phase: 0, scale: 1 };
  }
  if (testId === 'gaze-nystagmus') {
    const target = GAZE_POSITIONS[Math.min(4, Math.floor(elapsed / 2000))];
    return { ...target, stripe: null, phase: 0, scale: 1 };
  }
  if (testId === 'okn') {
    const stripe = elapsed < 5000 ? 'left' : 'right';
    return { x: 0.5, y: 0.5, stripe, phase: (elapsed % 700) / 700, scale: 1 };
  }
  const scale = 0.18 + 0.75 * (elapsed / RECORD_MS);
  return { x: 0.5, y: 0.5, stripe: null, phase: 0, scale };
}

/** Place the center of a dot on a board fraction. Returns the view's left or top. */
export function dotOffset(fraction: number, board: number, dot: number): number {
  if (!(board > 0) || !(dot > 0) || !Number.isFinite(fraction)) return 0;
  return fraction * board - dot / 2;
}

export function stimulusMoved(
  current: { x: number; y: number; stripe: 'left' | 'right' | null; phase: number; scale: number },
  next: { x: number; y: number; stripe: 'left' | 'right' | null; phase: number; scale: number },
): boolean {
  return (
    current.x !== next.x ||
    current.y !== next.y ||
    current.stripe !== next.stripe ||
    current.phase !== next.phase ||
    current.scale !== next.scale
  );
}

/** These two scores are ratios on the calibrated target board. The other protocols are not. */
export function screenScoredTest(testId: ClinicTestId): boolean {
  return testId === 'vertical-saccades' || testId === 'anti-saccade';
}

export function extendedQuality(traces: readonly EyeTrace[]): 'RECORDED' | 'INVALID' {
  const points = traces.reduce(
    (count, trace) => count + trace.points.filter((p) => p.x !== null && p.y !== null).length,
    0,
  );
  return points >= 8 ? 'RECORDED' : 'INVALID';
}

export function extendedRows(
  testId: ClinicTestId,
  traces: readonly EyeTrace[],
  group: NormGroup,
  npc: { cm: number | null; breakMs: number | null; recoveryMs: number | null },
  aligned: boolean,
  presented?: readonly PresentedPosition[],
  boardWidth?: number,
): MetricRow[] {
  const axis = testId === 'vertical-saccades' ? 'y' : 'x';
  const changes = presented ? presentedSteps(presented, axis) : undefined;
  const velocityUnit = aligned ? 'viewport/s' : 'eye-region/s';
  if (testId === 'vertical-saccades') {
    const steps = changes ?? verticalJumpSteps();
    const responses = presented ? observedResponses(traces, axis, steps, false, aligned) : [];
    const accuracy = aligned
      ? meanOrNull(traces.map((trace) => stepAccuracy(trace, 'y', steps).accuracy))
      : null;
    return protocolRows(testId, group, {
      accuracy,
      velocityUnit,
      latency: median(responses.map((response) => response.latency)),
      peak: median(responses.map((response) => response.peak)),
    });
  }
  if (testId === 'anti-saccade') {
    const steps = changes ?? antiJumpSteps();
    const responses = presented ? observedResponses(traces, axis, steps, true, aligned) : [];
    const errorRate =
      responses.length > 0
        ? responses.filter((response) => !response.correct).length / responses.length
        : aligned && !presented
          ? meanOrNull(traces.map((trace) => antiSaccadeScore(trace, steps).errorRate))
          : null;
    const antiRows = protocolRows(testId, group, {
      errorRate,
      latency: median(responses.map((response) => response.latency)),
      correctionLatency: median(responses.flatMap((response) => response.correction ?? [])),
    }).map((row) => (aligned ? row : { ...row, flag: 'unscored' as const }));
    return responses.length === 0
      ? antiRows
      : [
          ...antiRows,
          reading('anti-support', 'Observed responses', responses.length, 'count', 'relative', 0),
        ];
  }
  if (testId === 'gaze-nystagmus') {
    const holds: PresentedPosition[] = presented
      ? [...presented]
      : GAZE_POSITIONS.map((target, i) => ({ ...target, stripe: null, tMs: i * 2000 }));
    const phases = holds.flatMap((hold, index) => {
      const start = hold.tMs + 260;
      const end = holds[index + 1]?.tMs ?? RECORD_MS;
      const holdAxis = hold.y !== 0.5 ? 'y' : 'x';
      return traces.flatMap((trace) => {
        const velocity = signedPhaseVelocity(trace, start, end, holdAxis, presented ? 260 : 0);
        if (velocity === null) return [];
        return [
          {
            spv: Math.abs(velocity),
            rapid:
              Math.abs(velocity) >= 0.005
                ? fastPhaseEstimate(trace, holdAxis, start, end, velocity)
                : null,
          },
        ];
      });
    });
    const strongest = phases
      .filter((part) => part.rapid !== null)
      .sort((a, b) => (b.rapid?.frequency ?? 0) - (a.rapid?.frequency ?? 0))[0];
    return protocolRows(testId, group, {
      slowVelocity: median(phases.map((part) => part.spv)),
      velocityUnit,
      beatHz: strongest?.rapid?.frequency,
      direction: strongest?.rapid?.direction,
    });
  }
  if (testId === 'okn') {
    const leftStart = presented?.find((item) => item.stripe === 'left')?.tMs;
    const rightStart = presented?.find((item) => item.stripe === 'right')?.tMs;
    const leftVelocity =
      !presented || (leftStart !== undefined && rightStart !== undefined)
        ? meanOrNull(
            traces.map((trace) =>
              signedPhaseVelocity(
                trace,
                (leftStart ?? 0) + 800,
                (rightStart ?? 5000) - 500,
                'x',
                presented ? 300 : 0,
              ),
            ),
          )
        : null;
    const rightVelocity =
      !presented || rightStart !== undefined
        ? meanOrNull(
            traces.map((trace) =>
              signedPhaseVelocity(
                trace,
                (rightStart ?? 5000) + 800,
                RECORD_MS - 500,
                'x',
                presented ? 300 : 0,
              ),
            ),
          )
        : null;
    const asymmetry = oknAsymmetry(leftVelocity, rightVelocity);
    const slowVelocity = meanOrNull([
      leftVelocity === null ? null : Math.abs(leftVelocity),
      rightVelocity === null ? null : Math.abs(rightVelocity),
    ]);
    const oknGain =
      aligned && boardWidth && slowVelocity !== null
        ? slowVelocity / (48 / 0.7 / boardWidth)
        : null;
    const rows = protocolRows(testId, group, {
      asymmetry,
      slowVelocity,
      oknGain,
      velocityUnit,
    }).map((row) => (aligned ? row : { ...row, flag: 'unscored' as const }));
    return presented && !aligned
      ? [
          ...rows,
          ...(leftVelocity === null
            ? []
            : [
                reading(
                  'okn-left',
                  'Eye velocity while stripes move left',
                  Math.abs(leftVelocity),
                  velocityUnit,
                  'relative',
                ),
              ]),
          ...(rightVelocity === null
            ? []
            : [
                reading(
                  'okn-right',
                  'Eye velocity while stripes move right',
                  Math.abs(rightVelocity),
                  velocityUnit,
                  'relative',
                ),
              ]),
        ]
      : rows;
  }
  if (testId === 'npc') {
    const left = traces.find((trace) => trace.eyeSide === 'left');
    const right = traces.find((trace) => trace.eyeSide === 'right');
    const auto =
      left && right ? npcBreak(separationSeries(left, right)) : { breakMs: null, recoveryMs: null };
    return protocolRows(testId, group, {
      npcCm: npc.cm,
      breakMs: npc.breakMs ?? auto.breakMs,
      recoveryMs: npc.recoveryMs ?? auto.recoveryMs,
    });
  }
  return [];
}

function fastPhaseEstimate(
  trace: EyeTrace,
  axis: 'x' | 'y',
  start: number,
  end: number,
  slow: number,
) {
  let peaks = 0;
  let lastFast = -Infinity;
  let fastAccumulated = 0;
  let support = 0;
  const direction = -Math.sign(slow);
  const points = trace.points.filter((point) => point.tMs >= start && point.tMs <= end);
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const b = points[i];
    const dt = b.tMs - a.tMs;
    const prev = a[axis];
    const next = b[axis];
    if (prev === null || next === null || dt <= 0 || dt > 40) {
      fastAccumulated = 0;
      continue;
    }
    support += dt;
    const distance = (next - prev) * direction;
    fastAccumulated = (distance * 1000) / dt > 1.5 ? fastAccumulated + distance : 0;
    if (fastAccumulated >= 0.025 && b.tMs - lastFast > 120) {
      peaks++;
      lastFast = b.tMs;
      fastAccumulated = 0;
    }
  }
  if (peaks < 2 || support < (end - start) * 0.7) return null;
  return {
    frequency: (peaks * 1000) / support,
    direction: axis === 'x' ? (direction > 0 ? 'right' : 'left') : direction > 0 ? 'down' : 'up',
  };
}

/** Responses derived from actual presentation commits. First-frame clock offset is estimated. */
function shiftResponses(
  trace: EyeTrace,
  axis: 'x' | 'y',
  steps: readonly Step[],
  anti: boolean,
  aligned: boolean,
) {
  const responses: {
    latency: number;
    peak: number;
    correct: boolean;
    correction: number | null;
  }[] = [];
  const threshold = aligned ? 0.06 : 0.025;
  for (const step of steps) {
    if (step.tMs < 0) continue;
    const available = trace.points.filter(
      (point) => point.tMs >= step.tMs - 180 && point.tMs <= step.tMs + 680,
    );
    const base = median(
      available.flatMap((point) => (point.tMs < step.tMs ? (point[axis] ?? []) : [])),
    );
    const before = available.filter((point) => point.tMs < step.tMs);
    const tail = continuousSegments(before, axis).at(-1);
    if (
      base === null ||
      !tail ||
      tail.length < 4 ||
      tail.at(-1)!.tMs - tail[0].tMs < 55 ||
      step.tMs - tail.at(-1)!.tMs > 45
    )
      continue;
    const baseline = median(tail.map((point) => point[axis]!)) ?? base;
    const detected = available.findIndex((point, index) => {
      const a = point[axis];
      const b = available[index + 1]?.[axis];
      return (
        point.tMs >= step.tMs + 70 &&
        a !== null &&
        b != null &&
        available[index + 1].tMs - point.tMs <= 40 &&
        Math.abs(a - baseline) >= threshold &&
        Math.sign(a - baseline) === Math.sign(b - baseline)
      );
    });
    if (detected < 0) continue;
    const onset = available[detected];
    const bridge = available.filter(
      (point) => point.tMs >= tail.at(-1)!.tMs && point.tMs <= onset.tMs,
    );
    if (continuousSegments(bridge, axis)[0]?.length !== bridge.length) continue;
    const moved = Math.sign(onset[axis]! - baseline);
    const direction = Math.sign(step.to - step.from) * (anti ? -1 : 1);
    const earlier = available[detected - 1];
    if (
      !earlier ||
      earlier[axis] === null ||
      onset.tMs - earlier.tMs > 65 ||
      Math.abs(earlier[axis] - baseline) >= threshold
    )
      continue;
    let peak = 0;
    for (
      let index = detected;
      index < available.length && available[index].tMs <= onset.tMs + 100;
      index++
    ) {
      const a = available[index - 1];
      const b = available[index];
      const previous = a[axis];
      const next = b[axis];
      const interval = b.tMs - a.tMs;
      if (previous === null || next === null || interval <= 0 || interval > 45) break;
      peak = Math.max(peak, (Math.abs(next - previous) * 1000) / interval);
    }
    const correct = moved === direction;
    const corrected = correct
      ? null
      : available
          .slice(detected + 1)
          .find(
            (point) => point[axis] !== null && (point[axis]! - baseline) * direction >= threshold,
          );
    responses.push({
      latency: onset.tMs - step.tMs,
      peak,
      correct,
      correction: corrected ? corrected.tMs - onset.tMs : null,
    });
  }
  return responses;
}

function presentedSteps(presented: readonly PresentedPosition[], axis: 'x' | 'y'): Step[] {
  return presented.flatMap((item, index) => {
    const before = presented[index - 1];
    return before &&
      before[axis] !== item[axis] &&
      Number.isFinite(item.tMs) &&
      item.tMs > before.tMs
      ? [{ tMs: item.tMs, from: before[axis], to: item[axis] }]
      : [];
  });
}

export const CONTINUOUS_GAP_MS = 45;
export const RELATIVE_PURSUIT_MIN_MS = 1800;

function continuousSegments(points: readonly TracePoint[], axis: 'x' | 'y'): TracePoint[][] {
  const segments: TracePoint[][] = [];
  let current: TracePoint[] = [];
  for (const point of points) {
    const previous = current.at(-1);
    if (
      point[axis] === null ||
      !Number.isFinite(point[axis]) ||
      !Number.isFinite(point.tMs) ||
      (previous && (point.tMs <= previous.tMs || point.tMs - previous.tMs > CONTINUOUS_GAP_MS))
    ) {
      if (current.length > 0) segments.push(current);
      current = [];
    }
    if (point[axis] !== null && Number.isFinite(point[axis]) && Number.isFinite(point.tMs))
      current.push(point);
  }
  if (current.length > 0) segments.push(current);
  return segments;
}

function observedResponses(
  traces: readonly EyeTrace[],
  axis: 'x' | 'y',
  steps: readonly Step[],
  anti: boolean,
  aligned: boolean,
) {
  // Pick the eye with the most supported trials. Never count a binocular response twice.
  return (
    traces
      .map((trace) => shiftResponses(trace, axis, steps, anti, aligned))
      .sort((a, b) => b.length - a.length)[0] ?? []
  );
}

function reading(
  id: string,
  label: string,
  value: number,
  unit: string,
  source: 'relative' | 'estimated',
  digits = 2,
): MetricRow {
  return { id, label, value: formatMetric(value, digits), unit, source, flag: 'unscored' };
}

// Check each eye separately. A high average sample rate can still hide
// frequent gaps that leave no uninterrupted interval for correlation.
export function longestPursuitIntervalMs(traces: readonly EyeTrace[]): number | null {
  let longest: number | null = null;
  for (const trace of traces) {
    for (const points of continuousSegments(trace.points, 'x')) {
      if (points.length < 2) continue;
      const span = points.at(-1)!.tMs - points[0].tMs;
      if (longest === null || span > longest) longest = span;
    }
  }
  return longest;
}

export function hasPursuitWindow(traces: readonly EyeTrace[]): boolean {
  const span = longestPursuitIntervalMs(traces);
  return span !== null && span >= RELATIVE_PURSUIT_MIN_MS;
}

/** Relative front-camera results, intentionally separate from calibrated results. */
export function relativeCoreRows(
  testId: 'smooth-pursuit' | 'horizontal-saccades',
  traces: readonly EyeTrace[],
  displayed: readonly PresentedPosition[],
): MetricRow[] {
  if (displayed.length < 2) return [];
  if (testId === 'horizontal-saccades') {
    const responses = observedResponses(traces, 'x', presentedSteps(displayed, 'x'), false, false);
    const latency = median(responses.map((response) => response.latency));
    const peak = median(responses.map((response) => response.peak));
    return latency === null || peak === null
      ? []
      : [
          reading('relative-latency', 'Estimated response latency', latency, 'ms', 'estimated', 0),
          reading('relative-peak', 'Relative peak eye velocity', peak, 'eye-width/s', 'relative'),
          reading('relative-steps', 'Observed responses', responses.length, 'count', 'relative', 0),
        ];
  }
  const candidates = traces
    .flatMap((trace) => continuousSegments(trace.points, 'x'))
    .map((segment) => {
      const pairs: [eye: number, target: number, time: number][] = [];
      let targetIndex = 0;
      for (const point of segment) {
        if (point.tMs < displayed[0].tMs || point.tMs > displayed[displayed.length - 1].tMs)
          continue;
        while (targetIndex + 1 < displayed.length && displayed[targetIndex + 1].tMs <= point.tMs)
          targetIndex++;
        const target = displayed[targetIndex];
        if (point.tMs - target.tMs <= 75 && Number.isFinite(target.x)) {
          pairs.push([point.x!, target.x, point.tMs]);
        }
      }
      return pairs;
    })
    .filter(
      (pairs) => pairs.length > 10 && pairs.at(-1)![2] - pairs[0][2] >= RELATIVE_PURSUIT_MIN_MS,
    )
    .sort((a, b) => b.at(-1)![2] - b[0][2] - (a.at(-1)![2] - a[0][2]));
  for (const pairs of candidates) {
    const xs = pairs.map(([eye]) => eye);
    const ys = pairs.map(([, target]) => target);
    if (Math.max(...xs) - Math.min(...xs) < 0.012 || Math.max(...ys) - Math.min(...ys) < 0.25)
      continue;
    const x0 = meanOrNull(xs)!;
    const y0 = meanOrNull(ys)!;
    let xx = 0;
    let yy = 0;
    let xy = 0;
    for (const [eye, target] of pairs) {
      const x = eye - x0;
      const y = target - y0;
      xx += x * x;
      yy += y * y;
      xy += x * y;
    }
    if (xx > 0 && yy > 0) {
      return [
        reading(
          'relative-follow',
          'Eye and target correlation',
          xy / Math.sqrt(xx * yy),
          'ratio',
          'relative',
        ),
      ];
    }
  }
  return [];
}
