# HNL QLTC Native Offline P0 · Hub kiểm thử dùng chung
Đây là bộ mẫu TEST độc lập, **không phải JSON sao lưu PROD**, không dùng để ghi dữ liệu công trường thật. Không WebView, không tài khoản, không đồng bộ ở P0. Hai nền tảng dùng chung quy tắc và định dạng; mục đích là chứng minh lưu cục bộ và xuất, không thay chương trình đang chạy.

## Định dạng P0 v1
UTF-8. Trường `format`: `hnl-qltc-native-p0`; `version` số nguyên 1. Một `project` có id/tên; danh sách `rooms` mỗi căn có id/tên và các `items`. Mỗi mục có id trong căn, `main`, `child`, `quantity` là **chuỗi số thập phân không âm, dấu chấm**, và `unit` chuỗi (rỗng nghĩa là chưa xác định). Không suy đoán đơn vị từ danh mục. Cùng dự án: giữ cả hai dòng khi khác đơn vị; m2/m² đồng nghĩa, không chuyển đơn vị. Tên Unicode NFC, bỏ khoảng trắng thừa, so không phân biệt hoa/thường nhưng giữ dấu.

## Kịch bản cài sạch
1. Cài bản TEST khác ID/thư mục hiện hành. Ngắt mạng **trước lần mở đầu**. Không yêu cầu tài khoản; không kết nối Hosting.
2. Tạo dự án mẫu, hai căn; nhập theo `fixtures/baseline.v1.json`. Tổng phải là Trần chính/Lắp khung 20 m² và 3 bộ; Vách chính/Lắp khung 2,25 m²; đóng tấm 0; một dòng chưa tính do thiếu đơn vị.
3. Đóng hẳn tiến trình, vẫn mất mạng, mở lại và đối chiếu. Xuất JSON. Dùng trình kiểm dưới đây; nếu id được app tự tạo, kiểm tên và số liệu bằng mắt, hoặc sửa id của bản expected để khớp id kiểm thử.
4. Với Windows, nếu có trình đọc kho lưu trữ: mở JSON trong chế độ xem, không tạo thêm dự án hoặc đổi tệp gốc. JSON sản xuất cũ chưa mặc định tương thích P0.
5. Thanh trạng thái phải nói “đã lưu trên máy”, không phải “đã đồng bộ”. Chỉ đạt nghiệm thu cài sạch sau khi thử ứng dụng đóng gói trên Windows/Android, không suy ra từ model hoặc GitHub Build.
   
`python verify_export.py fixtures/baseline.v1.json --expected fixtures/expected-summary.v1.json`
