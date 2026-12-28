import { useRef } from 'react';
import { Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import Svg, { Circle, G, Path } from 'react-native-svg';
import {
  ArrowLeft,
  ArrowRight,
  ChevronDown,
  ChevronUp,
  Layers,
  ScanFace,
  Sun,
} from 'lucide-react-native';
import { t, testInfo } from '../../clinic/copy';
import { BATTERY, type ClinicTestId, type Lang } from '../../clinic/types';
import { clinicColors as c } from './clinicTheme';
import { TargetSketch } from './GuidePlayer';
import { Note } from './SettingControls';
import { faces, TestTile } from './Visual';
import { useReturnRow, type RevealSection } from './navigation';

function SetupArt() {
  return (
    <Svg width={128} height={94} viewBox="0 0 156 112" accessible={false}>
      <Circle cx={94} cy={55} r={53} fill="#D9E4FF" />
      <Path d="M7 96h142" stroke="#B8CAED" strokeWidth={2} strokeLinecap="round" />
      <Path fill="#6485CF" d="M78 96c0-11 7-21 23-25l19 1c14 4 22 13 23 24Z" />
      <Path fill="#F6BE8B" d="M102 59h18v12c0 10-18 11-18 0Z" />
      <Path fill={c.ink} d="M97 49c-16-7-13-25 2-30 16-6 30 2 34 14 4 15-5 31-14 34l-12-6Z" />
      <Path
        fill="#FFD6AD"
        d="M94 33c5 4 12 4 18 5l2 10c7-7 11 4 3 7-1 7-7 14-17 12-6-1-8-6-8-12l-4-2 5-8Z"
      />
      <G stroke={c.ink} strokeLinecap="round" strokeWidth={2} fill="none">
        <Path d="M95 42q3-2 6 0M94 58l4-1" />
        <Path d="M95 47h2" strokeWidth={3} />
      </G>
      <Path d="M36 47h51" stroke={c.primary} strokeDasharray="3 5" strokeWidth={2} />
      <G
        fill="none"
        stroke={c.primary}
        strokeWidth={2.5}
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <Path d="M20 27h9q4 0 4 4v43q0 4-4 4h-9q-4 0-4-4V31q0-4 4-4Z" fill="white" />
        <Path d="M28 32v40M12 34v10" />
        <Path
          d="M9 81c-4-6-4-11 0-14l8-5q6 0 3 6l-3 3 10-4q7-2 5 4l-7 9 1 12H11Z"
          fill="#FFD6AD"
          strokeWidth={2}
        />
        <Path d="M9 95v-9h20v9" fill={c.primary} />
      </G>
      <Circle cx={33} cy={47} r={4} fill="#F29945" stroke="white" strokeWidth={1.5} />
      <G stroke="#CE7424" strokeWidth={2} strokeLinecap="round">
        <Circle cx={61} cy={21} r={6} fill="#FFCB70" />
        <Path d="M61 9V6m0 30v-3M49 21h-3m30 0h-3M52.5 12.5l-2-2m17 17 3 3m0-19-2 2m-17 17 2-2" />
      </G>
    </Svg>
  );
}

export function Guide({
  lang,
  expanded,
  reveal,
  toggle,
  illustrate,
  notice,
}: {
  lang: Lang;
  expanded: boolean;
  reveal: RevealSection;
  toggle: () => void;
  illustrate: (test: ClinicTestId) => void;
  notice: string;
}) {
  const vi = lang === 'vi';
  const { width, fontScale } = useWindowDimensions();
  const compact = width / fontScale < 335;
  const focus = useReturnRow('guide-toggle');
  const list = useRef<View>(null);
  const opening = useRef(false);
  const action = expanded
    ? vi
      ? 'Thu gọn 6 bài vận nhãn'
      : 'Hide 6 eye movement guides'
    : vi
      ? 'Xem 6 bài vận nhãn'
      : 'View 6 eye movement guides';
  const Arrow = expanded ? ChevronUp : ChevronDown;
  return (
    <View style={s.stack}>
      <View style={s.card}>
        <View style={[s.hero, compact && s.narrow]}>
          <View style={!compact && s.flex}>
            <Text style={s.heading} accessibilityRole="header">
              {vi ? 'Đặt điện thoại' : 'Position your phone'}
            </Text>
            <Text style={s.copy}>
              {vi
                ? 'Giữ máy dọc, màn hình hướng về mặt và camera ngang tầm mắt.'
                : 'Hold the phone upright, screen facing you, with the camera at eye level.'}
            </Text>
          </View>
          {!compact && <SetupArt />}
        </View>
        <View style={s.tips}>
          <View style={s.tip}>
            <ScanFace size={21} color={c.primary} />
            <Text style={[s.copy, s.flex]}>
              {vi
                ? 'Giữ yên đầu và máy, thấy trọn mặt và hai mắt.'
                : 'Keep your head and phone still, with your face and both eyes in view.'}
            </Text>
          </View>
          <View style={s.tip}>
            <Sun size={21} color="#97520E" />
            <Text style={[s.copy, s.flex]}>
              {vi
                ? 'Chọn nơi sáng đều, tránh ngược sáng.'
                : 'Use even light and avoid backlighting.'}
            </Text>
          </View>
        </View>
      </View>
      <Text style={s.section} accessibilityRole="header">
        {vi ? 'Xem minh họa' : 'Illustrations'}
      </Text>
      <View
        ref={list}
        style={s.card}
        onLayout={() => {
          if (!opening.current) return;
          opening.current = false;
          reveal(list);
        }}
      >
        <Pressable
          android_disableSound
          ref={focus}
          testID="guide-toggle"
          accessibilityRole="button"
          accessibilityLabel={action}
          accessibilityState={{ expanded }}
          aria-expanded={expanded}
          onPress={() => {
            opening.current = !expanded;
            toggle();
          }}
          style={({ pressed }) => [s.toggle, expanded && s.open, pressed && s.pressed]}
        >
          <View style={s.tileIcon}>
            <Layers size={22} color={c.primary} />
          </View>
          <Text style={[s.toggleText, s.flex]}>{action}</Text>
          <Arrow size={21} color={c.primary} />
        </Pressable>
        {expanded &&
          BATTERY.map((id) => (
            <View key={id} style={s.listEntry}>
              <TestTile test={id} lang={lang} onPress={() => illustrate(id)} />
            </View>
          ))}
      </View>
      <View style={s.card}>
        <TestTile test="npc" lang={lang} onPress={() => illustrate('npc')} />
      </View>
      <Note>{notice}</Note>
      <Text style={s.disclaimer}>{t(lang, 'screening')}</Text>
    </View>
  );
}

const instructions: Record<ClinicTestId, [string, string]> = {
  'smooth-pursuit': [
    'Giữ đầu yên, nhìn theo chấm vàng khi nó di chuyển.',
    'Keep your head still and follow the moving yellow dot.',
  ],
  'horizontal-saccades': [
    'Đảo mắt đến chấm vàng ngay khi nó nhảy sang bên.',
    'Shift your gaze as soon as the dot jumps sideways.',
  ],
  'vertical-saccades': [
    'Giữ đầu yên, đảo mắt theo chấm vàng khi nó nhảy lên hoặc xuống.',
    'Keep your head still and look at the dot as it jumps up or down.',
  ],
  'anti-saccade': [
    'Khi chấm vàng nhảy sang một bên, nhìn vào vòng rỗng ở phía đối diện.',
    'When the yellow dot jumps, look at the hollow ring on the opposite side.',
  ],
  'gaze-nystagmus': [
    'Giữ đầu yên và nhìn vào chấm vàng ở mỗi vị trí nó dừng.',
    'Keep your head still and fix your gaze on the dot at each stop.',
  ],
  okn: [
    'Nhìn theo các vạch trôi sang trái rồi sang phải.',
    'Watch the stripes drift left and then right.',
  ],
  npc: [
    'Nhìn vào vật thật khi vật tiến gần mũi rồi lùi ra xa.',
    'Follow a real target as it moves toward your nose and away again.',
  ],
};

export function GuideDetail({
  lang,
  test,
  notice,
  browse,
}: {
  lang: Lang;
  test: ClinicTestId;
  notice: string;
  browse: (id: ClinicTestId) => void;
}) {
  const vi = lang === 'vi';
  const index = BATTERY.indexOf(test);
  const instruction = instructions[test][vi ? 0 : 1];
  const previous = BATTERY[index - 1];
  const next = BATTERY[index + 1];
  return (
    <View style={s.stack} testID="guide-detail">
      {index >= 0 && (
        <View style={s.navigator}>
          <Pressable
            android_disableSound
            testID="guide-prev"
            accessibilityRole="button"
            disabled={!previous}
            accessibilityState={{ disabled: !previous }}
            accessibilityLabel={vi ? 'Bài trước' : 'Previous guide'}
            onPress={() => browse(previous)}
            style={({ pressed }) => [s.arrow, !previous && s.disabled, pressed && s.pressed]}
          >
            <ArrowLeft color={c.primary} size={21} />
          </Pressable>
          <Text accessibilityLiveRegion="polite" style={s.progress}>
            {vi ? 'Bài' : 'Guide'} {index + 1} / {BATTERY.length}
          </Text>
          <Pressable
            android_disableSound
            testID="guide-next"
            accessibilityRole="button"
            disabled={!next}
            accessibilityState={{ disabled: !next }}
            accessibilityLabel={vi ? 'Bài tiếp theo' : 'Next guide'}
            onPress={() => browse(next)}
            style={({ pressed }) => [s.arrow, !next && s.disabled, pressed && s.pressed]}
          >
            <ArrowRight color={c.primary} size={21} />
          </Pressable>
        </View>
      )}
      <View style={[s.card, s.lesson]}>
        <Text accessibilityRole="header" accessibilityLiveRegion="polite" style={s.title}>
          {testInfo(lang, test).title}
        </Text>
        <Text style={s.instruction}>{instruction}</Text>
        <TargetSketch key={test} test={test} lang={lang} label={instruction} />
        {test === 'npc' && (
          <Text style={s.copy}>
            {vi
              ? 'Dùng thước khi mất hội tụ. Camera không đo khoảng cách theo cm.'
              : 'Use a ruler at the break in convergence. The camera cannot measure distance in cm.'}
          </Text>
        )}
      </View>
      <Note>{notice}</Note>
      <Text style={s.disclaimer}>
        {vi
          ? 'Minh họa không mở camera hay ghi kết quả.'
          : 'Illustrations do not open the camera or save results.'}
      </Text>
    </View>
  );
}

const s = StyleSheet.create({
  stack: { gap: 12 },
  flex: { flex: 1, minWidth: 0 },
  card: {
    borderRadius: 20,
    borderWidth: 1,
    borderColor: c.border,
    backgroundColor: 'white',
    overflow: 'hidden',
  },
  hero: {
    backgroundColor: '#E2EBFF',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 15,
    paddingVertical: 14,
  },
  narrow: { flexDirection: 'column', alignItems: 'stretch' },
  heading: { fontFamily: faces.bold, fontSize: 18, lineHeight: 26, color: c.ink, marginBottom: 5 },
  section: { fontFamily: faces.bold, fontSize: 18, lineHeight: 25, color: c.ink, marginTop: 6 },
  copy: { color: c.muted, fontSize: 14, lineHeight: 21, fontFamily: faces.regular },
  tips: { paddingHorizontal: 15, paddingVertical: 14, gap: 11 },
  tip: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  toggle: {
    paddingVertical: 13,
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 70,
  },
  toggleText: { fontFamily: faces.bold, fontSize: 16, lineHeight: 23, color: c.primary },
  open: { backgroundColor: '#F5F8FF' },
  listEntry: { borderTopWidth: 1, borderColor: c.border },
  tileIcon: {
    width: 44,
    height: 44,
    backgroundColor: c.soft,
    borderRadius: 14,
    justifyContent: 'center',
    alignItems: 'center',
  },
  navigator: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  arrow: {
    backgroundColor: 'white',
    borderColor: c.border,
    borderWidth: 1,
    width: 48,
    height: 48,
    borderRadius: 24,
    justifyContent: 'center',
    alignItems: 'center',
  },
  disabled: { opacity: 0.38 },
  progress: {
    color: c.primary,
    fontFamily: faces.semi,
    fontSize: 14,
    flexShrink: 1,
    textAlign: 'center',
    fontVariant: ['tabular-nums'],
  },
  lesson: { padding: 16, gap: 10 },
  pressed: { backgroundColor: c.soft },
  title: { fontFamily: faces.bold, fontSize: 23, lineHeight: 32, color: c.ink },
  instruction: { fontFamily: faces.regular, fontSize: 16, lineHeight: 24, color: c.ink },
  disclaimer: {
    color: c.muted,
    fontSize: 13,
    lineHeight: 20,
    fontFamily: faces.regular,
    textAlign: 'center',
    paddingHorizontal: 6,
  },
});
