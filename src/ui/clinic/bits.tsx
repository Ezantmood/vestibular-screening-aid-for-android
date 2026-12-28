import { useEffect, useMemo, useState } from 'react';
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
import {
  ArrowLeft,
  ArrowRight,
  Play,
  Ruler,
  ScanFace,
  Smartphone,
  Square,
} from 'lucide-react-native';
import { guideFrames } from '../../clinic/guide';
import { faces } from './Visual';
import { clinicColors } from './clinicTheme';
import type { ClinicTestId, Flag, Lang } from '../../clinic/types';
export { SignalChart as TraceChart } from './Visual';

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
  error,
  inputRef,
  next,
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
  error?: string;
  inputRef?: React.Ref<TextInput>;
  next?: React.RefObject<TextInput | null>;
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
        ref={inputRef}
        returnKeyType={next ? 'next' : undefined}
        submitBehavior={next ? 'submit' : undefined}
        onSubmitEditing={next ? () => next.current?.focus() : undefined}
        value={value}
        maxLength={maxLength}
        editable={editable}
        keyboardType={keyboardType}
        onChangeText={(next) => {
          auth.markActivity();
          onChangeText(next);
        }}
        placeholder={placeholder}
        placeholderTextColor={clinicColors.muted}
        multiline={multiline}
        autoCorrect={false}
        accessibilityLabel={label}
        testID={testID}
        style={[styles.input, multiline && styles.multiline, error ? styles.invalid : null]}
      />
      {error && (
        <Text style={styles.error} accessibilityRole="alert" accessibilityLiveRegion="polite">
          {error}
        </Text>
      )}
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
      accessibilityLabel={label}
      accessibilityState={{ selected: active }}
      onPress={onPress}
      style={[styles.chip, active && styles.chipOn]}
    >
      <Text style={[styles.chipText, active && styles.chipTextOn]}>{label}</Text>
    </Pressable>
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
    <View style={styles.sketch} accessible={false}>
      <Smartphone size={56} strokeWidth={1.5} color={cameraColors.primary} />
      <View style={styles.sightLine} />
      <ScanFace size={64} strokeWidth={1.5} color={cameraColors.primary} />
    </View>
  );
}

