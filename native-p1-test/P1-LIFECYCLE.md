# Quy ước đồng bộ theo mục, HNL QLTC
1. Mở ứng dụng chỉ tạo khung. Không tải dữ liệu của mọi mục.
2. Mở mục nào thì hiển thị dữ liệu đã xác minh/lưu cục bộ của mục đó trước. Khi xác minh kết nối và phiên, chỉ bắt đầu nhận dữ liệu của mục còn hiển thị. Mất mạng giữ dữ liệu có sẵn và ghi rõ bản nháp chưa đồng bộ.
3. Khi khóa màn hình, về trang chính hoặc chuyển mục, dừng nhận dữ liệu mục cũ. Một yêu cầu đã gửi trước khi rời mục có thể hoàn tất; không khởi tạo yêu cầu lấy dữ liệu mới. Cache không bị xóa.
4. Bản nháp và mã thao tác lưu SQLite trước khi gửi. Chỉ xóa hàng chờ khi nhận đúng biên nhận của thao tác đó. Khi xung đột giữ số của hai bên; không tự ghi đè. Nháp mẫu chỉ một dòng; hàng đợi nhiều dòng, phân quyền, tài khoản và phiên thật là bước khác.
5. Trong pilot, Android và Windows chỉ kiểm bằng cầu nối Firestore Emulator cố định trên localhost. Windows/Android lấy thay đổi bằng polling có điều kiện trong panel, không xem là cập nhật đẩy sản xuất. Không thay Web, bộ cài P0 hiện tại hay dữ liệu thật.
6. Một thiết bị chưa từng tải mục khi online không có đủ dữ liệu công trình để mở offline. Nếu không có cache hợp lệ, cần báo chưa có dữ liệu; không tự sinh số liệu công trình hoặc ghi đè.

