import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { CircleDot, Eye, ScanFace, Square, VideoOff, X } from 'lucide-react-native';
import { PROBE_SECONDS } from '../../camera/sourceTiming';
import type { FixedMode } from '../../camera/fixedModes';
import type { Lang } from '../../clinic/types';
import type { PreviewCaptureController } from '../hooks/usePreviewCapture';
import CameraCapturePanel, { type AlignmentFeedback } from '../components/CameraCapturePanel';
import { SourceButton, SourceLock, SourceNotice, SourceBusy } from './SourceControls';
import { clinicColors as c } from './clinicTheme';
import { faces } from './Visual';

export function SourcePreview({
  lang,
  mode,
  camera,
  capturing,
  ready,
  close,
  record,
}: {
  lang: Lang;
  mode: FixedMode;
  camera: PreviewCaptureController;
  capturing: boolean;
  ready: boolean;
  close: () => void;
  record: () => void;
}) {
  const vi = lang === 'vi';
  const tx = (vn: string, en: string) => (vi ? vn : en);
  const rear = mode.lensFacing === 'BACK';
  const content = useRef<ScrollView>(null);
  // The consent button can be a few screens down at large text sizes.
  // Bring the countdown into view without replacing the native surface.
  useLayoutEffect(() => {
    if (capturing) content.current?.scrollTo({ y: 0, animated: false });
  }, [capturing]);
  const { width, height, fontScale } = useWindowDimensions();
  const [viewport, setViewport] = useState(0);
  const landscape = height < 520 && width > height;
  const compact = height < 560 || fontScale > 1.35 || width / fontScale < 272;
  const tight = !landscape && width / fontScale < 255 && height / fontScale < 390;
  const aspect = mode.sensorOrientation === 90 || mode.sensorOrientation === 270 ? 9 / 16 : 16 / 9;
  const live = camera.stage === 'recording';
  const countdown = camera.stage === 'countdown';
  const closed = camera.stage === 'closed';
  const elapsed = Math.min(Math.max(camera.elapsed, 0), PROBE_SECONDS);
  const lens = rear ? tx('Camera sau', 'Rear camera') : tx('Camera trước', 'Front camera');
  const status = live
    ? tx('Đang ghi', 'Recording')
    : countdown
      ? tx('Đếm ngược', 'Countdown')
      : camera.stage === 'opening'
        ? tx('Đang mở', 'Opening')
        : capturing || camera.stage === 'closing'
          ? tx('Đang đóng', 'Closing')
          : camera.error
            ? tx('Đã đóng', 'Closed')
            : rear
              ? tx('Chưa ghi', 'Not recording')
              : tx('Không ghi', 'No recording');
  const scrollLock = !capturing && compact;
  // The translated lock, footer and system insets have variable heights.
  // Fit the recording surface to the space left between them.
  const reserve = rear ? (compact ? 300 : 392) : 355;
  const meterSpace = countdown ? 8 + (tight ? 6 : 20 * fontScale) : 0;
  const maxHeight = landscape
    ? Math.max(120, height - 150)
    : capturing && viewport
      ? Math.max(48, viewport - (compact ? 16 : 47) - meterSpace)
      : Math.max(134, height - reserve);
  const previewWidth = Math.min(
    width - 34,
    landscape ? width * 0.36 : 460,
    Math.floor(maxHeight * aspect),
  );
  const start = ready ? (
    <View style={s.consentBlock}>
      <Text style={s.consent} testID="source-consent">
        {tx(
          'Mẫu không tiếng, chỉ lưu tạm trên máy. Xóa khi xong hoặc hủy.',
          'Silent video stays on this phone. Deleted when done or cancelled.',
        )}
      </Text>
      <SourceButton
        label={tx('Ghi mẫu 10 giây', 'Record 10 s sample')}
        testID="capture-start"
        icon={<CircleDot size={20} color="white" />}
        onPress={record}
      />
    </View>
  ) : null;
  const render = (preview: ReactNode, { tracking, hint, aligned }: AlignmentFeedback) => {
    const waiting = !tracking || camera.eyeStatus === 'waiting';
    const FrontIcon = aligned ? Eye : ScanFace;
    const info = (
      <View style={s.help}>
        {!rear && camera.stage === 'preview' && (
          <View
            accessibilityLiveRegion="polite"
            style={[s.signal, waiting ? s.neutral : aligned ? s.good : s.partial]}
            testID="source-signal"
          >
            <View style={s.headline}>
              <FrontIcon size={20} color={waiting ? c.primary : aligned ? '#116460' : '#865017'} />
              <Text
                testID={tracking ? 'source-eye-count' : undefined}
                style={[s.signalTitle, !waiting && (aligned ? s.goodText : s.partialText)]}
              >
                {tracking || hint}
              </Text>
            </View>
            {!!tracking && hint !== tracking && (
              <Text style={s.copy} testID="source-hint">
                {hint}
              </Text>
            )}
          </View>
        )}
        {!rear && (
          <Text style={s.copy} testID="source-mirror">
            {tx(
              'Chỉ căn mắt. Ảnh phản chiếu như gương, chưa xác minh bên mắt.',
              'Alignment only. Mirrored preview, eye sides unverified.',
            )}
          </Text>
        )}
        {rear && !capturing && (
          <Text style={s.copy} testID="source-framing">
            {tx(
              'Dựng máy dọc cạnh Mac. Giữ hai mắt và vật chuyển động có mốc thời gian độc lập trong khung.',
              'Mount the phone upright beside the Mac. Frame both eyes and a moving reference with independent timing.',
            )}
          </Text>
        )}
        {capturing && !compact && (
          <Text style={s.copy}>
            {tx('Mẫu không tiếng. Dừng sẽ hủy mẫu.', 'Silent sample. Stopping discards it.')}
          </Text>
        )}
        {compact && start}
      </View>
    );
    const timer = live && (
      <Text style={[s.time, tight && s.shortTime]} testID="source-recorder-status">
        {tight ? Math.floor(elapsed) + '/' : elapsed.toFixed(1) + ' / '}
        {PROBE_SECONDS} s
      </Text>
    );
    const header = (
      <View style={s.header}>
        <View style={s.sourceLine}>
          <Text testID="source-lens" accessibilityRole="header" style={s.lens}>
            {lens}
          </Text>
          <View style={[s.badge, live && s.live, tight && live && s.smallBadge]}>
            {live ? (
              <View style={s.redDot} />
            ) : !capturing ? (
              <VideoOff size={16} color={c.primary} />
            ) : null}
            <Text
              style={[s.state, live && s.recording]}
              testID="source-state"
              accessibilityLiveRegion="polite"
            >
              {status}
            </Text>
          </View>
          {tight && timer}
        </View>
        {!scrollLock && <SourceLock lang={lang} compact={tight} />}
      </View>
    );
    const frame = <View style={s.frame}>{preview}</View>;
    return (
      <View testID="camera-capture-panel" style={s.root}>
        <View style={[s.body, landscape && s.landscape]}>
          {landscape && !closed && frame}
          <View style={s.content}>
            {header}
            <ScrollView
              ref={content}
              testID="source-scroll"
              onLayout={(event) => setViewport(event.nativeEvent.layout.height)}
              style={s.scroll}
              contentContainerStyle={s.stack}
            >
              {scrollLock && <SourceLock lang={lang} />}
              {!landscape && !closed && frame}
              {camera.error && closed ? (
                <SourceNotice
                  message={tx(
                    'Không mở được đúng camera. Đóng rồi chọn lại.',
                    'Cannot open the selected camera. Close and try again.',
                  )}
                />
              ) : closed ? (
                <SourceBusy title={tx('Đang đóng camera…', 'Closing camera…')} />
              ) : (
                info
              )}
            </ScrollView>
          </View>
        </View>
        <View style={s.footer}>
          {!compact && start}
          {capturing ? (
            <View style={[s.stopZone, landscape && s.stopRow]}>
              {live && (
                <View style={[s.meter, landscape && s.grow]}>
                  {!tight && timer}
                  <View
                    accessibilityRole="progressbar"
                    accessibilityLabel={status}
                    accessibilityValue={{ min: 0, now: Math.floor(elapsed), max: PROBE_SECONDS }}
                    style={s.track}
                  >
                    <View style={[s.progress, { width: `${(elapsed / PROBE_SECONDS) * 100}%` }]} />
                  </View>
                </View>
              )}
              <SourceButton
                testID="capture-stop"
                label={
                  tight
                    ? tx('Dừng và hủy', 'Stop & discard')
                    : tx('Dừng và hủy mẫu', 'Stop and discard')
                }
                tone="stop"
                icon={!tight && <Square size={17} color="white" fill="white" />}
                onPress={close}
              />
            </View>
          ) : (
            <SourceButton
              testID="source-close"
              label={tx('Đóng camera', 'Close camera')}
              tone="close"
              icon={<X size={19} color={c.primary} />}
              onPress={close}
            />
          )}
        </View>
      </View>
    );
  };
  return (
    <CameraCapturePanel
      lang={lang}
      camera={camera}
      modes={[mode]}
      selectedIndex={0}
      onSelect={() => {}}
      sourceCheck={{ previewWidth, render }}
      previewAspect={aspect}
      phase="analyzing"
      duration={PROBE_SECONDS}
      busy={capturing}
      requireFace={!rear}
      onCapture={() => {}}
    />
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: 'white' },
  body: { flex: 1, width: '100%', maxWidth: 720, alignSelf: 'center' },
  content: { flex: 1, minWidth: 0 },
  landscape: { flexDirection: 'row', alignItems: 'stretch', paddingLeft: 12 },
  header: { gap: 8, paddingVertical: 8, paddingHorizontal: 14 },
  sourceLine: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
    flexWrap: 'wrap',
  },
  lens: { fontSize: 18, lineHeight: 25, fontFamily: faces.bold, color: c.ink },
  badge: {
    backgroundColor: c.background,
    borderRadius: 12,
    paddingHorizontal: 9,
    paddingVertical: 4,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    maxWidth: '100%',
  },
  state: { fontSize: 13, lineHeight: 19, fontFamily: faces.semi, flexShrink: 1, color: c.primary },
  live: { backgroundColor: '#FFE9ED' },
  smallBadge: { paddingHorizontal: 6, gap: 4 },
  recording: { color: c.danger },
  redDot: { backgroundColor: c.danger, width: 8, height: 8, borderRadius: 4 },
  scroll: { flex: 1 },
  stack: { gap: 10, paddingHorizontal: 15, paddingTop: 4, paddingBottom: 12 },
  frame: { alignItems: 'center', justifyContent: 'center' },
  help: { gap: 9 },
  headline: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  signal: { gap: 4, paddingVertical: 10, paddingHorizontal: 13, borderRadius: 15 },
  neutral: { backgroundColor: c.background },
  good: { backgroundColor: '#DFF3EF' },
  partial: { backgroundColor: '#FFF3DD' },
  signalTitle: { fontFamily: faces.bold, fontSize: 15, lineHeight: 21, color: c.primary, flex: 1 },
  goodText: { color: '#116460' },
  partialText: { color: '#754010' },
  copy: { fontFamily: faces.regular, fontSize: 14, lineHeight: 21, color: c.muted },
  footer: {
    paddingVertical: 8,
    paddingHorizontal: 15,
    borderTopWidth: 1,
    borderColor: c.border,
    gap: 6,
    backgroundColor: 'white',
    width: '100%',
    maxWidth: 720,
    alignSelf: 'center',
  },
  consentBlock: { gap: 7 },
  consent: { color: c.ink, fontSize: 13, lineHeight: 19, fontFamily: faces.semi },
  stopZone: { gap: 8 },
  stopRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 15 },
  meter: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  grow: { flex: 1 },
  time: {
    fontSize: 15,
    lineHeight: 20,
    fontFamily: faces.semi,
    fontVariant: ['tabular-nums'],
    color: c.ink,
  },
  shortTime: { fontSize: 14 },
  track: { height: 6, borderRadius: 6, overflow: 'hidden', backgroundColor: c.soft, flex: 1 },
  progress: { height: 6, backgroundColor: c.danger, borderRadius: 6 },
});
