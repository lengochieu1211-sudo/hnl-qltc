# HNL QLTC Native P0 - Windows

Ứng dụng **WinForms native**, không WebView, trình duyệt nhúng, đăng nhập, HTTP hoặc đồng bộ. Đây là bản thử độc lập, không thay thế HNL QLTC Web/EXE hiện tại. Một công trình và phòng để thử nhập khối lượng; mẫu tự chọn, chỉ nạp vào kho không có dòng. Dòng được ghi bằng giao dịch SQLite, mở lại sau khi đóng. Tính tổng hạng mục chính + con theo đơn vị; giữ nguyên dòng thiếu đơn vị nhưng không tính. Các nhóm có nhiều đơn vị hợp lệ hiển thị từng đơn vị riêng và có cảnh báo; không quy đổi hoặc cộng chung.

**Lưu trên máy:** `%LOCALAPPDATA%\HNL\QLTC-Native-P0\windows-dev\workspace-p0.db`. Không đọc/ghi thư mục HNL QLTC cũ, Firestore hay R2. Chưa có trình cài đặt, nâng cấp, Excel/PDF, đồng bộ hay xóa. JSON định dạng `hnl-qltc-native-p0` v1, UTF-8; khối lượng là chuỗi thập phân dấu chấm. Xem JSON chỉ đọc không nhập vào SQLite.

**Build:** .NET SDK 8.0.428 (có thể dùng patch mới hơn cùng feature band). `pwsh ./build.ps1 -Publish` kiểm thử headless và publish Win-x64 self-contained. Restore SDK/NuGet cần mạng lần đầu trên máy build; EXE không cần mạng khi chạy. Tệp xuất thử nghiệm chưa ký, không phải bộ cài. Không phát hành chính thức trước smoke test trên Windows 10/11 thật, cold offline, đóng/reopen, xuất/xem JSON, kiểm tra dấu tiếng Việt và đường dẫn tách biệt.

**Kiểm tra:** `dotnet run --project Tests/Hnl.Native.Tests.csproj -c Release -- ../shared/fixtures/baseline.v1.json` (hoặc truyền đúng tên fixture thực tế). Biến `HNL_NATIVE_TEST_EXPORT` chỉ dành cho fixture test để xuất JSON cho kiểm tra chéo.

**Smoke Windows:** trong PowerShell Windows, chạy `$r = Start-Process .\artifacts\win-x64\HNL-QLTC-Native-Windows-P0.exe -ArgumentList '--smoke-window', 'windows-ui-smoke.log' -Wait -PassThru; $r.ExitCode; Get-Content windows-ui-smoke.log`. Chế độ probe chỉ nạp SQLite mẫu trong thư mục tạm, mở form WinForms thật, kiểm tra 4 dòng / 2 tổng rồi đóng; không mở CSDL người dùng hoặc kết nối mạng.
