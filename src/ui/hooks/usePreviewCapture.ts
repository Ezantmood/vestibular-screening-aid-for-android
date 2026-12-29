import { createContext, useContext, useCallback, useEffect, useRef, useState } from 'react';
import { LiveAlignment } from '../../eyetracking/calibration/liveAlignment';
import { matchesPreview, sameMode } from '../../camera/fixedModes';
import { MAX_CLOCK_DRIFT_MS } from '../../camera/frameAudit';
import { AppState } from 'react-native';
import { ProbeCleanupFailure } from '../../camera/sourceProbe';
import { deleteSourceFile, deleteTemporaryFile } from '../../camera/temporaryRecording';
import type { FixedMode } from '../../camera/fixedModes';
import type { NativeFramingSample, PreviewRecordingReport } from '../../camera/livePreview';
import {
  LivePupils,
  permitsEyeCapture,
  type EyeDiagnostics,
  type EyeMinimum,
  type LivePupilStatus,
} from '../../eyetracking/livePupils';
import {
  CaptureCancelled,
  EyeTrackingNotReady,
  prepareRecording,
} from '../../camera/recordingPreparation';
import {
  closePreviewCamera,
  openPreviewCamera,
  startFraming,
  startPreviewRecording,
  startSourceRecording,
  stopFraming,
  stopPreviewRecording,
} from '../../camera/livePreview';

type Stage = 'closed' | 'opening' | 'preview' | 'countdown' | 'recording' | 'finishing' | 'closing';
export { CaptureCancelled, EyeTrackingNotReady } from '../../camera/recordingPreparation';

type PreviewCaptureResult = PreviewRecordingReport & { eyeDiagnostics?: EyeDiagnostics };

