import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useAuth } from '../../auth/AuthProvider';
import { cameraColors } from '../components/CameraUI';
import { faces } from './Visual';
import { clinicColors } from './clinicTheme';
import type { Flag } from '../../clinic/types';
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
  fieldRef,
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
  fieldRef?: React.Ref<View>;
  inputRef?: React.Ref<TextInput>;
  next?: React.RefObject<TextInput | null>;
  multiline?: boolean;
  testID?: string;
  maxLength?: number;
  editable?: boolean;
  keyboardType?: 'default' | 'decimal-pad' | 'number-pad';
}) {
  const auth = useAuth();
  return (
    <View ref={fieldRef} collapsable={fieldRef ? false : undefined}>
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
      android_disableSound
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
});
