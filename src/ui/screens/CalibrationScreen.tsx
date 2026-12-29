import { t } from '../../clinic/copy';
import { deleteTemporaryFile } from '../../camera/temporaryRecording';
import { clinicalSequence } from '../../eyetracking/calibration/clinicalSequence';
import {
  CHECK_TARGETS,
  canReuse,
  validateQuickCheck,
  withinSession,
} from '../../eyetracking/calibration/session';
import type { LiveAlignmentHint } from '../../eyetracking/calibration/liveAlignment';
import type { Lang, CalibrationObservation } from '../../clinic/types';
import { shareCalibrationEvidence } from '../../storage/calibrationEvidence';
import {
  savedCalibrationReplay,
  prepareCalibrationReplay,
  retainReplayCapture,
} from '../../eyetracking/calibration/replay';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { AppState, PermissionsAndroid, ScrollView, StyleSheet, Text, View } from 'react-native';
import { PipelineDecodeError } from '../../eyetracking/tracking/decodeIntegrity';
import { getCamera2Capabilities } from '../../camera/camera2Probe';
import {
  trialModes,
  collectFixedModes,
  portraitFaceRotation,
  type FixedMode,
} from '../../camera/fixedModes';
import {
  readCalibrationEvidenceJson as readCalibrationJson,
  readCalibrationCaptureJson,
  retainCalibrationCapture,
  invalidateCalibration,
} from '../../camera/eyeAnalysisStorage';
import { assertCurrentPupilDetector } from '../../camera/pupilDetector';
import {
  calibrationPageScrolls,
  describeSavedCalibration,
  type CalibrationScreenPhase,
  type SavedCalibrationView,
} from '../../eyetracking/calibration/display';
import {
  calibrationCaptureFailureHint,
  calibrationFeedback,
} from '../../eyetracking/calibration/insights';
import {
  CALIBRATION_TARGETS,
  CALIBRATION_TAKE_SECONDS,
} from '../../eyetracking/calibration/protocol';
import {
  CALIBRATION_COORDINATE_VERSION,
  type CalibrationContext,
  type CalibrationTarget,
  type CalibrationResult,
} from '../../eyetracking/calibration/types';
import { sameCalibrationContext, fitCalibration } from '../../eyetracking/calibration/calibration';
import {
  validationFailureCode,
  type ValidationFailureCode,
  type ValidationFailure,
} from '../../tests/validation/failures';
import {
  readClinicalDot,
  analyzeCalibrationTakes,
  type CapturedCalibrationTake,
} from '../../tests/eyeAnalysis';
import { sampleStimulusClock } from '../../tests/stimulus/sessionAnalysis';
import CameraCapturePanel from '../components/CameraCapturePanel';
import CameraImageGallery from '../components/CameraImageGallery';
import { CameraButton, CameraDetails } from '../components/CameraUI';
import {
  EyeTrackingNotReady,
  CaptureCancelled,
  usePreviewCapture,
} from '../hooks/usePreviewCapture';
import { measureTargetViewport } from '../hooks/measureTargetViewport';
import {
  CALIBRATION_FRAMING_GATES,
  CALIBRATION_PREVIEW_ASPECT,
  calibrationFramingHint,
} from '../../eyetracking/calibration/geometry';
import TargetStage from '../components/TargetStage';
import { useEyeAnalysisAwake } from '../hooks/useEyeAnalysisAwake';

function alignmentHint(hint: LiveAlignmentHint, vi: boolean) {
  switch (hint) {
    case 'TOO_FAR':
      return vi ? 'Đưa mặt gần hơn' : 'Move closer';
    case 'TOO_CLOSE':
    case 'FACE_PARTIAL':
      return vi ? 'Lùi ra một chút' : 'Move back slightly';
    case 'OFF_CENTER':
    case 'NO_FACE':
      return vi ? 'Đưa mặt vào giữa' : 'Centre your face';
    case 'DARK':
      return vi ? 'Tăng ánh sáng' : 'Increase lighting';
    case 'SIDE':
      return vi ? 'Mở đúng mắt đã chọn' : 'Show the selected eye';
    case 'POSITION':
      return vi ? 'Về vị trí ban đầu' : 'Return to the starting position';
    default:
      return vi ? 'Nhìn chấm, sẽ tự tiếp tục' : 'Hold still to resume';
  }
}
const nowUs = () => performance.now() * 1000;
const primaryImages: Record<string, string> = {
  'fit-0-0': 'Ảnh mắt tại điểm trên trái',
  'fit-1-1': 'Ảnh mắt khi nhìn giữa',
  'fit-2-1': 'Ảnh mắt khi nhìn xuống',
  'check-center': 'Ảnh mắt khi kiểm tra lại điểm giữa',
};

