import { permitsSessionTake } from '../../eyetracking/calibration/session';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  AppState,
  PermissionsAndroid,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { getCamera2Capabilities } from '../../camera/camera2Probe';
import { nativeTrialSource } from '../../clinic/nativeMeasurement';
import { alignedTrialModes, portraitFaceRotation, type FixedMode } from '../../camera/fixedModes';
import { isLivePreviewAvailable } from '../../camera/livePreview';
import { assertCurrentPupilDetector } from '../../camera/pupilDetector';
import { recordingStats, reviewClip, type ReviewClip } from '../../camera/temporaryRecording';
import { t, testInfo } from '../../clinic/copy';
import {
  extendedQuality,
  extendedRows,
  positionAt,
  RECORD_MS,
  stimulusMoved,
  type PresentedPosition,
} from '../../clinic/protocols';
import { summarizeEyeSignal, tracesFromProcessed } from '../../clinic/trace';
import type {
  ClinicTestId,
  EyeSignalSummary,
  EyeTrace,
  Lang,
  MetricRow,
  NormGroup,
  ResultIssue,
} from '../../clinic/types';
import { deleteRecordingFile } from '../../clinic/vault';
import {
  calibrationUsable,
  sameCalibrationContext,
} from '../../eyetracking/calibration/calibration';
import {
  CALIBRATION_COORDINATE_VERSION,
  type CalibrationContext,
  type CalibrationResult,
} from '../../eyetracking/calibration/types';
import {
  CALIBRATION_FRAMING_GATES,
  CALIBRATION_PREVIEW_ASPECT,
} from '../../eyetracking/calibration/geometry';
import type { EyeDiagnostics, EyeMinimum } from '../../eyetracking/livePupils';
import { analyzeEyeRecording } from '../../tests/eyeAnalysis';
import { sampleStimulusClock } from '../../tests/stimulus/sessionAnalysis';
import type { ClockBridge } from '../../tests/stimulus/synchronization';
import CameraCapturePanel from '../components/CameraCapturePanel';
import { CameraButton, cameraColors } from '../components/CameraUI';
import TargetStage, { trialStatus } from '../components/TargetStage';
import {
  CaptureCancelled,
  EyeTrackingNotReady,
  usePreviewCapture,
} from '../hooks/usePreviewCapture';
import { useEyeAnalysisAwake } from '../hooks/useEyeAnalysisAwake';
import { measureTargetViewport } from '../hooks/measureTargetViewport';

export type ExtendedDraft = {
  testId: ClinicTestId;
  quality: 'RECORDED' | 'INVALID';
  rows: MetricRow[];
  trace: EyeTrace[];
  fps: number | null;
  durationMs: number | null;
  npcCm: number | null;
  npcMarked: boolean;
  notice?: string;
  signal?: EyeSignalSummary;
  nativeSource?: ReturnType<typeof nativeTrialSource>;
  issue?: ResultIssue;
  clip?: ReviewClip;
  eyeDiagnostics?: EyeDiagnostics;
};

