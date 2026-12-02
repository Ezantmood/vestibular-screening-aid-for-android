import { t } from './copy';
import type { ClinicTestId, ExamSession, Lang, MetricRow } from './types';

const labels: Record<string, string> = {
  gain: 'Hệ số bám mục tiêu',
  catch: 'Lần mắt đuổi theo',
  lat: 'Độ trễ',
  'relative-follow': 'Tương quan giữa mắt và chấm',
  'relative-latency': 'Độ trễ phản ứng',
  'relative-peak': 'Vận tốc đỉnh của mắt',
  'relative-steps': 'Số lần phản ứng quan sát được',
  'anti-support': 'Số lần phản ứng quan sát được',
  'okn-left': 'Vận tốc mắt khi vạch trôi trái',
  'okn-right': 'Vận tốc mắt khi vạch trôi phải',
  'lat-v': 'Độ trễ ước tính',
  'lat-anti': 'Độ trễ ước tính',
  acc: 'Độ chính xác',
  'acc-v': 'Độ chính xác dọc',
  vel: 'Vận tốc đỉnh',
  'vel-v': 'Vận tốc đỉnh dọc',
  err: 'Tỷ lệ nhìn sai',
  correct: 'Nhìn đúng',
  correction: 'Thời gian sửa hướng ước tính',
  spv: 'Vận tốc pha chậm',
  beat: 'Tần số nhịp',
  direction: 'Hướng pha nhanh',
  asym: 'Bất đối xứng OKN',
  'okn-velocity': 'Vận tốc OKN',
  'okn-gain': 'Hệ số OKN',
  npc: 'Khoảng cách NPC (thước đo)',
  break: 'Thời điểm mất hội tụ',
  recovery: 'Thời điểm hội tụ lại',
};

export function metricLabel(lang: Lang, row: MetricRow) {
  if (lang === 'en') return row.id === 'npc' ? 'NPC distance (ruler)' : row.label;
  const side = ['okn-left', 'okn-right'].includes(row.id)
    ? ''
    : row.id.endsWith('-left')
      ? 'trái'
      : row.id.endsWith('-right')
        ? 'phải'
        : '';
  const key = side ? row.id.slice(0, row.id.lastIndexOf('-')) : row.id;
  const name =
    key === 'lat' && row.label.startsWith('Estimated')
      ? 'Độ trễ ước tính'
      : (labels[key] ?? row.label);
  return side ? `${name} (mắt ${side})` : name;
}

export function metricText(lang: Lang, row: MetricRow) {
  if (row.value === '—' || row.value === '' || row.value === 'N/A') return t(lang, 'unmeasured');
  if (row.id === 'direction' && lang === 'vi') {
    const directions: Record<string, string> = {
      left: 'Trái',
      right: 'Phải',
      up: 'Lên',
      down: 'Xuống',
    };
    return directions[row.value] ?? row.value;
  }
  const unit =
    row.unit === 'count' || row.unit === 'ratio'
      ? ''
      : lang === 'vi' && row.unit === 'eye-region/s'
        ? 'phần vùng mắt/giây'
        : lang === 'vi' && row.unit === 'eye-width/s'
          ? 'bề rộng mắt/giây'
          : lang === 'vi' && row.unit === 'viewport/s'
            ? 'phần màn hình/giây'
            : row.unit;
  return [row.value, unit].filter(Boolean).join(' ');
}

export function traceAxes(testId: ClinicTestId): ('x' | 'y')[] {
  if (testId === 'vertical-saccades') return ['y'];
  if (testId === 'gaze-nystagmus') return ['x', 'y'];
  return ['x'];
}

export function resultQuality(lang: Lang, quality: ExamSession['quality']) {
  if (quality === 'GOOD_DATA') return t(lang, 'goodQuality');
  if (quality === 'POOR_DATA') return t(lang, 'poorQuality');
  if (quality === 'RECORDED')
    return lang === 'vi' ? 'Đã ghi tín hiệu mắt.' : 'Eye signal recorded.';
  return t(lang, 'invalidQuality');
}

export function resultDate(value: string, lang: Lang): string {
  return new Date(value).toLocaleString(lang === 'vi' ? 'vi-VN' : 'en-GB');
}

export function hasMetricValue(row: MetricRow) {
  return row.value !== '—' && row.value !== '' && row.value !== 'N/A';
}

export function resultMetricLabel(lang: Lang, row: MetricRow) {
  const label = metricLabel(lang, row);
  if (row.source === 'relative') return label + (lang === 'vi' ? ' (tương đối)' : ' (relative)');
  if (row.source === 'estimated' && !/ước tính|estimated/i.test(label))
    return label + (lang === 'vi' ? ' (ước tính)' : ' (estimated)');
  return label;
}

export function signalLabel(lang: Lang, session: Pick<ExamSession, 'signal' | 'issue'>) {
  if (session.issue === 'skipped')
    return lang === 'vi' ? 'Bài này đã được bỏ qua.' : 'This test was skipped.';
  if (session.issue === 'decode-failed')
    return lang === 'vi'
      ? 'Video đã ghi nhưng chưa phân tích được.'
      : 'The video was recorded but could not be analyzed.';
  const signal = session.signal;
  if (!signal) return null;
  if (signal.observedFrames === 0)
    return lang === 'vi'
      ? 'Camera mất dấu đồng tử trong lượt này.'
      : 'No pupil was tracked in this recording.';
  if (signal.observedMs >= 100) {
    const duration = (signal.observedMs / 1000).toFixed(1);
    return lang === 'vi'
      ? `Ghi được ${duration} giây tín hiệu mắt.`
      : `Recorded ${duration} seconds of eye signal.`;
  }
  return lang === 'vi'
    ? `Thấy đồng tử ở ${signal.observedFrames} khung hình.`
    : `Pupils observed in ${signal.observedFrames} frames.`;
}