async function loadSavedCalibration(): Promise<SavedCalibrationView | null> {
  const json = await readCalibrationJson();
  return json ? describeSavedCalibration(json) : null;
}
export default function CalibrationScreen({
  onComplete,
  onFailure,
  onClinicalComplete,
  quick,
  onCheckFailed,
  fullClinical = false,
  requirePair = false,
  diagnostics = false,
  lang,
}: {
  onComplete?: (result: CalibrationResult, evidence: unknown) => void;
  onFailure?: (code: ValidationFailureCode, decode?: ValidationFailure['decode']) => void;
  onClinicalComplete?: (
    observation: CalibrationObservation,
    mode: FixedMode,
    result?: CalibrationResult,
    context?: CalibrationContext,
  ) => Promise<void>;
  quick?: { model: CalibrationResult; observation: CalibrationObservation };
  onCheckFailed?: () => void;
  fullClinical?: boolean;
  requirePair?: boolean;
  diagnostics?: boolean;
  lang?: Lang;
} = {}) {
  const clinical = onClinicalComplete !== undefined;
  const camera = usePreviewCapture(clinical);
  const [modes, setModes] = useState<FixedMode[]>(() =>
    camera.hosted && camera.mode ? [camera.mode] : [],
  );
  const [offer, setOffer] = useState<{
    observation: CalibrationObservation;
    mode: FixedMode;
    context: CalibrationContext;
  } | null>(null);
  const startedQuick = useRef(false);
  const [index, setIndex] = useState(0);
  const [busy, setBusy] = useState(false);
  const [phase, setPhase] = useState<CalibrationScreenPhase>('ready');
  useEyeAnalysisAwake(busy);
  const [target, setTarget] = useState<CalibrationTarget | null>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [message, setMessage] = useState('');
  const [report, setReport] = useState('');
  const [feedback, setFeedback] = useState<string[]>([]);
  const [auditImages, setAuditImages] = useState<{ target: string; paths: string[] }[]>([]);
  const [error, setError] = useState<string | null>(null);
  const cancelled = useRef(false);
  const mounted = useRef(true);
  const lock = useRef(false);
  const committed = useRef<{ target: CalibrationTarget; jsUs: number } | null>(null);
  const viewport = useRef(size);
  const scroll = useRef<ScrollView>(null);
  const board = useRef<View>(null);
  const bounds = useRef<View>(null);
  const lockLayout = useRef(false);
  const runToken = useRef(0);
  const previousSaved = useRef<SavedCalibrationView | null>(null);
  const replayAvailable = useRef(false);
  useLayoutEffect(() => {
    committed.current = target ? { target, jsUs: nowUs() } : null;
  }, [target]);
  function revealResult() {
    requestAnimationFrame(() => {
      scroll.current?.scrollTo({ y: 0, animated: false });
    });
  }
  useEffect(() => {
    mounted.current = true;
    const token = runToken.current;
    if (!clinical)
      void (async () => {
        try {
          const reads = await Promise.allSettled([
            readCalibrationJson(),
            readCalibrationCaptureJson(),
          ]);
          const [savedJson, captureJson] = reads.map((read) =>
            read.status === 'fulfilled' ? read.value : null,
          );
          const saved = savedJson ? describeSavedCalibration(savedJson) : null;
          let captureAvailable = false;
          for (const json of [captureJson, savedJson]) {
            if (!json) continue;
            try {
              savedCalibrationReplay(JSON.parse(json));
              captureAvailable = true;
            } catch {
              /* try the independent source */
            }
          }
          if (!mounted.current || token !== runToken.current) return;
          replayAvailable.current = captureAvailable;
          if (!saved && !captureAvailable) return;
          if (!saved) {
            setPhase('result');
            setMessage(
              'Video hiệu chỉnh đã được giữ trên máy. Có thể phân tích lại, không cần ghi mới.',
            );
            return;
          }
          previousSaved.current = saved;
          if (savedJson) {
            setAuditImages(saved.auditImages);
            setReport(JSON.stringify({ saved: true, verdict: saved.verdict }));
          }
          setPhase('result');
          setFeedback(saved.lines);
          setMessage(
            saved.verdict === 'VALID'
              ? 'Lần hiệu chỉnh đã lưu từng đạt kiểm tra chất lượng; xem điều kiện sử dụng bên dưới.'
              : 'Lần hiệu chỉnh đã lưu chưa đạt. Ánh xạ không được dùng để chấm vị trí trên màn hình.',
          );
          requestAnimationFrame(() => {
            scroll.current?.scrollTo({ y: 0, animated: false });
          });
        } catch {
          // A missing native reader leaves the screen ready for a new take.
        }
      })();
    const subscription = AppState.addEventListener('change', (state) => {
      if (state !== 'active') {
        cancelled.current = true;
        setTarget(null);
      }
    });
    return () => {
      mounted.current = false;
      cancelled.current = true;
      subscription.remove();
    };
  }, [clinical]);
  async function prepare() {
    setError(null);
    try {
      assertCurrentPupilDetector();
      const permission = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.CAMERA);
      if (permission !== PermissionsAndroid.RESULTS.GRANTED) throw new Error('Cần quyền camera.');
      const probe = await getCamera2Capabilities();
      if (!mounted.current) return;
      const options = clinical
        ? trialModes(probe)
        : collectFixedModes(probe).filter((m) => m.lensFacing === 'FRONT');
      setModes(options);
      if (clinical && !options.length) setError(t(lang ?? 'vi', 'cameraUnsupported'));
    } catch (e) {
      if (mounted.current) {
        setError(clinical ? t(lang ?? 'vi', 'cameraUnavailable') : String(e));
        onFailure?.('CAMERA_PREPARATION_FAILED');
      }
    }
  }
  async function showInterrupted(kind: 'stopped' | 'failed') {
    let saved: SavedCalibrationView | null = null;
    try {
      saved = mounted.current ? ((await loadSavedCalibration()) ?? previousSaved.current) : null;
    } catch {
      saved = null;
    }
    if (!mounted.current) return;
    setPhase(saved || replayAvailable.current ? 'result' : 'ready');
    setFeedback(saved?.lines ?? []);
    setTarget(null);
    setMessage(
      kind === 'stopped'
        ? replayAvailable.current
          ? 'Đã dừng. Video đã giữ trên máy vẫn có thể phân tích lại.'
          : saved
            ? 'Đã dừng. Lần này chưa lưu. Lần hiệu chỉnh đã lưu trước vẫn hiện bên dưới.'
            : 'Đã dừng. Lần hiệu chỉnh này chưa được lưu.'
        : replayAvailable.current
          ? 'Phân tích chưa hoàn thành. Video đã giữ trên máy; có thể phân tích lại.'
          : 'Calibration chưa hoàn thành. Hãy thử lại.',
    );
    if (saved) revealResult();
  }
  async function calibrate(eyes?: import('../../eyetracking/livePupils').EyeMinimum) {
    const mode = modes[index];
    if (!mode || lock.current) return;
    lock.current = true;
    cancelled.current = false;
    runToken.current += 1;
    setBusy(true);
    setPhase('capture');
    setError(null);
    setReport('');
    setFeedback([]);
    setAuditImages([]);
    setMessage('');
    const takes: CapturedCalibrationTake[] = [];
    const targets = CALIBRATION_TARGETS;
    const createdAtMs = Date.now();
    try {
      // Preserve the previous evidence for display, but revoke its active pointer
      // before a retry. Cancellation/failure cannot silently reactivate it.
      if (!clinical) {
        previousSaved.current = await loadSavedCalibration();
        await invalidateCalibration();
      }
      lockLayout.current = false;
      const viewportOptions = {
        cancelled: () => cancelled.current || !mounted.current,
      };
      const display = await measureTargetViewport(board, viewportOptions, bounds);
      viewport.current = { width: display.width, height: display.height };
      lockLayout.current = true;
      const context: CalibrationContext = {
        cameraId: mode.cameraId,
        width: mode.width,
        height: mode.height,
        fps: mode.fpsMax,
        faceRotationDegrees: portraitFaceRotation(mode),
        viewportWidth: display.width,
        viewportHeight: display.height,
        viewportLeft: display.left,
        viewportTop: display.top,
        detectorId: 'percentile-dark',
        coordinateVersion: CALIBRATION_COORDINATE_VERSION,
      };
      if (onClinicalComplete) {
        const previous = quick?.model;
        const active = () => !viewportOptions.cancelled() && camera.isActive(mode);
        const vi = lang !== 'en';
        const start = previous?.createdAtMs ?? createdAtMs;
        const reacquire = () => {
          setTarget(null);
          camera.clearEyes();
          camera.alignment.releaseSelection();
          onCheckFailed?.();
          setPhase('ready');
          setMessage(
            vi
              ? 'Vị trí đã thay đổi. Căn lại mặt rồi hiệu chỉnh đầy đủ.'
              : 'Position changed. Realign your face and repeat full calibration.',
          );
          revealResult();
        };
        if (previous && !canReuse(previous, context, Date.now())) return reacquire();
        const dots = previous
          ? CHECK_TARGETS
          : fullClinical
            ? CALIBRATION_TARGETS
            : CALIBRATION_TARGETS.slice(0, 9);
        const sequence = await clinicalSequence({
          targets: dots,
          alignment: camera.alignment,
          started: start,
          active,
          show: async (point) => {
            // Compare object identity: a retry at the same target needs a new
            // React commit and must never inherit the prior presentation time.
            setTarget(point);
            for (;;) {
              if (!active()) throw new CaptureCancelled();
              const current = committed.current;
              if (current?.target === point) return current.jsUs;
              await new Promise((resolve) => setTimeout(resolve, 20));
            }
          },
          progress: (state, i) => {
            const prompt =
              state === 'checking'
                ? vi
                  ? 'Đang kiểm tra'
                  : 'Checking'
                : state === 'retry'
                  ? vi
                    ? 'Giữ yên, tự ghi lại'
                    : 'Hold still. Retrying'
                  : state === 'waiting'
                    ? alignmentHint(camera.alignment.hint(performance.now()), vi)
                    : previous
                      ? vi
                        ? 'Kiểm tra nhanh'
                        : 'Quick check'
                      : vi
                        ? 'Nhìn vào chấm'
                        : 'Look at the dot';
            setMessage(i + 1 + '/' + dots.length + ' | ' + prompt);
          },
          capture: async (point, presentedJsUs, countdown) => {
            let bridge: CapturedCalibrationTake['bridge'] | undefined;
            const report = await camera.capture(
              mode,
              CALIBRATION_TAKE_SECONDS,
              async (isCancelled) => {
                const current = await measureTargetViewport(
                  board,
                  { cancelled: () => !active() || isCancelled() },
                  bounds,
                );
                if (
                  !sameCalibrationContext(context, {
                    ...context,
                    viewportWidth: current.width,
                    viewportHeight: current.height,
                    viewportLeft: current.left,
                    viewportTop: current.top,
                  }) ||
                  !withinSession(start, Date.now()) ||
                  committed.current?.target !== point
                )
                  throw Error('Alignment context changed');
                bridge = await sampleStimulusClock();
              },
              { eyes: eyes ?? 'both', countdownSeconds: countdown && !previous ? 3 : 0 },
            );
            if (!bridge) {
              deleteTemporaryFile(report.filePath);
              throw Error('No clock bridge');
            }
            const take: CapturedCalibrationTake = {
              target: point,
              presentedJsUs,
              releasedJsUs: nowUs(),
              bridge,
              recordStartNativeUs: report.testStartNs / 1000,
              recordEndNativeUs: report.testEndNs / 1000,
              completed: !report.manualStop,
              filePath: report.filePath!,
            };
            return {
              frames: report.extractorSampleCount ?? 0,
              read: async () => {
                if (!take.completed || committed.current?.target !== point)
                  throw new CaptureCancelled();
                return readClinicalDot(take, context);
              },
              discard: () => deleteTemporaryFile(take.filePath),
            };
          },
        });
        setTarget(null);
        lockLayout.current = false;
        if (!active()) throw new CaptureCancelled();
        const observation = {
          recordedAt: new Date(createdAtMs).toISOString(),
          points: dots.length,
          frames: sequence.frames,
        };
        if (previous && !validateQuickCheck(previous, context, sequence.takes, Date.now()))
          return reacquire();
        const result =
          previous ??
          (fullClinical
            ? fitCalibration({
                id: 'clinic-' + createdAtMs,
                createdAtMs,
                context,
                takes: sequence.takes,
              })
            : undefined);
        if (result && !canReuse(result, context, Date.now())) {
          if (
            result.reasons.some((reason) =>
              /CONTEXT|ORIENTATION|CLOCK|PTS|INVALID_|INCOMPLETE|NOT_HELD/.test(reason),
            )
          )
            return reacquire();
          // Do not refit using held-out errors. Check the live signal again
          // before offering an explicit, unscored relative trial.
          camera.clearEyes();
          camera.alignment.requireNew(performance.now());
          setOffer({ observation, mode, context });
          setPhase('ready');
          setMessage(
            vi
              ? 'Chưa xác định được vị trí nhìn. Giữ yên để kiểm tra lại tín hiệu.'
              : 'Screen mapping failed. Hold still while tracking is checked again.',
          );
          revealResult();
          return;
        }
        await onClinicalComplete(quick?.observation ?? observation, mode, result, context);
        if (mounted.current) {
          setPhase('result');
          setMessage(
            previous
              ? vi
                ? 'Kiểm tra nhanh đạt.'
                : 'Quick check passed.'
              : t(lang ?? 'vi', 'calibrationRecorded'),
          );
          revealResult();
        }
        return;
      }
      for (let i = 0; i < targets.length; i++) {
        if (cancelled.current || !mounted.current) break;
        const next = targets[i];
        setTarget(next);
        setMessage(
          lang === 'en'
            ? `Look at the dot. ${i + 1}/${targets.length}`
            : `Nhìn vào chấm. ${i + 1}/${targets.length}`,
        );
        // Wait for the actual React commit, then allow fixation to settle.
        while (committed.current?.target !== next) {
          if (cancelled.current || !mounted.current) throw new CaptureCancelled();
          await new Promise((resolve) => setTimeout(resolve, 20));
        }
        const presentedJsUs = committed.current.jsUs;
        await new Promise((resolve) => setTimeout(resolve, 750));
        if (cancelled.current || !mounted.current) break;
        const bridge = await sampleStimulusClock();
        const capture = await camera.capture(
          mode,
          CALIBRATION_TAKE_SECONDS,
          async (isCancelled) => {
            const current = await measureTargetViewport(
              board,
              {
                ...viewportOptions,
                cancelled: () => viewportOptions.cancelled() || isCancelled(),
              },
              bounds,
            );
            if (
              !sameCalibrationContext(context, {
                ...context,
                viewportWidth: current.width,
                viewportHeight: current.height,
                viewportLeft: current.left,
                viewportTop: current.top,
              })
            )
              throw new Error('Vùng target đã thay đổi. Căn lại màn hình và thử calibration lại.');
          },
          {
            countdownSeconds: i === 0 ? 3 : 0,
            eyes,
          },
        );

        const releasedJsUs = nowUs();
        takes.push({
          target: { ...next },
          presentedJsUs,
          releasedJsUs,
          recordStartNativeUs: capture.testStartNs / 1000,
          recordEndNativeUs: capture.testEndNs / 1000,
          bridge,
          completed: !capture.manualStop && !cancelled.current,
          filePath: capture.filePath!,
        });
        if (capture.manualStop) {
          cancelled.current = true;
          break;
        }
        if (!clinical)
          console.log(
            'CALIBRATION_TAKE ' +
              JSON.stringify({
                target: next.id,
                frames: capture.extractorSampleCount,
                completed: !capture.manualStop,
              }),
          );
      }
      if (mounted.current) setTarget(null);
      await camera.close();
      lockLayout.current = false;
      if (!mounted.current || cancelled.current) {
        if (!clinical) await showInterrupted('stopped');
        else if (mounted.current) setPhase('ready');
        return;
      }
      if (mounted.current) {
        setPhase('analysis');
        revealResult();
      }
      setMessage('Đang giữ 14 video hiệu chỉnh trong bộ nhớ ứng dụng…');
      const retained = await retainReplayCapture(
        savedCalibrationReplay({
          schemaVersion: 1,
          result: { id: `cal-${createdAtMs}`, createdAtMs, context },
          takes,
        }),
        retainCalibrationCapture,
      );
      replayAvailable.current = true;
      if (cancelled.current || !mounted.current) throw new CaptureCancelled();
      const out = await analyzeCalibrationTakes({
        id: retained.id,
        createdAtMs,
        context,
        takes: retained.takes,
        cancelled: () => cancelled.current || !mounted.current,
        progress: (i) => {
          if (mounted.current)
            setMessage(`Đang phân tích ${i}/${takes.length}. Có thể mất vài phút.`);
        },
      });
      if (mounted.current) {
        setMessage(
          out.result.verdict === 'VALID'
            ? 'Calibration đạt kiểm tra chất lượng. Có thể chuyển sang bài mắt.'
            : 'Calibration chưa đạt. Xem lý do và xuất báo cáo để kiểm tra detector / ánh xạ.',
        );
        setPhase('result');
        setReport(JSON.stringify(out.summary, null, 2));
        setFeedback(calibrationFeedback(out.result));
        setAuditImages(out.summary.auditImages);
        revealResult();
        onComplete?.(out.result, out.evidence);
      }
    } catch (e) {
      if (mounted.current && !cancelled.current && camera.rejectUnsafeRecording?.(e)) return;
      if (mounted.current)
        onFailure?.(
          validationFailureCode(e),
          e instanceof PipelineDecodeError ? { stage: e.stage, ...e.counts } : undefined,
        );
      await camera.close();
      const stopped = e instanceof CaptureCancelled || cancelled.current;
      if (!clinical) await showInterrupted(stopped ? 'stopped' : 'failed');
      else if (mounted.current) {
        setPhase('ready');
        setMessage('');
      }
      if (mounted.current && !stopped)
        setError(
          clinical
            ? t(lang ?? 'vi', e instanceof EyeTrackingNotReady ? 'trackingRecheck' : 'failed')
            : `${e instanceof PipelineDecodeError ? e.describe() : String(e)}. ${calibrationCaptureFailureHint(validationFailureCode(e))}`,
        );
    } finally {
      lockLayout.current = false;
      lock.current = false;
      if (mounted.current) setBusy(false);
    }
  }
  useEffect(() => {
    if (
      !quick ||
      startedQuick.current ||
      busy ||
      !modes.length ||
      camera.stage !== 'preview' ||
      camera.eyeReady !== 'both'
    )
      return;
    const frame = requestAnimationFrame(() => {
      if (
        !mounted.current ||
        startedQuick.current ||
        !camera.alignment.choose('both', performance.now())
      )
        return;
      startedQuick.current = true;
      void calibrate('both');
    });
    return () => cancelAnimationFrame(frame);
  });
  async function replaySavedVideos() {
    if (lock.current) return;
    lock.current = true;
    cancelled.current = false;
    runToken.current += 1;
    setBusy(true);
    setPhase('analysis');
    setError(null);
    try {
      assertCurrentPupilDetector();
      setMessage('Đang kiểm tra và giữ video đã lưu…');
      const saved = await prepareCalibrationReplay({
        readCapture: readCalibrationCaptureJson,
        readEvidence: readCalibrationJson,
        retain: retainCalibrationCapture,
      });
      replayAvailable.current = true;
      if (cancelled.current || !mounted.current) throw new CaptureCancelled();
      await invalidateCalibration();
      await camera.close();
      const out = await analyzeCalibrationTakes({
        id: `cal-replay-${Date.now()}`,
        // Reprocessing must not extend the validity of an old physical capture.
        createdAtMs: saved.createdAtMs,
        context: saved.context,
        takes: saved.takes,
        reanalysisOf: { id: saved.id, measurementVersion: saved.sourceMeasurementVersion },
        cancelled: () => cancelled.current || !mounted.current,
        progress: (i) => {
          if (mounted.current)
            setMessage(
              `Đang phân tích lại video cũ ${i}/${saved.takes.length}. Không cần nhìn chấm.`,
            );
        },
      });
      if (!mounted.current) return;
      setReport(JSON.stringify(out.summary, null, 2));
      setFeedback(calibrationFeedback(out.result));
      setAuditImages(out.summary.auditImages);
      setPhase('result');
      setMessage(
        `Đã phân tích lại video ghi lúc ${new Date(saved.createdAtMs).toLocaleString()}. ${out.result.verdict === 'VALID' ? 'Số đo đạt các kiểm tra của lượt ghi cũ.' : 'Số đo vẫn chưa đạt; xem ảnh mắt gốc bên dưới.'} Thời hạn hiệu chỉnh vẫn tính từ lúc ghi, không tính từ lúc phân tích lại.`,
      );
      revealResult();
      // Replay is review of an existing capture. It must not complete/advance
      // the fresh physical Batch 3 workflow through the capture callback.
    } catch (e) {
      if (mounted.current) {
        setPhase('result');
        setError(e instanceof Error ? e.message : String(e));
        setMessage(
          cancelled.current
            ? 'Đã dừng phân tích lại video.'
            : 'Chưa hoàn thành phân tích lại video.',
        );
      }
    } finally {
      lock.current = false;
      if (mounted.current) setBusy(false);
    }
  }
  function cancel() {
    cancelled.current = true;
    setTarget(null);
    void camera.stop();
  }
  return (
    <>
      <TargetStage
        keepCameraVisible={clinical}
        visible={phase === 'capture'}
        boardRef={board}
        boundsRef={bounds}
        target={target}
        size={size}
        message={
          (clinical ? (lang === 'en' ? 'Trial | ' : 'Đo thử | ') : '') +
          (camera.stage === 'countdown' ? String(camera.countdown) : message)
        }
        onCancel={cancel}
        lang={lang}
        onLayout={(layout) => {
          if (
            lockLayout.current &&
            (viewport.current.width !== layout.width || viewport.current.height !== layout.height)
          ) {
            cancel();
          }
          setSize({ width: layout.width, height: layout.height });
        }}
      />
      <ScrollView
        ref={scroll}
        style={styles.screen}
        scrollEnabled={calibrationPageScrolls(phase)}
        contentContainerStyle={styles.content}
        testID="calibration-screen"
      >
        <Text style={styles.title}>{lang === 'en' ? 'Eye calibration' : 'Hiệu chỉnh mắt'}</Text>
        <Text>
          {lang === 'en'
            ? 'Look at each dot. Keep your head and phone still.'
            : 'Nhìn lần lượt vào từng chấm. Giữ đầu và điện thoại yên.'}
        </Text>
        {message !== '' && <Text accessibilityLiveRegion="polite">{message}</Text>}
        {error && <Text selectable>{error}</Text>}
        {!clinical && phase === 'result' && !busy && (
          <CameraButton
            title="Phân tích lại video đã lưu"
            tone="secondary"
            onPress={() => void replaySavedVideos()}
          />
        )}
        {phase === 'result' && !busy && report !== '' && (
          <CameraButton
            title="Xuất số đo hiệu chỉnh (JSON)"
            tone="secondary"
            onPress={() => {
              void shareCalibrationEvidence().catch((e) =>
                setError(e instanceof Error ? e.message : String(e)),
              );
            }}
          />
        )}
        {auditImages.length > 0 && (
          <View>
            <Text style={styles.imageTitle}>Ảnh kiểm tra đồng tử</Text>
            <Text>
              Ảnh mắt gốc là ảnh xám chưa vẽ dấu. Ảnh đánh dấu có viền mí màu xanh và vị trí
              detector màu đỏ. Elip vàng là biên được khớp từ ảnh. Các ảnh chỉ lưu trên máy; dấu của
              detector không phải vị trí chuẩn hay bằng chứng đạt.
            </Text>
            {auditImages
              .filter((row) => primaryImages[row.target])
              .map((row) => (
                <CameraImageGallery
                  key={row.target}
                  title={primaryImages[row.target]}
                  paths={row.paths}
                  allowShare
                />
              ))}
          </View>
        )}
        {feedback.map((line, i) => (
          <Text key={i}>{line}</Text>
        ))}
        {report !== '' && (
          <CameraDetails title="Báo cáo kỹ thuật và các ảnh còn lại">
            {auditImages
              .filter((row) => !primaryImages[row.target])
              .map((row) => (
                <CameraImageGallery
                  key={row.target}
                  title={`ROI ${row.target}`}
                  paths={row.paths}
                  allowShare
                />
              ))}
            <Text selectable>{report}</Text>
          </CameraDetails>
        )}
        {busy && (
          <CameraButton
            title={lang ? t(lang, 'cancelTest') : 'Hủy hiệu chỉnh'}
            tone="danger"
            onPress={cancel}
          />
        )}
        {quick && !busy && phase !== 'result' && (
          <CameraButton
            testID="restart-alignment"
            title={lang === 'en' ? 'Repeat calibration' : 'Hiệu chỉnh lại'}
            tone="secondary"
            onPress={() => {
              startedQuick.current = true;
              camera.clearEyes();
              camera.alignment.releaseSelection();
              onCheckFailed?.();
              setMessage(
                lang === 'en'
                  ? 'Realign your face before starting.'
                  : 'Căn lại mặt trước khi bắt đầu.',
              );
            }}
          />
        )}
        {offer && onClinicalComplete ? (
          <>
            <CameraButton
              title={lang === 'en' ? 'Repeat calibration' : 'Hiệu chỉnh lại'}
              testID="retry-alignment"
              onPress={() => {
                camera.clearEyes();
                camera.alignment.releaseSelection();
                setOffer(null);
                setMessage('');
              }}
            />
            {camera.eyeReady === 'both' && (
              <CameraButton
                tone="secondary"
                testID="relative-trial"
                title={
                  lang === 'en'
                    ? 'Relative trial, no screen scores'
                    : 'Đo thử tương đối, không chấm điểm'
                }
                onPress={async () => {
                  if (
                    !camera.isActive(offer.mode) ||
                    !camera.alignment.ready(performance.now()) ||
                    !withinSession(Date.parse(offer.observation.recordedAt), Date.now())
                  )
                    return;
                  setOffer(null);
                  setPhase('result');
                  setMessage(lang === 'en' ? 'Relative trial' : 'Đo thử tương đối');
                  await onClinicalComplete(offer.observation, offer.mode, undefined, offer.context);
                }}
              />
            )}
          </>
        ) : clinical && (phase === 'result' || quick) ? null : modes.length === 0 ? (
          <CameraButton
            title={lang ? t(lang, 'openCamera') : 'Chuẩn bị camera trước'}
            disabled={busy}
            onPress={() => void prepare()}
          />
        ) : (
          <CameraCapturePanel
            camera={camera}
            modes={modes}
            selectedIndex={index}
            onSelect={setIndex}
            busy={busy}
            phase="analyzing"
            duration={CALIBRATION_TAKE_SECONDS}
            lang={lang}
            diagnostics={diagnostics}
            startTitle={
              clinical ? (lang === 'en' ? 'Start calibration' : 'Bắt đầu hiệu chỉnh') : undefined
            }
            stopTitle={lang ? t(lang, 'cancelTest') : undefined}
            instruction={
              clinical
                ? undefined
                : 'Căn đủ mặt và hai mắt trong khung. Giữ nguyên vị trí rồi bắt đầu.'
            }
            framingGates={CALIBRATION_FRAMING_GATES}
            framingHints={{
              TOO_FAR: calibrationFramingHint('TOO_FAR'),
              TOO_CLOSE: calibrationFramingHint('TOO_CLOSE'),
              FACE_PARTIAL: calibrationFramingHint('FACE_PARTIAL'),
              READY: calibrationFramingHint('READY'),
            }}
            previewAspect={CALIBRATION_PREVIEW_ASPECT}
            confirmSingleEye={clinical && !fullClinical && !requirePair}
            requireBothEyes={clinical && (fullClinical || requirePair)}
            onCapture={(eyes) => void calibrate(eyes)}
          />
        )}
      </ScrollView>
    </>
  );
}
const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { padding: 16, gap: 12, paddingBottom: 160 },
  title: { fontSize: 24, fontWeight: '700' },
  imageTitle: { fontSize: 20, fontWeight: '700' },
});
