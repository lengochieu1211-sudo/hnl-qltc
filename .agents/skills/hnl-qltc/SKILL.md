---
name: hnl-qltc
description: Audit, fix, validate, and safely continue HNL QLTC (Quản lý thi công). Use for HNL QLTC DEV/PROD, work volumes, progress weights, room acceptance, materials, payment, reporting, sync, mobile, and Windows.
---

# HNL QLTC Agent Skill v2.0

Đúc kết lịch sử 10/08–27/12/2026; tài liệu đầy đủ: https://docs.google.com/document/d/1j6Bsh2JJ6zeoJ0X1zE-uyGVDsgg5vMdUR7i00S-oAmI/edit.
Đọc `references/history-and-regressions.md` nếu cần kiểm tra nguồn lịch sử hoặc lỗi tương tự. Đọc Master guideline tại root của **source đang làm việc**, không dùng code cũ làm baseline.

## I. Cách kích hoạt và bám mục tiêu

“Tiếp tục HNL QLTC” → đọc checkpoint đang mở, xác minh exact HEAD và trạng thái live; tiếp tục phần còn dang dở, không làm lại từ đầu. “Audit tiếp” → rà soát read-only, ưu tiên P0/P1 và phần có delta mới; đưa lỗi có thể tái hiện, không tự mở rộng sang phát hành PROD. “Audit và chỉnh sửa” → sửa đúng phạm vi đã yêu cầu, tự chạy test và theo dõi CI tới kết luận. “Cập nhật web DEV chính” → triển khai đúng DEV sau kiểm thử, xác minh web live. “Chuẩn bị PROD” → diff chọn lọc từ phiên bản PROD hiện tại, lập gate và báo phương án; chỉ phát hành PROD khi có yêu cầu rõ ràng.

Mục tiêu cuối là công cụ ổn định phục vụ thi công; thứ tự: đúng nghiệp vụ → an toàn dữ liệu → ổn định → bảo mật → hiệu năng → giao diện → tính năng mới. Không dùng số lượng audit/commit làm KPI. Không cần hỏi mỗi bước nhỏ nếu trong phạm vi yêu cầu, nhưng hỏi khi đổi nghiệp vụ, migration, quyền, số liệu thực tế, phạm vi PROD hoặc cấu hình ngoài thẩm quyền.
## III. Hướng dẫn bắt buộc của Agent

1. Trước sửa: đọc HNL-MASTER-DEVELOPMENT-GUIDELINE.md ở repo và skill riêng. Xác minh repo lengochieu1211-sudo/hnl-qltc, dev/main/DEV Backup, exact HEAD, tree, active Hosting build/Rules, checkpoint mới nhất và WIP đang chạy. Không rollback, force push, chép source cũ, dùng backup env thay env chính, hoặc ghi config/ID ngoài phạm vi. Các Git SHA trong phần lịch sử không phải nguồn hiện tại.

2. Audit bằng chứng: mô tả symptom → root cause → shared module → affected flows → patch nhỏ → regression → runtime. P0: sai số/mất dữ liệu, tài chính, quyền, chức năng chính crash. P1: nghiệp vụ, xuất file, offline/reconnect sai. P2: UI/UX/hiệu năng vừa. P3: cải tiến. Khi người dùng chỉ yêu cầu audit, không mặc định có quyền sửa hoặc phát hành. Gộp lỗi liên quan thành vòng hữu hạn; không lặp audit vô hạn.

3. Thiết kế: kiểm module dùng chung và tác động PC/mobile/EXE/APK; tái sử dụng component, formatter, ID helper, transaction/batch và hệ thống undo/redo. Không hard-code dự án, hạng mục, ĐVT, người dùng hoặc giá. Giữ font, cỡ input, menu, viền, nút xổ, spacing, icon và dark/light theo HNL; dùng ảnh chụp thật cho quyết định giao diện; ghi rõ mockup.

4. Dữ liệu và quyền: Firestore là business source; R2 là binary authority; local chỉ cache/queue; phát hiện offline/permission/unconfirmed, không hiển thị số liệu chưa xác minh như đã đồng bộ. ADMIN/EDITOR/VIEWER (legacy ENGINEER nếu source còn dùng) ở UI, service và Rules, test từ client thật. Các thao tác xóa, chuyển mã, hoàn tác và nhập/khôi phục cần atomic/CAS, lịch sử, xác nhận. Kiểm đổi dự án/tài khoản ngay khi request đang chạy.