export function useLocalCapture(
  clinicianTemporary = false,
  diagnostics = false,
  sourceCheck = false,
  enabled = true,
) {
  const [alignment] = useState(() => new LiveAlignment());
  const [mode, setMode] = useState<FixedMode>();
  const panelFeed = useRef<((sample: NativeFramingSample) => void) | null>(null);
  const clinical = clinicianTemporary && !sourceCheck;
  const wallOffset = useRef<number | null>(null);
  const sourceInterrupted = useRef(false);
  const clockOK = useCallback(
    () =>
      wallOffset.current === null ||
      Math.abs(Date.now() - performance.now() - wallOffset.current) <= MAX_CLOCK_DRIFT_MS,
    [],
  );
  const isActive = (expected: FixedMode) =>
    mounted.current &&
    !closing.current &&
    (!clinical || clockOK()) &&
    sameMode(activeMode.current, expected);
  const [stage, setStage] = useState<Stage>('closed');
  const [error, setError] = useState<string | null>(null);
  const [countdown, setCountdown] = useState(0);
  const [elapsed, setElapsed] = useState(0);
  const mounted = useRef(true);
  const operation = useRef(false);
  const closing = useRef<Promise<void> | null>(null);
  const cancelled = useRef(false);
  const activeMode = useRef<FixedMode | null>(null);
  const startTime = useRef(0);
  const recording = useRef(false);
  const [eyes] = useState(() => new LivePupils(diagnostics));
  const [eyeStatus, setEyeStatus] = useState<LivePupilStatus>('waiting');
  const [eyeReady, setEyeReady] = useState<EyeMinimum | null>(null);
  const [lastEyeDiagnostics, setLastEyeDiagnostics] = useState<EyeDiagnostics>();

  const clearEyes = useCallback(
    (newView = false) => {
      eyes.reset(newView);
      if (mounted.current) {
        setEyeStatus('waiting');
        setEyeReady(null);
      }
    },
    [eyes],
  );

  function observeEyes(sample: NativeFramingSample) {
    const now = performance.now();
    if (clinical) alignment.observe(sample, now);
    if (!eyes.observe(sample, now)) return false;
    setEyeStatus(eyes.status(now));
    setEyeReady(eyeReadiness());
    return true;
  }

  function eyeReadiness() {
    const now = performance.now();
    const ready = eyes.readiness(now);
    if (!clinical || !ready) return ready;
    const side = alignment.available(now);
    return !side ? null : side === 'both' ? 'both' : 'one';
  }

  const close = useCallback(() => {
    cancelled.current = true;
    if (closing.current) return closing.current;
    clearEyes(true);
    alignment.requireNew(performance.now());
    activeMode.current = null;
    if (mounted.current) setStage('closing');
    closing.current = (async () => {
      try {
        await stopPreviewRecording();
        await stopFraming();
        await closePreviewCamera();
      } finally {
        activeMode.current = null;
        closing.current = null;
        if (mounted.current) {
          setStage('closed');
          setMode(undefined);
        }
      }
    })();
    return closing.current;
  }, [clearEyes, alignment]);

  useEffect(() => {
    if (!enabled) return;
    mounted.current = true;
    const subscription = AppState.addEventListener('change', (state) => {
      if (state !== 'active' && (activeMode.current || operation.current)) void close();
    });
    return () => {
      mounted.current = false;
      cancelled.current = true;
      subscription.remove();
      if (activeMode.current !== null) {
        void close();
      }
    };
  }, [close, enabled]);

  useEffect(() => {
    if (stage !== 'recording') return;
    const timer = setInterval(() => setElapsed((Date.now() - startTime.current) / 1000), 250);
    return () => clearInterval(timer);
  }, [stage]);

  async function open(mode: FixedMode) {
    if (!enabled || operation.current || closing.current || activeMode.current) return;
    operation.current = true;
    cancelled.current = false;
    setError(null);
    clearEyes(true);
    sourceInterrupted.current = false;
    alignment.open(mode.lensFacing === 'FRONT');
    wallOffset.current = Date.now() - performance.now();
    setMode(mode);
    eyes.beginPhase('preview', performance.now());
    setLastEyeDiagnostics(undefined);
    setStage('opening');
    try {
      const opened = await openPreviewCamera(
        mode.cameraId,
        mode.width,
        mode.height,
        mode.fpsMin,
        mode.fpsMax,
        clinicianTemporary,
      );
      if (!matchesPreview(opened, mode)) throw Error('Active preview differs from selected source');
      if (cancelled.current || !mounted.current) {
        await close();
        return;
      }
      activeMode.current = mode;
      if (
        (mode.lensFacing === 'FRONT' || (clinicianTemporary && !sourceCheck)) &&
        !(await startFraming(clinical ? 100 : clinicianTemporary ? 300 : 500, clinicianTemporary))
      )
        throw Error('Preview framing unavailable');
      if (cancelled.current || !mounted.current) {
        await close();
        return;
      }
      if (mounted.current) setStage('preview');
    } catch (e) {
      await close();
      if (mounted.current) setError(e instanceof Error ? e.message : String(e));
    } finally {
      operation.current = false;
    }
  }

  async function capture(
    mode: FixedMode,
    duration: number,
    onRecording?: (cancelled: () => boolean) => void | Promise<void>,
    options?: { countdownSeconds?: number; eyes?: EyeMinimum; sourceCheck?: boolean },
  ): Promise<PreviewCaptureResult> {
    if (operation.current || stage !== 'preview' || !sameMode(activeMode.current, mode)) {
      throw new Error('Mở camera và căn mặt trước khi ghi hình.');
    }
    operation.current = true;
    cancelled.current = false;
    setError(null);
    try {
      const minimum = options?.eyes;
      const eyesReady = minimum
        ? () =>
            permitsEyeCapture(eyeReadiness(), minimum) &&
            (!clinical || (!!alignment.selection && alignment.ready(performance.now())))
        : undefined;
      if (eyesReady && !eyesReady()) throw new EyeTrackingNotReady();
      eyes.beginPhase('countdown', performance.now());
      setStage('countdown');
      for (let remaining = options?.countdownSeconds ?? 3; remaining > 0; remaining -= 1) {
        if (cancelled.current || !mounted.current) throw new CaptureCancelled('Đã hủy đếm ngược.');
        setCountdown(remaining);
        await new Promise((resolve) => setTimeout(resolve, 1000));
      }
      await prepareRecording(() => cancelled.current || !mounted.current, onRecording, eyesReady);
      eyes.beginPhase('recording', performance.now());
      setCountdown(0);
      setElapsed(0);
      startTime.current = Date.now();
      recording.current = true;
      setStage('recording');
      let result: PreviewRecordingReport;
      try {
        result = options?.sourceCheck
          ? await startSourceRecording()
          : await startPreviewRecording(duration);
      } catch (cause) {
        if (clinical && activeMode.current) {
          sourceInterrupted.current = true;
          await close();
        }
        throw cause;
      } finally {
        recording.current = false;
      }
      function discardFailedCapture() {
        if (!options?.sourceCheck) return deleteTemporaryFile(result.filePath);
        try {
          deleteSourceFile(result.filePath);
        } catch {
          throw new ProbeCleanupFailure();
        }
      }
      // Pause also tears down the recorder. A cancelled take may resume
      // only if Camera2 returned the same preview on the same clock.
      if (
        clinical &&
        activeMode.current &&
        mounted.current &&
        (!matchesPreview(result, mode) || !result.previewResumed || alignment.unsafe || !clockOK())
      ) {
        sourceInterrupted.current = true;
        try {
          discardFailedCapture();
        } finally {
          await close();
        }
        throw new Error('Capture preview unavailable');
      }
      if (cancelled.current || !mounted.current) {
        discardFailedCapture();
        throw new CaptureCancelled('Đã đóng camera.');
      }
      setStage('finishing');
      if (!result.previewActive) activeMode.current = null;
      if (result.recordingStatus !== 'SUCCESS' || !result.filePath) {
        discardFailedCapture();
        throw new Error(result.error ?? 'Không lưu được video. Mở lại camera và thử lại.');
      }
      if (!Array.isArray(result.sensorTimestampsNs)) {
        discardFailedCapture();
        throw new Error('Cần cài bản Android mới để dùng luồng ghi hình này.');
      }
      return { ...result, eyeDiagnostics: eyes.diagnostics() };
    } finally {
      recording.current = false;
      operation.current = false;
      if (mounted.current) {
        if (diagnostics) setLastEyeDiagnostics(eyes.diagnostics());
        eyes.resumePreview(performance.now());
        if (clinical && activeMode.current) {
          // Camera2 reconfigures its recorder after every take. Discard
          // any cue computed on the old preview, even if it just arrived.
          clearEyes();
          alignment.requireNew(performance.now());
        }
        setCountdown(0);
        if (activeMode.current !== null) setStage('preview');
        else setStage('closed');
      }
    }
  }

  async function stop() {
    if (recording.current) {
      setStage('finishing');
      await stopPreviewRecording();
    } else {
      cancelled.current = true;
    }
  }

  async function pause() {
    cancelled.current = true;
    await stop();
  }

  return {
    mode,
    alignment,
    sourceInterrupted,
    isActive,
    clockOK,
    hosted: false,
    listen(listener: (sample: NativeFramingSample) => void) {
      panelFeed.current = listener;
      return () => {
        if (panelFeed.current === listener) panelFeed.current = null;
      };
    },
    deliver(sample: NativeFramingSample) {
      panelFeed.current?.(sample);
    },
    stage,
    error,
    countdown,
    elapsed,
    open,
    close,
    capture,
    stop,
    pause,
    eyeStatus,
    eyeReady,
    eyeReadiness,
    observeEyes,
    clearEyes,
    lastEyeDiagnostics,
  };
}
export type PreviewCaptureController = ReturnType<typeof useLocalCapture> & {
  rejectUnsafeRecording?: (cause: unknown) => boolean;
};
export const VisitCaptureContext = createContext<PreviewCaptureController | null>(null);
export function usePreviewCapture(
  clinicianTemporary = false,
  diagnostics = false,
  sourceCheck = false,
): PreviewCaptureController {
  const shared = useContext(VisitCaptureContext);
  const useShared = !!shared && clinicianTemporary && !sourceCheck;
  const local = useLocalCapture(clinicianTemporary, diagnostics, sourceCheck, !useShared);
  return useShared ? shared : local;
}
