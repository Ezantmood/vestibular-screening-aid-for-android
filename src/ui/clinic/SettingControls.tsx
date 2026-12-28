import { useContext, useEffect, useState, type ReactNode } from 'react';
import {
  ActivityIndicator,
  Animated,
  Easing,
  Pressable,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  ChevronRight,
  Info,
  Play,
  UserRound,
  type LucideIcon,
} from 'lucide-react-native';
import { clinicColors as c } from './clinicTheme';
import { faces } from './Visual';
import { ReducedMotion } from './motion';
import { useReturnRow } from './navigation';

const accent = {
  blue: [c.primary, c.soft],
  green: ['#076960', '#E1F4EF'],
  orange: ['#924B0B', '#FFF0DB'],
  red: ['#A52A39', '#FEE9EC'],
};
type Tint = keyof typeof accent;
type ActionProps = {
  label: string;
  testID: string;
  onPress: () => void;
  icon?: LucideIcon;
  disabled?: boolean;
};

export function Mark({ icon: Icon, tint = 'blue' }: { icon: LucideIcon; tint?: Tint }) {
  return (
    <View style={[s.mark, { backgroundColor: accent[tint][1] }]} accessible={false}>
      <Icon size={21} strokeWidth={1.9} color={accent[tint][0]} />
    </View>
  );
}

export function Avatar({ name }: { name: string }) {
  const { fontScale } = useWindowDimensions();
  const parts = name.trim().split(/\s+/);
  const initials = (parts.length > 1 ? [parts[0], parts[parts.length - 1]] : parts)
    .map((word) => [...word][0])
    .join('')
    .toLocaleUpperCase();
  return (
    <View style={s.avatar} accessible={false}>
      {fontScale > 1.3 ? (
        <UserRound color="white" size={25} />
      ) : (
        <Text style={s.initials} numberOfLines={1}>
          {initials}
        </Text>
      )}
    </View>
  );
}

export function MenuRow({
  label,
  testID,
  onPress,
  icon,
  tint,
  detail,
  disabled,
  children,
}: ActionProps & { tint?: Tint; detail?: string; children?: ReactNode }) {
  const focus = useReturnRow(testID);
  return (
    <Pressable
      android_disableSound
      accessibilityRole="button"
      ref={focus}
      testID={testID}
      accessibilityLabel={label}
      accessibilityHint={detail}
      onPress={onPress}
      disabled={disabled}
      accessibilityState={{ disabled }}
      style={({ pressed }) => [s.row, pressed && s.pressed, disabled && s.disabled]}
    >
      {icon && <Mark icon={icon} tint={tint} />}
      {children ?? (
        <View style={s.flex}>
          <Text style={s.label}>{label}</Text>
          {!!detail && <Text style={s.detail}>{detail}</Text>}
        </View>
      )}
      <ChevronRight size={19} color={c.muted} />
    </Pressable>
  );
}