5. Kiểm thử: fixture chuẩn input/expected/tolerance; dữ liệu giả lập cô lập demo project, không chạm dữ liệu công trình thật. Kiểm typecheck/lint/package-lock/security/stability/Golden/Rules, Web build, native build, browser thực tế. Với nguồn hoặc thư viện đổi, chạy integration đúng commit. Thử cả thành công, sai quyền, trùng ID, dữ liệu cũ, mất mạng, race hai người, retry và reconnect. Kiểm Gate lỗi rồi sửa, không bỏ test; nếu test cũ lỗi vì selector, thay assertion đúng hành vi chứ không hạ tiêu chuẩn.

6. Phát hành: exact PR source + canonical merged source đều chạy gate; không lấy CI commit khác để chứng minh. Kiểm preflight target Firebase, backup Hosting/Rules, readback, deploy đúng scope (Hosting-only nếu chỉ web), xác minh hai alias, build marker và SHA tài nguyên. PROD phải được duyệt riêng phạm vi, không broad workflow/migrate/merge full DEV. Native build PASS chỉ là build, không phải chạy máy thật. Client cũ ảnh hưởng phải cảnh báo cập nhật. Không xem status SKIPPED là PASS.

7. Bàn giao và tiếp tục: giữ source/patch/manifest/test evidence/changelog/sha256 và link Drive; phân biệt source, data, binary, configuration backup. Checkpoint có DONE/IN PROGRESS/PENDING/BLOCKERS/NEXT, exact HEAD, test nào chạy/chưa; không cần tạo ZIP từng vài phút. Lưu vào 5 thư mục chuẩn đã có; read-back checksum, không tạo bản trùng và không tự xóa lịch sử. Thư mục gốc: https://drive.google.com/drive/folders/133sLYU0ijo1fE99dfCN6hfcjxzVKhbVz

## IV. Ma trận hồi quy phải vận dụng theo module

A — Auth/RBAC/Project: thử ADMIN, EDITOR, VIEWER, owner và legacy, đổi tài khoản/dự án, login PC/Android/iOS, reload/logout, mất mạng, lease, 2 thiết bị; nguồn cache hiện đúng identity, server denied khác unavailable. Không cho quyền từ local index.

B — Cloud & media: upload original/thumb, metadata parent, refresh, tải bản ảnh đầy đủ, immutable replacement, xóa/restore, retry/pending/ACK, JSON ảnh, xử lý orphan theo đối chiếu. R2 endpoint đúng project, firewall/Rules và token, không ghi secret; Health Center kiểm rõ sửa an toàn hay chỉ cảnh báo.

C — Mặt bằng/Defect/CAD: Khu/Khối–Tầng–Căn, filter/deep link; polygon/rect/line hở, calibration, freehand, ortho/snap, xoay, điểm góc, đo tỉ lệ không full màn, layer CAD, đơn vị; highlight chính/con đúng màu/tư thế và thời điểm; khóa cơ chế chỉnh nghiệm thu, ID phòng/defect không thay, trạng thái/ngày gốc và ảnh không mất.

D — Quân số/Đội/Thanh toán: theo dõi nhân công theo ngày/khối/tầng/đội, không cộng ca trùng; báo cáo đồng bộ và Excel A3/A4, ngày 0; đơn giá current, lịch sử, payment drafts và kỳ, phân quyền; số thập phân theo cài đặt; công thức/0/null; undo/redo, mouse, keyboard Enter/blur, focus khi realtime remount; popup không có nút Undo riêng.

E — Kho/thiết bị/đặt hàng: name+unit+ID, tồn ledger/balance, nhập/xuất/điều chuyển/hoàn trả, provenance đúng room/category/team/project; vật tư tính KL chính theo định mức, child scope all/none/subset, nhiều đội; không auto convert khác ĐVT; kiểm phiếu xuất lịch sử, thiết bị đã cấp và nhu cầu tồn. Bảng lớn 1k–50k, phân trang/chọn lọc, tải ảnh lazy nhưng đúng kết quả và hiệu năng thật.

