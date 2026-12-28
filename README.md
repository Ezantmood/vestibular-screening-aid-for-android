# Vestibular Screening Aid

[Mở Vestibular Screening Aid trên Web](https://vestibular-clinic-preview.little-crater.workers.dev/?lang=vi)

Nhập mã do nhóm gửi riêng để mở phiên 30 phút, rồi đăng nhập hoặc đăng ký
và xác minh email. Chỉ cho phép dùng camera khi người thử đồng ý.
Hồ sơ lưu trên trình duyệt đang dùng, không tự đồng bộ với Android.
Xóa dữ liệu trang có thể làm mất hồ sơ.

**Chỉ thử với hồ sơ giả.** Không dùng kết quả để chẩn đoán, phân luồng hoặc
quyết định điều trị. Xem [kế hoạch đánh giá trước khi dùng tại bệnh viện](docs/ROADMAP.md#hospital-evaluation).

## Đo thử bằng camera thật

1. Chọn **Đo thử ẩn danh** hoặc **Tìm hồ sơ** và chọn một hồ sơ giả.
2. Chọn một bài hoặc cả bộ sáu bài. NPC làm riêng, cần hai mắt và khoảng cách đo bằng thước.
3. Xác nhận đồng ý, mở camera, căn mắt và làm theo hướng dẫn. Dừng nếu thấy khó chịu.
4. Xem đồ thị và chỉ số đủ dữ liệu, lưu kết quả, mở lại trong **Lịch sử** hoặc xuất PDF.

Web dưới 120 FPS và Android dưới 240 FPS vẫn cho đo thử. Lượt chưa xác minh có
nhãn **Thử nghiệm** và không chấm điểm. Tốc độ cài đặt, FPS tệp và tốc độ phân tích
là các số liệu riêng. Không đưa lượt thử vào so sánh chuẩn. Video tạm không thu âm
và bị xóa khi rời phần xem lại.

Để kiểm tra tốc độ riêng, trên Web mở **Thông tin kỹ thuật** khi căn mắt.
Trên Android mở **Cài đặt → Kiểm tra camera**. Mẫu camera sau 720p240 chỉ phục vụ
kiểm tra nguồn. [Nghiệm thu thiết bị thật](docs/ROADMAP.md#camera-acceptance)
và độ chính xác vẫn cần kiểm chứng.

## Tải và cập nhật

**[Bản kiểm thử 0.5.0 beta](https://github.com/Ezantmood/vestibular-screening-aid-for-android/releases/tag/v0.5.0-beta.1)**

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

| Lệnh                                       | Công việc                                                    |
| ------------------------------------------ | ------------------------------------------------------------ |
| `npm start`                                | Metro LAN + QR cho Development Build do chủ máy mở           |
| `npm run build:clinic`                     | Tạo APK ứng dụng chính                                       |
| `npm run web`                              | Mở bản mô phỏng cục bộ                                       |
| `npm run web:clinic`                       | Mở bản kỹ thuật cục bộ, tải mô hình đã ghim khi dựng lần đầu |
| `npm run test:android-source`              | Kiểm tra giao diện Android bằng nguồn giả lập                |
| `npm run test:access`                      | Kiểm tra quyền truy cập mô phỏng                             |
| `npm run test:preview -- --stale`          | Thử quyền truy cập, hết phiên và tệp ngoại tuyến sai bản     |
| `npm run check`                            | TypeScript + ESLint                                          |
| `npm test`                                 | Kiểm thử logic và mô phỏng                                   |
| `npm run format`                           | Kiểm tra Prettier                                            |
| `npm run release:prepare -- v0.5.0-beta.1` | Chuẩn bị APK/checksum/manifest từ source commit sạch         |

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
