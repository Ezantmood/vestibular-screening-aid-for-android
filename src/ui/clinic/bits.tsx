import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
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
  keyboardType = 'default',
}: {
  label: string;
  value: string;
  onChangeText: (value: string) => void;
  placeholder?: string;
  multiline?: boolean;
  testID?: string;
  keyboardType?: 'default' | 'decimal-pad';
}) {
  const auth = useAuth();
  return (
    <View>
      <Text style={styles.label}>{label}</Text>
      <TextInput
        value={value}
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
      {traces.length > 0 && (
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

export function TargetSketch({
  kind,
  lang = 'vi',
}: {
  kind: 'dot' | 'horizontal' | 'vertical' | 'opposite' | 'stripes' | 'near';
  lang?: Lang;
}) {
  const caption =
    kind === 'opposite'
      ? lang === 'vi'
        ? 'Chấm sang một bên. Mắt nhìn bên kia.'
        : 'Look away from the dot.'
      : kind === 'vertical'
        ? lang === 'vi'
          ? 'Chấm nhảy lên, xuống.'
          : 'The dot jumps up and down.'
        : kind === 'horizontal'
          ? lang === 'vi'
            ? 'Chấm nhảy trái, phải.'
            : 'The dot jumps left and right.'
          : '';
  return (
    <View style={styles.sketch}>
      {kind === 'stripes' ? (
        <View style={styles.stripeRow}>
          <View style={styles.stripe} />
          <View style={[styles.stripe, styles.stripeGap]} />
          <View style={styles.stripe} />
        </View>
      ) : (
        <View style={[styles.target, kind === 'near' && styles.targetNear]} />
      )}
      {caption !== '' && <Text style={styles.caption}>{caption}</Text>}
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
  target: { width: 18, height: 18, borderRadius: 9, backgroundColor: '#F2C14E' },
  targetNear: { width: 42, height: 42, borderRadius: 21 },
  stripeRow: { flexDirection: 'row', alignItems: 'center' },
  stripe: { width: 10, height: 64, backgroundColor: cameraColors.ink },
  stripeGap: { marginHorizontal: 14, backgroundColor: '#FFF' },
  jump: { color: cameraColors.primary, fontSize: 22, fontWeight: '800' },
  caption: {
    flexShrink: 1,
    color: cameraColors.ink,
    fontSize: 14,
    lineHeight: 18,
    paddingRight: 12,
  },
});
