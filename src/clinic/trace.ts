import { traceFromSamples } from './rules';
import type { EyeSignalSummary, EyeTrace } from './types';

/** Downsample processed pupil samples. Times are milliseconds from the first decoded PTS. */
export function tracesFromProcessed(
  eyes: readonly {
    eyeSide: 'left' | 'right';
    samples: readonly {
      raw: { decodedPtsUs: number | null };
      processedX: number | null;
      processedY: number | null;
    }[];
  }[],
  maxPoints = 80,
  originPtsUs?: number,
): EyeTrace[] {
  return eyes.map((eye) => {
    const start =
      originPtsUs ??
      eye.samples.find((sample) => sample.raw.decodedPtsUs !== null)?.raw.decodedPtsUs ??
      0;
    return traceFromSamples(
      eye.eyeSide,
      eye.samples.flatMap((sample) =>
        sample.raw.decodedPtsUs === null
          ? []
          : [
              {
                tMs: (sample.raw.decodedPtsUs - start) / 1000,
                x: sample.processedX,
                y: sample.processedY,
              },
            ],
      ),
      maxPoints,
    );
  });
}

/** Require several distinct paired observations before accepting a manual NPC reading. */
export function hasPairedEyes(traces: readonly EyeTrace[]): boolean {
  const times = (side: 'left' | 'right') =>
    new Set(
      traces
        .find((trace) => trace.eyeSide === side)
        ?.points.filter((point) => Number.isFinite(point.x) && Number.isFinite(point.y))
        .map((point) => point.tMs),
    );
  const right = times('right');
  let count = 0;
  for (const time of times('left')) {
    if (right.has(time) && ++count >= 3) return true;
  }
  return false;
}

/** When both eyes were visible, their shared time is counted only once. */
export function summarizeEyeSignal(eyes: readonly EyeTrace[]): EyeSignalSummary {
  const observed = new Set<number>();
  const intervals = new Map<number, number>();
  for (const eye of eyes) {
    let previous: number | null = null;
    for (const point of eye.points) {
      if (
        !Number.isFinite(point.tMs) ||
        point.x === null ||
        point.y === null ||
        !Number.isFinite(point.x) ||
        !Number.isFinite(point.y)
      ) {
        previous = null;
        continue;
      }
      observed.add(point.tMs);
      if (previous !== null && point.tMs > previous && point.tMs - previous <= 45) {
        intervals.set(previous, Math.max(intervals.get(previous) ?? 0, point.tMs - previous));
      }
      previous = point.tMs;
    }
  }
  return {
    observedFrames: observed.size,
    observedMs: [...intervals.values()].reduce((total, dt) => total + dt, 0),
  };
}
