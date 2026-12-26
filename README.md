# Vestibular Screening Aid

Dự án gồm ứng dụng Android, bản web mô phỏng cho người đánh giá và bản web thử
camera. Cả ba có sáu bài vận nhãn và NPC riêng. Các phiên bản dùng chung quy tắc
xử lý tín hiệu. Đây là nguyên mẫu kiểm chứng kỹ thuật. Độ chính xác lâm sàng và
khả năng thay thế thiết bị đo chuyên dụng chưa được xác minh.

**Chỉ thử với hồ sơ giả.** Không dùng kết quả để chẩn đoán, phân luồng hoặc
quyết định điều trị. Xem [kế hoạch đánh giá trước khi dùng tại bệnh viện](docs/ROADMAP.md#hospital-evaluation).

## Chọn đúng bản

- **Đánh giá qua web** tại [Vestibular Screening Aid](https://vestibular-review.little-crater.workers.dev/).
  Nhập mã do nhóm chuyển riêng. Dùng dữ liệu mô phỏng, không cần camera hoặc tài khoản.
  Báo cáo tiếng Anh và tiếng Việt có nhãn mô phỏng trên từng trang.
- **Thử camera trên web** dùng đường dẫn và mã riêng, sau đó đăng nhập bằng tài
  khoản thử đã xác minh. Chỉ dùng hồ sơ giả và người thử đồng ý. Bản web yêu cầu
  120 FPS thực nhận. Trong cài đặt có trạng thái tệp ngoại tuyến và mã phiên bản.
- **Android** dùng APK bên dưới. Mục tiêu FR-17 gốc là 240 FPS. Tốc độ thực tế
  phụ thuộc camera và chế độ quay. Chưa nghiệm thu máy thật cho bản phát hành này.

## Tải và cập nhật

**[Bản kiểm thử 0.4.0 beta](https://github.com/Ezantmood/vestibular-screening-aid-for-android/releases/tag/v0.4.0-beta.1)**

[Toàn bộ Releases](https://github.com/Ezantmood/vestibular-screening-aid-for-android/releases)

APK, mã kiểm tra SHA-256, thay đổi từng phiên bản và kết quả kiểm tra nằm trong
**Releases**. README và `docs/` giữ hướng dẫn phát triển cùng các hợp đồng kỹ thuật.

| File trong Release                     | Mục đích                                           |
| -------------------------------------- | -------------------------------------------------- |
| `vestibular-clinic.apk`                | Bản Android có tài khoản, hồ sơ, bài đo và báo cáo |
| `SHA256SUMS` / `release-manifest.json` | Đối chiếu file tải, phiên bản và source commit     |

Chủ thiết bị tự cài bản cập nhật. Trước tiên hãy kiểm tra với dữ liệu mẫu. Nếu
chữ ký không khớp hoặc kho lưu không mở được, giữ nguyên ứng dụng và dữ liệu cũ.
Không gỡ ứng dụng để xử lý lỗi nâng cấp.

## Phát triển trên máy

Node.js 25, Android SDK 36, JDK 21. Cấu hình Firebase theo `.env.example` khi dùng
luồng tài khoản. Expo Go không nạp được các module Camera2 của dự án.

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
| `npm run test:access`                      | Kiểm tra quyền truy cập mô phỏng                             |
| `npm run test:preview -- --stale`          | Thử quyền truy cập, hết phiên và tệp ngoại tuyến sai bản     |
| `npm run check`                            | TypeScript + ESLint                                          |
| `npm test`                                 | Kiểm thử logic và mô phỏng                                   |
| `npm run format`                           | Kiểm tra Prettier                                            |
| `npm run release:prepare -- v0.4.0-beta.1` | Chuẩn bị APK/checksum/manifest từ source commit sạch         |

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
