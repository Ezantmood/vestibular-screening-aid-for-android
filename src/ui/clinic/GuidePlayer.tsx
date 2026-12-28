import { useEffect, useMemo, useState } from 'react';
import {
  AccessibilityInfo,
  Animated,
  AppState,
  Easing,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { ArrowLeft, ArrowRight, ListOrdered, Play, RotateCcw, Square } from 'lucide-react-native';
import Svg, { Circle, Path } from 'react-native-svg';
import { guideFrames } from '../../clinic/guide';
import type { ClinicTestId, Lang } from '../../clinic/types';
import { faces } from './Visual';
import { clinicColors as c } from './clinicTheme';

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
  const [manual, setManual] = useState(false);
  const [played, setPlayed] = useState(false);
  const stepByStep = reduceMotion || manual;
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
    const visibility = AppState.addEventListener('change', (state) => {
      if (state !== 'active') setPlaying(false);
    });
    return () => {
      visibility.remove();
      listening = false;
      listener.remove();
    };
  }, []);

  useEffect(() => {
    if (stepByStep || !playing) return;
    let live = true;
    const finish = () => {
      if (live) {
        setStep(0);
        setPlayed(true);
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
  }, [playing, frames, test, stepByStep, near, smooth, stripes, motion]);

  const frame = frames[step] ?? frames[0];
  const animated = playing && !stepByStep;
  const slide = motion.interpolate({
    inputRange: [0, 0.5, 1],
    outputRange: [0, frames[0].stripe === 'left' ? -108 : 108, 0],
  });
  const chase = motion.interpolate({
    inputRange: frames.map((_, index) => index / (frames.length - 1)),
    outputRange: frames.map((p) => (p.x - 0.5) * 200),
  });
  const approach = motion.interpolate({ inputRange: [0, 0.5, 1], outputRange: [0, 105, 0] });
  const x = (frame.x - 0.5) * 200;
  const y = (frame.y - 0.5) * 106;
  const Arrow = frame.stripe === 'left' ? ArrowLeft : ArrowRight;
  const last = step === frames.length - 1;
  const tx = (vn: string, en: string) => (vi ? vn : en);
  function currentAction() {
    if (stepByStep) {
      if (last) return { Control: RotateCcw, action: tx('Xem lại', 'Restart') };
      const initial = step === 0 && !manual;
      return {
        Control: ArrowRight,
        action: initial ? tx('Xem từng bước', 'Step through') : tx('Bước tiếp', 'Next step'),
      };
    }
    if (playing) return { Control: Square, action: tx('Dừng minh họa', 'Stop illustration') };
    if (played) return { Control: RotateCcw, action: tx('Phát lại', 'Replay') };
    return { Control: Play, action: tx('Phát minh họa', 'Play illustration') };
  }
  const { Control, action } = currentAction();
  function stepCue() {
    if (stripes)
      return frame.stripe === 'left'
        ? tx('Vạch sang trái', 'Stripes move left')
        : tx('Vạch sang phải', 'Stripes move right');
    if (near)
      return frame.near
        ? tx('Vật đến gần', 'Target approaches')
        : tx('Vật ở xa', 'Target is farther away');
    const lookX = Math.round(test === 'anti-saccade' ? -x : x);
    if (lookX < 0) return tx('Nhìn sang trái', 'Look left');
    if (lookX > 0) return tx('Nhìn sang phải', 'Look right');
    if (y < 0) return tx('Nhìn lên', 'Look up');
    if (y > 0) return tx('Nhìn xuống', 'Look down');
    return tx('Nhìn giữa', 'Look at the center');
  }
  const cue = stepCue();
  return (
    <View style={styles.stack}>
      <View
        style={styles.instructionBoard}
        accessible
        accessibilityRole="image"
        accessibilityLabel={stepByStep ? label + ' ' + cue : label}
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
                <Arrow size={36} strokeWidth={2.5} color="#FFFFFF" />
              </View>
            )}
          </>
        ) : near ? (
          <View style={styles.nearScene}>
            <Svg width={220} height={136} viewBox="0 0 220 136" accessible={false}>
              <Path d="M147 49H19" stroke="#A6B8DE" strokeWidth={1.6} strokeDasharray="4 5" />
              <Path d="M131 129c2-17 12-25 30-29l26-1q20 3 27 30Z" fill="#688AE0" />
              <Path d="M161 76h26v23c0 10-26 13-26 0Z" fill="#F0B786" />
              <Path d="M144 43c-4-27 15-38 37-36 23 2 36 20 32 41q-2 22-27 30Z" fill="#869DCB" />
              <Path
                d="M148 31c10 5 18 6 26 7l5 12c5-7 15 1 6 10l-6 1q-4 25-24 21-11-2-11-17l-7-3 9-13Z"
                fill="#FFDBB2"
              />
              <Path
                d="M149 42q6-3 11 0M146 68l7-1"
                stroke={c.ink}
                fill="none"
                strokeWidth={2.2}
                strokeLinecap="round"
              />
              <Circle cx={151} cy={49} r={3.2} fill={c.ink} />
              <Path d="M6 103h128v17H6Z" fill="#FFF1CE" />
              {Array.from({ length: 21 }, (_, i) => (
                <Path
                  key={i}
                  d={'M' + (10 + 6 * i) + ' 103v' + (i % 5 === 0 ? 11 : 6)}
                  stroke="#865017"
                  strokeWidth={1.3}
                />
              ))}
            </Svg>
            <Animated.View
              testID="guide-target"
              style={[
                styles.wand,
                { transform: [{ translateX: animated ? approach : 105 * frame.near }] },
              ]}
            >
              <View style={styles.wandTip} />
              <View style={styles.wandHandle} />
            </Animated.View>
          </View>
        ) : (
          <>
            <Animated.View
              testID="guide-target"
              style={[
                styles.target,
                {
                  transform: [{ translateX: smooth && animated ? chase : x }, { translateY: y }],
                },
              ]}
            />
            {test === 'anti-saccade' && x !== 0 && (
              <View
                testID="guide-look"
                style={[styles.lookMarker, { transform: [{ translateX: -x }] }]}
              />
            )}
          </>
        )}
      </View>
      {stepByStep && (
        <View style={styles.info} accessibilityLiveRegion="polite" testID="guide-step">
          <Text style={styles.cue}>{cue}</Text>
          <Text style={styles.counter}>
            {step + 1}/{frames.length}
          </Text>
        </View>
      )}
      <View style={styles.controls}>
        {stepByStep && (
          <Pressable
            testID="guide-previous-step"
            accessibilityRole="button"
            accessibilityLabel={vi ? 'Bước trước' : 'Previous step'}
            disabled={!step}
            accessibilityState={{ disabled: !step }}
            onPress={() => setStep((n) => Math.max(0, n - 1))}
            style={({ pressed }) => [
              styles.previous,
              !step && styles.disabled,
              pressed && styles.pressed,
            ]}
          >
            <ArrowLeft size={20} color={c.primary} />
          </Pressable>
        )}
        <Pressable
          accessibilityRole="button"
          testID="guide-motion"
          accessibilityLabel={action}
          style={({ pressed }) => [
            styles.action,
            playing && styles.stop,
            pressed && styles.pressed,
          ]}
          onPress={() => {
            if (stepByStep) {
              setStep((current) => (current + 1) % frames.length);
              return;
            }
            setStep(0);
            setPlaying(!playing);
          }}
        >
          <Control size={19} color="white" />
          <Text style={styles.actionText}>{action}</Text>
        </Pressable>
      </View>
      {!reduceMotion && (
        <Pressable
          accessibilityRole="button"
          testID="guide-step-mode"
          onPress={() => {
            setPlaying(false);
            setStep(0);
            setManual(!manual);
          }}
          style={({ pressed }) => [styles.alt, pressed && styles.pressed]}
        >
          {manual ? (
            <Play size={18} color={c.primary} />
          ) : (
            <ListOrdered size={19} color={c.primary} />
          )}
          <Text style={styles.altText}>
            {manual
              ? vi
                ? 'Về chế độ phát'
                : 'Use playback'
              : vi
                ? 'Xem từng bước'
                : 'Step through'}
          </Text>
        </Pressable>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  stack: { gap: 10 },
  instructionBoard: {
    height: 174,
    marginVertical: 3,
    borderRadius: 16,
    backgroundColor: '#14274B',
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  direction: { position: 'absolute', padding: 6, borderRadius: 13, backgroundColor: '#152954' },
  target: {
    width: 23,
    height: 23,
    borderRadius: 12,
    backgroundColor: '#FFDA67',
    borderWidth: 3,
    borderColor: '#FFEEAD',
  },
  lookMarker: {
    position: 'absolute',
    width: 27,
    height: 27,
    borderRadius: 14,
    borderWidth: 3,
    borderColor: '#94F3DE',
  },
  nearScene: { width: 220, height: 136 },
  wand: { position: 'absolute', left: 11, top: 41, alignItems: 'center' },
  wandTip: {
    width: 16,
    height: 16,
    borderRadius: 8,
    backgroundColor: '#FFDA67',
    borderColor: '#FFF1CE',
    borderWidth: 2,
  },
  wandHandle: {
    backgroundColor: '#EF9F42',
    height: 42,
    width: 6,
    borderBottomLeftRadius: 3,
    borderBottomRightRadius: 3,
  },
  stripeRow: { flexDirection: 'row', width: 918, justifyContent: 'center' },
  stripe: { width: 18, height: 174, backgroundColor: '#14274B' },
  stripeLight: { backgroundColor: '#FFE066' },
  info: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  cue: { fontSize: 14, lineHeight: 21, fontFamily: faces.semi, color: c.ink, flexShrink: 1 },
  counter: {
    color: c.muted,
    fontSize: 13,
    lineHeight: 20,
    fontFamily: faces.semi,
    fontVariant: ['tabular-nums'],
  },
  controls: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  previous: {
    width: 50,
    height: 50,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: c.background,
    borderRadius: 15,
  },
  action: {
    flex: 1,
    flexDirection: 'row',
    gap: 9,
    paddingHorizontal: 10,
    paddingVertical: 12,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 52,
    borderRadius: 15,
    backgroundColor: c.primary,
  },
  actionText: {
    color: 'white',
    fontFamily: faces.bold,
    fontSize: 15,
    lineHeight: 22,
    textAlign: 'center',
    flexShrink: 1,
  },
  alt: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    minHeight: 48,
  },
  altText: { color: c.primary, fontSize: 14, fontFamily: faces.semi, flexShrink: 1 },
  pressed: { opacity: 0.72 },
  disabled: { opacity: 0.45 },
  stop: { backgroundColor: c.ink },
});
