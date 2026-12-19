# HNL QLTC Native P1 – cầu nối TEST độc lập
Chỉ nghe 127.0.0.1:4818 và dùng Firestore Emulator 127.0.0.1:4800.
Project cố định demo-hnl-native-p1-fixture, một dòng khối lượng 12 m².
Không có tài khoản thật, đường dẫn sản xuất, dịch vụ triển khai hay thông tin người dùng.
Mỗi client chỉ truy cập một dòng mẫu. Đây không phải giao thức Firebase production.

- GET /v1/quantity: {quantity:"12", unit:"m²", revision:1}.
- POST /v1/quantity: {opId:"UUID", baseRevision:1, quantity:"13.5"}.
- 200 applied/duplicate với snapshot máy chủ; 409 conflict với snapshot; 403 giữ bản nháp và dừng tự gửi theo chính sách client. Không sinh revision thứ hai khi gửi lại cùng mã thao tác, cùng dữ liệu.
- Dòng mẫu và biên nhận cùng một giao dịch Firestore; số/đơn vị chỉ dùng cho fixture. Android giả lập chuyển tiếp 4818 qua adb reverse.
- HNL_P1_TEST_CONTROL=1 chỉ dùng cho kiểm thử trên runner: giả lập mất ACK sau commit và chặn ghi. Native app không gọi các đường dẫn điều khiển.
- App lấy thay đổi tự động bằng thăm dò khi đang mở màn TEST, không phải kiểm chứng thông báo đẩy sản xuất.

