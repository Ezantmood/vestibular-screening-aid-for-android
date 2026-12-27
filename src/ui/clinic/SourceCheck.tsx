import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AppState,
  BackHandler,
  PermissionsAndroid,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import type { Lang } from '../../clinic/types';
import { getCamera2Capabilities } from '../../camera/camera2Probe';
import { collectFixedModes, type FixedMode } from '../../camera/fixedModes';
import {
  assertSourceInspection,
  cancelSourceInspection,
  inspectSourceSample,
} from '../../camera/framePipeline';
import {
  isLivePreviewAvailable,
  hasSourceRecorder,
  getPreviewState,
  interruptSourceCheck,
} from '../../camera/livePreview';
import { deleteSourceFile, cleanAbandonedSourceFiles } from '../../camera/temporaryRecording';
import { fileRateText } from '../../camera/fileRate';
import { exportTechnicalReport } from '../../camera/batch3Diagnostics';
import { PROBE_SECONDS, type SourceTiming } from '../../camera/sourceTiming';
import {
  matchesPreview,
  ProbeCleanupFailure,
  runSourceProbe,
  selectSource,
  type Lens,
} from '../../camera/sourceProbe';
import { usePreviewCapture } from '../hooks/usePreviewCapture';
import { useEyeAnalysisAwake } from '../hooks/useEyeAnalysisAwake';
import { isPreviewViewAvailable } from '../components/LiveCameraPreviewView';
import CameraCapturePanel from '../components/CameraCapturePanel';
import {
  CameraButton,
  CameraDetails,
  CameraProgress,
  cameraColors as c,
} from '../components/CameraUI';

