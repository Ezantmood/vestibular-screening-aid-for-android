import { useCallback, useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import type { FixedMode } from '../../camera/fixedModes';
import { t } from '../../clinic/copy';
import type { Lang } from '../../clinic/types';
import type { NativeFramingSample } from '../../camera/livePreview';
import {
  FRAMING_GATES,
  FramingReadiness,
  initialFramingReadiness,
} from '../../eyetracking/framing';
import type { FramingGateSet, FramingState } from '../../eyetracking/framing';
import type { PreviewCaptureController } from '../hooks/usePreviewCapture';
import LiveCameraPreviewView from './LiveCameraPreviewView';
import CameraModePicker from './CameraModePicker';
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
  onTracking,
  onPause,
  paused = false,
  diagnostics = false,
}: {
  camera: PreviewCaptureController;
  modes: FixedMode[];
  selectedIndex: number;
  onSelect: (index: number) => void;
  onCapture: () => void;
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
  onTracking?: (label: string, sample: NativeFramingSample | null) => void;
  onPause?: () => void;
  paused?: boolean;
  diagnostics?: boolean;
}) {
  const mode = modes[selectedIndex];
  const readiness = useRef(new FramingReadiness(3));
  const [framing, setFraming] = useState(initialFramingReadiness);
  const lastSample = useRef<NativeFramingSample | null>(null);
  const expiry = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const [tracking, setTracking] = useState({ label: '', color: '#E6F4FE' });
  const [sample, setSample] = useState<NativeFramingSample | null>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const visible = !['closed', 'closing'].includes(camera.stage);
  const recording = ['countdown', 'recording', 'finishing'].includes(camera.stage);
  const processing = busy && camera.stage === 'closed';
  const front = mode?.lensFacing === 'FRONT';
  const ready = !requireFace || !front || framing.ready;
  const resetPreview = useCallback(() => {
    clearTimeout(expiry.current);
    setFraming(readiness.current.reset());
    lastSample.current = null;
    setSample(null);
    setTracking({ label: '', color: '#E6F4FE' });
    onTracking?.('', null);
  }, [onTracking]);

  useEffect(() => {
    if (!visible) resetPreview();
    return () => clearTimeout(expiry.current);
  }, [visible, resetPreview]);

  function receiveSample(next: NativeFramingSample) {
    if (!visible) return;
    if (lang && (next.sampleAgeMs ?? 0) > 950) {
      resetPreview();
      return;
    }
    clearTimeout(expiry.current);
    // Three normal samples are less than a second in the clinician sampler.
    // Lose readiness and pupil dots if the camera stops delivering fresh frames.
    expiry.current = setTimeout(resetPreview, lang ? 1300 : 2000);
    const previous = lastSample.current;
    lastSample.current = next;
    setSample(next);
    setFraming(readiness.current.push(next, framingGates));
    if (!lang) return;
    const moved =
      previous?.faceFound &&
      next.faceFound &&
      Math.hypot(
        (next.faceLeft ?? 0) - (previous.faceLeft ?? 0),
        (next.faceTop ?? 0) - (previous.faceTop ?? 0),
      ) > 0.065;
    const eyes =
      Number(next.leftPupilX != null && next.leftPupilY != null) +
      Number(next.rightPupilX != null && next.rightPupilY != null);
    const warning = next.dark ? 'weakLight' : moved ? 'headMoved' : null;
    const label = t(
      lang,
      warning ?? (eyes === 2 ? 'trackingGood' : eyes === 1 ? 'trackingPartial' : 'trackingLost'),
    );
    setTracking({
      label,
      color: warning || eyes === 1 ? '#FDE68A' : eyes === 2 ? '#A7F3D0' : '#FECACA',
    });
    onTracking?.(label, next);
  }

  const hint = front
    ? framing.settling
      ? 'Giữ nguyên vị trí, đầu và điện thoại yên. Đang xác nhận căn khung; không cần đưa lại gần thêm.'
      : (framingHints?.[framing.observed] ?? hints[framing.observed])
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
    !sample || sample.sampleStatus === 'no-image' || sample.sampleStatus === 'detector-error'
      ? vi
        ? 'Đang cập nhật hình camera.'
        : 'Waiting for a fresh camera image.'
      : sample.dark
        ? t(lang ?? 'vi', 'weakLight')
        : !ready
          ? framing.settling
            ? clinicHints.READY
            : clinicHints[framing.observed]
          : tracking.label === t(lang ?? 'vi', 'trackingGood')
            ? clinicHints.READY
            : vi
              ? 'Nhìn thẳng. Chỉnh ánh sáng nếu mắt bị lóa.'
              : 'Look straight ahead. Adjust the light if there is glare.';

  return (
    <View testID="camera-capture-panel">
      {(!lang || modes.length > 1) && (
        <CameraModePicker
          modes={modes}
          selectedIndex={selectedIndex}
          onSelect={onSelect}
          disabled={busy || camera.stage !== 'closed'}
        />
      )}
      <View
        style={[styles.preview, previewAspect != null ? { aspectRatio: previewAspect } : null]}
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
            {sample?.faceFound &&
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
                      borderColor: framing.ready ? '#82E5BE' : '#FFD78A',
                    },
                  ]}
                />
              )}
            {lang &&
              sample &&
              [
                [sample.leftPupilX, sample.leftPupilY],
                [sample.rightPupilX, sample.rightPupilY],
              ].map(([x, y], eye) =>
                x != null && y != null ? (
                  <View
                    key={eye}
                    pointerEvents="none"
                    style={[styles.pupil, { left: size.width * x - 4, top: size.height * y - 4 }]}
                  />
                ) : null,
              )}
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
                    ? 'ĐANG MỞ CAMERA'
                    : camera.stage === 'finishing'
                      ? 'ĐANG LƯU VIDEO'
                      : camera.stage === 'countdown'
                        ? 'CHUẨN BỊ'
                        : ready
                          ? 'SẴN SÀNG'
                          : framing.settling
                            ? 'GIỮ NGUYÊN VỊ TRÍ'
                            : 'CĂN KHUÔN MẶT'}
              </Text>
              {lang && tracking.label !== '' && (
                <Text
                  accessibilityLiveRegion="polite"
                  style={[styles.badgeText, { color: tracking.color }]}
                >
                  {tracking.label}
                </Text>
              )}
            </View>
            {camera.stage === 'countdown' && (
              <View style={styles.countdown} pointerEvents="none">
                <Text style={styles.countdownText}>{camera.countdown}</Text>
              </View>
            )}
          </>
        )}
      </View>
      {instruction && <Text style={styles.instruction}>{instruction}</Text>}
      {camera.stage === 'preview' && (
        <Text style={styles.hint} accessibilityLiveRegion="polite">
          {lang && front ? liveHint : hint}
        </Text>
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
          title={camera.stage === 'opening' ? 'Đang mở camera…' : 'Đang đóng camera…'}
        />
      ) : recording ? (
        <>
          <View style={styles.progressTrack}>
            <View
              style={[
                styles.progressBar,
                { width: size.width * Math.min(1, camera.elapsed / duration) },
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
            onPress={onCapture}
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
    borderColor: '#FDE68A',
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
