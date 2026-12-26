import { useWindowDimensions, Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Path, Circle, Rect, G, Line } from 'react-native-svg';
import {
  ArrowRight,
  Check,
  ChevronRight,
  BookOpen,
  FileUser,
  UserRound,
  Settings2,
  Layers3,
  ShieldCheck,
} from 'lucide-react-native';
import {
  brandShape,
  colours as c,
  dialMarks,
  testArt,
  testCaption,
  tracePath,
  plotTrace,
} from '../../clinic/design';
import { testInfo } from '../../clinic/copy';
import { traceAxes } from '../../clinic/reportValues';
import type { ClinicTestId, EyeTrace, Lang } from '../../clinic/types';

export const faces = { regular: 'VietnamRegular', semi: 'VietnamSemiBold', bold: 'VietnamBold' };

export function BrandIcon({ size = 38 }: { size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 48 48" accessible={false}>
      <Rect width="48" height="48" rx="14" fill={c.primary} />
      <Path d={brandShape} stroke="white" strokeWidth="2.45" fill="none" />
      <Circle cx="24" cy="24" r="6.9" fill="#A2F3D8" />
      <Circle cx="24" cy="24" r="3.4" fill="#005751" />
      <Circle cx="26.5" cy="21.6" r="1.6" fill="white" />
    </Svg>
  );
}

export function Hero({ title, detail, kicker }: { title: string; detail: string; kicker: string }) {
  const { width, fontScale } = useWindowDimensions();
  const compact = width < 365 || fontScale > 1.15;
  return (
    <View style={s.hero}>
      <View
        accessible={false}
        pointerEvents="none"
        style={[s.art, compact && { opacity: 0.14, right: -80 }]}
      >
        <Svg width={184} height={184} viewBox="0 0 200 200">
          <Circle cx={100} cy={100} r={95} stroke="#81DACC" fill="none" opacity={0.25} />
          <Path d={dialMarks} stroke="#99E4CB" strokeWidth={1.7} opacity={0.55} />
          <Path
            d="M23 100Q100 8 177 100Q100 192 23 100Z"
            fill="#0D5456"
            stroke="#82D6C3"
            strokeWidth={2.5}
          />
          <Circle cx={100} cy={100} r={38} stroke="#5AC4AF" strokeWidth={2} fill="#136362" />
          <Circle cx={100} cy={100} r={25} fill="#8DDCC6" />
          <Circle cx={100} cy={100} r={14} fill="#064245" />
          <Circle cx={109} cy={90} r={6} fill="#FFF" />
          <Circle cx={100} cy={22} r={4} fill="#FFCD74" />
        </Svg>
      </View>
      <Text style={[s.kicker, compact && { marginRight: 0 }]}>{kicker}</Text>
      <Text accessibilityRole="header" style={[s.heroTitle, compact && { marginRight: 0 }]}>
        {title}
      </Text>
      <Text style={[s.detail, compact && { marginRight: 0 }]}>{detail}</Text>
    </View>
  );
}

const actions = {
  patient: FileUser,
  anonymous: UserRound,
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
}: {
  type: keyof typeof actions;
  title: string;
  detail: string;
  onPress: () => void;
  selected?: boolean;
}) {
  const Icon = actions[type];
  const strong = type === 'patient' || selected;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={title}
      accessibilityHint={detail}
      accessibilityState={selected === undefined ? {} : { selected }}
      onPress={onPress}
      style={({ pressed }) => [s.tile, strong && s.filled, pressed && s.pressed]}
    >
      <View style={[s.icon, strong && s.iconOn]}>
        <Icon size={23} strokeWidth={1.9} color={strong ? 'white' : c.primary} />
      </View>
      <View style={s.flex}>
        <Text style={[s.tileTitle, strong && s.white]}>{title}</Text>
        <Text style={[s.small, strong && s.soft]}>{detail}</Text>
      </View>
      {selected ? (
        <Check size={20} color="white" />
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
  selected: boolean;
  onPress: () => void;
}) {
  const a = testArt[test];
  const title = testInfo(lang, test).title;
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityLabel={title}
      accessibilityHint={testCaption(lang, test)}
      accessibilityState={{ checked: selected }}
      onPress={onPress}
      style={({ pressed }) => [s.tile, s.test, selected && s.selected, pressed && s.pressed]}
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
        <Text style={s.tileTitle}>{title}</Text>
        <Text style={s.small}>{testCaption(lang, test)}</Text>
      </View>
      <View style={[s.box, selected && s.filled]}>
        {selected && <Check size={16} color="#FFF" strokeWidth={3} />}
      </View>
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
        const values = traces
          .flatMap((eye) => eye.points.flatMap((p) => p[axis] ?? []))
          .filter(Number.isFinite);
        if (values.length < 2) return null;
        const min = Math.min(...values),
          max = Math.max(...values),
          padding = Math.max(0.01, (max - min) * 0.12);
        const duration = Math.max(1, ...traces.map((eye) => eye.points.at(-1)?.tMs ?? 0));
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
              vi ? 'Trái nét liền, phải nét đứt' : 'Left solid, right dashed',
            ].join(', ')}
          >
            <Text style={s.tileTitle}>{label}</Text>
            <Svg width="100%" height={122} viewBox="0 0 300 122" preserveAspectRatio="none">
              {[1, 31, 61, 91, 121].map((y) => (
                <Line key={y} x1={0} x2={300} y1={y} y2={y} stroke="#DAE5E5" strokeWidth={1} />
              ))}
              {traces.map((eye) => (
                <Path
                  key={eye.eyeSide}
                  d={tracePath(
                    plotTrace(eye.points, axis, duration, min - padding, max + padding),
                    300,
                    122,
                  )}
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
              {traces
                .filter((eye) => eye.points.some((p) => p[axis] !== null))
                .map((eye) => (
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
  hero: {
    position: 'relative',
    borderRadius: 23,
    overflow: 'hidden',
    backgroundColor: c.petrol,
    paddingHorizontal: 21,
    paddingVertical: 22,
    gap: 7,
    minHeight: 144,
    justifyContent: 'center',
  },
  art: { position: 'absolute', right: -53, top: '50%', transform: [{ translateY: -92 }] },
  kicker: {
    fontFamily: faces.semi,
    letterSpacing: 1.5,
    fontSize: 11,
    color: '#A5E7D8',
    marginRight: 72,
  },
  heroTitle: {
    fontFamily: faces.bold,
    fontSize: 27,
    lineHeight: 36,
    color: 'white',
    marginRight: 105,
  },
  detail: {
    fontFamily: faces.regular,
    color: '#E1F5F1',
    fontSize: 14,
    lineHeight: 21,
    marginRight: 104,
  },
  tile: {
    minHeight: 74,
    paddingVertical: 14,
    paddingHorizontal: 15,
    borderWidth: 1,
    borderColor: c.border,
    backgroundColor: 'white',
    borderRadius: 17,
    flexDirection: 'row',
    gap: 13,
    alignItems: 'center',
  },
  test: { minHeight: 66, paddingVertical: 12, paddingHorizontal: 13 },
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
  pressed: { opacity: 0.75 },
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
