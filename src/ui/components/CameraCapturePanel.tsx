import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Alert, StyleSheet, Text, View } from 'react-native';
import type { FixedMode } from '../../camera/fixedModes';
import { pupilStatusLabel, t } from '../../clinic/copy';
import type { Lang } from '../../clinic/types';
import type { NativeFramingSample } from '../../camera/livePreview';
import {
  FRAMING_GATES,
  FramingReadiness,
  initialFramingReadiness,
} from '../../eyetracking/framing';
import type { FramingGateSet, FramingState } from '../../eyetracking/framing';
import { LIVE_PUPIL_EXPIRY_MS, pupilPoint, type EyeMinimum } from '../../eyetracking/livePupils';
import type { PreviewCaptureController } from '../hooks/usePreviewCapture';
import LiveCameraPreviewView from './LiveCameraPreviewView';
import EyeSignalDetails from './EyeSignalDetails';
import CameraModePicker, { modeName } from './CameraModePicker';
import { CameraButton, CameraDetails, CameraProgress, cameraColors } from './CameraUI';

const hints: Record<FramingState, string> = {
  NO_FACE: 'Đưa khuôn mặt vào khung và nhìn vào màn hình.',
  FACE_PARTIAL: 'Lùi nhẹ để toàn bộ khuôn mặt nằm trong khung.',
  TOO_CLOSE: 'Đưa điện thoại ra xa một chút.',
  TOO_FAR: 'Đưa điện thoại lại gần một chút.',
  OFF_CENTER: 'Đưa khuôn mặt về giữa hai đường căn.',
  EYES_NOT_VISIBLE: 'Căn mặt trước; mở cả hai mắt và nhìn thẳng.',
  READY: 'Khuôn mặt đã sẵn sàng. Có thể bắt đầu quay.',
};

export type AlignmentFeedback = {
  tracking: string | null;
  hint: string | null;
  aligned: boolean;
};

