import type { ReactNode, Ref } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import {
  AlertCircle,
  CheckCircle2,
  ChevronRight,
  LockKeyhole,
  ShieldCheck,
} from 'lucide-react-native';
import Svg, { Circle, G, Path } from 'react-native-svg';
import type { Lang } from '../../clinic/types';
import type { Lens } from '../../camera/sourceProbe';
import { clinicColors as c } from './clinicTheme';
import { faces } from './Visual';

export function SourceButton({
  label,
  icon,
  testID,
  onPress,
  tone = 'primary',
  disabled = false,
}: {
  label: string;
  icon?: ReactNode;
  testID: string;
  onPress: () => void;
  tone?: 'primary' | 'stop' | 'close';
  disabled?: boolean;
}) {
  return (
    <Pressable
      android_disableSound
      testID={testID}
      accessibilityRole="button"
      disabled={disabled}
      accessibilityState={{ disabled }}
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => [
        s.button,
        tone === 'close' && s.close,
        tone === 'stop' && s.stop,
        disabled && s.disabled,
        pressed && s.pressed,
      ]}
    >
      {icon}
      <Text style={[s.buttonText, tone === 'close' && s.closeText]}>{label}</Text>
    </Pressable>
  );
}

export function SourceLock({ lang, compact }: { lang: Lang; compact?: boolean }) {
  const label =
    lang === 'vi'
      ? 'Đo đang khóa. Chưa xác minh 240 FPS gốc.'
      : compact
        ? 'Tests locked. Native 240 FPS unverified.'
        : 'Measurement locked. 240 original FPS are unverified.';
  return (
    <View testID="native-lock" accessible accessibilityLabel={label} style={s.lock}>
      <LockKeyhole size={17} color="#855014" />
      <Text style={s.warning}>{label}</Text>
    </View>
  );
}

function LensDrawing({ front }: { front: boolean }) {
  const ink = front ? c.primary : '#116D6B';
  return (
    <View style={[s.art, !front && s.rearArt]}>
      <Svg width={60} height={74} viewBox="0 0 66 80" accessible={false}>
        <G stroke={ink} strokeLinejoin="round" strokeLinecap="round" strokeWidth={2.3}>
          <Path d="M22 5h22q8 0 8 8v54q0 8-8 8H22q-8 0-8-8V13q0-8 8-8Z" fill="white" />
          {front ? (
            <G fill="none">
              <Path d="M29 11h8M27 69h12" />
              <Path d="M26 27h-4v6m18-6h4v6M22 46v6h4m18-6v6h-4" strokeWidth={1.9} />
              <Path d="M28 36v2m10-2v2m-8 7q3 2 6 0" />
            </G>
          ) : (
            <G>
              <Path
                d="M23 11h14q4 0 4 4v17q0 4-4 4H23q-4 0-4-4V15q0-4 4-4Z"
                fill="#D6F1ED"
                strokeWidth={1.7}
              />
              <Circle cx={26} cy={18} r={3.6} fill={ink} />
              <Circle cx={26} cy={29} r={3.6} fill={ink} />
              <Circle cx={35} cy={25} r={2.4} fill="#EEAC64" stroke="none" />
              <Path d="M25 52h2m3-4v8m4-12v16m4-11v6m4-3h1" fill="none" strokeWidth={1.9} />
            </G>
          )}
        </G>
      </Svg>
    </View>
  );
}

export function SourceChoices({
  lang,
  choose,
  compact,
  again,
  focus,
}: {
  lang: Lang;
  choose: (lens: Lens) => void;
  compact: boolean;
  again: boolean;
  focus: (lens: Lens) => Ref<View> | undefined;
}) {
  const vi = lang === 'vi';
  const tx = (vn: string, en: string) => (vi ? vn : en);
  return (
    <View style={s.choices}>
      <Text accessibilityRole="header" style={s.heading}>
        {again ? tx('Kiểm tra lại', 'Check again') : tx('Chọn camera', 'Choose a camera')}
      </Text>
      {(['FRONT', 'BACK'] as const).map((lens) => {
        const front = lens === 'FRONT';
        const source = front ? tx('Camera trước', 'Front camera') : tx('Camera sau', 'Rear camera');
        const title = front
          ? tx('Căn mắt', 'Align your eyes')
          : tx('Kiểm tra kỹ thuật', 'Technical check');
        const detail = front
          ? tx('Chỉ xem trước, không ghi hình.', 'Preview only. No recording.')
          : tx(
              'Xem trước ở chế độ 720p240. Bấm riêng để ghi mẫu 10 giây không tiếng.',
              'Preview in 720p240 mode. Tap separately to record a silent 10 s sample.',
            );
        return (
          <Pressable
            key={lens}
            ref={focus(lens)}
            testID={front ? 'source-front' : 'source-rear'}
            accessibilityRole="button"
            android_disableSound
            accessibilityLabel={[source, title, detail].join('. ')}
            onPress={() => choose(lens)}
            style={({ pressed }) => [s.choice, compact && s.narrow, pressed && s.active]}
          >
            {!compact && <LensDrawing front={front} />}
            <View style={s.choiceText}>
              <Text style={[s.source, !front && s.green]}>{source}</Text>
              <Text style={s.title}>{title}</Text>
              <Text style={s.copy}>{detail}</Text>
            </View>
            <ChevronRight size={21} color={c.primary} />
          </Pressable>
        );
      })}
      <View style={s.privacy}>
        <ShieldCheck size={19} color={c.muted} />
        <Text style={[s.caption, s.shrink]}>
          {tx(
            'Chỉ dành cho chủ máy. Không thử trên bệnh nhân, không dùng hồ sơ.',
            'For the device owner only. Do not test patients. No records are used.',
          )}
        </Text>
      </View>
    </View>
  );
}

