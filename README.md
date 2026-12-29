# Vestibular Screening Aid

[Mở Vestibular Screening Aid trên Web](https://vestibular-clinic-preview.little-crater.workers.dev/?lang=vi)

Mở liên kết để đăng nhập trực tiếp hoặc đăng ký và xác minh email.
Chỉ cho phép dùng camera khi người thử đồng ý.
Hồ sơ lưu trên trình duyệt đang dùng, không tự đồng bộ với Android.
Xóa dữ liệu trang có thể làm mất hồ sơ.

**Chỉ thử với hồ sơ giả.** Không dùng kết quả để chẩn đoán, phân luồng hoặc
quyết định điều trị. Xem [kế hoạch đánh giá trước khi dùng tại bệnh viện](docs/ROADMAP.md#hospital-evaluation).

## Đo thử bằng camera thật

1. Chọn **Đo thử ẩn danh** hoặc tìm hồ sơ giả ngay ở màn hình **Hồ sơ**.
2. Chọn một bài hoặc cả bộ sáu bài. NPC làm riêng, cần hai mắt và khoảng cách đo bằng thước.
3. Xác nhận đồng ý, mở camera, căn mắt và làm theo hướng dẫn. Dừng nếu thấy khó chịu.
4. Đọc kết quả hoặc lý do thiếu dữ liệu. Chọn **Xem chi tiết** để xem biểu đồ và thông số.
5. Chọn **Lưu kết quả** hoặc lưu kèm PDF. Trên Android, chọn **Lưu và xuất PDF** để mở hộp thoại in. Sau khi lưu, có thể xuất lại hoặc chia sẻ PDF. Trên Web, chọn **Lưu và tải PDF** và **Thử tải lại** nếu cần.

**Hiệu chỉnh cho cả bộ bài.** Khi camera đủ thông tin và thấy cả hai mắt, làm
14 chấm một lần. Mất mắt giữa chừng thì giữ nguyên tư thế hoặc căn lại theo gợi ý.
Ứng dụng chờ tín hiệu ổn định và tự ghi lại chấm đang dở. Các chấm đã xong được giữ
trong cùng phiên. Camera vẫn mở giữa các bài, có nút dừng. Mỗi bài tiếp theo hoặc
lần đo lại kiểm tra nhanh 3 chấm. Hiệu chỉnh có hạn tối đa 15 phút tính từ lúc bắt đầu.
Đổi nguồn, đổi vùng hiển thị, chuyển nền hoặc kiểm tra không đạt có thể cần căn lại.

Chế độ 9 chấm chỉ dùng cho đo thử. Nếu hiệu chỉnh đầy đủ không đạt, có thể chọn
**Đo thử tương đối** khi mắt đã ổn định. Chế độ này không cung cấp tọa độ nhìn trên
màn hình hay điểm số. Khoảng mất dấu trong bài có mục tiêu di chuyển được để trống.

Trong **Lịch sử**, tìm theo bài, ngày giờ hoặc hồ sơ. Dán đủ tám ký tự từ PDF
vào ô tìm để đối chiếu. Mã lượt đo chỉ in trong PDF. Nếu nhiều lượt trùng mã,
hãy đối chiếu thêm bài, thời điểm, bên mắt và hồ sơ trước khi mở.

Web dưới 120 FPS và Android dưới 240 FPS vẫn cho đo thử. Lượt chưa xác minh có
nhãn **Thử nghiệm** và không chấm điểm. Tốc độ cài đặt, FPS tệp và tốc độ phân tích
là các số liệu riêng. Không đưa lượt thử vào so sánh chuẩn. Video tạm không thu âm
và bị xóa khi rời phần xem lại.

Để kiểm tra tốc độ riêng, trên Web mở **Thông tin camera** khi căn mắt.
Trên Android mở **Cài đặt → Kiểm tra camera**. Mẫu camera sau 720p240 chỉ phục vụ
kiểm tra nguồn. [Nghiệm thu thiết bị thật](docs/ROADMAP.md#camera-acceptance)
và độ chính xác vẫn cần kiểm chứng.

## Tải và cập nhật

**[Bản kiểm thử 0.6.0 beta](https://github.com/Ezantmood/vestibular-screening-aid-for-android/releases/tag/v0.6.0-beta.1)**

[Toàn bộ Releases](https://github.com/Ezantmood/vestibular-screening-aid-for-android/releases)

APK, mã kiểm tra SHA-256, thay đổi từng phiên bản và kết quả kiểm tra nằm trong
**Releases**. README và `docs/` giữ hướng dẫn phát triển cùng các hợp đồng kỹ thuật.

| File trong Release                     | Mục đích                                       |
| -------------------------------------- | ---------------------------------------------- |
| `vestibular-clinic.apk`                | Ứng dụng đo thử bằng camera Android            |
| `SHA256SUMS` / `release-manifest.json` | Đối chiếu file tải, phiên bản và source commit |

Tải `vestibular-clinic.apk` cho **Android 13 trở lên, ARM64**. Đăng ký và
xác minh email, không cần mã Web. Nếu đã có bản cũ, chọn cập nhật tại chỗ.
Chủ thiết bị tự cài bản cập nhật. Trước tiên hãy kiểm tra với dữ liệu mẫu. Nếu
chữ ký không khớp hoặc kho lưu không mở được, giữ nguyên ứng dụng và dữ liệu cũ.
Không gỡ ứng dụng để xử lý lỗi nâng cấp.

## Phát triển trên máy

Node.js 25, Android SDK 36, JDK 21. Cấu hình Firebase theo `.env.example` khi dùng
luồng tài khoản. Bản mô phỏng chỉ phục vụ phát triển cục bộ.
Đóng gói APK cần [khóa ký của dự án](docs/RELEASING.md).
Expo Go không nạp được các module Camera2 của dự án.

```bash
npm ci
npm run check
npm test
npm run format
JAVA_HOME=/opt/homebrew/opt/openjdk@21/libexec/openjdk.jdk/Contents/Home npm run build:clinic
```

| Lệnh                                         | Công việc                                                         |
| -------------------------------------------- | ----------------------------------------------------------------- |
| `npm start`                                  | Metro LAN + QR cho Development Build do chủ máy mở                |
| `npm run build:clinic`                       | Tạo APK ứng dụng chính                                            |
| `npm run web`                                | Mở bản mô phỏng cục bộ                                            |
| `npm run web:clinic`                         | Mở bản kỹ thuật cục bộ, tải mô hình đã ghim khi dựng lần đầu      |
| `npm run test:session -- --stress`           | Thử khôi phục 30 lần và chuyển bài trên Web                       |
| `npm run test:android-alignment -- --record` | Thử các màn hình Android bằng bộ ghi mô phỏng                     |
| `npm run eyes:lab`                           | Dựng trang đối chiếu tâm trên ảnh mắt tự nguyện, chỉ xử lý cục bộ |
| `npm run test:android-source`                | Kiểm tra giao diện Android bằng nguồn giả lập                     |
| `npm run test:access`                        | Kiểm tra quyền truy cập mô phỏng                                  |
| `npm run test:results`                       | Kiểm tra kết quả Web, đối chiếu lịch sử và lưu kèm PDF            |
| `npm run test:preview -- --stale`            | Thử đăng nhập, hết phiên và tệp ngoại tuyến sai bản               |
| `npm run check`                              | TypeScript + ESLint                                               |
| `npm test`                                   | Kiểm thử logic và mô phỏng                                        |
| `npm run format`                             | Kiểm tra Prettier                                                 |
| `npm run release:prepare -- v0.6.0-beta.1`   | Chuẩn bị APK/checksum/manifest từ source commit sạch              |

[Development Build và Metro](docs/DEVELOPMENT_BUILD.md) ·
[Kiểm chứng calibration và hai bài mắt](docs/BATCH3_VALIDATION.md) ·
[Quy trình Releases](docs/RELEASING.md)

## Mã nguồn và tài liệu

`src/ui/` chứa giao diện Android. `modules/` gồm các mô-đun Kotlin và Camera2.
`web/` chứa mô phỏng và giao diện dùng chung. `web-clinic/` chứa công cụ thử camera
và hồ sơ trình duyệt. `web-server/` kiểm soát truy cập. `src/clinic/`,
`src/camera/`, `src/eyetracking/` và `src/signals/` chứa các quy tắc nghiệp vụ và
xử lý tín hiệu. Xem cách chạy Playwright, kiểm tra thiết bị và giới hạn trong
[trạng thái kiểm thử](docs/STATUS.md).

- [Trạng thái hiện tại](docs/STATUS.md) · [Roadmap](docs/ROADMAP.md)
- [Calibration và tín hiệu](docs/CALIBRATION_SIGNALS.md) · [Các bài mắt](docs/EYE_TESTS.md)
- [Kiến trúc](docs/ARCHITECTURE.md) · [Quyết định thiết kế](docs/DECISIONS.md)
- [Phạm vi dự án](docs/PROJECT_SPEC.md) · [Quy tắc đóng góp](AGENTS.md)