export default function CameraCapturePanel({
  camera,
  modes,
  selectedIndex,
  onSelect,
  onCapture,
  busy,
  phase,
  instruction,
  requireFace = true,
  duration = 10,
  startTitle,
  stopTitle,
  framingGates = FRAMING_GATES,
  framingHints,
  previewAspect,
  lang,
  confirmSingleEye = false,
  requireBothEyes = false,
  onPause,
  paused = false,
  diagnostics = false,
  sourceCheck,
}: {
  camera: PreviewCaptureController;
  modes: FixedMode[];
  selectedIndex: number;
  onSelect: (index: number) => void;
  onCapture: (eyes?: EyeMinimum) => void;
  busy: boolean;
  phase: string;
  instruction?: string;
  requireFace?: boolean;
  duration?: number;
  startTitle?: string;
  stopTitle?: string;
  framingGates?: FramingGateSet;
  framingHints?: Partial<Record<FramingState, string>>;
  /** Width/height of the preview. Calibration uses the recorded frame so the lamp is not a cover crop. */
  previewAspect?: number;
  lang?: Lang;
  confirmSingleEye?: boolean;
  requireBothEyes?: boolean;
  onPause?: () => void;
  paused?: boolean;
  diagnostics?: boolean;
  /** A front preview may only align. A rear probe may collect a temporary sample. */
  sourceCheck?: {
    previewWidth: number;
    render: (preview: ReactNode, feedback: AlignmentFeedback) => ReactNode;
  };
}) {
  const mode = modes[selectedIndex];
  const readiness = useRef(new FramingReadiness(3));
  const [framing, setFraming] = useState(initialFramingReadiness);
  const expiry = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const [sample, setSample] = useState<NativeFramingSample | null>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  // A framing sample can arrive before onLayout. Do not plot it at the origin.
  const hasPreviewBounds = size.width > 0 && size.height > 0;
  const visible = !['closed', 'closing'].includes(camera.stage);
  const recording = ['countdown', 'recording', 'finishing'].includes(camera.stage);
  const processing = busy && camera.stage === 'closed';
  const front = mode?.lensFacing === 'FRONT';
  const trackEyes = front || (!!lang && !sourceCheck);
  const faceReady = !requireFace || !trackEyes || framing.ready;
  const needsPupils = trackEyes && (confirmSingleEye || requireBothEyes);
  const ready =
    faceReady &&
    (!needsPupils || (requireBothEyes ? camera.eyeReady === 'both' : camera.eyeReady !== null));
  const tracking = lang && trackEyes ? pupilStatusLabel(lang, camera.eyeStatus) : null;
  const clearEyes = camera.clearEyes;
  const resetPreview = useCallback(() => {
    clearTimeout(expiry.current);
    setFraming(readiness.current.reset());
    setSample(null);
    clearEyes();
  }, [clearEyes]);

  useEffect(() => {
    if (!visible) resetPreview();
    return () => clearTimeout(expiry.current);
  }, [visible, resetPreview]);

  function receiveSample(next: NativeFramingSample) {
    if (!visible || (lang && !camera.hosted && !camera.observeEyes(next))) return;
    clearTimeout(expiry.current);
    const expiresIn = lang ? LIVE_PUPIL_EXPIRY_MS - (next.sampleAgeMs ?? 0) : 2000;
    expiry.current = setTimeout(resetPreview, expiresIn);
    setSample(next);
    setFraming(readiness.current.push(next, framingGates, !needsPupils));
  }

  useLayoutEffect(() => {
    if (!camera.hosted) return;
    return camera.listen(receiveSample);
  });

  function beginCapture() {
    if (!needsPupils || !lang) {
      onCapture();
      return;
    }
    const eyes = camera.eyeReadiness();
    if (sourceCheck) {
      if (eyes === 'both') onCapture('both');
      return;
    }
    const selected = camera.alignment.available(performance.now());
    if (!selected || !eyes) return;
    const accept = () => {
      if (mode && camera.isActive(mode) && camera.alignment.choose(selected, performance.now()))
        onCapture(selected === 'both' ? 'both' : 'one');
    };
    if (eyes === 'both' || (!requireBothEyes && camera.alignment.selection === selected)) accept();
    else if (!requireBothEyes && eyes === 'one') {
      const side =
        selected === 'left' ? (vi ? 'mắt trái' : 'left eye') : vi ? 'mắt phải' : 'right eye';
      Alert.alert(
        t(lang, 'trackingPartial'),
        vi
          ? 'Xác nhận đúng ' + side + ' của bạn. Chỉ đo thử tương đối bằng bên mắt này.'
          : 'Confirm your ' + side + '. This relative trial will use only that eye.',
        [
          { text: t(lang, 'trackingReframe'), style: 'cancel' },
          { text: t(lang, 'trackingContinue'), onPress: accept },
        ],
      );
    }
  }

  const hint = trackEyes
    ? framing.settling
      ? 'Giữ nguyên vị trí, đầu và điện thoại yên. Đang xác nhận căn khung; không cần đưa lại gần thêm.'
      : (framingHints?.[framing.observed] ?? hints[framing.observed])
    : lang === 'en'
      ? 'Point the rear camera at your eyes.'
      : 'Hướng camera sau vào đối tượng cần quay.';
  const vi = lang === 'vi';
  const clinicHints: Record<FramingState, string> = {
    NO_FACE: vi ? 'Đưa mặt vào giữa khung.' : 'Center the face in the frame.',
    FACE_PARTIAL: vi ? 'Đưa máy ra xa để thấy trọn mặt.' : 'Move the phone farther back.',
    TOO_CLOSE: vi ? 'Đưa máy ra xa một chút.' : 'Move the phone slightly farther back.',
    TOO_FAR: vi ? 'Đưa máy lại gần một chút.' : 'Bring the phone a little closer.',
    OFF_CENTER: vi ? 'Đưa mặt về giữa khung.' : 'Move your face to the center.',
    EYES_NOT_VISIBLE: vi
      ? 'Nhìn thẳng và mở cả hai mắt.'
      : 'Look straight ahead with both eyes open.',
    READY: vi ? 'Giữ nguyên vị trí.' : 'Hold this position.',
  };
  const liveHint =
    lang &&
    (!sample
      ? t(lang, 'trackingWaiting')
      : sample.dark
        ? t(lang, 'weakLight')
        : !faceReady
          ? framing.settling
            ? clinicHints.READY
            : clinicHints[framing.observed]
          : camera.eyeStatus === 'two'
            ? clinicHints.READY
            : t(lang, 'trackingAlignAgain'));

  // Finding two pupils in one frame is not enough for a green alignment cue.
  const aligned =
    framing.ready &&
    (!lang || camera.eyeReady === 'both') &&
    (!sourceCheck || (!!sample && !sample.dark && camera.stage === 'preview'));
  const preview = (
    <View
      style={[
        styles.preview,
        previewAspect != null ? { aspectRatio: previewAspect } : null,
        sourceCheck
          ? { alignSelf: 'center', width: sourceCheck.previewWidth, maxWidth: '100%', marginTop: 0 }
          : null,
      ]}
      testID="capture-preview-box"
      onLayout={(e) => setSize(e.nativeEvent.layout)}
    >
      {visible && mode ? (
        <LiveCameraPreviewView
          bufferWidth={mode.width}
          bufferHeight={mode.height}
          mirrorPreview={front}
          onPreviewStatus={(event) => {
            if (
              ['surfaceReady', 'surfaceDestroyed', 'surfaceChanged'].includes(
                event.nativeEvent.status,
              )
            ) {
              resetPreview();
            }
          }}
          onFramingSample={(event) => {
            receiveSample(event.nativeEvent);
          }}
        />
      ) : (
        <View style={styles.placeholder}>
          <Text style={styles.placeholderTitle}>
            {lang
              ? t(lang, processing ? 'processingVideo' : 'openCamera')
              : processing
                ? 'Video đã quay xong'
                : 'Sẵn sàng căn khung'}
          </Text>
          {!lang && (
            <Text style={styles.placeholderNote}>
              {processing
                ? 'Đang xử lý video đã lưu trên điện thoại.'
                : 'Mở camera để xem trước và chỉnh vị trí khuôn mặt.'}
            </Text>
          )}
        </View>
      )}
      {visible && (
        <>
          <View pointerEvents="none" style={styles.vertical} />
          <View pointerEvents="none" style={styles.horizontal} />
          {hasPreviewBounds &&
            sample?.faceFound &&
            sample.faceLeft !== null &&
            sample.faceTop !== null &&
            sample.faceRight !== null &&
            sample.faceBottom !== null && (
              <View
                pointerEvents="none"
                style={[
                  styles.face,
                  {
                    left: sample.faceLeft * size.width,
                    top: sample.faceTop * size.height,
                    width: Math.max(0, sample.faceRight - sample.faceLeft) * size.width,
                    height: Math.max(0, sample.faceBottom - sample.faceTop) * size.height,
                    borderColor: aligned ? '#82E5BE' : '#FFD78A',
                  },
                ]}
              />
            )}
          {/* Framing samples are already in display space. A mirrored preview
                must not swap points or claim anatomical left/right. */}
          {hasPreviewBounds &&
            lang &&
            sample?.faceFound &&
            (!sourceCheck || front) &&
            [
              [sample.leftPupilX, sample.leftPupilY],
              [sample.rightPupilX, sample.rightPupilY],
            ].map(([x, y], eye) => {
              const point = pupilPoint(x, y);
              return point ? (
                <View
                  key={eye}
                  testID={sourceCheck ? 'source-eye-marker' : undefined}
                  pointerEvents="none"
                  style={[
                    styles.pupil,
                    { left: size.width * point[0] - 4, top: size.height * point[1] - 4 },
                  ]}
                />
              ) : null;
            })}
          {!sourceCheck && (
            <View style={styles.badge}>
              <Text style={styles.badgeText}>
                {camera.stage === 'recording'
                  ? (lang ? t(lang, 'testInProgress') : 'Đang quay') +
                    ' ' +
                    Math.min(camera.elapsed, duration).toFixed(1) +
                    ' / ' +
                    duration +
                    's'
                  : camera.stage === 'opening'
                    ? lang === 'en'
                      ? 'Opening camera'
                      : 'Đang mở camera'
                    : camera.stage === 'finishing'
                      ? lang === 'en'
                        ? 'Finishing'
                        : 'Đang hoàn tất'
                      : camera.stage === 'countdown'
                        ? lang === 'en'
                          ? 'Get ready'
                          : 'Chuẩn bị'
                        : lang && trackEyes
                          ? faceReady
                            ? vi
                              ? 'Mặt đúng vị trí'
                              : 'Face aligned'
                            : vi
                              ? 'Căn khuôn mặt'
                              : 'Align your face'
                          : ready
                            ? 'SẴN SÀNG'
                            : framing.settling
                              ? 'GIỮ NGUYÊN VỊ TRÍ'
                              : 'CĂN KHUÔN MẶT'}
              </Text>
              {tracking && (
                <Text
                  accessibilityLiveRegion="polite"
                  style={[
                    styles.badgeText,
                    { color: camera.eyeReady === 'both' ? '#A7F3D0' : '#83F4DF' },
                  ]}
                >
                  {tracking}
                </Text>
              )}
            </View>
          )}
          {camera.stage === 'countdown' && (
            <View style={styles.countdown} pointerEvents="none">
              <Text
                style={[
                  styles.countdownText,
                  sourceCheck && {
                    fontSize: Math.min(
                      72,
                      sourceCheck.previewWidth * 0.4,
                      (size.height || 220) * 0.33,
                    ),
                  },
                ]}
                accessibilityLiveRegion="polite"
                accessibilityLabel={
                  sourceCheck
                    ? (vi ? 'Chuẩn bị ghi mẫu, ' : 'Recording starts in ') + camera.countdown
                    : undefined
                }
              >
                {camera.countdown}
              </Text>
            </View>
          )}
        </>
      )}
    </View>
  );
  if (sourceCheck) {
    return sourceCheck.render(preview, {
      tracking: sample ? tracking : null,
      hint: liveHint ?? null,
      aligned,
    });
  }

  return (
    <View testID="camera-capture-panel">
      {(!lang || modes.length > 1) && (
        <CameraModePicker
          modes={modes}
          lang={lang}
          selectedIndex={selectedIndex}
          onSelect={onSelect}
          disabled={busy || camera.stage !== 'closed'}
        />
      )}
      {lang && mode && modes.length === 1 && (
        <Text style={styles.hint}>
          {modeName(mode, lang)} | {vi ? 'Cấu hình' : 'Requested'}
        </Text>
      )}
      {!camera.hosted && preview}
      {instruction && <Text style={styles.instruction}>{instruction}</Text>}
      {camera.stage === 'preview' && (
        <View accessibilityLiveRegion="polite">
          <Text style={styles.hint}>{lang && trackEyes ? liveHint : hint}</Text>
        </View>
      )}
      {diagnostics && sample && (
        <CameraDetails title={vi ? 'Chi tiết tín hiệu mắt' : 'Eye signal details'}>
          <Text style={styles.hint}>
            {sample.sampleStatus ?? 'preview'}, {sample.bitmapWidth} x {sample.bitmapHeight},{' '}
            {sample.sampleAgeMs ?? '-'} ms
          </Text>
          <Text style={styles.hint}>
            {vi ? 'Mắt trái' : 'Left eye'}: {sample.leftPupilStatus ?? '-'}
          </Text>
          <Text style={styles.hint}>
            {vi ? 'Mắt phải' : 'Right eye'}: {sample.rightPupilStatus ?? '-'}
          </Text>
        </CameraDetails>
      )}
      {diagnostics && lang && camera.stage === 'preview' && camera.lastEyeDiagnostics && (
        <EyeSignalDetails audit={camera.lastEyeDiagnostics} lang={lang} />
      )}
      {camera.error && (
        <View>
          <Text style={styles.error} accessibilityLiveRegion="assertive">
            {lang
              ? t(lang, 'cameraUnavailable')
              : 'Không mở được camera. Hãy đóng camera và thử lại.'}
          </Text>
          {!lang && (
            <CameraDetails title="Chi tiết lỗi camera">
              <Text selectable style={styles.error}>
                {camera.error}
              </Text>
            </CameraDetails>
          )}
        </View>
      )}
      {processing ? (
        <CameraProgress
          title={
            lang
              ? t(lang, 'processingVideo')
              : phase === 'analyzing'
                ? 'Đang phân tích video'
                : phase === 'detecting'
                  ? 'Đang phân tích vùng mắt'
                  : 'Đang xử lý kết quả'
          }
          description={
            lang ? undefined : 'Video đã lưu. Bước này có thể mất vài phút; hãy giữ app mở.'
          }
        />
      ) : camera.stage === 'closed' ? (
        <CameraButton
          title={lang ? t(lang, 'openCamera') : 'Mở camera và căn khung'}
          testID="capture-open"
          onPress={() => mode && void camera.open(mode)}
          disabled={!mode || busy}
        />
      ) : camera.stage === 'opening' || camera.stage === 'closing' ? (
        <CameraProgress
          title={
            lang === 'en'
              ? camera.stage === 'opening'
                ? 'Opening camera…'
                : 'Closing camera…'
              : camera.stage === 'opening'
                ? 'Đang mở camera…'
                : 'Đang đóng camera…'
          }
        />
      ) : recording ? (
        <>
          <View style={styles.progressTrack}>
            <View
              style={[
                styles.progressBar,
                {
                  width: camera.hosted
                    ? ((Math.min(1, camera.elapsed / duration) * 100 + '%') as `${number}%`)
                    : size.width * Math.min(1, camera.elapsed / duration),
                },
              ]}
            />
          </View>
          {onPause && lang && camera.stage !== 'finishing' && (
            <CameraButton title={t(lang, 'pauseTest')} tone="secondary" onPress={onPause} />
          )}
          <CameraButton
            title={
              stopTitle ??
              (camera.stage === 'countdown'
                ? 'Hủy đếm ngược'
                : camera.stage === 'finishing'
                  ? 'Đang lưu video…'
                  : 'Dừng và lưu video')
            }
            tone="danger"
            onPress={() => void camera.stop()}
            disabled={camera.stage === 'finishing'}
            testID="capture-stop"
          />
        </>
      ) : (
        <>
          <CameraButton
            title={
              (paused && lang ? t(lang, 'resumeTest') : startTitle) ??
              'Bắt đầu quay ' + duration + ' giây'
            }
            onPress={beginCapture}
            disabled={busy || !ready}
            testID="capture-start"
          />
          <CameraButton
            title={lang ? t(lang, 'closeCamera') : 'Đóng camera / đổi chế độ'}
            tone="secondary"
            onPress={() => void camera.close()}
            disabled={busy}
          />
          {!lang && requireFace && front && !ready && (
            <CameraDetails title="Tùy chọn kiểm tra">
              {sample?.faceFound &&
                sample.faceLeft !== null &&
                sample.faceRight !== null &&
                sample.faceTop !== null &&
                sample.faceBottom !== null &&
                [sample.faceLeft, sample.faceRight, sample.faceTop, sample.faceBottom].every(
                  Number.isFinite,
                ) && (
                  <Text style={styles.hint}>
                    Mặt trong khung xem trước: rộng{' '}
                    {((sample.faceRight - sample.faceLeft) * 100).toFixed(0)}%, cao{' '}
                    {((sample.faceBottom - sample.faceTop) * 100).toFixed(0)}%. Đây là kích thước
                    tương đối trên ảnh xem trước.
                  </Text>
                )}
              <Text style={styles.hint}>
                Có thể ghi hình để kiểm tra kỹ thuật khi chưa căn được mặt.
              </Text>
              <CameraButton
                title="Quay kiểm tra không chờ căn mặt"
                tone="secondary"
                onPress={() => {
                  console.info('CAMERA_FRAMING_OVERRIDE', mode?.label);
                  onCapture();
                }}
                disabled={busy}
              />
            </CameraDetails>
          )}
        </>
      )}
    </View>
  );
}
const styles = StyleSheet.create({
  preview: {
    backgroundColor: '#102B36',
    borderRadius: 20,
    overflow: 'hidden',
    width: '100%',
    aspectRatio: 0.95,
    marginTop: 8,
  },
  placeholder: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 28 },
  pupil: {
    position: 'absolute',
    width: 8,
    height: 8,
    borderRadius: 4,
    borderWidth: 2,
    borderColor: '#83F4DF',
  },
  placeholderTitle: { color: '#FFF', fontSize: 19, fontWeight: '700', textAlign: 'center' },
  placeholderNote: {
    color: '#B3CDD5',
    fontSize: 14,
    lineHeight: 22,
    textAlign: 'center',
    marginTop: 10,
  },
  vertical: {
    position: 'absolute',
    left: '50%',
    top: '12%',
    bottom: '12%',
    width: 1,
    backgroundColor: '#FFFFFF66',
  },
  horizontal: {
    position: 'absolute',
    top: '50%',
    left: '12%',
    right: '12%',
    height: 1,
    backgroundColor: '#FFFFFF66',
  },
  face: { position: 'absolute', borderWidth: 2, borderRadius: 12 },
  badge: { position: 'absolute', top: 12, left: 12, right: 12, alignSelf: 'flex-start' },
  badgeText: {
    color: '#FFF',
    backgroundColor: '#102B36CC',
    borderRadius: 8,
    padding: 8,
    fontSize: 11,
    fontWeight: '700',
    overflow: 'hidden',
  },
  countdown: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#102B3633',
  },
  countdownText: { color: '#FFF', fontSize: 84, fontWeight: '800' },
  hint: {
    color: cameraColors.muted,
    fontSize: 14,
    lineHeight: 21,
    marginVertical: 8,
    textAlign: 'center',
  },
  instruction: {
    color: cameraColors.ink,
    fontSize: 14,
    lineHeight: 22,
    fontWeight: '600',
    marginTop: 12,
  },
  error: { color: cameraColors.danger, fontSize: 14, lineHeight: 21, marginTop: 10 },
  progressTrack: {
    height: 5,
    borderRadius: 4,
    backgroundColor: cameraColors.border,
    marginVertical: 12,
    overflow: 'hidden',
  },
  progressBar: { height: 5, backgroundColor: cameraColors.primary },
});