export default function ExtendedRun({
  testId,
  lang,
  group,
  onDone,
  onBack,
  alignmentContext,
  alignmentStart,
  testCalibration,
  trialMode,
  keepReview,
  diagnostics = false,
}: {
  testId: ClinicTestId;
  lang: Lang;
  group: NormGroup;
  onDone: (draft: ExtendedDraft) => void;
  onBack: () => void;
  alignmentContext?: CalibrationContext;
  alignmentStart?: number;
  trialMode?: FixedMode;
  testCalibration: CalibrationResult | null;
  keepReview: boolean;
  diagnostics?: boolean;
}) {
  const camera = usePreviewCapture(true, diagnostics);
  const [modes, setModes] = useState<FixedMode[]>(() =>
    camera.hosted && trialMode && camera.isActive(trialMode) ? [trialMode] : [],
  );
  const [index, setIndex] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fullscreen, setFullscreen] = useState(false);
  const [paused, setPaused] = useState(false);
  const [mark, setMark] = useState(positionAt(testId, 0));
  const [size, setSize] = useState({ width: 0, height: 0 });
  const board = useRef<View>(null);
  const bounds = useRef<View>(null);
  const frame = useRef<number | null>(null);
  const mounted = useRef(true);
  const interrupted = useRef(false);
  const timing = useRef<{
    clock: ClockBridge;
    startMs: number;
    commits: PresentedPosition[];
  } | null>(null);
  const lock = useRef(false);
  const lockedSize = useRef<{ width: number; height: number } | null>(null);
  useEyeAnalysisAwake(busy);

  useEffect(() => {
    mounted.current = true;
    const subscription = AppState.addEventListener('change', (state) => {
      if (state !== 'active' && lock.current) {
        interrupted.current = true;
        if (frame.current !== null) cancelAnimationFrame(frame.current);
        setFullscreen(false);
      }
    });
    if (!camera.hosted)
      void (async () => {
        try {
          assertCurrentPupilDetector();
          if (Platform.OS !== 'android' || !isLivePreviewAvailable()) throw new Error();
          const permission = await PermissionsAndroid.request(
            PermissionsAndroid.PERMISSIONS.CAMERA,
          );
          if (permission !== PermissionsAndroid.RESULTS.GRANTED) throw new Error();
          const probe = await getCamera2Capabilities();
          if (!mounted.current) return;
          const options = alignedTrialModes(probe, trialMode);
          setModes(options);
          if (!options.length) setError(t(lang, 'cameraModeChanged'));
        } catch {
          if (mounted.current) setError(t(lang, 'cameraUnavailable'));
        }
      })();
    return () => {
      mounted.current = false;
      interrupted.current = true;
      subscription.remove();
      if (frame.current !== null) cancelAnimationFrame(frame.current);
    };
  }, [lang, trialMode, camera.hosted]);

  useLayoutEffect(() => {
    const run = timing.current;
    if (!run) return;
    const previous = run.commits.at(-1);
    if (
      previous &&
      previous.x === mark.x &&
      previous.y === mark.y &&
      previous.stripe === mark.stripe
    )
      return;
    run.commits.push({ ...mark, tMs: performance.now() + run.clock.nativeMinusJsUs / 1000 });
  }, [mark]);

  function stop(pausing: boolean) {
    interrupted.current = true;
    if (frame.current !== null) cancelAnimationFrame(frame.current);
    setPaused(pausing);
    setFullscreen(false);
    if (!pausing) void camera.close();
    else void camera.pause();
  }

  async function capture(eyes?: EyeMinimum) {
    const mode = modes[index];
    if (!mode || lock.current) return;
    lock.current = true;
    interrupted.current = false;
    setBusy(true);
    setPaused(false);
    setError(null);
    setMark(positionAt(testId, 0));
    setFullscreen(true);
    let filePath: string | null = null;
    let captureStats: ReturnType<typeof recordingStats> & { eyeDiagnostics?: EyeDiagnostics } = {
      fps: null,
      durationMs: null,
    };
    try {
      const display = await measureTargetViewport(
        board,
        { cancelled: () => interrupted.current },
        bounds,
      );
      lockedSize.current = { width: display.width, height: display.height };
      const context: CalibrationContext = {
        cameraId: mode.cameraId,
        width: mode.width,
        height: mode.height,
        fps: mode.fpsMax,
        detectorId: 'percentile-dark',
        coordinateVersion: CALIBRATION_COORDINATE_VERSION,
        faceRotationDegrees: portraitFaceRotation(mode),
        viewportWidth: display.width,
        viewportHeight: display.height,
        viewportLeft: display.left,
        viewportTop: display.top,
      };
      const calibration = testCalibration;
      const ensureAlignment = async (now: number) => {
        if (
          !camera.isActive(mode) ||
          !permitsSessionTake(alignmentContext, context, alignmentStart, calibration, now)
        ) {
          await camera.close();
          throw new CaptureCancelled();
        }
      };
      await ensureAlignment(Date.now());
      const selected = camera.alignment.selection;
      if (!selected || (testId === 'npc' && selected !== 'both')) throw new EyeTrackingNotReady();
      let recordedAt = Date.now();
      const report = await camera.capture(
        mode,
        RECORD_MS / 1000,
        async (cancelled) => {
          const current = await measureTargetViewport(board, { cancelled }, bounds);
          if (
            !sameCalibrationContext(context, {
              ...context,
              viewportWidth: current.width,
              viewportHeight: current.height,
              viewportLeft: current.left,
              viewportTop: current.top,
            })
          )
            throw new CaptureCancelled();
          const clock = await sampleStimulusClock();
          if (cancelled() || interrupted.current) throw new CaptureCancelled();
          recordedAt = Date.now();
          await ensureAlignment(recordedAt);
          const startMs = performance.now();
          timing.current = {
            clock,
            startMs,
            commits: [{ ...positionAt(testId, 0), tMs: startMs + clock.nativeMinusJsUs / 1000 }],
          };
          const tick = () => {
            const elapsed = performance.now() - startMs;
            const next = positionAt(testId, elapsed);
            setMark((previous) => (stimulusMoved(previous, next) ? next : previous));
            if (elapsed < RECORD_MS && !interrupted.current)
              frame.current = requestAnimationFrame(tick);
          };
          tick();
        },
        { eyes },
      );
      filePath = report.filePath;
      captureStats = { ...recordingStats(report), eyeDiagnostics: report.eyeDiagnostics };
      const run = timing.current;
      timing.current = null;
      if (frame.current !== null) cancelAnimationFrame(frame.current);
      setFullscreen(false);
      if (report.manualStop || interrupted.current || !filePath || !run) return;
      if (!camera.hosted) await camera.close();
      const aligned = calibration !== null && calibrationUsable(calibration, context, recordedAt);
      const eye = await analyzeEyeRecording(
        filePath,
        mode.fpsMax,
        aligned ? calibration : undefined,
        context,
        recordedAt,
        false,
      );
      if (interrupted.current || !mounted.current) return;
      const signals = eye.signals.filter((s) => selected === 'both' || selected === s.eyeSide);
      const raw = signals.map((signal) => ({
        eyeSide: signal.eyeSide,
        samples: signal.pupil.samples,
      }));
      const originPtsUs = eye.replay.decodedPtsUs.find((value) => value !== null) ?? undefined;
      const signal = summarizeEyeSignal(
        tracesFromProcessed(raw, Number.POSITIVE_INFINITY, originPtsUs),
      );
      const measured = (mapped: boolean) =>
        signals.map((signal) => ({
          eyeSide: signal.eyeSide,
          samples:
            testId === 'npc'
              ? signal.pupil.samples
              : ((mapped ? signal.calibrated : signal.relative)?.samples ?? []),
        }));
      const presented =
        originPtsUs !== undefined && run.clock.roundTripUs <= 100_000
          ? run.commits.map((commit) => ({
              ...commit,
              tMs: commit.tMs - report.testStartNs / 1000 / 1000,
            }))
          : [];
      const npc = { cm: null, breakMs: null, recoveryMs: null };
      const usesMapping = aligned;
      const inputs = measured(usesMapping);
      let rows = extendedRows(
        testId,
        tracesFromProcessed(inputs, Number.POSITIVE_INFINITY, originPtsUs),
        group,
        npc,
        usesMapping,
        presented,
        display.width,
      );
      if (!usesMapping && testId !== 'npc') {
        rows = rows.map((row) => ({
          ...row,
          flag: 'unscored',
          unit: row.unit === 'eye-region/s' ? 'eye-width/s' : row.unit,
          source: row.unit === 'ms' ? 'estimated' : 'relative',
        }));
      }
      const quality = extendedQuality(
        tracesFromProcessed(raw, Number.POSITIVE_INFINITY, originPtsUs),
      );
      const clip = keepReview
        ? reviewClip(
            filePath,
            mode.width,
            mode.height,
            eye.replay.tracked.filter((t) => selected === 'both' || selected === t.eyeSide),
          )
        : undefined;
      onDone({
        testId,
        quality,
        rows,
        trace: tracesFromProcessed(inputs, 80, originPtsUs),
        signal,
        ...captureStats,
        nativeSource: nativeTrialSource(
          mode,
          eye.replay.decodedPtsUs,
          presented.length > 1,
          testId === 'npc' ? 'pupil' : usesMapping ? 'screen' : 'relative',
        ),
        npcCm: npc.cm,
        npcMarked: npc.cm !== null,
        clip,
      });
      if (clip) filePath = null;
    } catch (cause) {
      if (!mounted.current || interrupted.current) return;
      if (camera.rejectUnsafeRecording?.(cause)) return;
      if (cause instanceof EyeTrackingNotReady) setError(t(lang, 'trackingRecheck'));
      if (cause instanceof CaptureCancelled) return;
      if (filePath) {
        const npcCm = null;
        onDone({
          testId,
          quality: 'INVALID',
          issue: 'decode-failed',
          rows: extendedRows(
            testId,
            [],
            group,
            { cm: npcCm, breakMs: null, recoveryMs: null },
            false,
            [],
          ),
          trace: [],
          ...captureStats,
          npcCm,
          npcMarked: npcCm !== null,
          notice: t(lang, 'decodeBlank'),
        });
      } else setError(t(lang, 'cameraUnavailable'));
    } finally {
      await deleteRecordingFile(filePath);
      timing.current = null;
      lockedSize.current = null;
      lock.current = false;
      if (frame.current !== null) cancelAnimationFrame(frame.current);
      if (mounted.current) {
        setBusy(false);
        setFullscreen(false);
      }
    }
  }

  const info = testInfo(lang, testId);
  let instruction = info.look;
  if (testId === 'npc') {
    instruction =
      mark.scale < 0.55
        ? lang === 'vi'
          ? 'Từ từ đưa mục tiêu thật lại gần mũi.'
          : 'Move the real target slowly toward the nose.'
        : lang === 'vi'
          ? 'Từ từ đưa mục tiêu ra xa.'
          : 'Move the target slowly away.';
  }
  return (
    <>
      <TargetStage
        visible={fullscreen}
        keepCameraVisible
        boardRef={board}
        boundsRef={bounds}
        target={testId === 'npc' || testId === 'okn' ? null : mark}
        size={size}
        onLayout={(layout) => {
          const expected = lockedSize.current;
          if (expected && (layout.width !== expected.width || layout.height !== expected.height)) {
            stop(false);
          }
          setSize(layout);
        }}
        lang={lang}
        message={trialStatus(lang, camera, !testCalibration && testId !== 'npc')}
        onCancel={() => stop(false)}
        onPause={() => stop(true)}
      >
        {testId === 'npc' ? (
          <Text style={styles.instruction}>{instruction}</Text>
        ) : testId === 'okn' ? (
          <View pointerEvents="none" style={styles.stripeBoard}>
            <View
              style={[
                styles.stripes,
                {
                  transform: [{ translateX: (mark.stripe === 'left' ? -1 : 1) * mark.phase * 48 }],
                },
              ]}
            >
              {Array.from({ length: Math.ceil(size.width / 24) + 6 }, (_, index) => (
                <View
                  key={index}
                  style={{
                    width: 24,
                    height: '100%',
                    backgroundColor: index % 2 === 0 ? '#FFE066' : '#142D3D',
                  }}
                />
              ))}
            </View>
          </View>
        ) : undefined}
      </TargetStage>
      <ScrollView
        removeClippedSubviews={false}
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        testID="extended-run-screen"
      >
        <CameraButton title={t(lang, 'back')} tone="secondary" onPress={onBack} />
        <Text style={styles.title}>{info.title}</Text>
        <Text>{info.look}</Text>
        {paused && <Text accessibilityLiveRegion="polite">{t(lang, 'pausedTest')}</Text>}
        {error && <Text accessibilityLiveRegion="assertive">{error}</Text>}
        {modes.length > 0 && (
          <CameraCapturePanel
            camera={camera}
            modes={modes}
            selectedIndex={index}
            onSelect={setIndex}
            onCapture={(eyes) => void capture(eyes)}
            busy={busy}
            phase={busy && camera.stage === 'closed' ? 'analyzing' : 'ready'}
            duration={RECORD_MS / 1000}
            lang={lang}
            startTitle={t(lang, 'startRecording')}
            stopTitle={t(lang, 'cancelTest')}
            paused={paused}
            onPause={() => stop(true)}
            framingGates={CALIBRATION_FRAMING_GATES}
            previewAspect={CALIBRATION_PREVIEW_ASPECT}
            confirmSingleEye={testId !== 'npc'}
            requireBothEyes={!!testCalibration || testId === 'npc'}
            diagnostics={diagnostics}
          />
        )}
      </ScrollView>
    </>
  );
}

const styles = StyleSheet.create({
  content: { padding: 16, gap: 12, paddingBottom: 72 },
  title: { color: cameraColors.ink, fontSize: 23, fontWeight: '700' },
  instruction: { color: '#FFF', fontSize: 27, marginHorizontal: 20, textAlign: 'center' },
  stripeBoard: { flex: 1, overflow: 'hidden' },
  stripes: { position: 'absolute', left: -48, top: 0, bottom: 0, flexDirection: 'row' },
});
