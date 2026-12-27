import { fileRate } from './fileRate';
import { Directory, File, Paths } from 'expo-file-system';
import type { PupilTrackingResult } from '../eyetracking/tracking/trackingTypes';
import type { TracePoint } from '../clinic/types';
import type { PreviewRecordingReport } from './livePreview';

export type ReviewClip = {
  uri: string;
  width: number;
  height: number;
  eyes: { eyeSide: 'left' | 'right'; points: TracePoint[] }[];
};

export function recordingStats(report: PreviewRecordingReport) {
  const durationMs = report.extractorDurationUs == null ? null : report.extractorDurationUs / 1000;
  const frames = report.extractorSampleCount;
  return {
    fps: fileRate(frames, report.extractorDurationUs),
    durationMs,
  };
}

export function localFileUri(path: string): string {
  return path.startsWith('/') ? `file://${path}` : path;
}

export function deleteTemporaryFile(path: string | null | undefined) {
  if (path) {
    const file = new File(localFileUri(path));
    if (file.exists) file.delete();
    if (file.exists) throw Error('Temporary file not removed');
  }
}

const rearSample = /^preview_clinic-[^/%?#\\]+_1280x720_240fps_[0-9]+[.]mp4$/;
export function deleteSourceFile(path: string | null | undefined) {
  if (!path) return;
  const root = new Directory(Paths.cache, 'highspeed').uri.replace(/\/+$/, '') + '/';
  const uri = localFileUri(path);
  if (!uri.startsWith(root) || !rearSample.test(uri.slice(root.length)))
    throw Error('Unexpected source file');
  deleteTemporaryFile(uri);
}

// Call only before opening a new camera, while no recorder owns the cache.
export function cleanAbandonedSourceFiles() {
  const directory = new Directory(Paths.cache, 'highspeed');
  if (!directory.exists) return;
  for (const entry of directory.list()) {
    if (entry instanceof File && rearSample.test(entry.name)) deleteSourceFile(entry.uri);
  }
}

/** Remove only clinician temporary capture files left after process death. */
export function cleanAbandonedRecordings() {
  for (const [folder, pattern] of [
    ['highspeed', /^preview_clinic-.*\.mp4$/],
    ['Print', /\.pdf$/],
  ] as const) {
    const directory = new Directory(Paths.cache, folder);
    if (!directory.exists) continue;
    for (const entry of directory.list()) {
      if (entry instanceof File && pattern.test(entry.name)) deleteTemporaryFile(entry.uri);
    }
  }
}

export function reviewClip(
  path: string,
  width: number,
  height: number,
  tracked: readonly PupilTrackingResult[],
): ReviewClip {
  const start = tracked.find((item) => item.decodedPtsUs !== null)?.decodedPtsUs ?? 0;
  const eyes = (['left', 'right'] as const).map((eyeSide) => ({
    eyeSide,
    points: tracked.flatMap((row) => {
      if (row.eyeSide !== eyeSide || row.decodedPtsUs === null || row.ptsEstimated) return [];
      return [
        {
          tMs: (row.decodedPtsUs - start) / 1000,
          x: row.trackedCentroidX === null ? null : row.trackedCentroidX / width,
          y: row.trackedCentroidY === null ? null : row.trackedCentroidY / height,
        },
      ];
    }),
  }));
  return { uri: localFileUri(path), width, height, eyes };
}

export function pupilAt(points: readonly TracePoint[], timeMs: number): TracePoint | undefined {
  let first = 0;
  let last = points.length;
  while (first < last) {
    const middle = Math.floor((first + last) / 2);
    if (points[middle].tMs < timeMs) first = middle + 1;
    else last = middle;
  }
  const next = points[first];
  const before = points[first - 1];
  const point = before && (!next || timeMs - before.tMs < next.tMs - timeMs) ? before : next;
  return point && Math.abs(point.tMs - timeMs) <= 25 && point.x !== null && point.y !== null
    ? point
    : undefined;
}
