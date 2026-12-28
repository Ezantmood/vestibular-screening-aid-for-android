import { useCallback, useEffect, useRef, useState } from 'react';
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

export function usePreviewCapture(
  clinicianTemporary = false,
  diagnostics = false,
  sourceCheck = false,
) {
  const [stage, setStage] = useState<Stage>('closed');
  const [error, setError] = useState<string | null>(null);
  const [countdown, setCountdown] = useState(0);
  const [elapsed, setElapsed] = useState(0);
  const mounted = useRef(true);
  const operation = useRef(false);
  const closing = useRef<Promise<void> | null>(null);
  const cancelled = useRef(false);
  const activeMode = useRef<string | null>(null);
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
    if (!eyes.observe(sample, now)) return false;
    setEyeStatus(eyes.status(now));
    setEyeReady(eyes.readiness(now));
    return true;
  }

  function eyeReadiness() {
    return eyes.readiness(performance.now());
  }

  const close = useCallback(() => {
    cancelled.current = true;
    if (closing.current) return closing.current;
    clearEyes(true);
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
        if (mounted.current) setStage('closed');
      }
    })();
    return closing.current;
  }, [clearEyes]);

  useEffect(() => {
    mounted.current = true;
    const subscription = AppState.addEventListener('change', (state) => {
      if (state !== 'active') void close();
    });
    return () => {
      mounted.current = false;
      cancelled.current = true;
      subscription.remove();
      if (activeMode.current !== null) {
        void close();
      }
    };
  }, [close]);

  useEffect(() => {
    if (stage !== 'recording') return;
    const timer = setInterval(() => setElapsed((Date.now() - startTime.current) / 1000), 250);
    return () => clearInterval(timer);
  }, [stage]);

  async function open(mode: FixedMode) {
    if (operation.current || closing.current) return;
    operation.current = true;
    cancelled.current = false;
    setError(null);
    clearEyes(true);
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
      if (
        opened.sessionState !== 'CONFIGURED' ||
        !opened.previewActive ||
        opened.error ||
        opened.cameraId !== mode.cameraId ||
        opened.lensFacing !== mode.lensFacing ||
        opened.width !== mode.width ||
        opened.height !== mode.height ||
        opened.fpsMin !== mode.fpsMin ||
        opened.fpsMax !== mode.fpsMax
      )
        throw Error('Active preview differs from selected source');
      if (cancelled.current || !mounted.current) {
        await close();
        return;
      }
      activeMode.current = mode.label;
      if (
        (mode.lensFacing === 'FRONT' || (clinicianTemporary && !sourceCheck)) &&
        !(await startFraming(clinicianTemporary ? 300 : 500, clinicianTemporary))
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
    if (operation.current || stage !== 'preview' || activeMode.current !== mode.label) {
      throw new Error('Mở camera và căn mặt trước khi ghi hình.');
    }
    operation.current = true;
    cancelled.current = false;
    setError(null);
    try {
      const minimum = options?.eyes;
      const eyesReady = minimum ? () => permitsEyeCapture(eyeReadiness(), minimum) : undefined;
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
      const result = options?.sourceCheck
        ? await startSourceRecording()
        : await startPreviewRecording(duration);
      recording.current = false;
      function discardFailedCapture() {
        if (!options?.sourceCheck) return deleteTemporaryFile(result.filePath);
        try {
          deleteSourceFile(result.filePath);
        } catch {
          throw new ProbeCleanupFailure();
        }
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
export type PreviewCaptureController = ReturnType<typeof usePreviewCapture>;
