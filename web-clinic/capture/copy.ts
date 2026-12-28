import type { LiveHint } from '../../src/camera/landmarkFrame';
import type { Lang } from '../../src/clinic/types';
import { longestPursuitIntervalMs } from '../../src/clinic/protocols';
import type { LiveFailure } from './liveStream';
import type { Check } from './calibration';
import type { Result } from '../records';
import { tr } from '../../web/ui';

export function signalMessages(lang: Lang): Record<LiveHint, string> {
  const tx = tr(lang);
  return {
    NO_FACE: tx('Face the camera', 'Nhìn vào camera'),
    MULTIPLE: tx('Only one person in view', 'Chỉ một người trong khung'),
    FACE_PARTIAL: tx('Show the entire face', 'Đưa cả mặt vào khung'),
    TOO_CLOSE: tx('Move back', 'Lùi ra xa'),
    TOO_FAR: tx('Move closer', 'Lại gần hơn'),
    OFF_CENTER: tx('Centre your face', 'Đưa mặt vào giữa'),
    EYES_NOT_VISIBLE: tx('Check the eyes and lighting', 'Kiểm tra mắt và ánh sáng'),
    ORDER: tx('Check camera orientation', 'Kiểm tra chiều camera'),
    DARK: tx('Increase the lighting', 'Tăng ánh sáng'),
    MOVING: tx('Keep your head still', 'Giữ đầu yên'),
    ONE_EYE: tx('One eye visible', 'Chỉ thấy một mắt'),
    STALE: tx('Waiting for fresh frames', 'Chờ khung mới'),
    READY: tx('Tracking', 'Đang theo dõi'),
  };
}
export function signalHint(lang: Lang, hint: LiveHint) {
  return signalMessages(lang)[hint];
}
export function errorCopy(lang: Lang, reason: LiveFailure) {
  const tx = tr(lang);
  return {
    'trial-incomplete': tx(
      'This trial has no usable eye signal or timing. Check lighting and alignment, then try again.',
      'Lượt thử thiếu tín hiệu mắt hoặc mốc thời gian. Kiểm tra ánh sáng, căn mắt và thử lại.',
    ),
    rate: tx(
      'Recording stopped. The stream no longer met the 120 FPS and timing checks. Nothing was saved. Align again.',
      'Đã dừng vì không còn đủ bằng chứng 120 FPS và thời gian khung hình. Lượt này không được lưu. Hãy căn lại mắt.',
    ),
    alignment: tx(
      'Tracking did not stabilise at the alignment point. Check lighting, close other apps and repeat alignment.',
      'Tín hiệu mắt chưa ổn định tại điểm căn. Kiểm tra ánh sáng, đóng bớt ứng dụng và căn lại mắt.',
    ),
    permission: tx(
      'Camera access is blocked. Allow camera access for this site in browser settings and try again.',
      'Camera bị chặn. Cho phép trang này dùng camera trong cài đặt trình duyệt rồi thử lại.',
    ),
    identity: tx(
      'The eye data did not match the camera frame. Recording stopped. Check alignment again.',
      'Dữ liệu mắt không khớp với khung hình camera. Đã dừng ghi. Hãy căn chỉnh lại.',
    ),
    engine: tx(
      'Eye tracking could not load. Reconnect, reload and check WebGL support in this browser.',
      'Không mở được bộ theo dõi mắt. Hãy kết nối mạng, tải lại và kiểm tra WebGL.',
    ),
    'no-device': tx(
      'No video input was found. Connect a camera and try again.',
      'Không tìm thấy đầu vào hình ảnh. Hãy kết nối camera và thử lại.',
    ),
    countdown: tx(
      'Tracking was lost during the countdown. No recording was saved. Check lighting and hold still through the countdown.',
      'Mất tín hiệu lúc đếm ngược. Chưa lưu lượt ghi. Kiểm tra ánh sáng và giữ yên trong thời gian đếm ngược.',
    ),
    clock: tx(
      'Timing changed, possibly after device sleep. This attempt was discarded. Keep the device awake and repeat alignment.',
      'Thời gian trên thiết bị và thời gian ghi không khớp. Đã hủy lượt này. Giữ thiết bị hoạt động và căn lại mắt.',
    ),
    interrupted: tx(
      'Recording stopped and the unfinished take was discarded. Check alignment again to restart.',
      'Đã dừng và xóa lượt ghi dở. Căn lại mắt trước khi bắt đầu lại.',
    ),
    unsupported: tx(
      'Use HTTPS or localhost and a browser with camera, canvas and video timestamp support.',
      'Dùng HTTPS hoặc localhost và trình duyệt hỗ trợ camera, canvas và mốc thời gian video.',
    ),
    busy: tx(
      'The camera is busy. Close other camera apps before trying again.',
      'Camera đang bận. Đóng ứng dụng khác đang dùng camera và thử lại.',
    ),
    geometry: tx(
      'The view, camera settings or calibration changed. Keep the window still, wait for a steady frame rate and repeat the alignment.',
      'Khung hình, cấu hình camera hoặc hiệu chỉnh đã thay đổi. Giữ nguyên cửa sổ, chờ tốc độ khung hình ổn định rồi căn lại.',
    ),
    multiple: tx(
      'More than one face appeared. The take was deleted. Keep only one person in view.',
      'Phát hiện nhiều khuôn mặt. Đã xóa lượt ghi. Chỉ giữ một người trong khung.',
    ),
    stalled: tx(
      'The video stopped updating. Close other apps or try another camera.',
      'Video ngừng cập nhật. Đóng bớt ứng dụng hoặc thử camera khác.',
    ),
  }[reason];
}
export function checkCopy(lang: Lang, check: Check) {
  const tx = tr(lang);
  if (check.valid)
    return tx(
      'Mapping passed the five independent checks.',
      'Ánh xạ đạt năm điểm kiểm tra độc lập.',
    );
  if (check.failedPoints)
    return tx(
      'Missing eye samples at ' +
        check.failedPoints +
        ' of nine positions. Adjust the light and repeat.',
      'Thiếu tín hiệu ở ' +
        check.failedPoints +
        ' trong chín điểm. Cải thiện ánh sáng và thực hiện lại.',
    );
  if (!check.reason)
    return tx(
      'Nine positions observed. Only relative eye movement is available.',
      'Đã quan sát chín điểm. Chỉ ghi chuyển động tương đối của mắt.',
    );
  return {
    context: tx(
      'Camera or timing information is missing.',
      'Thiếu thông tin camera hoặc thời gian.',
    ),
    coverage: tx(
      'Too few stable frames for screen mapping.',
      'Không đủ khung ổn định để ánh xạ màn hình.',
    ),
    movement: tx(
      'Head movement or unstable fixation invalidated mapping.',
      'Đầu di chuyển hoặc nhìn không ổn định nên ánh xạ không đạt.',
    ),
    accuracy: tx(
      'The independent mapping checks did not pass.',
      'Ánh xạ không đạt kiểm tra độc lập.',
    ),
  }[check.reason];
}
export function retryCopy(lang: Lang, entry: Result) {
  const tx = tr(lang);
  const reason = entry.capture?.invalidReason;
  if (!reason) return '';
  if (reason === 'fragmented') {
    const span = longestPursuitIntervalMs(entry.trace);
    // Never round a short interval up to the required 1,800 ms.
    const ms = span === null ? null : span < 1 ? '<1' : String(Math.floor(span));
    return tx(
      'No continuous 1.8 seconds of eye tracking. ' +
        (ms ? 'Longest uninterrupted interval in one eye was ' + ms + ' ms. ' : '') +
        'Missing positions or gaps over 45 ms break the signal. Check lighting, close other apps and repeat.',
      'Không đủ 1,8 giây theo dõi mắt liên tục. ' +
        (ms ? 'Đoạn liên tục dài nhất ở một mắt là ' + ms + ' ms. ' : '') +
        'Mất dấu mắt hoặc khoảng ngắt trên 45 ms làm đứt tín hiệu. Kiểm tra ánh sáng, đóng bớt ứng dụng và thử lại.',
    );
  }
  return {
    signal: tx(
      'Check both the light and the selected eye. Keep the head centred throughout.',
      'Kiểm tra ánh sáng và bên mắt đã chọn. Giữ đầu ở giữa suốt bài.',
    ),
    interruption: tx(
      'No fresh camera analysis for over 400 ms. Check the camera and repeat with other apps closed.',
      'Quá 400 ms không có khung hình mới được phân tích. Kiểm tra camera, đóng bớt ứng dụng rồi đo lại.',
    ),
    slow: tx(
      'Fewer than 30 new frames were analysed per second. Close other apps or try a faster device.',
      'Phân tích được dưới 30 khung hình mới mỗi giây. Đóng bớt ứng dụng hoặc thử thiết bị nhanh hơn.',
    ),
    display: tx(
      'Target animation was interrupted. Close other apps and repeat without changing tabs.',
      'Hiển thị mục tiêu bị gián đoạn. Đóng bớt ứng dụng và thử lại, giữ nguyên thẻ.',
    ),
    clock: tx(
      'Camera and target clocks drifted. Check the camera connection before retrying.',
      'Đồng hồ camera và mục tiêu lệch nhau. Kiểm tra kết nối camera trước khi thử lại.',
    ),
    calibration: tx(
      'Too few mapped samples. Hold the same position as during calibration and repeat.',
      'Quá ít điểm ánh xạ. Giữ nguyên tư thế như lúc hiệu chỉnh rồi thử lại.',
    ),
  }[reason];
}
