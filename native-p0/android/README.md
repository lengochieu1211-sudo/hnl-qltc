# HNL QLTC Native TEST Android P0
Prototype độc lập, Kotlin + Android Views + SQLite. Không WebView/HTML, không quyền INTERNET, không Firebase/Google login, không đồng bộ, không đọc dữ liệu ứng dụng đang dùng. Package TEST: `vn.hnl.qltc.nativep0`; giả lập dữ liệu chung trong `../shared/fixtures/baseline.v1.json`.

- Mở APK: xem 2 căn/phòng mẫu, tổng riêng theo hạng mục chính + tên công đoạn + ĐVT. 12 + 8 = 20 m²; 3 Bộ đứng riêng. Dòng thiếu hoặc không xác định được ĐVT được đánh dấu, không cộng.
- Chọn một phòng và **Sửa hạng mục con** → **Lưu trên thiết bị**. Ghi giao dịch vào SQLite; không có đồng bộ. Số thập phân ghi chính xác bằng chuỗi.
- **Xuất JSON mẫu** → chọn tệp qua trình hệ thống Android. UTF-8, format `hnl-qltc-native-p0`, version 1, số lượng chuỗi thập phân; ĐVT không xác định dùng chuỗi rỗng. Không phải định dạng nhập production HNL QLTC.

## Build trên máy phát triển / CI
JDK 17 (JAVA_HOME), Gradle 8.9, Android SDK Platform 35, build-tools 35.0.0; compile/target 35, min 23. Đặt ANDROID_HOME hoặc ANDROID_SDK_ROOT, cài các thành phần bằng `sdkmanager "platforms;android-35" "build-tools;35.0.0" "platform-tools"`; thư mục build cần ghi được. Chạy:
```sh
gradle --no-daemon :app:testDebugUnitTest :app:assembleDebug :app:assembleDebugAndroidTest
```
APK debug: `app/build/outputs/apk/debug/app-debug.apk`. Dùng cho TEST, không thay APK HNL QLTC hiện có. Build có thể cần Internet để tải công cụ/phụ thuộc, không phải quyền của APK khi chạy.

## Smoke trên Android emulator rỗng
Chỉ chọn emulator dùng riêng và đặt `ANDROID_SERIAL=emulator-5554` (đổi nếu khác). `bash tools/emulator-smoke.sh` cài hai APK TEST, xóa dữ liệu **package TEST** trong emulator, tạo một giao dịch, force-stop, mở tiến trình mới xác nhận đã lưu, rồi kiểm tra xuất UTF-8. Không chạy trên điện thoại thật. Để kiểm trực tiếp trình chọn tệp nhất quán, bật Chế độ máy bay trên emulator, mở APK, bấm **Xuất JSON mẫu** và lưu vào Downloads, mở tệp xác nhận chuỗi số và dấu tiếng Việt; chỉnh 12→13,5, đóng cưỡng bức và mở lại. Không yêu cầu tài khoản.

Nếu dependency Gradle bên ngoài bị chặn, SDK fallback: đặt `JAVA_HOME`, `ANDROID_HOME`, `GRADLE_HOME` (thư mục Gradle 8.9 đã giải nén), chạy `bash tools/build-sdk-direct.sh`. Công cụ dùng Kotlin đi kèm Gradle 8.9 và Android SDK đã có, chạy JUnit và tạo `build/direct-sdk/app-debug.apk`, `build/direct-sdk/test-debug.apk`; key TEST cục bộ không đưa vào gói giao. Dùng cùng smoke script với `HNL_APP_APK` và `HNL_TEST_APK` trỏ tới hai APK fallback.
