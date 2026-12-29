export class CaptureCancelled extends Error {}
export class EyeTrackingNotReady extends CaptureCancelled {}

// A second face can enter a clip between live preview callbacks. Never
// allow a result, a replay or reuse of that alignment after a conflict.
export class RecordingFaceError extends Error {
  constructor(readonly multiple: boolean) {
    super(multiple ? 'Multiple faces in recording' : 'Unconfirmed face in recording');
  }
}
export function checkRecordedFaces(
  samples: readonly {
    faceDetected: boolean;
    independentFaceCount?: number | null;
    error?: string | null;
  }[],
) {
  if (samples.some((s) => (s.independentFaceCount ?? 0) > 1)) throw new RecordingFaceError(true);
  if (
    samples.some(
      (s) => s.error === 'face-disagreement' || (s.faceDetected && s.independentFaceCount !== 1),
    )
  )
    throw new RecordingFaceError(false);
}

/** Recheck cancellation after asynchronous setup, before starting the recorder. */
export async function prepareRecording(
  cancelled: () => boolean,
  prepare?: (cancelled: () => boolean) => void | Promise<void>,
  eyesReady?: () => boolean,
): Promise<void> {
  if (cancelled()) throw new CaptureCancelled('Đã hủy ghi hình.');
  await prepare?.(cancelled);
  if (cancelled()) throw new CaptureCancelled('Đã hủy ghi hình.');
  if (eyesReady && !eyesReady()) throw new EyeTrackingNotReady();
}