export function SettingSwitch({
  label,
  testID,
  value,
  onChange,
  detail,
  disabled,
  listen,
  listenLabel,
  icon: Icon,
  tint = 'blue',
}: {
  label: string;
  testID: string;
  value: boolean;
  onChange: (next: boolean) => void;
  detail?: string;
  disabled?: boolean;
  listen?: () => void;
  listenLabel?: string;
  icon?: LucideIcon;
  tint?: Tint;
}) {
  const reduced = useContext(ReducedMotion);
  const [offset] = useState(() => new Animated.Value(value ? 20 : 0));
  const { fontScale, width } = useWindowDimensions();
  const small = width / fontScale < 320;
  useEffect(() => {
    const toValue = value ? 20 : 0;
    if (reduced) {
      offset.setValue(toValue);
      return;
    }
    const anim = Animated.timing(offset, {
      toValue,
      duration: 145,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    });
    anim.start();
    return () => anim.stop();
  }, [offset, value, reduced]);
  const play = listen && value;
  return (
    <View style={[s.switchWrap, small && s.vertical]}>
      <Pressable
        android_disableSound
        testID={testID}
        accessibilityRole="switch"
        aria-checked={value}
        accessibilityState={{ checked: value, disabled }}
        accessibilityLabel={label}
        accessibilityHint={detail}
        onPress={() => onChange(!value)}
        disabled={disabled}
        style={({ pressed }) => [
          s.row,
          !small && s.flex,
          play && !small && s.attached,
          pressed && s.pressed,
        ]}
      >
        {Icon && !small && !play && <Mark icon={Icon} tint={tint} />}
        <View style={s.flex}>
          <Text style={s.label}>{label}</Text>
          {!!detail && <Text style={s.detail}>{detail}</Text>}
        </View>
        <View
          style={[s.track, value && s.on, disabled && s.disabled]}
          pointerEvents="none"
          accessible={false}
        >
          <Animated.View style={[s.thumb, { transform: [{ translateX: offset }] }]} />
        </View>
      </Pressable>
      {play && (
        <Pressable
          android_disableSound
          testID={testID + '-play'}
          accessibilityRole="button"
          accessibilityLabel={listenLabel + ', ' + label}
          disabled={disabled}
          accessibilityState={{ disabled }}
          onPress={listen}
          style={({ pressed }) => [s.listen, small && s.wideListen, pressed && s.pressed]}
        >
          <View style={[s.mark, { backgroundColor: accent[tint][0] }]}>
            <Play size={17} color="white" fill="white" />
          </View>
          {small && <Text style={s.link}>{listenLabel}</Text>}
        </Pressable>
      )}
    </View>
  );
}

export function Action({
  label,
  accessibleLabel,
  testID,
  onPress,
  icon: Icon,
  disabled,
  busy,
  tone = 'primary',
}: ActionProps & {
  accessibleLabel?: string;
  tone?: 'primary' | 'plain' | 'danger' | 'remove';
  busy?: boolean;
}) {
  const filled = tone === 'primary' || tone === 'danger';
  const focus = useReturnRow(testID);
  const color = filled ? 'white' : tone === 'remove' ? accent.red[0] : c.primary;
  return (
    <Pressable
      android_disableSound
      ref={focus}
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={accessibleLabel ?? label}
      accessibilityState={{ disabled: !!(disabled || busy), busy }}
      disabled={!!(disabled || busy)}
      onPress={onPress}
      style={({ pressed }) => [
        s.action,
        tone === 'primary' && s.primary,
        tone === 'danger' && s.danger,
        tone === 'remove' && s.remove,
        pressed && s.pressedAction,
        disabled && !busy && s.disabled,
      ]}
    >
      {busy ? <ActivityIndicator color={color} /> : Icon && <Icon size={19} color={color} />}
      <Text style={[s.actionText, { color }]}>{label}</Text>
    </Pressable>
  );
}

export function Choice({
  label,
  testID,
  onPress,
  selected,
  disabled,
}: ActionProps & { selected: boolean }) {
  return (
    <Pressable
      android_disableSound
      accessibilityRole="button"
      accessibilityLabel={label}
      testID={testID}
      disabled={disabled}
      accessibilityState={{ selected, disabled }}
      onPress={onPress}
      style={({ pressed }) => [s.choice, selected && s.choiceOn, pressed && s.pressedAction]}
    >
      {selected && <Check size={18} color={c.primary} strokeWidth={2.5} />}
      <Text style={[s.actionText, { color: selected ? c.primary : c.muted }]}>{label}</Text>
    </Pressable>
  );
}

export function Note({
  children,
  kind = 'info',
  testID,
  icon,
}: {
  children: string;
  kind?: 'success' | 'info' | 'error' | 'warning';
  testID?: string;
  icon?: LucideIcon;
}) {
  const [color, backgroundColor] =
    accent[{ success: 'green', info: 'blue', error: 'red', warning: 'orange' }[kind] as Tint];
  const Icon = icon ?? (kind === 'info' ? Info : kind === 'success' ? CheckCircle2 : AlertCircle);
  return (
    <View style={[s.note, { backgroundColor }]}>
      <Icon size={18} color={color} />
      <Text
        testID={testID}
        accessibilityLiveRegion="polite"
        accessibilityRole={kind === 'error' ? 'alert' : undefined}
        style={[s.flex, s.detail, { color, fontFamily: faces.semi }]}
      >
        {children}
      </Text>
    </View>
  );
}

