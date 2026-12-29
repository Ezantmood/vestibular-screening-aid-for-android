import { tr } from '../web/ui';
import { TEST_POLICY } from '../src/tests/metrics/quality';
import { MIN_ANALYSED_PER_SECOND } from './capture/liveStream';
import { ClinicProblem } from './records';
import { hasMetricValue, resultDate } from '../src/clinic/reportValues';
import type { Lang, Sex, AuditEvent, MetricRow } from '../src/clinic/types';

export function messageFor(lang: Lang, error: unknown) {
  const tx = tr(lang);
  if (error instanceof ClinicProblem) {
    const errors = {
      permission: tx(
        'You no longer have access to this record. Reload to update the list.',
        'Bạn không còn quyền với hồ sơ này. Tải lại danh sách.',
      ),
      invalid: tx('Check the values and try again.', 'Kiểm tra lại thông tin rồi thử lại.'),
      duplicate: tx(
        'That ID is in use. Check the list and recently deleted records.',
        'Mã đã sử dụng. Kiểm tra danh sách và hồ sơ đã xóa.',
      ),
      'last-admin': tx(
        'Keep at least one administrator on this browser.',
        'Cần ít nhất một quản trị viên trên trình duyệt này.',
      ),
      stale: tx(
        'Another tab changed the records. Nothing was overwritten. Reload to see the latest version.',
        'Tab khác đã thay đổi dữ liệu. Chưa có gì bị ghi đè. Tải lại để xem bản mới.',
      ),
      storage: tx(
        'Could not save on this device. Check available space and try again. Keep this tab open.',
        'Không lưu được trên máy. Kiểm tra dung lượng rồi thử lại. Giữ tab này mở.',
      ),
      locked: tx(
        'The local chart could not be opened. Check this browser’s storage and retry. Do not clear site data.',
        'Không mở được kho tại máy. Kiểm tra bộ nhớ trình duyệt và thử lại. Đừng xóa dữ liệu trang.',
      ),
      account: tx(
        'Sign in with a verified account to continue.',
        'Đăng nhập bằng tài khoản đã xác minh để tiếp tục.',
      ),
    };
    return errors[error.reason];
  }
  const code = error && typeof error === 'object' && 'code' in error ? error.code : '';
  if (code === 'auth/too-many-requests')
    return tx('Please wait before trying again.', 'Hãy chờ một lát rồi thử lại.');
  if (!navigator.onLine || code === 'auth/network-request-failed')
    return tx(
      'This action needs a connection. Reconnect and retry.',
      'Thao tác cần mạng. Kết nối lại rồi thử lại.',
    );
  if (code === 'auth/weak-password')
    return tx(
      'Use eight or more characters including a letter and a number.',
      'Nhập từ tám ký tự, gồm chữ và số.',
    );
  if (code === 'auth/email-already-in-use')
    return tx('Try signing in or resetting your password.', 'Thử đăng nhập hoặc đặt lại mật khẩu.');
  if (
    code === 'auth/invalid-credential' ||
    code === 'auth/user-not-found' ||
    code === 'auth/wrong-password'
  )
    return tx('Check your email and password.', 'Kiểm tra email và mật khẩu.');
  return tx(
    'Could not finish. Check the connection and try again.',
    'Chưa thực hiện được. Kiểm tra kết nối và thử lại.',
  );
}
export function eyeName(lang: Lang, mode: 'left' | 'right' | 'both') {
  const tx = tr(lang);
  return mode === 'both'
    ? tx('Both eyes', 'Hai mắt')
    : mode === 'left'
      ? tx('Left eye', 'Mắt trái')
      : tx('Right eye', 'Mắt phải');
}

export function unitName(lang: Lang, unit: string) {
  const tx = tr(lang);
  switch (unit) {
    case 'ratio':
      return tx('ratio', 'tỷ số');
    case 'count':
      return tx('count', 'số lần');
    case 'eye-region/s':
      return tx(unit, 'phần vùng mắt/giây');
    case 'eye-width/s':
      return tx(unit, 'bề rộng mắt/giây');
    case 'viewport/s':
      return tx(unit, 'phần màn hình/giây');
    default:
      return unit;
  }
}

export function resultUnits(lang: Lang, rows: MetricRow[]) {
  return [
    ...new Set(
      rows
        .filter(hasMetricValue)
        .map((row) => unitName(lang, row.unit))
        .filter(Boolean),
    ),
  ].join(', ');
}

export function sexName(lang: Lang, sex: Sex) {
  const tx = tr(lang);
  return {
    unspecified: tx('Unspecified', 'Không ghi'),
    male: tx('Male', 'Nam'),
    female: tx('Female', 'Nữ'),
    other: tx('Other', 'Khác'),
  }[sex];
}
export function actionLabel(lang: Lang, action: AuditEvent['action']) {
  const tx = tr(lang);
  return {
    login: tx('Signed in', 'Đăng nhập'),
    logout: tx('Signed out', 'Đăng xuất'),
    test: tx('Test or note saved', 'Lưu bài hoặc ghi chú'),
    pdf: tx('PDF exported', 'Xuất PDF'),
    wipe: tx('Local records cleared', 'Xóa dữ liệu tại máy'),
    'patient-create': tx('Record created', 'Tạo hồ sơ'),
    'patient-edit': tx('Record edited', 'Sửa hồ sơ'),
    'patient-delete': tx('Record deleted', 'Xóa hồ sơ'),
    'patient-restore': tx('Record restored', 'Khôi phục hồ sơ'),
  }[action];
}

// A rounded 119.999 must not be displayed as reaching the 120 FPS target.
export function fpsText(value: number | null) {
  if (value === null || !Number.isFinite(value)) return '—';
  return value < 120 && Number(value.toFixed(2)) >= 120 ? '<120' : value.toFixed(2);
}

export function analysisRateText(frames: number, durationMs: number | null) {
  if (
    durationMs === null ||
    !Number.isFinite(frames) ||
    !Number.isFinite(durationMs) ||
    durationMs <= 0
  )
    return '—';
  const rate = (frames * 1000) / durationMs;
  const text = rate.toFixed(2);
  return rate < MIN_ANALYSED_PER_SECOND && Number(text) >= MIN_ANALYSED_PER_SECOND
    ? '<' + MIN_ANALYSED_PER_SECOND
    : text;
}

// Keep a just-over-limit gap distinguishable from an accepted one after rounding.
export function displayGapText(ms: number) {
  if (!Number.isFinite(ms)) return '—';
  const limit = TEST_POLICY.maxPresentationGapMs;
  return ms > limit && Number(ms.toFixed(2)) <= limit ? '>' + limit : ms.toFixed(2);
}

// Use the offset on the recording date (including daylight saving) in both
// history and exported notes so two local times can be told apart.
export function recordedAt(value: string, lang: Lang) {
  const offset = -new Date(value).getTimezoneOffset();
  const hours = Math.floor(Math.abs(offset) / 60);
  const minutes = Math.abs(offset) % 60;
  const zone =
    offset === 0
      ? 'UTC'
      : 'UTC' +
        (offset < 0 ? '-' : '+') +
        hours +
        (minutes ? ':' + String(minutes).padStart(2, '0') : '');
  return resultDate(value, lang) + ' ' + zone;
}
