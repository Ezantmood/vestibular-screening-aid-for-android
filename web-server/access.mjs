import template from './access.html';
import symbol from '../web/symbol.svg';

export function signInPage(vi, status, preview = false) {
  const tx = (en, vn) => (vi ? vn : en);
  const invalid = tx(
    'That code did not match. Check your invitation and try again.',
    'Mã chưa đúng. Kiểm tra mã được gửi rồi thử lại.',
  );
  const limited = tx(
    'Too many attempts. Wait a minute before trying again.',
    'Bạn đã thử quá nhiều lần. Vui lòng đợi một phút rồi thử lại.',
  );
  const message = status === 429 ? limited : status === 401 ? invalid : '';
  const fields = {
    android: '',
    step: tx('Simulation', 'Mô phỏng'),
    invalid: message ? 'true' : 'false',
    symbol: symbol.replace('<svg ', '<svg aria-hidden="true" '),
    lang: tx('en-AU', 'vi'),
    otherLang: tx('vi', 'en-AU'),
    otherUrl: tx('/?lang=vi', '/'),
    other: tx('Tiếng Việt', 'English'),
    title: tx('Eye movement tests', 'Kiểm tra vận nhãn'),
    instruction: tx(
      'Enter the access code for a 30-minute session with sample profiles. No camera needed.',
      'Nhập mã để dùng hồ sơ mẫu trong 30 phút. Không cần camera.',
    ),
    label: tx('Access code', 'Mã truy cập'),
    button: tx('Open simulation', 'Mở bản mô phỏng'),
    footer: tx(
      'Simulated data only. For software evaluation. Do not use for clinical decisions.',
      'Chỉ dùng dữ liệu mô phỏng để đánh giá phần mềm. Không dùng cho quyết định y tế.',
    ),
    described: message ? 'hint error' : 'hint',
    error: message ? '<p id="error" role="alert">' + message + '</p>' : '',
  };
  if (preview)
    Object.assign(fields, {
      step: tx('Step 1 of 2 · Web', 'Bước 1/2 · Web'),
      android: `<aside class="android"><a href="https://github.com/Ezantmood/vestibular-screening-aid-for-android/releases/tag/v0.4.2-beta.1" target="_blank" rel="noopener noreferrer">${tx('Download Android APK', 'Tải APK Android')}<svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 18 18 6M7 6h11v11"/></svg></a><span>${tx('Android 13+ · ARM64 · Verified email only', 'Android 13+ · ARM64 · Chỉ cần xác minh email')}</span></aside>`,
      title: tx('Access the workspace', 'Kiểm tra vận nhãn'),
      instruction: tx(
        'Enter the technical access code to open a 30-minute session. Next, sign in with a verified test account.',
        'Nhập mã để mở phiên 30 phút, sau đó đăng nhập bằng tài khoản đã xác minh email.',
      ),
      button: tx('Continue to sign in', 'Tiếp tục đăng nhập'),
      footer: tx(
        'Camera access requires consent. Use fictional records only. No clinical use.',
        'Chỉ mở camera khi có sự đồng ý. Chỉ dùng hồ sơ giả, không dùng để khám chữa bệnh.',
      ),
    });
  return template.replace(/\{\{(\w+)\}\}/g, (_, field) => fields[field]);
}
