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
    variant: preview ? 'clinic-gate' : '',
    step: '',
    invalid: message ? 'true' : 'false',
    symbol: symbol.replace('<svg ', '<svg aria-hidden="true" '),
    lang: tx('en-AU', 'vi'),
    otherLang: tx('vi', 'en-AU'),
    otherUrl: tx('/?lang=vi', '/'),
    other: tx('Tiếng Việt', 'English'),
    mode: tx('Simulation', 'Mô phỏng'),
    title: tx('Reviewer access', 'Truy cập đánh giá'),
    heading: tx('Six eye movement tests and NPC', 'Sáu bài vận nhãn và NPC'),
    description: tx(
      'Use sample profiles, compare eye traces and download a report. No camera is needed.',
      'Chọn hồ sơ mẫu, so sánh đường chuyển động mắt và tải báo cáo. Không cần camera.',
    ),
    instruction: tx(
      'Enter the code shared by the project team to open a 30-minute review session.',
      'Nhập mã do nhóm dự án cung cấp để mở phiên đánh giá trong 30 phút.',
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
      step:
        '<span class="step">' +
        tx('Step 1 of 2 · Private preview', 'Bước 1/2 · Bản thử riêng') +
        '</span>',
      mode: tx('Technical preview', 'Bản thử kỹ thuật'),
      title: tx('Access the workspace', 'Mở phiên thử'),
      heading: tx('Camera and clinician workspace', 'Camera và hồ sơ thử nghiệm'),
      description: tx(
        'Use fictional records only. Camera access is optional and requires permission.',
        'Chỉ dùng hồ sơ giả lập. Camera chỉ hoạt động khi bạn cấp quyền.',
      ),
      instruction: tx(
        'Enter the technical access code to open a 30-minute session. Next, sign in with a verified test account.',
        'Mã truy cập mở phiên 30 phút. Bước tiếp theo là đăng nhập bằng tài khoản thử đã xác minh.',
      ),
      button: tx('Continue to sign in', 'Tiếp tục đăng nhập'),
      footer: tx(
        'Camera access requires consent. Use fictional records only. No clinical use.',
        'Chỉ mở camera khi có sự đồng ý. Chỉ dùng hồ sơ giả, không dùng để khám chữa bệnh.',
      ),
    });
  return template.replace(/\{\{(\w+)\}\}/g, (_, field) => fields[field]);
}
