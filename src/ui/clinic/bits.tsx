import { useEffect, useState } from 'react';
import {
  AccessibilityInfo,
  Animated,
  Easing,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useAuth } from '../../auth/AuthProvider';
import { cameraColors } from '../components/CameraUI';
import type { ClinicTestId, EyeTrace, Flag, Lang } from '../../clinic/types';
import { traceAxes } from '../../clinic/reportValues';

export const flagColor: Record<Flag, string> = {
  green: '#0E7C4A',
  yellow: '#A15C07',
  red: '#B42335',
  unscored: '#526A78',
};

export function Field({
  label,
  value,
  onChangeText,
  placeholder,
  multiline = false,
  testID,
  maxLength,
  editable,
  keyboardType = 'default',
}: {
  label: string;
  value: string;
  onChangeText: (value: string) => void;
  placeholder?: string;
  multiline?: boolean;
  testID?: string;
  maxLength?: number;
  editable?: boolean;
  keyboardType?: 'default' | 'decimal-pad';
}) {
  const auth = useAuth();
  return (
    <View>
      <Text style={styles.label}>{label}</Text>
      <TextInput
        value={value}
        maxLength={maxLength}
        editable={editable}
        keyboardType={keyboardType}
        onChangeText={(next) => {
          auth.markActivity();
          onChangeText(next);
        }}
        placeholder={placeholder}
        placeholderTextColor={cameraColors.muted}
        multiline={multiline}
        autoCorrect={false}
        accessibilityLabel={label}
        testID={testID}
        style={[styles.input, multiline && styles.multiline]}
      />
    </View>
  );
}

export function Chip({
  label,
  active,
  onPress,
}: {
  label: string;
  active: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
      onPress={onPress}
      style={[styles.chip, active && styles.chipOn]}
    >
      <Text style={[styles.chipText, active && styles.chipTextOn]}>{label}</Text>
    </Pressable>
  );
}

export function TraceChart({
  traces,
  testId,
  lang,
}: {
  traces: EyeTrace[];
  testId: ClinicTestId;
  lang: Lang;
}) {
  return (
    <View>
      {traceAxes(testId).map((axis) => {
        const values = traces.flatMap((trace) =>
          trace.points.flatMap((point) => point[axis] ?? []),
        );
        if (values.length < 2) return null;
        const min = Math.min(...values);
        const span = Math.max(0.001, Math.max(...values) - min);
        const last = Math.max(1, ...traces.map((trace) => trace.points.at(-1)?.tMs ?? 0));
        const axisName =
          lang === 'vi'
            ? axis === 'x'
              ? 'Ngang'
              : 'Dọc'
            : axis === 'x'
              ? 'Horizontal'
              : 'Vertical';
        return (
          <View key={axis}>
            <View style={styles.chart} accessibilityLabel={axisName}>
              <Text style={styles.eye}>{axisName}</Text>
              {traces.flatMap((trace) =>
                trace.points.map((point, index) => {
                  const value = point[axis];
                  return value === null ? null : (
                    <View
                      key={`${trace.eyeSide}-${index}`}
                      style={[
                        styles.dot,
                        {
                          backgroundColor: trace.eyeSide === 'left' ? '#087E8B' : '#B45309',
                          left: `${6 + (point.tMs / last) * 88}%`,
                          bottom: `${12 + ((value - min) / span) * 72}%`,
                        },
                      ]}
                    />
                  );
                }),
              )}
            </View>
            <Text style={styles.axis}>0 s - {(last / 1000).toFixed(1)} s</Text>
          </View>
        );
      })}
      {traceAxes(testId).some(
        (axis) =>
          traces.flatMap((trace) => trace.points.filter((point) => point[axis] !== null)).length >=
          2,
      ) && (
        <Text style={styles.axis}>
          <Text style={{ color: '#087E8B' }}>{lang === 'vi' ? 'Mắt trái' : 'Left eye'}</Text>,{' '}
          <Text style={{ color: '#B45309' }}>{lang === 'vi' ? 'Mắt phải' : 'Right eye'}</Text>
        </Text>
      )}
    </View>
  );
}

