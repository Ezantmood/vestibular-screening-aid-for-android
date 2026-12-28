import { useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { AlertTriangle, ChevronDown, ChevronUp, FileDown, Trash2 } from 'lucide-react-native';
import type { Lang } from '../../clinic/types';
import type { SourceTiming } from '../../camera/sourceTiming';
import { fileRateText } from '../../camera/fileRate';
import { clinicColors as c } from './clinicTheme';
import { faces } from './Visual';
import { SourceButton, SourceNotice } from './SourceControls';
import type { RevealSection } from './navigation';

export type ExportState = 'saved' | 'failed' | 'cancelled' | null;

export function SourceResult({
  lang,
  report,
  reveal,
  onSave,
  saving,
  outcome,
}: {
  lang: Lang;
  report: SourceTiming;
  reveal: RevealSection;
  onSave: () => void;
  saving: boolean;
  outcome: ExportState;
}) {
  const [expanded, setExpanded] = useState(false);
  const detailsPane = useRef<View>(null);
  const saveArea = useRef<View>(null);
  const opening = useRef(false);
  const awaitingSave = useRef(false);
  const { width, fontScale } = useWindowDimensions();
  const compact = width / fontScale < 290;
  const tx = (vn: string, en: string) => (lang === 'vi' ? vn : en);
  const details = tx('Thông tin kỹ thuật', 'Timing details');
  const Arrow = expanded ? ChevronUp : ChevronDown;
  const fileRate = fileRateText(report.decodedIntervalsPerDeviceSecond);
  const timings = [
    ['Camera2', report.camera2Reported],
    [tx('Phản hồi', 'Callbacks'), report.callbackArrival],
    [tx('Mã hóa', 'Encoded'), report.encoded],
    [tx('Giải mã', 'Decoded'), report.decoded],
  ] as const;
  const issues = [
    (!report.mediaConsistent || !report.cameraCountsAgree || !report.withinDeviceClock) &&
      tx('Không đối chiếu được thời gian camera và tệp.', 'Camera and file timing do not match.'),
    !report.noRepeatFlags &&
      tx('Chưa xác nhận mọi khung đều khác nhau.', 'Distinct frames are unverified.'),
    !report.sampledEyes.complete &&
      tx(
        'Chưa xác nhận thấy đủ hai vùng mắt suốt mẫu.',
        'Both eye regions are unverified across the sample.',
      ),
    report.rateBelowOrUnknown240 &&
      (report.rateBelowOrUnknown120
        ? tx('Tốc độ dưới 120 FPS hoặc thiếu dữ liệu.', 'Rates are below 120 FPS or incomplete.')
        : tx(
            'Mẫu chưa đạt 240 FPS hoặc thiếu dữ liệu.',
            '240 FPS was not reached or data is incomplete.',
          )),
  ].filter(Boolean);
  const metrics = [
    [
      tx('Cặp khung nghi lặp', 'Possible repeated pairs'),
      report.completePairEvidence ? report.nearDuplicateCandidates : '—',
    ],
    [
      tx('Mẫu thấy đủ hai vùng mắt', 'Samples with both eye regions'),
      report.sampledEyes.total > 0
        ? report.sampledEyes.usable + '/' + report.sampledEyes.total
        : '—',
    ],
  ] as const;
  return (
    <View testID="source-results" style={s.card}>
      <View style={s.group}>
        <Text style={s.title} accessibilityRole="header">
          {tx('Kiểm tra camera sau', 'Rear camera check')}
        </Text>
        <View style={s.status}>
          <Trash2 size={17} color="#116460" />
          <Text style={s.deleted}>{tx('Đã xóa video tạm', 'Temporary video deleted')}</Text>
        </View>
        <View style={s.summary}>
          <Text style={s.label}>{tx('Tốc độ khung hình trong tệp', 'File frame rate')}</Text>
          <Text testID="source-file-rate" style={s.value}>
            {fileRate}
            {fileRate !== '—' && <Text style={s.unit}> FPS</Text>}
          </Text>
          <Text style={s.copy}>
            {fileRate === '—'
              ? tx(
                  'Thiếu mốc thời gian để tính tốc độ khung hình.',
                  'Missing timestamps. The file frame rate is unavailable.',
                )
              : tx(
                  'Tính từ các khung đã giải mã và thời gian ghi. Web không nhận video.',
                  'Decoded frame intervals per second of recording. No frames were sent to the Web.',
                )}
          </Text>
        </View>
        {metrics.map(([label, value]) => (
          <View key={label} style={[s.metric, compact && s.stacked]}>
            <Text style={[s.copy, !compact && s.flex]}>{label}</Text>
            <Text style={s.number}>{value}</Text>
          </View>
        ))}
        <View style={s.caution}>
          <View style={s.status}>
            <AlertTriangle size={17} color="#865017" />
            <Text style={s.warning}>{tx('Chưa thể dùng để đo', 'Measurement unavailable')}</Text>
          </View>
          <Text style={s.copy}>
            {tx(
              'Chưa xác minh thời điểm phơi sáng và bên mắt. Video chỉ xử lý trên máy.',
              'Exposure timing and eye sides are unverified. Video stays on this phone.',
            )}
          </Text>
          {issues.map((issue) => (
            <Text key={String(issue)} style={s.copy}>
              {issue}
            </Text>
          ))}
        </View>
      </View>
      <View
        ref={detailsPane}
        onLayout={() => {
          if (!opening.current) return;
          opening.current = false;
          reveal(detailsPane);
        }}
      >
        <Pressable
          android_disableSound
          accessibilityRole="button"
          testID="source-details"
          accessibilityLabel={details}
          accessibilityState={{ expanded, disabled: saving }}
          aria-expanded={expanded}
          disabled={saving}
          onPress={() => {
            opening.current = !expanded;
            setExpanded(!expanded);
          }}
          style={({ pressed }) => [s.toggle, pressed && s.press]}
        >
          <Text style={s.detail}>{details}</Text>
          <Arrow color={c.primary} size={19} />
        </Pressable>
        {expanded && (
          <View style={s.group} testID="source-timings">
            {!compact && (
              <View style={s.metric}>
                <Text style={[s.small, s.flex]}>{tx('Nguồn', 'Source')}</Text>
                <Text style={[s.small, s.column]}>FPS</Text>
                <Text style={[s.small, s.gap]}>{tx('Ngắt tối đa', 'Max gap')}</Text>
              </View>
            )}
            {timings.map(([label, stats]) => {
              const hz = fileRateText(stats?.rate ?? null);
              const gap =
                stats && Number.isFinite(stats.longestGapMs)
                  ? Math.ceil(stats.longestGapMs * 100) / 100
                  : '—';
              return (
                <View style={[s.metric, compact && s.stacked]} key={label}>
                  <Text style={[s.label, !compact && s.flex]}>{label}</Text>
                  <Text style={[s.copy, !compact && s.column]}>
                    {hz}
                    {compact ? ' FPS' : ''}
                  </Text>
                  <Text style={[s.copy, !compact && s.gap]}>
                    {compact ? tx('Ngắt tối đa ', 'Max gap ') : ''}
                    {gap} ms
                  </Text>
                </View>
              );
            })}
            <Text style={s.copy}>
              {tx(
                'Chỉ lưu JSON trên máy. Không chứa hình, tiếng, tên, mã máy hay đường dẫn.',
                'Save the JSON locally only. No images, audio, names, device IDs or file paths.',
              )}
            </Text>
            <View
              ref={saveArea}
              style={s.save}
              onLayout={() => {
                if (!awaitingSave.current || !outcome) return;
                awaitingSave.current = false;
                reveal(saveArea);
              }}
            >
              <SourceButton
                testID="source-save"
                icon={<FileDown size={19} color="white" />}
                disabled={saving}
                label={
                  saving
                    ? tx('Đang lưu…', 'Saving…')
                    : tx('Lưu số liệu kỹ thuật', 'Save timing file')
                }
                onPress={() => {
                  awaitingSave.current = true;
                  onSave();
                }}
              />
              {outcome && (
                <SourceNotice
                  kind={outcome === 'saved' ? 'success' : outcome === 'failed' ? 'error' : 'info'}
                  message={
                    outcome === 'saved'
                      ? tx('Đã lưu tệp số liệu.', 'Timing file saved.')
                      : outcome === 'failed'
                        ? tx(
                            'Không lưu được tệp số liệu. Thử lại.',
                            'Could not save the timing file. Try again.',
                          )
                        : tx('Đã hủy lưu tệp.', 'Save cancelled.')
                  }
                />
              )}
            </View>
          </View>
        )}
      </View>
    </View>
  );
}
const s = StyleSheet.create({
  card: {
    backgroundColor: 'white',
    borderRadius: 20,
    borderColor: c.border,
    borderWidth: 1,
    overflow: 'hidden',
  },
  group: { padding: 15, gap: 10 },
  save: { gap: 10 },
  title: { fontFamily: faces.bold, fontSize: 20, lineHeight: 28, color: c.ink },
  status: { flexDirection: 'row', alignItems: 'flex-start', gap: 7 },
  deleted: { flex: 1, fontSize: 14, lineHeight: 20, fontFamily: faces.semi, color: '#116460' },
  summary: { backgroundColor: c.background, borderRadius: 15, gap: 4, padding: 13 },
  label: { fontFamily: faces.semi, fontSize: 14, lineHeight: 21, color: c.ink },
  value: {
    fontFamily: faces.bold,
    fontVariant: ['tabular-nums'],
    fontSize: 29,
    lineHeight: 38,
    color: c.primary,
  },
  unit: { fontFamily: faces.semi, fontSize: 16 },
  number: {
    fontFamily: faces.bold,
    fontVariant: ['tabular-nums'],
    fontSize: 16,
    lineHeight: 23,
    color: c.ink,
  },
  copy: { fontFamily: faces.regular, fontSize: 14, lineHeight: 21, color: c.muted },
  caution: { gap: 5, padding: 12, borderRadius: 14, backgroundColor: '#FFF6E8' },
  warning: { flex: 1, fontFamily: faces.semi, fontSize: 14, lineHeight: 21, color: '#754010' },
  metric: {
    flexDirection: 'row',
    gap: 7,
    alignItems: 'center',
    justifyContent: 'space-between',
    borderBottomWidth: 1,
    borderColor: c.border,
    paddingBottom: 8,
  },
  flex: { flex: 1, minWidth: 0 },
  stacked: { flexDirection: 'column', alignItems: 'flex-start', gap: 1 },
  toggle: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 56,
    paddingHorizontal: 15,
    paddingVertical: 11,
    borderTopWidth: 1,
    borderTopColor: c.border,
  },
  detail: { flex: 1, fontFamily: faces.semi, color: c.primary, fontSize: 15, lineHeight: 21 },
  press: { backgroundColor: c.soft },
  small: { fontFamily: faces.semi, fontSize: 13, lineHeight: 18, color: c.muted },
  column: { width: '22%', textAlign: 'right', fontVariant: ['tabular-nums'] },
  gap: { width: '34%', textAlign: 'right', fontVariant: ['tabular-nums'] },
});
