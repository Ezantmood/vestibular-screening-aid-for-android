# Vestibular Screening Aid

Dự án gồm ứng dụng Android, bản web mô phỏng cho người đánh giá và bản web thử
camera. Bản mô phỏng có sáu bài vận nhãn và NPC riêng. Hai bản dùng camera chỉ
cho căn mắt và kiểm tra kỹ thuật khi chưa xác minh được từng khung hình.
Độ chính xác lâm sàng và khả năng thay thế thiết bị chuyên dụng chưa được xác minh.

**Chỉ thử với hồ sơ giả.** Không dùng kết quả để chẩn đoán, phân luồng hoặc
quyết định điều trị. Xem [kế hoạch đánh giá trước khi dùng tại bệnh viện](docs/ROADMAP.md#hospital-evaluation).

## Chọn đúng bản

- **Đánh giá qua web** tại [Vestibular Screening Aid](https://vestibular-review.little-crater.workers.dev/).
  Nhập mã do nhóm chuyển riêng. Dùng dữ liệu mô phỏng, không cần camera hoặc tài khoản.
  Báo cáo tiếng Anh và tiếng Việt có nhãn mô phỏng trên từng trang.
- **Thử camera trên web** dùng đường dẫn và mã riêng, sau đó đăng nhập bằng tài
  khoản thử đã xác minh. Chỉ dùng hồ sơ giả và người thử đồng ý. Bản web yêu cầu
  ít nhất 120 khung gốc mỗi giây. Để so sánh 10 giây chỉ nhận hình và 10 giây
  phân tích mắt, mở **Thông tin kỹ thuật** rồi chọn **Kiểm tra 20 giây**.
- **Android** giữ mục tiêu riêng 240 FPS. Chọn **Kiểm tra camera** ở trang chủ.
  Camera trước chỉ căn mắt. Camera sau ở chế độ 720p240 cần xác nhận ghi mẫu
  10 giây. Video tạm không tiếng chỉ lưu trên máy và được xóa khi xong hoặc hủy.
  Có thể lưu JSON tổng hợp. Chưa truyền hình sang Mac và chưa nghiệm thu trên Redmi.

Không dùng FPS hiển thị, FPS cấu hình hoặc FPS tệp để mở đo. Bản thử khóa bài đo,
NPC, biểu đồ và xuất PDF cho dữ liệu camera chưa xác minh. Hồ sơ và ghi chú cũ
vẫn đọc được. Xem [điều kiện dừng](docs/ROADMAP.md#camera-acceptance).

## Tải và cập nhật

**[Bản kiểm thử 0.4.1 beta](https://github.com/Ezantmood/vestibular-screening-aid-for-android/releases/tag/v0.4.1-beta.1)**

[Toàn bộ Releases](https://github.com/Ezantmood/vestibular-screening-aid-for-android/releases)

APK, mã kiểm tra SHA-256, thay đổi từng phiên bản và kết quả kiểm tra nằm trong
**Releases**. README và `docs/` giữ hướng dẫn phát triển cùng các hợp đồng kỹ thuật.

| File trong Release                     | Mục đích                                       |
| -------------------------------------- | ---------------------------------------------- |
| `vestibular-clinic.apk`                | Bản thử nguồn camera Android và đọc hồ sơ cũ   |
| `SHA256SUMS` / `release-manifest.json` | Đối chiếu file tải, phiên bản và source commit |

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
| `npm run test:android-source`              | Kiểm tra giao diện Android bằng nguồn giả lập                |
| `npm run test:access`                      | Kiểm tra quyền truy cập mô phỏng                             |
| `npm run test:preview -- --stale`          | Thử quyền truy cập, hết phiên và tệp ngoại tuyến sai bản     |
| `npm run check`                            | TypeScript + ESLint                                          |
| `npm test`                                 | Kiểm thử logic và mô phỏng                                   |
| `npm run format`                           | Kiểm tra Prettier                                            |
| `npm run release:prepare -- v0.4.1-beta.1` | Chuẩn bị APK/checksum/manifest từ source commit sạch         |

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
