import { t } from './copy';
import type { ClinicTestId, ExamSession, Lang, MetricRow } from './types';

const labels: Record<string, string> = {
  gain: 'Hệ số bám mục tiêu',
  catch: 'Lần mắt đuổi theo',
  lat: 'Độ trễ',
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
  const side = row.id.endsWith('-left') ? 'trái' : row.id.endsWith('-right') ? 'phải' : '';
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