export function Section({ label, children }: { label: string; children: ReactNode }) {
  return (
    <View style={s.section}>
      <Text style={s.heading} accessibilityRole="header">
        {label}
      </Text>
      {children}
    </View>
  );
}

export const s = StyleSheet.create({
  stack: { gap: 16 },
  section: { gap: 9 },
  inline: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  flex: { flex: 1, minWidth: 0 },
  choices: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  sheet: {
    backgroundColor: 'white',
    borderRadius: 18,
    borderWidth: 1,
    borderColor: c.border,
    gap: 14,
    padding: 15,
  },
  heading: { color: c.ink, fontFamily: faces.bold, fontSize: 17, lineHeight: 24 },
  label: { color: c.ink, fontFamily: faces.semi, fontSize: 15, lineHeight: 22 },
  detail: { color: c.muted, fontFamily: faces.regular, fontSize: 13, lineHeight: 20 },
  link: { color: c.primary, fontFamily: faces.semi, fontSize: 14, lineHeight: 21 },
  title: { color: c.ink, fontFamily: faces.bold, fontSize: 20, lineHeight: 28 },
  mark: { borderRadius: 12, width: 38, height: 38, justifyContent: 'center', alignItems: 'center' },
  avatar: {
    borderRadius: 25,
    width: 50,
    height: 50,
    backgroundColor: c.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  initials: { fontSize: 17, color: 'white', fontFamily: faces.bold },
  row: {
    flexDirection: 'row',
    gap: 11,
    minHeight: 56,
    paddingHorizontal: 14,
    paddingVertical: 12,
    backgroundColor: 'white',
    alignItems: 'center',
  },
  switchWrap: { flexDirection: 'row-reverse', alignItems: 'stretch', backgroundColor: 'white' },
  vertical: { flexDirection: 'column' },
  attached: { paddingLeft: 5 },
  track: { width: 48, height: 28, borderRadius: 14, padding: 3, backgroundColor: '#7183A1' },
  on: { backgroundColor: c.primary },
  thumb: { width: 22, height: 22, backgroundColor: 'white', borderRadius: 11 },
  listen: {
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 48,
    minWidth: 58,
    backgroundColor: 'white',
    paddingLeft: 8,
  },
  wideListen: { flexDirection: 'row', gap: 8, paddingHorizontal: 12, paddingBottom: 6 },
  action: {
    minHeight: 50,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: c.border,
    backgroundColor: 'white',
    flexDirection: 'row',
    gap: 8,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 14,
    paddingVertical: 11,
  },
  primary: { backgroundColor: c.primary, borderColor: c.primary },
  danger: { backgroundColor: accent.red[0], borderColor: accent.red[0] },
  remove: { borderColor: '#F1C7CF' },
  actionText: {
    fontSize: 14,
    lineHeight: 21,
    fontFamily: faces.semi,
    flexShrink: 1,
    textAlign: 'center',
  },
  choice: {
    flexGrow: 1,
    maxWidth: '100%',
    minHeight: 48,
    borderRadius: 13,
    borderColor: c.border,
    borderWidth: 1,
    paddingHorizontal: 11,
    paddingVertical: 10,
    justifyContent: 'center',
    alignItems: 'center',
    gap: 6,
    flexDirection: 'row',
    backgroundColor: 'white',
  },
  choiceOn: { backgroundColor: c.soft, borderColor: c.primary },
  note: { flexDirection: 'row', padding: 12, alignItems: 'flex-start', gap: 9, borderRadius: 13 },
  pressed: { backgroundColor: '#E8EFFF' },
  disabled: { opacity: 0.58 },
  pressedAction: { opacity: 0.7 },
});
