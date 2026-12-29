import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { AppState, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import type { NativeFramingSample } from '../../camera/livePreview';
import { RecordingFaceError } from '../../camera/recordingPreparation';
import type { Lang } from '../../clinic/types';
import { CALIBRATION_PREVIEW_ASPECT } from '../../eyetracking/calibration/geometry';
import { CALIBRATION_POLICY } from '../../eyetracking/calibration/calibration';
import { pupilPoint } from '../../eyetracking/livePupils';
import { CameraButton } from '../components/CameraUI';
import LiveCameraPreviewView from '../components/LiveCameraPreviewView';
import {
  useLocalCapture,
  VisitCaptureContext,
  type PreviewCaptureController,
} from '../hooks/usePreviewCapture';

export type VisitEnd = 'stop' | 'expired' | 'interrupted' | 'multiple';
type Props = {
  children: ReactNode;
  lang: Lang;
  diagnostics: boolean;
  showPreview: boolean;
  expiresFrom?: number;
  onEnd: (reason: VisitEnd) => void;
};

// This is the only owner of the clinician TextureView, even while the
// screen beneath it changes. Android tears down Camera2 when it detaches.
export function VisitCamera({
  children,
  lang,
  diagnostics,
  showPreview,
  expiresFrom,
  onEnd,
}: Props) {
  const camera = useLocalCapture(true, diagnostics);
  const { stage, close, mode, alignment, clockOK, sourceInterrupted } = camera;
  const live = !!mode && stage !== 'closed';
  const previous = useRef(false);
  const ending = useRef<VisitEnd | null>(null);
  const callback = useRef(onEnd);
  useLayoutEffect(() => {
    callback.current = onEnd;
  }, [onEnd]);
  const stop = useCallback(
    (reason: VisitEnd) => {
      if (ending.current) return;
      ending.current = reason;
      void close();
    },
    [close],
  );
  useEffect(() => {
    if (stage === 'opening') ending.current = null;
    if (stage === 'closed' && previous.current)
      callback.current(
        ending.current ??
          (alignment.unsafe ? 'multiple' : sourceInterrupted.current ? 'interrupted' : 'stop'),
      );
    previous.current = live;
  }, [live, stage, alignment, sourceInterrupted]);
  useEffect(() => {
    if (!live) return;
    const subscription = AppState.addEventListener('change', (state) => {
      if (state !== 'active') stop('interrupted');
    });
    const clock = setInterval(() => {
      if (!clockOK()) stop('interrupted');
    }, 500);
    return () => {
      clearInterval(clock);
      subscription.remove();
    };
  }, [live, stop, clockOK]);
  useEffect(() => {
    if (!live || showPreview || expiresFrom === undefined) return;
    const remaining = expiresFrom + CALIBRATION_POLICY.maxAgeMs - Date.now();
    const timer = setTimeout(() => stop('expired'), Math.max(0, remaining));
    return () => clearTimeout(timer);
  }, [expiresFrom, live, showPreview, stop]);
  return (
    <VisitCaptureContext.Provider
      value={{
        ...camera,
        hosted: true,
        rejectUnsafeRecording(cause) {
          if (!(cause instanceof RecordingFaceError)) return false;
          stop(cause.multiple ? 'multiple' : 'interrupted');
          return true;
        },
      }}
    >
      {live && <CameraDock camera={camera} show={showPreview} lang={lang} stop={stop} />}
      {children}
    </VisitCaptureContext.Provider>
  );
}

function CameraDock({
  camera,
  show,
  lang,
  stop,
}: {
  camera: PreviewCaptureController;
  show: boolean;
  lang: Lang;
  stop: (reason: VisitEnd) => void;
}) {
  const { height, width } = useWindowDimensions();
  const h = Math.round(Math.min(312, height * 0.34, width * 0.72)),
    w = Math.round(h * CALIBRATION_PREVIEW_ASPECT);
  const mode = camera.mode!;
  const vi = lang === 'vi';
  const [sample, setSample] = useState<NativeFramingSample | null>(null);
  const last = useRef(0);
  const [hint, setHint] = useState<ReturnType<typeof camera.alignment.hint>>('WAIT');
  const stale = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const { stage, alignment, clearEyes } = camera;
  useEffect(() => {
    if (stage !== 'preview') return;
    last.current = performance.now();
    // Lack of a face is recoverable. Missing camera frames are a different fault.
    const timer = setInterval(() => {
      if (performance.now() - Math.max(last.current, alignment.lastImageTime) > 6500)
        stop('interrupted');
    }, 1000);
    return () => clearInterval(timer);
  }, [stage, stop, alignment]);
  useEffect(() => {
    if (!show) stale.current = setTimeout(() => setSample(null), 0);
    return () => clearTimeout(stale.current);
  }, [show]);
  const ready = camera.eyeReady === 'both' || (camera.eyeReady === 'one' && !!alignment.selection);
  const label =
    stage === 'recording' ? (vi ? 'Đang ghi' : 'Recording') : vi ? 'Camera đang mở' : 'Camera on';

  return (
    <View style={styles.dock} testID="session-camera">
      <View
        style={{ width: show ? w : 0, height: show ? h : 0, overflow: 'hidden' }}
        collapsable={false}
        pointerEvents="none"
      >
        <View style={{ width: w, height: h, backgroundColor: '#102B36' }} collapsable={false}>
          <LiveCameraPreviewView
            bufferWidth={mode.width}
            bufferHeight={mode.height}
            mirrorPreview={mode.lensFacing === 'FRONT'}
            onPreviewStatus={({ nativeEvent }) => {
              if (nativeEvent.status === 'surfaceDestroyed') stop('interrupted');
              if (nativeEvent.status === 'surfaceChanged') {
                clearEyes();
                alignment.requireNew(performance.now());
                setSample(null);
                if (stage !== 'opening' && stage !== 'closing') stop('interrupted');
              }
            }}
            onFramingSample={({ nativeEvent: next }) => {
              if (stage === 'closing' || stage === 'closed') return;
              if (next.sampleStatus === 'multiple-faces') {
                stop('multiple');
                return;
              }
              if (!camera.observeEyes(next) || !show) return;
              camera.deliver(next);
              setHint(alignment.hint(performance.now()));
              clearTimeout(stale.current);
              const delay = 450 - (next.sampleAgeMs ?? 450);
              setSample(delay > 0 ? next : null);
              stale.current = setTimeout(
                () => {
                  setSample(null);
                  clearEyes();
                },
                Math.max(0, delay),
              );
            }}
          />
          {show &&
            sample?.faceFound &&
            sample.faceLeft !== null &&
            sample.faceTop !== null &&
            sample.faceRight !== null &&
            sample.faceBottom !== null && (
              <View
                style={[
                  styles.box,
                  {
                    left: w * sample.faceLeft,
                    top: h * sample.faceTop,
                    width: Math.max(0, w * (sample.faceRight - sample.faceLeft)),
                    height: Math.max(0, h * (sample.faceBottom - sample.faceTop)),
                    borderColor: ready ? '#82E5BE' : '#FFD78A',
                  },
                ]}
              />
            )}
          {show &&
            sample?.faceFound &&
            [
              pupilPoint(sample.leftPupilX, sample.leftPupilY),
              pupilPoint(sample.rightPupilX, sample.rightPupilY),
            ].map(
              (p, i) =>
                p && (
                  <View
                    testID="visit-eye"
                    key={i}
                    style={[styles.eye, { left: p[0] * w - 4, top: p[1] * h - 4 }]}
                  />
                ),
            )}
        </View>
      </View>
      <View style={styles.info}>
        <Text style={styles.title}>{label}</Text>
        <Text style={styles.caption}>
          {!show
            ? vi
              ? 'Không ghi hình'
              : 'Not recording'
            : hint === 'POSITION'
              ? vi
                ? 'Trở về vị trí ban đầu'
                : 'Return to the starting position'
              : hint === 'SIDE'
                ? vi
                  ? 'Kiểm tra đúng bên mắt'
                  : 'Check the selected eye'
                : !sample
                  ? vi
                    ? 'Chờ ảnh mới'
                    : 'Waiting for image'
                  : ready
                    ? vi
                      ? 'Giữ yên'
                      : 'Hold still'
                    : vi
                      ? 'Căn lại mắt'
                      : 'Align eyes'}
        </Text>
      </View>
      {!show && (
        <CameraButton
          testID="session-close"
          tone="secondary"
          title={vi ? 'Đóng camera' : 'Close camera'}
          onPress={() => stop('stop')}
        />
      )}
    </View>
  );
}
const styles = StyleSheet.create({
  dock: {
    backgroundColor: '#E2F4EE',
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 6,
    gap: 10,
  },
  box: { position: 'absolute', borderWidth: 1.5, borderRadius: 14 },
  eye: {
    position: 'absolute',
    width: 8,
    height: 8,
    borderWidth: 2,
    borderColor: '#83F4DF',
    borderRadius: 4,
  },
  info: { flex: 1, gap: 4 },
  title: { color: '#085F54', fontSize: 15, fontWeight: '600' },
  caption: { color: '#314E53', fontSize: 13 },
});
