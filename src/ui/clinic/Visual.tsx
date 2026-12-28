import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import Svg, { Path, Circle, G, Line } from 'react-native-svg';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronRight,
  BookOpen,
  FileUser,
  UserRound,
  Camera,
  ScanFace,
  Video,
  History,
  LockKeyhole,
  Shield,
  Contact,
  UserCog,
  NotebookText,
  MessageSquare,
  ChevronDown,
  ChevronUp,
  Trash2,
  SlidersHorizontal,
  Settings2,
  Layers3,
  ShieldCheck,
} from 'lucide-react-native';
import {
  brandPaths,
  colours as c,
  testArt,
  testCaption,
  nativeSignalChart,
  tracePath,
} from '../../clinic/design';
import { useReturnRow } from './navigation';
import { clinicColors } from './clinicTheme';
import { testInfo } from '../../clinic/copy';
import { traceAxes } from '../../clinic/reportValues';
import type { ClinicTestId, EyeTrace, Lang } from '../../clinic/types';

export const faces = { regular: 'VietnamRegular', semi: 'VietnamSemiBold', bold: 'VietnamBold' };

export function BrandIcon({ size = 38 }: { size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 128 128" accessible={false}>
      {brandPaths.map(({ d, fill }) => (
        <Path key={d} d={d} fill={fill} />
      ))}
    </Svg>
  );
}

// The app's safe area already accounts for the status bar and display cutout.
export function HeaderBar({ children }: { children: ReactNode }) {
  return (
    <View style={s.header} testID="clinic-header">
      {children}
    </View>
  );
}

export function BackHeader({
  title,
  record,
  label,
  onBack,
  testID = 'page-back',
  disabled = false,
  silent = false,
}: {
  title: string;
  record?: { name: string; identifier: string };
  label: string;
  onBack: () => void;
  testID?: string;
  disabled?: boolean;
  silent?: boolean;
}) {
  return (
    <HeaderBar>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        testID={testID}
        android_disableSound={silent}
        onPress={onBack}
        disabled={disabled}
        style={s.back}
      >
        <ArrowLeft color={clinicColors.primary} size={24} />
      </Pressable>
      {record ? (
        <View
          style={s.flex}
          accessible
          accessibilityRole="header"
          testID="record-header"
          accessibilityLabel={[title, record.name, record.identifier].join(', ')}
        >
          <Text style={s.subject} numberOfLines={1}>
            {record.name}
          </Text>
          <Text style={s.subjectId} numberOfLines={1} ellipsizeMode="middle">
            {record.identifier}
          </Text>
        </View>
      ) : (
        <Text style={s.heading} accessibilityRole="header">
          {title}
        </Text>
      )}
    </HeaderBar>
  );
}

export function LockedNotice({ children, testID }: { children: string; testID?: string }) {
  return (
    <View style={s.lock} accessible accessibilityLabel={children} testID={testID}>
      <LockKeyhole size={18} color="#865017" />
      <Text style={s.lockText}>{children}</Text>
    </View>
  );
}

export function RowGroup({ children }: { children: ReactNode }) {
  return <View style={s.group}>{children}</View>;
}

const actions = {
  patient: FileUser,
  anonymous: UserRound,
  camera: Camera,
  front: ScanFace,
  rear: Video,
  history: History,
  account: Contact,
  privacy: Shield,
  roles: UserCog,
  preferences: SlidersHorizontal,
  feedback: MessageSquare,
  audit: NotebookText,
  deleted: Trash2,
  guide: BookOpen,
  settings: Settings2,
  set: Layers3,
};
export function HomeAction({
  type,
  title,
  detail,
  onPress,
  selected,
  testID,
  grouped = false,
  featured = false,
  expanded,
}: {
  testID?: string;
  grouped?: boolean;
  featured?: boolean;
  expanded?: boolean;
  type: keyof typeof actions;
  title: string;
  detail?: string;
  onPress: () => void;
  selected?: boolean;
}) {
  const { width, height, fontScale } = useWindowDimensions();
  const compact = width / fontScale < 285 || height / fontScale < 485;
  const hideSummary = compact && (type === 'patient' || type === 'camera');
  const focus = useReturnRow(testID);
  const Icon = actions[type];
  const strong = type === 'patient' || selected;
  const palette = featured ? clinicColors : c;
  return (
    <Pressable
      ref={focus}
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={title}
      accessibilityHint={detail}
      android_disableSound={featured || type === 'camera'}
      aria-expanded={expanded}
      accessibilityState={{ selected, expanded }}
      onPress={onPress}
      style={({ pressed }) => [
        s.tile,
        grouped && s.grouped,
        strong && s.filled,
        featured && s.task,
        featured && !compact && s.largeTask,
        featured && strong && s.primaryTask,
        pressed && s.pressed,
      ]}
    >
      <View
        style={[
          s.icon,
          (grouped || compact || featured) && s.groupIcon,
          strong && !compact && !featured && s.iconOn,
        ]}
      >
        <Icon
          size={featured && !compact ? 28 : 23}
          strokeWidth={1.9}
          color={strong ? 'white' : palette.primary}
        />
      </View>
      <View style={s.flex}>
        <Text style={[s.tileTitle, featured && s.taskTitle, strong && s.white]}>{title}</Text>
        {!!detail && !hideSummary && (
          <Text
            style={[s.small, featured && s.taskDetail, strong && (featured ? s.white : s.soft)]}
          >
            {detail}
          </Text>
        )}
      </View>
      {expanded !== undefined ? (
        expanded ? (
          <ChevronUp size={20} color={c.primary} />
        ) : (
          <ChevronDown size={20} color={c.primary} />
        )
      ) : selected ? (
        <Check size={20} color="white" />
      ) : featured ? (
        <ChevronRight size={20} color={strong ? 'white' : palette.primary} />
      ) : strong ? (
        <ArrowRight size={20} color="white" />
      ) : (
        <ChevronRight size={20} color={c.muted} />
      )}
    </Pressable>
  );
}