export function TrendChart({ points }: { points: { time: number; value: number }[] }) {
  if (points.length < 2) return null;
  const min = Math.min(...points.map((point) => point.value));
  const span = Math.max(0.001, Math.max(...points.map((point) => point.value)) - min);
  const start = points[0].time;
  const timeRange = Math.max(1, points[points.length - 1].time - start);
  return (
    <View style={styles.chart}>
      {points.map((point, index) => (
        <View
          key={index}
          style={[
            styles.dot,
            {
              backgroundColor: '#087E8B',
              left: `${6 + ((point.time - start) / timeRange) * 88}%`,
              bottom: `${12 + ((point.value - min) / span) * 72}%`,
            },
          ]}
        />
      ))}
    </View>
  );
}

export function HoldSketch() {
  return (
    <View style={styles.sketch}>
      <View style={styles.phone} />
      <View style={styles.arrow} />
      <View style={styles.face}>
        <View style={styles.eyes}>
          <View style={styles.eyeDot} />
          <View style={styles.eyeDot} />
        </View>
      </View>
    </View>
  );
}

type SketchKind =
  'pursuit' | 'horizontal' | 'vertical' | 'opposite' | 'fixation' | 'stripes' | 'near';

const positions = {
  horizontal: [
    [0, 0],
    [-68, 0],
    [68, 0],
    [0, 0],
  ],
  vertical: [
    [0, 0],
    [0, -29],
    [0, 29],
    [0, 0],
  ],
  opposite: [
    [-65, 0],
    [65, 0],
    [-65, 0],
  ],
  fixation: [
    [0, 0],
    [-68, 0],
    [68, 0],
    [0, -29],
    [0, 29],
  ],
};