type Stage = 'idle' | 'permission' | 'capture' | 'inspect' | 'export';
export default function SourceCheck({ lang, back }: { lang: Lang; back: () => void }) {
  const vi = lang === 'vi';
  const tx = (en: string, vn: string) => (vi ? vn : en);
  const camera = usePreviewCapture(true);
  const { height, fontScale } = useWindowDimensions();
  const [mode, choose] = useState<FixedMode | null>(null);
  const [stage, setStage] = useState<Stage>('idle');
  const [report, setReport] = useState<SourceTiming | null>(null);
  const [notice, setNotice] = useState('');
  const [cleanupFailed, setCleanupFailed] = useState(false);
  const busy = useRef(false);
  const exporting = useRef(false);
  const generation = useRef(0);
  const alive = useRef(true);
  const temporary = useRef<string | null>(null);
  const close = camera.close;
  const cancelled = useCallback(
    (id: number) =>
      !alive.current || id !== generation.current || AppState.currentState !== 'active',
    [],
  );
  const clearFile = useCallback(() => {
    if (!temporary.current) return;
    try {
      deleteSourceFile(temporary.current);
      temporary.current = null;
    } catch {
      if (alive.current) setCleanupFailed(true);
    }
  }, []);
  const cancel = useCallback(() => {
    generation.current++;
    void interruptSourceCheck();
    void cancelSourceInspection();
    clearFile();
    void close();
    // A new action must explicitly reopen a selected lens.
    if (alive.current) {
      choose(null);
      setReport(null);
      setNotice('');
    }
  }, [close, clearFile]);
  useEyeAnalysisAwake(stage === 'capture' || stage === 'inspect');
  useEffect(() => {
    alive.current = true;
    const life = AppState.addEventListener('change', (state) => {
      // The local system document picker leaves the app temporarily.
      // At this point the camera is closed and the sample is already removed.
      if (state !== 'active' && !exporting.current) cancel();
    });
    return () => {
      alive.current = false;
      void interruptSourceCheck();
      void cancelSourceInspection();
      life.remove();
      clearFile();
    };
  }, [cancel, clearFile]);
  useEffect(() => {
    const handler = BackHandler.addEventListener('hardwareBackPress', () => {
      cancel();
      back();
      return true;
    });
    return () => handler.remove();
  }, [cancel, back]);

  useEffect(() => {
    if (!mode || stage !== 'idle' || camera.stage !== 'preview') return;
    let disposed = false;
    let timer: ReturnType<typeof setTimeout>;
    const id = generation.current;
    const verify = async () => {
      const state = await getPreviewState().catch(() => null);
      if (disposed || busy.current || cancelled(id)) return;
      if (!state || !matchesPreview(mode, state)) {
        cancel();
        setNotice(
          vi
            ? 'Camera bị ngắt hoặc đã đổi. Mở lại để kiểm tra.'
            : 'Camera disconnected or changed. Reopen to check.',
        );
        return;
      }
      timer = setTimeout(verify, 500);
    };
    void verify();
    return () => {
      disposed = true;
      clearTimeout(timer);
    };
  }, [mode, stage, camera.stage, cancel, cancelled, vi]);

  async function prepare(lens: Lens) {
    if (busy.current || mode || camera.stage !== 'closed' || cleanupFailed) return;
    busy.current = true;
    const id = ++generation.current;
    setReport(null);
    setNotice('');
    setStage('permission');
    try {
      if (Platform.OS !== 'android' || !isLivePreviewAvailable() || !isPreviewViewAvailable())
        throw Error();
      if (lens === 'BACK') {
        if (!hasSourceRecorder()) throw Error('Technical recorder unavailable');
        assertSourceInspection();
        try {
          cleanAbandonedSourceFiles();
        } catch {
          setCleanupFailed(true);
          return;
        }
      }
      const status = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.CAMERA);
      if (cancelled(id)) return;
      if (status !== PermissionsAndroid.RESULTS.GRANTED) {
        setNotice(
          tx(
            'Camera permission is required to check the lens.',
            'Cần cấp quyền camera để kiểm tra.',
          ),
        );
        return;
      }
      const source = selectSource(collectFixedModes(await getCamera2Capabilities()), lens);
      if (cancelled(id)) return;
      choose(source);
      await camera.open(source);
    } catch {
      if (!cancelled(id))
        setNotice(
          lens === 'BACK'
            ? tx(
                'Cannot identify a single fixed 720p240 rear mode. No recording started.',
                'Không xác định được một chế độ camera sau 720p240 cố định. Chưa ghi hình.',
              )
            : tx(
                'Cannot identify a single front 1080p120 mode for alignment.',
                'Không xác định được một chế độ camera trước 1080p120 để căn mắt.',
              ),
        );
    } finally {
      busy.current = false;
      if (alive.current) setStage('idle');
    }
  }

  async function inspect() {
    if (
      !mode ||
      mode.lensFacing !== 'BACK' ||
      busy.current ||
      cleanupFailed ||
      camera.stage !== 'preview' ||
      AppState.currentState !== 'active'
    )
      return;
    busy.current = true;
    const id = ++generation.current;
    setReport(null);
    setNotice('');
    setStage('capture');
    try {
      const data = await runSourceProbe(mode, {
        cancelled: () => cancelled(id),
        capture: async (selected, seconds) => {
          const result = await camera.capture(
            selected,
            seconds,
            async () => {
              const state = await getPreviewState();
              if (cancelled(id) || !matchesPreview(selected, state)) throw Error('Invalid preview');
            },
            { sourceCheck: true },
          );
          temporary.current = result.filePath;
          return result;
        },
        close,
        inspect: async (path, rotation) => {
          if (cancelled(id)) throw Error();
          setStage('inspect');
          return inspectSourceSample(path, rotation);
        },
        remove: (path) => {
          deleteSourceFile(path);
          temporary.current = null;
        },
      });
      if (!cancelled(id)) setReport(data);
    } catch (e) {
      if (alive.current && e instanceof ProbeCleanupFailure) setCleanupFailed(true);
      else if (!cancelled(id))
        setNotice(
          tx(
            'The check did not finish. No result was saved.',
            'Kiểm tra chưa hoàn tất. Không lưu kết quả.',
          ),
        );
    } finally {
      clearFile();
      busy.current = false;
      if (alive.current) {
        choose(null);
        setStage('idle');
      }
    }
  }

  async function save() {
    if (!report || busy.current || mode || cleanupFailed) return;
    busy.current = true;
    exporting.current = true;
    setStage('export');
    const id = ++generation.current;
    try {
      const saved = await exportTechnicalReport(JSON.stringify(report));
      if (saved && alive.current && generation.current === id)
        setNotice(tx('Timing file saved.', 'Đã lưu tệp số liệu.'));
    } catch {
      if (alive.current && generation.current === id)
        setNotice(tx('Could not save the timing file.', 'Không lưu được tệp số liệu.'));
    } finally {
      exporting.current = false;
      busy.current = false;
      if (alive.current) setStage('idle');
    }
  }
  const rear = mode?.lensFacing === 'BACK';
  const idle = stage === 'idle' && camera.stage === 'closed';
  const canChoose = idle && !mode && !cleanupFailed;
  const leave = () => {
    cancel();
    back();
  };
  return (
    <View testID="source-check" style={s.root}>
      <ScrollView
        key={mode?.lensFacing ?? 'choice'}
        style={s.root}
        contentContainerStyle={s.stack}
        keyboardShouldPersistTaps="handled"
      >
        {!mode && (
          <Text style={s.title} accessibilityRole="header">
            {tx('Camera check', 'Kiểm tra camera')}
          </Text>
        )}
        <Text style={s.lock} accessibilityLiveRegion="polite" testID="native-lock">
          {tx(
            'Measurement locked. 240 original FPS are unverified.',
            'Đo đang khóa. Chưa xác minh 240 FPS gốc.',
          )}
        </Text>
        {cleanupFailed ? (
          <Text accessibilityRole="alert" style={s.error}>
            {tx(
              'Could not verify removal of the temporary video. Stop here and reopen the app to retry cleanup.',
              'Chưa xác nhận xóa được video tạm. Dừng tại đây và mở lại ứng dụng để thử dọn tệp.',
            )}
          </Text>
        ) : mode && stage !== 'inspect' ? (
          <>
            {rear ? (
              <Text style={s.lens} accessibilityRole="header">
                {tx('Rear camera', 'Camera sau')}
              </Text>
            ) : (
              <Text style={s.body}>
                {tx(
                  'Front camera. Align your eyes only. No video is recorded.',
                  'Camera trước. Chỉ căn mắt, không quay video.',
                )}
              </Text>
            )}
            <CameraCapturePanel
              lang={lang}
              camera={camera}
              modes={[mode]}
              selectedIndex={0}
              onSelect={() => {}}
              sourceCheck={{
                previewWidth: Math.max(
                  120,
                  Math.min(
                    340,
                    ((height - (rear ? 375 : 350) - Math.max(0, fontScale - 1) * 130) * 9) / 16,
                  ),
                ),
              }}
              previewAspect={
                mode.sensorOrientation === 90 || mode.sensorOrientation === 270 ? 9 / 16 : 16 / 9
              }
              phase="analyzing"
              duration={PROBE_SECONDS}
              busy={stage === 'capture'}
              requireFace={!rear}
              onCapture={() => {}}
            />
          </>
        ) : stage === 'inspect' ? (
          <>
            <CameraProgress
              title={tx('Checking frames on this phone…', 'Đang kiểm tra từng khung trên máy…')}
            />
          </>
        ) : !canChoose && stage !== 'export' ? (
          <CameraProgress title={tx('Preparing camera…', 'Đang chuẩn bị camera…')} />
        ) : null}
        {report && !cleanupFailed && (
          <View style={s.card} testID="source-results">
            <Text style={s.subtitle}>{tx('Local file only', 'Chỉ số liệu tệp trên máy')}</Text>
            <Text style={s.value}>{fileRateText(report.decodedIntervalsPerDeviceSecond)} FPS</Text>
            <Text style={s.body}>
              {tx(
                'Decoded frame intervals per second of recording. The Web has not received frames.',
                'Số khoảng giữa khung giải mã trên mỗi giây ghi thực tế. Web chưa nhận khung nào.',
              )}
            </Text>
            <Text style={s.body}>
              {tx('Suspected repeats', 'Cặp nghi lặp')}{' '}
              {report.completePairEvidence ? report.nearDuplicateCandidates : '—'}
            </Text>
            <Text style={s.body}>
              {tx('Both eye regions found', 'Mẫu thấy đủ hai vùng mắt')}{' '}
              {report.sampledEyes.total > 0
                ? report.sampledEyes.usable + '/' + report.sampledEyes.total
                : '—'}
            </Text>
            <Text style={s.lock}>
              {tx(
                'Original exposure timing and eye identity remain unverified. No transfer or measurement.',
                'Chưa xác minh thời điểm phơi sáng và bên mắt. Không truyền hình hoặc mở đo.',
              )}
            </Text>
            <CameraDetails title={tx('Timing details', 'Thông tin kỹ thuật')}>
              {(!report.mediaConsistent ||
                !report.cameraCountsAgree ||
                !report.withinDeviceClock) && (
                <Text style={s.error}>
                  {tx(
                    'Camera and file timing could not be reconciled.',
                    'Không đối chiếu được mốc thời gian của camera và tệp.',
                  )}
                </Text>
              )}
              {(!report.noRepeatFlags || !report.sampledEyes.complete) && (
                <Text style={s.error}>
                  {tx(
                    'Cannot establish distinct frames and two visible eye regions throughout.',
                    'Chưa xác nhận đủ khung mới và hai vùng mắt trong toàn bộ mẫu.',
                  )}
                </Text>
              )}
              {report.rateBelowOrUnknown240 && (
                <Text style={s.error}>
                  {report.rateBelowOrUnknown120
                    ? tx(
                        'Local rates are below 120 FPS or incomplete.',
                        'Tốc độ trên máy dưới 120 FPS hoặc thiếu số liệu.',
                      )
                    : tx(
                        'The local sample does not meet 240 FPS.',
                        'Mẫu trên máy chưa đạt 240 FPS.',
                      )}
                </Text>
              )}
              {(
                [
                  ['Camera2', report.camera2Reported],
                  [tx('Callbacks', 'Lần nhận phản hồi'), report.callbackArrival],
                  [tx('Encoded', 'Mã hóa'), report.encoded],
                  [tx('Decoded', 'Giải mã'), report.decoded],
                ] as const
              ).map(([label, value]) => (
                <Text key={label} style={s.body}>
                  {label} {fileRateText(value?.rate ?? null)} FPS {tx('Max gap', 'Ngắt dài nhất')}{' '}
                  {value ? Math.ceil(value.longestGapMs * 100) / 100 : '—'} ms
                </Text>
              ))}
              <Text style={s.body}>
                {tx(
                  'No images, audio, names, device identifiers or file paths in the JSON. Save locally only.',
                  'Tệp JSON không chứa ảnh, âm thanh, tên, định danh máy hoặc đường dẫn. Chỉ lưu trên máy.',
                )}
              </Text>
              <CameraButton
                title={tx('Save timing file', 'Lưu số liệu kỹ thuật')}
                onPress={() => void save()}
                testID="source-save"
                disabled={!idle}
              />
            </CameraDetails>
          </View>
        )}
        {notice && (
          <Text accessibilityLiveRegion="polite" style={s.body}>
            {notice}
          </Text>
        )}
        {canChoose && (
          <>
            <Text style={s.body}>
              {tx(
                'Technical preview for the device owner. Do not test patients. No charts are used.',
                'Bản thử kỹ thuật dành cho chủ máy. Không thử trên bệnh nhân, không dùng hồ sơ.',
              )}
            </Text>
            <CameraButton
              title={tx('Align with front camera', 'Căn mắt bằng camera trước')}
              tone="secondary"
              onPress={() => void prepare('FRONT')}
              testID="source-front"
            />
            <Text style={s.body}>
              {tx(
                'Rear 720p240 mode. Fix the phone upright beside the Mac. Frame both eyes and a moving reference with independent timing. Recording requires a second tap.',
                'Chế độ camera sau 720p240. Cố định điện thoại dọc cạnh Mac, hướng vào hai mắt và vật chuyển động có mốc thời gian độc lập. Bấm lần nữa mới ghi mẫu.',
              )}
            </Text>
            <CameraButton
              title={tx('Open rear camera', 'Mở camera sau')}
              testID="source-rear"
              onPress={() => void prepare('BACK')}
            />
          </>
        )}
      </ScrollView>
      <View style={s.footer}>
        {rear && stage === 'idle' && camera.stage === 'preview' && !cleanupFailed && (
          <>
            <Text style={s.consent}>
              {tx(
                'Silent video stays on this phone. Deleted when done or cancelled.',
                'Video không tiếng chỉ lưu tạm trên máy. Xóa khi xong hoặc hủy.',
              )}
            </Text>
            <CameraButton
              title={tx('Record 10 s for check', 'Ghi mẫu 10 giây')}
              onPress={() => void inspect()}
              testID="capture-start"
            />
          </>
        )}
        {stage === 'capture' || stage === 'inspect' ? (
          <CameraButton
            title={tx('Stop and discard', 'Dừng và hủy mẫu')}
            tone="danger"
            testID={stage === 'capture' ? 'capture-stop' : 'source-discard'}
            onPress={stage === 'inspect' ? leave : cancel}
          />
        ) : mode ? (
          <CameraButton
            title={tx('Close camera', 'Đóng camera')}
            tone="secondary"
            testID="source-close"
            onPress={cancel}
          />
        ) : (
          <CameraButton
            title={tx('Back', 'Quay lại')}
            tone="secondary"
            testID="source-back"
            onPress={leave}
          />
        )}
      </View>
    </View>
  );
}
const s = StyleSheet.create({
  root: { flex: 1 },
  lens: { fontSize: 16, fontWeight: '600', color: c.ink, textAlign: 'center' },
  consent: { fontSize: 14, lineHeight: 20, fontWeight: '600', color: c.ink, marginBottom: 6 },
  stack: {
    gap: 10,
    padding: 16,
    paddingBottom: 22,
    width: '100%',
    maxWidth: 620,
    alignSelf: 'center',
  },
  footer: {
    paddingHorizontal: 16,
    paddingTop: 6,
    paddingBottom: 26,
    gap: 6,
    backgroundColor: c.background,
    width: '100%',
    maxWidth: 620,
    alignSelf: 'center',
  },
  card: { gap: 10, padding: 16, backgroundColor: '#FFF', borderRadius: 18 },
  title: { fontSize: 25, fontWeight: '700', color: c.ink },
  subtitle: { fontSize: 18, fontWeight: '700', color: c.ink },
  value: { fontSize: 29, fontWeight: '700', color: c.primary, fontVariant: ['tabular-nums'] },
  body: { fontSize: 15, lineHeight: 22, color: c.muted },
  lock: {
    fontSize: 15,
    fontWeight: '600',
    lineHeight: 22,
    color: c.ink,
    backgroundColor: c.soft,
    padding: 12,
    borderRadius: 12,
  },
  error: { fontSize: 16, lineHeight: 22, color: c.danger },
});