export function TestTile({
  test,
  lang,
  selected,
  onPress,
}: {
  test: ClinicTestId;
  lang: Lang;
  selected?: boolean;
  onPress: () => void;
}) {
  const readOnly = selected === undefined;
  const id = 'guide-' + test;
  const focus = useReturnRow(id);
  const caption =
    readOnly && test === 'npc'
      ? lang === 'vi'
        ? 'Dùng vật thật và thước'
        : 'Use a real target and ruler'
      : testCaption(lang, test);
  const a = testArt[test];
  const title = testInfo(lang, test).title;
  return (
    <Pressable
      ref={focus}
      testID={readOnly ? id : undefined}
      accessibilityRole={readOnly ? 'button' : 'checkbox'}
      accessibilityLabel={title}
      accessibilityHint={caption}
      accessibilityState={{ checked: selected }}
      onPress={onPress}
      style={({ pressed }) => [
        s.tile,
        s.test,
        readOnly && s.grouped,
        selected && s.selected,
        pressed && s.pressed,
      ]}
    >
      <View style={[s.plot, { backgroundColor: a.wash }]}>
        <Svg width={49} height={33} viewBox="0 0 80 48" accessible={false}>
          <G
            fill="none"
            stroke={a.ink}
            strokeWidth={test === 'okn' ? 6 : 3.5}
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <Path d={a.line} />
            {a.dotted && <Path d={a.dotted} strokeDasharray="2 7" />}
          </G>
          {test !== 'okn' && (
            <Circle
              cx={a.dot[0]}
              cy={a.dot[1]}
              r={6.5}
              stroke={a.wash}
              strokeWidth={2.1}
              fill={a.ink}
            />
          )}
        </Svg>
      </View>
      <View style={s.flex}>
        <Text style={[s.tileTitle, readOnly && s.guideTitle]}>{title}</Text>
        <Text style={[s.small, readOnly && s.guideCaption]}>{caption}</Text>
      </View>
      {readOnly ? (
        <ChevronRight size={20} color={c.muted} />
      ) : (
        <View style={[s.box, selected && s.filled]}>
          {selected && <Check size={16} color="#FFF" strokeWidth={3} />}
        </View>
      )}
    </Pressable>
  );
}

export function LocalNotice({ children }: { children: string }) {
  return (
    <View style={s.notice}>
      <ShieldCheck size={18} color={c.primary} />
      <Text style={[s.small, s.flex]}>{children}</Text>
    </View>
  );
}

export function SignalChart({
  traces,
  testId,
  lang,
}: {
  traces: EyeTrace[];
  testId: ClinicTestId;
  lang: Lang;
}) {
  const vi = lang === 'vi';
  return (
    <View style={{ gap: 10 }}>
      {traceAxes(testId).map((axis) => {
        const chart = nativeSignalChart(traces, axis);
        if (!chart) return null;
        const { duration, lines: visible } = chart;
        const label = axis === 'x' ? (vi ? 'Ngang' : 'Horizontal') : vi ? 'Dọc' : 'Vertical';
        return (
          <View
            key={axis}
            style={s.graph}
            accessible
            accessibilityLabel={[
              label,
              vi ? 'Tín hiệu mắt' : 'Eye signal',
              (duration / 1000).toFixed(1) + ' s',
              ...visible.map((eye) =>
                eye.eyeSide === 'left'
                  ? vi
                    ? 'Mắt trái nét liền'
                    : 'Left eye solid'
                  : vi
                    ? 'Mắt phải nét đứt'
                    : 'Right eye dashed',
              ),
            ].join(', ')}
          >
            <Text style={s.tileTitle}>{label}</Text>
            <Svg width="100%" height={122} viewBox="0 0 300 122" preserveAspectRatio="none">
              {[1, 31, 61, 91, 121].map((y) => (
                <Line key={y} x1={0} x2={300} y1={y} y2={y} stroke="#DAE5E5" strokeWidth={1} />
              ))}
              {visible.map((eye) => (
                <Path
                  key={eye.eyeSide}
                  d={tracePath(eye.parts, 300, 122)}
                  fill="none"
                  stroke={c[eye.eyeSide]}
                  strokeWidth={2}
                  strokeDasharray={eye.eyeSide === 'right' ? '5 4' : undefined}
                  strokeLinejoin="round"
                />
              ))}
            </Svg>
            <View style={s.ends}>
              <Text style={s.small}>0 s</Text>
              <Text style={s.small}>{(duration / 1000).toFixed(1)} s</Text>
            </View>
            <View style={s.legend}>
              {visible.map((eye) => (
                <View key={eye.eyeSide} style={s.legend}>
                  <Svg width={21} height={8}>
                    <Line
                      x1={0}
                      x2={21}
                      y1={4}
                      y2={4}
                      stroke={c[eye.eyeSide]}
                      strokeWidth={2.5}
                      strokeDasharray={eye.eyeSide === 'right' ? '5 3' : undefined}
                    />
                  </Svg>
                  <Text style={s.small}>
                    {eye.eyeSide === 'left'
                      ? vi
                        ? 'Mắt trái'
                        : 'Left eye'
                      : vi
                        ? 'Mắt phải'
                        : 'Right eye'}
                  </Text>
                </View>
              ))}
            </View>
          </View>
        );
      })}
    </View>
  );
}