export function TargetSketch({
  test,
  lang,
  label,
}: {
  test: ClinicTestId;
  lang: Lang;
  label: string;
}) {
  const vi = lang === 'vi';
  const frames = useMemo(() => guideFrames(test), [test]);
  const [step, setStep] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [reduceMotion, setReduceMotion] = useState(true);
  const [motion] = useState(() => new Animated.Value(0));
  const stripes = test === 'okn';
  const near = test === 'npc';
  const smooth = test === 'smooth-pursuit';

  useEffect(() => {
    let listening = true;
    let changed = false;
    const update = (value: boolean) => {
      setPlaying(false);
      setStep(0);
      setReduceMotion(value);
    };
    const listener = AccessibilityInfo.addEventListener('reduceMotionChanged', (value) => {
      changed = true;
      update(value);
    });
    void AccessibilityInfo.isReduceMotionEnabled()
      .then((value) => {
        if (listening && !changed) update(value);
      })
      .catch(() => undefined);
    return () => {
      listening = false;
      listener.remove();
    };
  }, []);

  useEffect(() => {
    if (reduceMotion || !playing) return;
    let live = true;
    const finish = () => {
      if (live) {
        setStep(0);
        setPlaying(false);
      }
    };
    if (smooth || stripes || near) {
      motion.setValue(0);
      const animation = Animated.timing(motion, {
        toValue: 1,
        duration: stripes ? 4200 : 4000,
        easing: Easing.linear,
        useNativeDriver: true,
      });
      animation.start(({ finished }) => {
        if (finished) finish();
      });
      return () => {
        live = false;
        animation.stop();
        motion.setValue(0);
      };
    }
    const interval = test === 'gaze-nystagmus' ? 2000 : 1000;
    const timers = frames.map((_, index) =>
      setTimeout(
        () => (index + 1 === frames.length ? finish() : setStep(index + 1)),
        interval * (index + 1),
      ),
    );
    return () => {
      live = false;
      timers.forEach(clearTimeout);
    };
  }, [playing, frames, test, reduceMotion, near, smooth, stripes, motion]);

  const frame = frames[step] ?? frames[0];
  const animated = playing && !reduceMotion;
  const slide = motion.interpolate({
    inputRange: [0, 0.5, 1],
    outputRange: [0, frames[0].stripe === 'left' ? -108 : 108, 0],
  });
  const chase = motion.interpolate({
    inputRange: frames.map((_, index) => index / (frames.length - 1)),
    outputRange: frames.map((p) => (p.x - 0.5) * 200),
  });
  const approach = motion.interpolate({ inputRange: [0, 0.5, 1], outputRange: [1, 2, 1] });
  const x = (frame.x - 0.5) * 200;
  const y = (frame.y - 0.5) * 106;
  const Arrow = frame.stripe === 'left' ? ArrowLeft : ArrowRight;
  const action = reduceMotion
    ? vi
      ? 'Xem từng bước'
      : 'Step through'
    : playing
      ? vi
        ? 'Dừng minh họa'
        : 'Stop illustration'
      : vi
        ? 'Phát minh họa'
        : 'Play illustration';
  return (
    <View>
      <View
        style={styles.instructionBoard}
        accessible
        accessibilityRole="image"
        accessibilityLabel={label}
        testID="guide-board"
      >
        {stripes ? (
          <>
            <Animated.View
              testID="guide-stripes"
              style={[styles.stripeRow, { transform: [{ translateX: animated ? slide : 0 }] }]}
            >
              {Array.from({ length: 51 }, (_, index) => (
                <View key={index} style={[styles.stripe, index % 2 === 0 && styles.stripeLight]} />
              ))}
            </Animated.View>
            {!animated && (
              <View style={styles.direction} testID={'guide-' + frame.stripe}>
                <Arrow size={36} strokeWidth={2.5} color="#FFF" />
              </View>
            )}
          </>
        ) : (
          <>
            <Animated.View
              testID="guide-target"
              style={[
                styles.target,
                {
                  transform: [
                    { translateX: smooth && animated ? chase : x },
                    { translateY: y },
                    { scale: near && animated ? approach : 1 + frame.near },
                  ],
                },
              ]}
            />
            {test === 'anti-saccade' && x !== 0 && (
              <View
                testID="guide-look"
                style={[styles.lookMarker, { transform: [{ translateX: -x }] }]}
              />
            )}
            {near && (
              <View style={styles.ruler}>
                <Ruler size={32} color="#FFF" />
              </View>
            )}
          </>
        )}
      </View>
      <Pressable
        accessibilityRole="button"
        testID="guide-motion"
        accessibilityLabel={action}
        style={styles.replaySketch}
        onPress={() => {
          if (reduceMotion) {
            setStep((current) => (current + 1) % frames.length);
            return;
          }
          setStep(0);
          setPlaying(!playing);
        }}
      >
        {reduceMotion ? (
          <ArrowRight size={18} color={cameraColors.primary} />
        ) : playing ? (
          <Square size={17} color={cameraColors.primary} />
        ) : (
          <Play size={18} color={cameraColors.primary} />
        )}
        <Text style={styles.replayText}>{action}</Text>
        {reduceMotion && (
          <Text accessibilityLiveRegion="polite" style={styles.counter}>
            {step + 1}/{frames.length}
          </Text>
        )}
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  label: { color: clinicColors.ink, fontSize: 14, fontFamily: faces.semi, marginBottom: 6 },
  invalid: { borderColor: cameraColors.danger },
  error: { fontFamily: faces.regular, fontSize: 14, color: cameraColors.danger, marginTop: 6 },
  input: {
    minHeight: 50,
    fontFamily: faces.regular,
    borderWidth: 1,
    borderColor: clinicColors.border,
    backgroundColor: '#FFF',
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 16,
    color: clinicColors.ink,
  },
  multiline: { minHeight: 80, textAlignVertical: 'top' },
  chip: {
    minHeight: 48,
    minWidth: 48,
    maxWidth: '100%',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: clinicColors.border,
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 8,
    backgroundColor: '#FFF',
  },
  chipOn: { backgroundColor: clinicColors.primary, borderColor: clinicColors.primary },
  chipText: { color: clinicColors.ink, fontFamily: faces.semi, fontSize: 14 },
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
    justifyContent: 'center',
    gap: 16,
  },
  sightLine: {
    width: 54,
    borderTopWidth: 2,
    borderStyle: 'dashed',
    borderColor: cameraColors.primary,
  },
  ruler: { position: 'absolute', right: 18, bottom: 14 },
  direction: { position: 'absolute', padding: 4, borderRadius: 10, backgroundColor: '#102734' },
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
  stripeRow: { flexDirection: 'row', width: 918, justifyContent: 'center' },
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
  replaySketch: {
    alignSelf: 'flex-start',
    minHeight: 48,
    alignItems: 'center',
    flexDirection: 'row',
    gap: 8,
    paddingVertical: 8,
  },
  replayText: { color: cameraColors.primary, fontSize: 14, fontFamily: faces.semi, flexShrink: 1 },
  counter: { color: cameraColors.muted, fontFamily: faces.regular, fontSize: 13 },
});