export function SourceNotice({
  message,
  kind = 'error',
  testID = 'source-notice',
}: {
  message: string;
  kind?: 'success' | 'error' | 'info';
  testID?: string;
}) {
  const success = kind === 'success';
  const alert = kind === 'error';
  const Icon = alert ? AlertCircle : CheckCircle2;
  return (
    <View
      style={[s.notice, success ? s.success : !alert && s.info]}
      accessibilityLiveRegion="polite"
      accessibilityRole={alert ? 'alert' : undefined}
    >
      <Icon color={alert ? c.danger : success ? '#116460' : c.primary} size={20} />
      <Text style={[s.noticeLabel, success ? s.green : !alert && s.source]} testID={testID}>
        {message}
      </Text>
    </View>
  );
}

export function SourceBusy({ title, detail }: { title: string; detail?: string }) {
  return (
    <View
      style={s.busy}
      accessibilityRole="progressbar"
      accessibilityLiveRegion="polite"
      testID="source-busy"
    >
      <ActivityIndicator color={c.primary} size="large" />
      <Text style={[s.title, s.center]}>{title}</Text>
      {detail && <Text style={[s.copy, s.center]}>{detail}</Text>}
    </View>
  );
}

const s = StyleSheet.create({
  button: {
    minHeight: 52,
    minWidth: 48,
    paddingHorizontal: 14,
    paddingVertical: 11,
    gap: 9,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    backgroundColor: c.primary,
    borderRadius: 16,
  },
  buttonText: {
    color: 'white',
    fontFamily: faces.bold,
    fontSize: 15,
    lineHeight: 22,
    flexShrink: 1,
    textAlign: 'center',
  },
  stop: { backgroundColor: '#B1243D' },
  close: { borderColor: c.border, backgroundColor: 'white', borderWidth: 1 },
  closeText: { color: c.primary },
  disabled: { opacity: 0.52 },
  pressed: { opacity: 0.73 },
  active: { backgroundColor: '#F5F8FF', borderColor: c.primary },
  lock: {
    backgroundColor: '#FFF3DD',
    borderRadius: 14,
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'flex-start',
  },
  warning: { flex: 1, color: '#754010', fontFamily: faces.semi, fontSize: 13, lineHeight: 19 },
  choices: { gap: 12 },
  heading: { fontSize: 20, lineHeight: 28, fontFamily: faces.bold, color: c.ink, marginTop: 4 },
  choice: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 18,
    gap: 12,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: c.border,
    backgroundColor: 'white',
  },
  narrow: { paddingVertical: 12 },
  art: {
    backgroundColor: c.background,
    width: 68,
    height: 90,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 16,
  },
  rearArt: { backgroundColor: '#E2F5F2' },
  choiceText: { flex: 1, minWidth: 0, gap: 4 },
  source: { fontFamily: faces.semi, color: c.primary, fontSize: 13, lineHeight: 19 },
  title: { fontFamily: faces.bold, fontSize: 18, lineHeight: 25, color: c.ink },
  copy: { fontFamily: faces.regular, fontSize: 14, lineHeight: 21, color: c.muted },
  privacy: {
    flexDirection: 'row',
    gap: 8,
    alignItems: 'flex-start',
    paddingHorizontal: 3,
    paddingVertical: 4,
  },
  caption: { fontFamily: faces.regular, fontSize: 13, lineHeight: 20, color: c.muted },
  shrink: { flexShrink: 1 },
  notice: {
    padding: 13,
    backgroundColor: '#FFEEF0',
    gap: 9,
    flexDirection: 'row',
    alignItems: 'flex-start',
    borderRadius: 14,
  },
  noticeLabel: { flex: 1, color: c.danger, fontFamily: faces.semi, fontSize: 14, lineHeight: 21 },
  success: { backgroundColor: '#DFF3EF' },
  green: { color: '#116460' },
  info: { backgroundColor: c.soft },
  busy: {
    backgroundColor: 'white',
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
    minHeight: 174,
    padding: 22,
    borderWidth: 1,
    borderColor: c.border,
  },
  center: { textAlign: 'center' },
});