const s = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  white: { color: 'white' },
  soft: { color: '#E1F8F3' },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    paddingHorizontal: 14,
    paddingVertical: 2,
    borderBottomColor: clinicColors.border,
    borderBottomWidth: 1,
    backgroundColor: 'white',
  },
  back: { minHeight: 48, minWidth: 48, justifyContent: 'center', alignItems: 'center' },
  subject: { color: clinicColors.ink, fontFamily: faces.bold, fontSize: 18, lineHeight: 25 },
  subjectId: { color: clinicColors.muted, fontFamily: faces.semi, fontSize: 13, lineHeight: 20 },
  heading: {
    flex: 1,
    color: clinicColors.ink,
    fontFamily: faces.bold,
    fontSize: 19,
    lineHeight: 27,
  },
  lock: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    padding: 13,
    borderRadius: 14,
    backgroundColor: '#FFF3DD',
  },
  lockText: { flex: 1, fontFamily: faces.semi, fontSize: 14, lineHeight: 21, color: '#754010' },
  group: {
    backgroundColor: c.border,
    gap: 1,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: c.border,
    overflow: 'hidden',
  },
  grouped: {
    borderWidth: 0,
    borderRadius: 0,
    minHeight: 60,
    paddingVertical: 14,
    paddingHorizontal: 15,
    gap: 12,
  },
  groupIcon: { width: 25, height: 26, backgroundColor: 'transparent' },
  tile: {
    minHeight: 74,
    paddingVertical: 14,
    paddingHorizontal: 15,
    borderWidth: 1,
    borderColor: c.border,
    backgroundColor: 'white',
    borderRadius: 17,
    flexDirection: 'row',
    gap: 12,
    alignItems: 'center',
  },
  test: { minHeight: 66, paddingVertical: 12, paddingHorizontal: 13 },
  guideTitle: { color: clinicColors.ink },
  guideCaption: { color: clinicColors.muted },
  task: { borderColor: clinicColors.border, borderRadius: 22, minHeight: 60 },
  largeTask: { minHeight: 96, paddingHorizontal: 18, gap: 15 },
  primaryTask: { backgroundColor: clinicColors.primary, borderColor: clinicColors.primary },
  taskTitle: { fontSize: 18, lineHeight: 26, color: clinicColors.ink },
  taskDetail: { color: clinicColors.muted, marginTop: 4 },
  icon: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 14,
    backgroundColor: c.soft,
  },
  iconOn: { backgroundColor: '#FFFFFF29' },
  tileTitle: { fontFamily: faces.bold, color: c.ink, fontSize: 16, lineHeight: 22 },
  small: { fontFamily: faces.regular, fontSize: 13, color: c.muted, lineHeight: 20 },
  filled: { backgroundColor: c.primary, borderColor: c.primary },
  selected: { backgroundColor: '#E9F9F4', borderColor: c.primary },
  pressed: { opacity: 0.78 },
  plot: { width: 55, height: 43, alignItems: 'center', justifyContent: 'center', borderRadius: 12 },
  box: {
    width: 22,
    height: 22,
    borderRadius: 7,
    borderWidth: 1.5,
    borderColor: '#82999C',
    alignItems: 'center',
    justifyContent: 'center',
  },
  notice: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    paddingHorizontal: 4,
    paddingVertical: 4,
  },
  graph: {
    padding: 14,
    backgroundColor: 'white',
    borderRadius: 16,
    borderColor: c.border,
    borderWidth: 1,
    gap: 10,
  },
  legend: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8 },
  ends: { flexDirection: 'row', justifyContent: 'space-between' },
});
