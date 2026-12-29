// Shared Camera2 fixed high-speed mode listing (P1 probe → P2/P3 screens).
// A mode qualifies only with an exact fixed [fps, fps] range — never a range
// maximum. Ordering is FRONT 1080p120 first (MVP eye-tracking candidate),
// then rear 1080p120, other 120fps modes, then 240fps benchmarks.

import type { Camera2ProbeResult } from './camera2ProbeTypes';

export interface FixedMode {
  cameraId: string;
  lensFacing: string;
  width: number;
  height: number;
  fpsMin: number;
  fpsMax: number;
  label: string;
  sensorOrientation?: number | null;
}

/** App orientation is locked to upright portrait. Use Camera2 metadata rather
 * than asking a face detector to guess a different image direction per frame. */
export function portraitFaceRotation(mode: FixedMode): number {
  const rotation = mode.sensorOrientation;
  if (rotation === 0 || rotation === 90 || rotation === 180 || rotation === 270) return rotation;
  throw new Error('Chưa đọc được hướng cảm biến camera. Chuẩn bị lại camera trước khi ghi.');
}

/** P2 architecture correction: FRONT 1920×1080 @ fixed 120fps is primary. */
export function modePriority(mode: FixedMode): number {
  if (mode.lensFacing === 'FRONT' && mode.width === 1920 && mode.fpsMax === 120) {
    return 0;
  }
  if (mode.lensFacing === 'BACK' && mode.width === 1920 && mode.fpsMax === 120) {
    return 1;
  }
  if (mode.fpsMax === 120) {
    return 2;
  }
  if (mode.fpsMax === 240) {
    return 3;
  }
  return 4;
}

export function collectFixedModes(cameras: Camera2ProbeResult[]): FixedMode[] {
  const found: FixedMode[] = [];
  for (const camera of cameras) {
    if (!camera.constrainedHighSpeedVideoSupported) {
      continue;
    }
    for (const entry of camera.highSpeedVideoSizes) {
      for (const range of entry.fpsRanges) {
        if (range.min !== range.max) {
          continue;
        }
        found.push({
          cameraId: camera.cameraId,
          lensFacing: camera.lensFacing,
          width: entry.width,
          height: entry.height,
          fpsMin: range.min,
          fpsMax: range.max,
          label:
            `Cam ${camera.cameraId} ${camera.lensFacing} ` +
            `${entry.width}x${entry.height} [${range.min},${range.max}]`,
          sensorOrientation: camera.sensorOrientation,
        });
      }
    }
  }
  found.sort((a, b) => modePriority(a) - modePriority(b));
  return found;
}

// A requested AE range is never evidence of the delivered frame rate.
// Prefer a balanced ordinary stream. Keep diagnostics on collectFixedModes.
export function trialModes(cameras: Camera2ProbeResult[]): FixedMode[] {
  const modes: FixedMode[] = [];
  for (const c of cameras) {
    if (c.error || c.sensorOrientation == null || !['FRONT', 'BACK'].includes(c.lensFacing))
      continue;
    const ranges = new Map<number, number>();
    for (const { min, max } of c.aeFpsRanges ?? []) {
      if (min > 0 && max >= min && max < 120) ranges.set(max, Math.max(min, ranges.get(max) ?? 0));
    }
    for (const { width, height } of c.recordingSizes ?? []) {
      for (const [fpsMax, fpsMin] of ranges) {
        modes.push({
          cameraId: c.cameraId,
          lensFacing: c.lensFacing,
          sensorOrientation: c.sensorOrientation,
          width,
          height,
          fpsMin,
          fpsMax,
          label:
            'Cam ' +
            c.cameraId +
            ' ' +
            c.lensFacing +
            ' ' +
            width +
            'x' +
            height +
            ' [' +
            fpsMin +
            ',' +
            fpsMax +
            ']',
        });
      }
    }
  }
  modes.push(
    ...collectFixedModes(cameras).filter(
      (m) =>
        m.fpsMax >= 120 && m.sensorOrientation != null && ['FRONT', 'BACK'].includes(m.lensFacing),
    ),
  );
  const rank = (m: FixedMode) =>
    (m.lensFacing === 'FRONT' ? 0 : 10000) +
    (m.fpsMax === 30 ? 0 : m.fpsMax === 60 ? 100 : m.fpsMax >= 120 ? 300 : 200) +
    Math.abs(m.height - 720) / 100;
  return modes.sort((a, b) => rank(a) - rank(b));
}

/** Compare the actual native report both at open and after the recorder has been reconfigured. */
export function matchesPreview(
  report: {
    sessionState: string;
    previewActive: boolean;
    error: string | null;
    cameraId: string;
    lensFacing: string;
    width: number;
    height: number;
    fpsMin: number;
    fpsMax: number;
  },
  selected: FixedMode,
) {
  return (
    report.sessionState === 'CONFIGURED' &&
    report.previewActive &&
    report.error === null &&
    report.cameraId === selected.cameraId &&
    report.lensFacing === selected.lensFacing &&
    report.width === selected.width &&
    report.height === selected.height &&
    report.fpsMin === selected.fpsMin &&
    report.fpsMax === selected.fpsMax
  );
}

/** Match the camera used for calibration even if enumeration order or labels change. */
export function sameMode(mode: FixedMode | undefined | null, selected: FixedMode) {
  return (
    !!mode &&
    mode.cameraId === selected.cameraId &&
    mode.lensFacing === selected.lensFacing &&
    mode.sensorOrientation === selected.sensorOrientation &&
    mode.width === selected.width &&
    mode.height === selected.height &&
    mode.fpsMin === selected.fpsMin &&
    mode.fpsMax === selected.fpsMax
  );
}
export function alignedTrialModes(probe: Camera2ProbeResult[], selected?: FixedMode): FixedMode[] {
  if (!selected) return [];
  return trialModes(probe)
    .filter((mode) => sameMode(mode, selected))
    .slice(0, 1);
}
