# HNL QLTC Native Offline P0 (TEST)
Mục tiêu: chứng minh một lát cắt native trên Windows và Android trước khi làm đồng bộ. Đây là nhánh/bộ mã thử độc lập, không thay DEV/PROD Web và không tương thích JSON backup PROD.

- Windows: WinForms .NET, dự án mẫu và SQLite cục bộ; không WebView.
- Android: giao diện Android native và SQLite cục bộ; không tải Hosting, không dùng thông tin đăng nhập thật.
- Cả hai: lưu khối lượng căn/phòng, đóng hẳn và mở lại, xem tổng tách ĐVT, xuất JSON cùng định dạng P0. Thiếu đơn vị giữ nguyên dòng nhưng không cộng.
- Đọc [tiêu chí nghiệm thu, mẫu chung và kiểm tệp xuất](shared/README.md).

Các mức bằng chứng phải tách riêng: **kiểm thử logic**, **build EXE/APK**, **chạy app đóng gói trong môi trường TEST**, **cài/chạy trên thiết bị thật**. Không coi một mức là mức tiếp theo. Không nhập công trình thật vào P0; không thay thế/gỡ ứng dụng hiện dùng. Không có Firebase/R2/Auth hoặc URL Hosting trong luồng runtime của hai app thử.
