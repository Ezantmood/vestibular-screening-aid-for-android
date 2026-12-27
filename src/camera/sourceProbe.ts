import { portraitFaceRotation, type FixedMode } from './fixedModes';
import type { FramePipelineReport } from './framePipeline';
import type { PreviewRecordingReport, PreviewStateSnapshot } from './livePreview';
import { PROBE_SECONDS, rearProbeMode, sourceTiming } from './sourceTiming';

export type Lens = 'FRONT' | 'BACK';
export function selectSource(modes: FixedMode[], lens: Lens) {
  const candidates = modes.filter((m) =>
    lens === 'BACK'
      ? rearProbeMode(m)
      : lens === 'FRONT' &&
        m.lensFacing === 'FRONT' &&
        m.fpsMin === 120 &&
        m.fpsMax === 120 &&
        m.width === 1920 &&
        m.height === 1080 &&
        [0, 90, 180, 270].includes(m.sensorOrientation ?? -1),
  );
  if (candidates.length !== 1 || !candidates[0].cameraId) throw Error('Missing or ambiguous lens');
  return candidates[0];
}

export function matchesPreview(mode: FixedMode, snapshot: PreviewStateSnapshot) {
  return (
    snapshot.state === 'PREVIEW' &&
    snapshot.previewActive === true &&
    snapshot.recording === false &&
    snapshot.previewSurfaceValid === true &&
    snapshot.owner === 'preview' &&
    snapshot.cameraId === mode.cameraId &&
    snapshot.lensFacing === mode.lensFacing &&
    snapshot.width === mode.width &&
    snapshot.height === mode.height &&
    snapshot.fpsMin === mode.fpsMin &&
    snapshot.fpsMax === mode.fpsMax
  );
}

type SourceActions = {
  cancelled: () => boolean;
  capture: (mode: FixedMode, seconds: number) => Promise<PreviewRecordingReport>;
  close: () => Promise<void>;
  inspect: (path: string, rotation: number) => Promise<FramePipelineReport>;
  remove: (path: string) => void;
};
export class ProbeCleanupFailure extends Error {}

// No patient, calibration, stimulus or result APIs are reachable here.
// Cleanup must complete before even an aggregate can leave the operation.
export async function runSourceProbe(mode: FixedMode, actions: SourceActions) {
  let path: string | null = null;
  try {
    if (!rearProbeMode(mode) || actions.cancelled()) throw Error('Not eligible for rear check');
    let sample: PreviewRecordingReport;
    try {
      sample = await actions.capture(mode, PROBE_SECONDS);
      path = sample.filePath;
    } finally {
      await actions.close();
    }
    if (
      !path ||
      sample.manualStop ||
      sample.recordingStatus !== 'SUCCESS' ||
      sample.error ||
      sample.cameraId !== mode.cameraId ||
      sample.lensFacing !== 'BACK' ||
      sample.width !== mode.width ||
      sample.height !== mode.height ||
      sample.fpsMin !== mode.fpsMin ||
      sample.fpsMax !== mode.fpsMax ||
      actions.cancelled()
    )
      throw Error('Interrupted');
    const analysis = await actions.inspect(path, portraitFaceRotation(mode));
    if (actions.cancelled()) throw Error('Interrupted');
    return sourceTiming(mode, sample, analysis);
  } finally {
    if (path) {
      try {
        actions.remove(path);
      } catch {
        throw new ProbeCleanupFailure();
      }
    }
  }
}