export function TargetSketch({
  kind,
  lang = 'vi',
  label,
}: {
  kind: SketchKind;
  lang?: Lang;
  label: string;
}) {
  const [step, setStep] = useState(0);
  const [replay, setReplay] = useState(0);
  const [reduceMotion, setReduceMotion] = useState(false);
  const [motion] = useState(() => new Animated.Value(0));
  const discrete =
    kind === 'horizontal' || kind === 'vertical' || kind === 'opposite' || kind === 'fixation'
      ? positions[kind]
      : null;

  useEffect(() => {
    let active = true;
    void AccessibilityInfo.isReduceMotionEnabled()
      .then((value) => {
        if (active) setReduceMotion(value);
      })
      .catch(() => undefined);
    const listener = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduceMotion);
    return () => {
      active = false;
      listener.remove();
    };
  }, []);

  useEffect(() => {
    if (reduceMotion || (kind !== 'pursuit' && kind !== 'stripes' && kind !== 'near')) return;
    motion.setValue(0);
    const animation = Animated.sequence([
      Animated.timing(motion, {
        toValue: 1,
        duration: 1100,
        easing: Easing.linear,
        useNativeDriver: true,
      }),
      Animated.timing(motion, {
        toValue: -1,
        duration: 1600,
        easing: Easing.linear,
        useNativeDriver: true,
      }),
      Animated.timing(motion, {
        toValue: 0,
        duration: 650,
        easing: Easing.linear,
        useNativeDriver: true,
      }),
    ]);
    animation.start();
    return () => animation.stop();
  }, [kind, motion, reduceMotion, replay]);

  useEffect(() => {
    if (reduceMotion || !discrete) return;
    const interval = kind === 'fixation' ? 810 : 625;
    const timers = discrete
      .slice(1)
      .map((_, index) => setTimeout(() => setStep(index + 1), interval * (index + 1)));
    return () => timers.forEach(clearTimeout);
  }, [discrete, kind, reduceMotion, replay]);

  const [x, y] = discrete?.[step % discrete.length] ?? [0, 0];
  const movingX = motion.interpolate({ inputRange: [-1, 1], outputRange: [-68, 68] });
  return (
    <View>
      <View style={styles.instructionBoard} accessible accessibilityLabel={label}>
        {kind === 'stripes' ? (
          <Animated.View style={[styles.stripeRow, { transform: [{ translateX: movingX }] }]}>
            {Array.from({ length: 37 }, (_, index) => (
              <View key={index} style={[styles.stripe, index % 2 === 0 && styles.stripeLight]} />
            ))}
          </Animated.View>
        ) : (
          <>
            <Animated.View
              style={[
                styles.target,
                kind === 'near' && styles.targetNear,
                {
                  transform: [
                    { translateX: kind === 'pursuit' ? movingX : x },
                    { translateY: y },
                    {
                      scale:
                        kind === 'near'
                          ? motion.interpolate({ inputRange: [-1, 1], outputRange: [0.7, 1.25] })
                          : 1,
                    },
                  ],
                },
              ]}
            />
            {kind === 'opposite' && (
              <View style={[styles.lookMarker, { transform: [{ translateX: -x }] }]} />
            )}
          </>
        )}
      </View>
      {!reduceMotion && (
        <Pressable
          accessibilityRole="button"
          style={styles.replaySketch}
          onPress={() => {
            setStep(0);
            setReplay((current) => current + 1);
          }}
        >
          <Text style={styles.replayText}>
            {lang === 'vi' ? 'Xem lại minh họa' : 'Replay preview'}
          </Text>
        </Pressable>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  label: { color: cameraColors.ink, fontSize: 14, fontWeight: '700', marginBottom: 6 },
  input: {
    borderWidth: 1,
    borderColor: cameraColors.border,
    backgroundColor: '#FFF',
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 16,
    color: cameraColors.ink,
  },
  multiline: { minHeight: 80, textAlignVertical: 'top' },
  chip: {
    borderWidth: 1,
    borderColor: cameraColors.border,
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 8,
    backgroundColor: '#FFF',
  },
  chipOn: { backgroundColor: cameraColors.primary, borderColor: cameraColors.primary },
  chipText: { color: cameraColors.ink, fontWeight: '700' },
  chipTextOn: { color: '#FFF' },
  chart: {
    height: 120,
    marginTop: 8,
    backgroundColor: cameraColors.soft,
    borderRadius: 12,
    overflow: 'hidden',
  },
  axis: { color: cameraColors.muted, fontSize: 12 },
  eye: { position: 'absolute', left: 8, top: 6, color: cameraColors.muted, fontSize: 11 },
  dot: { position: 'absolute', width: 5, height: 5, borderRadius: 3 },
  sketch: {
    height: 96,
    marginVertical: 8,
    borderRadius: 16,
    backgroundColor: cameraColors.soft,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-evenly',
  },
  phone: {
    width: 36,
    height: 64,
    borderRadius: 6,
    borderWidth: 3,
    borderColor: cameraColors.primary,
  },
  arrow: { width: 36, height: 2, backgroundColor: cameraColors.primary },
  face: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: '#FFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  eyes: { flexDirection: 'row', gap: 10 },
  eyeDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: cameraColors.ink },
  instructionBoard: {
    height: 116,
    marginVertical: 4,
    borderRadius: 16,
    backgroundColor: '#142D3D',
    overflow: 'hidden',
    justifyContent: 'center',
    alignItems: 'center',
  },
  target: { width: 18, height: 18, borderRadius: 9, backgroundColor: '#FFE066' },
  targetNear: { width: 35, height: 35, borderRadius: 18 },
  stripeRow: { flexDirection: 'row', width: 666, justifyContent: 'center' },
  stripe: { width: 18, height: 116, backgroundColor: '#142D3D' },
  stripeLight: { backgroundColor: '#FFE066' },
  lookMarker: {
    position: 'absolute',
    width: 24,
    height: 24,
    borderWidth: 3,
    borderRadius: 12,
    borderColor: '#92E8D4',
  },
  replaySketch: { alignSelf: 'flex-start', paddingVertical: 10 },
  replayText: { color: cameraColors.primary, fontSize: 14, fontWeight: '700' },
});