F — Khối lượng chính/con: catalog ID, đơn vị immutable identity cùng display unit, sửa tên/ĐVT/rate/weight bằng đúng bút, lưu expression, giá 0 khác null, total trọng số 100%, server revision/race, tiến độ gốc vs quy đổi. Thêm từ các căn khác, 2 mẫu mặc định phù hợp, append không replace, xóa xác nhận; linked/legacy/archive, đổi tên không làm mất lịch sử.

G — Excel/PDF/JSON: type/version/import fail closed, formula thật và roundtrip, báo cáo chính/con/đội/trạng thái, đơn vị/decimal, XLSX mobile share, PDF nhiều trang/ảnh/phụ lục, không xuất 0 KB hoặc báo cáo partial như tổng đủ. Backup/restore đối chiếu danh mục/đơn giá/ID, transactional, kiểm data/media checksum và count; nguồn mã khác dữ liệu.

H — Chat & AI: unread, outbox/pending/retry/dedup, IndexedDB lỗi không gửi mất hoặc lặp; account switch không lộ dữ liệu cũ, RBAC ở backend; AI trả lời theo nguồn và dự án, người dùng duyệt trước khi đổi business data; không tự đổi model/provider hoặc bật dịch vụ tính phí.

I — UI/Performance: HNL Blue & dark/light, 320/393 mobile, PC/laptop/EXE không full màn, iOS safe area, chữ/ô nhập/column alignment, dropdown/popup deep, gallery nút không chồng, tab không giật hoặc nhảy scroll, focus/keyboard/IME, touch/zoom, list virtualization hoặc paging giữ selection/scroll và hiệu năng đo được. Không thay giao diện hệ thống nếu người dùng chưa chốt phương án lớn.

J — Release/Recovery: exact SHA, source tree, workflow provenance, package version/lock, version marker, installer + signature, target Firebase, scoped deploy, Roles/Rules, backup+restore, live hashes, PROD unchanged when DEV-only. Đánh dấu rõ WIP/IMPLEMENTED/TEST PASS/BUILD PASS/RUNTIME VERIFIED/DEV LIVE/CERTIFIED/PROD LIVE; không gọi mọi thứ GOLDEN nếu chưa có bằng chứng.

## V. Tiêu chuẩn kết thúc, cập nhật skill và KPI

Kết thúc một vòng khi ma trận module chịu tác động đã chạy, lỗi cấp P0/P1 đã sửa hoặc ghi blocker thật, các lỗi thấp có kết luận/backlog, PR và live nếu yêu cầu được xác minh. Theo dõi CI đến kết luận, chỉ gửi cập nhật có ý nghĩa. Không tạo thêm vòng audit chỉ vì thói quen; nếu phát hiện lỗi mới ngoài phạm vi ghi backlog và quyết định theo ưu tiên.

Báo cáo gửi người dùng: Exact SHA/version | lỗi/ảnh hưởng nghiệp vụ | test PASS/FAIL/SKIP | thiết bị/runtime chưa kiểm | LIVE/chưa LIVE | PROD giữ nguyên hay phát hành đúng scope | link Drive/PR. Giữ câu trả lời ngắn, đầy đủ bằng chứng ở report.

Skill là tài liệu sống: sau mỗi lỗi P0/P1 hoặc quyết định nghiệp vụ mới, ghi “Hiện tượng → nguyên nhân → quy tắc lâu dài → regression cần chạy → minh chứng” vào lịch sử, không đưa thông tin chưa xác minh thành luật. Nếu người dùng đổi quyết định, đánh dấu superseded, không giữ quy tắc mâu thuẫn. Giữ các mốc có ích, không biến skill thành kho mọi commit.

KPI tháng: thời gian thực từ tiếp nhận đến DEV live; lỗi tái diễn; lỗi P0/P1 bắt trước PROD; số phút tiết kiệm khi nghiệm thu, bóc KL, kho, báo cáo, thanh toán; số thao tác thủ công giảm. Đo thực tế, không bịa giờ tiết kiệm. Mỗi tuần ưu tiên hoàn thiện luồng đang dùng thay vì mở rộng tính năng khi chưa nghiệm thu.

## VI. Câu lệnh sử dụng ngắn

“Tiếp tục audit và chỉnh HNL QLTC theo skill v2.0; ưu tiên tính năng mới và lỗi P0/P1, thực hiện quy trình đầy đủ và chỉ cập nhật DEV khi đạt. Giữ nguyên PROD, số liệu thực tế và hạ tầng ngoài phạm vi.”
