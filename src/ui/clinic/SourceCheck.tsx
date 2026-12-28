import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  AppState,
  BackHandler,
  PermissionsAndroid,
  Platform,
  ScrollView,
  StyleSheet,
  View,
  useWindowDimensions,
} from 'react-native';
import { BackHeader } from './Visual';
import { useSectionScroll } from './navigation';
import {
  SourceBusy,
  SourceButton,
  SourceChoices,
  SourceLock,
  SourceNotice,
} from './SourceControls';
import { SourcePreview } from './SourcePreview';
import { SourceResult, type ExportState } from './SourceResult';
import { clinicColors as c } from './clinicTheme';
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
import { exportTechnicalReport } from '../../camera/batch3Diagnostics';
import type { SourceTiming } from '../../camera/sourceTiming';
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
type Stage = 'idle' | 'permission' | 'capture' | 'inspect' | 'export';
export default function SourceCheck({ lang, back }: { lang: Lang; back: () => void }) {
  const vi = lang === 'vi';
  const tx = (en: string, vn: string) => (vi ? vn : en);
  const camera = usePreviewCapture(true);
  const { width, fontScale } = useWindowDimensions();
  const { scroll, remember, reveal } = useSectionScroll();
  const [mode, choose] = useState<FixedMode | null>(null);
  const [stage, setStage] = useState<Stage>('idle');
  const [report, setReport] = useState<SourceTiming | null>(null);
  const [notice, setNotice] = useState('');
  const [exportState, setExportState] = useState<ExportState>(null);
  const lastLens = useRef<Lens | null>(null);
  const frontButton = useRef<View>(null);
  const rearButton = useRef<View>(null);
  const stopped = useRef(false);
  const [discarded, setDiscarded] = useState(false);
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
    scroll.current?.scrollTo({ y: 0, animated: false });
    remember(0);
    lastLens.current = lens;
    setDiscarded(false);
    setExportState(null);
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
          status === PermissionsAndroid.RESULTS.NEVER_ASK_AGAIN
            ? tx(
                'Camera permission is off. Allow camera access in the app settings on this phone, then choose a camera again.',
                'Quyền camera đang tắt. Bật quyền này trong Cài đặt ứng dụng trên máy rồi chọn lại camera.',
              )
            : tx(
                'Camera permission is required. Choose a camera again to retry.',
                'Cần cấp quyền camera. Chọn lại camera để thử lại.',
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
    stopped.current = false;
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
        setDiscarded(stopped.current);
        setStage('idle');
      }
    }
  }

  async function save() {
    if (!report || busy.current || mode || cleanupFailed) return;
    busy.current = true;
    exporting.current = true;
    setExportState(null);
    setStage('export');
    const id = ++generation.current;
    try {
      const saved = await exportTechnicalReport(JSON.stringify(report));
      if (alive.current && generation.current === id) setExportState(saved ? 'saved' : 'cancelled');
    } catch {
      if (alive.current && generation.current === id) setExportState('failed');
    } finally {
      exporting.current = false;
      busy.current = false;
      if (alive.current) setStage('idle');
    }
  }
  const idle = stage === 'idle' && camera.stage === 'closed';
  const canChoose = idle && !mode && !cleanupFailed;
  const compact = width / fontScale < 280;
  const leave = () => {
    cancel();
    back();
  };
  const closeOrDiscard = () => {
    stopped.current = stage === 'capture' || stage === 'inspect';
    cancel();
  };
  useEffect(() => {
    if (!canChoose || !lastLens.current || report || notice || discarded) return;
    const target = lastLens.current === 'FRONT' ? frontButton : rearButton;
    const id = requestAnimationFrame(() => {
      if (target.current) {
        target.current.focus();
        AccessibilityInfo.sendAccessibilityEvent?.(target.current, 'focus');
      }
    });
    return () => cancelAnimationFrame(id);
  }, [canChoose, report, notice, discarded]);

  if (mode && stage !== 'inspect' && !cleanupFailed) {
    return (
      <View testID="source-check" style={s.root}>
        <SourcePreview
          lang={lang}
          mode={mode}
          camera={camera}
          capturing={stage === 'capture'}
          ready={mode.lensFacing === 'BACK' && stage === 'idle' && camera.stage === 'preview'}
          record={() => void inspect()}
          close={closeOrDiscard}
        />
      </View>
    );
  }
  const checking = stage === 'inspect' && !!mode;
  const interrupted = (stage === 'capture' || stage === 'inspect') && !mode;
  return (
    <View testID="source-check" style={s.root}>
      {(!checking || cleanupFailed) && (
        <BackHeader
          testID="source-back"
          silent
          title={compact ? 'Camera' : tx('Camera check', 'Kiểm tra camera')}
          label={tx('Back', 'Quay lại')}
          onBack={leave}
        />
      )}
      <ScrollView
        ref={scroll}
        testID="source-scroll"
        scrollEventThrottle={16}
        onScroll={(event) => remember(event.nativeEvent.contentOffset.y)}
        style={s.root}
        contentContainerStyle={s.stack}
        keyboardShouldPersistTaps="handled"
      >
        <SourceLock lang={lang} />
        {cleanupFailed ? (
          <SourceNotice
            testID="source-cleanup-error"
            message={tx(
              'Could not verify removal of the temporary video. Stop here and reopen the app to retry cleanup.',
              'Chưa xác nhận xóa được video tạm. Dừng tại đây và mở lại ứng dụng để thử dọn tệp.',
            )}
          />
        ) : checking ? (
          <SourceBusy
            title={tx('Checking frames on this phone…', 'Đang kiểm tra khung hình…')}
            detail={tx(
              'The camera is closed. The temporary sample will be deleted after this check.',
              'Camera đã đóng. Mẫu tạm sẽ được xóa sau khi kiểm tra.',
            )}
          />
        ) : interrupted ? (
          <SourceBusy title={tx('Discarding the sample…', 'Đang hủy mẫu…')} />
        ) : (
          <>
            {report && (
              <SourceResult
                lang={lang}
                report={report}
                reveal={reveal}
                onSave={() => void save()}
                saving={stage === 'export'}
                outcome={exportState}
              />
            )}
            {!!notice && <SourceNotice message={notice} />}
            {discarded && !notice && (
              <SourceNotice
                kind="info"
                message={tx('Stopped. No result was saved.', 'Đã dừng. Không lưu kết quả.')}
              />
            )}
            {canChoose ? (
              <SourceChoices
                lang={lang}
                choose={(lens) => void prepare(lens)}
                compact={compact}
                again={!!report}
                focus={(lens) => (lens === 'FRONT' ? frontButton : rearButton)}
              />
            ) : (
              !report && (
                <SourceBusy
                  title={
                    stage === 'permission'
                      ? tx('Preparing camera…', 'Đang chuẩn bị camera…')
                      : tx('Closing camera…', 'Đang đóng camera…')
                  }
                />
              )
            )}
          </>
        )}
      </ScrollView>
      {checking && !cleanupFailed && (
        <View style={s.footer}>
          <SourceButton
            testID="source-discard"
            label={tx('Stop and discard', 'Dừng và hủy mẫu')}
            tone="stop"
            onPress={closeOrDiscard}
          />
        </View>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: c.background },
  stack: {
    gap: 13,
    paddingHorizontal: 16,
    paddingTop: 14,
    paddingBottom: 28,
    width: '100%',
    maxWidth: 620,
    alignSelf: 'center',
  },
  footer: {
    paddingVertical: 8,
    paddingHorizontal: 16,
    backgroundColor: 'white',
    borderTopWidth: 1,
    borderColor: c.border,
    width: '100%',
    maxWidth: 620,
    alignSelf: 'center',
  },
});
