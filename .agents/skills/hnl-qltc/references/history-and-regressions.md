# HNL QLTC — AI AGENT SKILL v2.0

Sổ tay dự án tích lũy từ 10/08/2026 đến 27/12/2026 | Thay thế bản v1.0

Skill này không phải checklist chung cho mọi phần mềm. Nó đúc kết từ GitHub (commit khởi tạo 10/08/2026, Master Guideline 29/08/2026), các báo cáo và checkpoint từ tháng 8 đến tháng 12, các lỗi thực tế và các quyết định nghiệp vụ đã chốt. Những mốc lịch sử chỉ là bằng chứng và nguồn bài học, không phải HEAD để rollback. Phạm vi lịch sử là những tài liệu đã truy xuất được; không khẳng định đã đọc mọi tin nhắn hoặc mọi commit.
## II. Mốc phát triển và bài học chuyển thành quy tắc

### Tháng 8 — Khởi tạo, định danh và nền tảng

10/08: commit 000aff4, ứng dụng React/Vite, Firebase-ready Hosting, Android wrapper, PWA, Firestore Rules, các module quản lý thi công ban đầu. Bài học: giữ một định danh dự án, tránh tạo Firebase/project/domain trùng. Mục tiêu chi phí hạ tầng định kỳ 0 VND/tháng; không tự nâng Blaze, bật dịch vụ trả phí hoặc trial tự tính tiền. Nguồn: https://github.com/lengochieu1211-sudo/hnl-qltc/commit/000aff4e01d752e5894fe6025b684b827f73ee37

25/08: V6.2.27–27.6, icon/logo HNL thống nhất Web/PWA/Android/Windows và nội bộ header; V6.2.28 phát hiện offline hạ nhầm ADMIN/ENGINEER thành VIEWER, lệch cache và hạng mục ma đã xóa. Quy tắc: giữ logo chính thức; role cache phải gắn đúng UID/email/project, phân biệt unavailable với denied, không snapshot rỗng ghi đè local; catalog hoạt động là nguồn hạng mục, không hard-code mẫu cũ; lịch sử đã xóa không được xuất hiện trong thống kê vận hành. Nguồn: https://docs.google.com/document/d/1ivLIdvhAVWzAZjNrRAV4MZlcmbV2d-1l/edit và https://docs.google.com/document/d/1Iig7Rzr0DgtteLOtI38PpD1gTwfC1-ol/edit

Cuối tháng 8: RC2.2.6 R2 Storage Provider, RC2.2.7 Web/EXE/APK, RC2.2.13 PROD. Firebase Auth + Firestore business truth + Hosting; Cloudflare R2 lưu binary mới qua Worker chịu kiểm tra quyền; Drive/storage cũ chỉ fallback đọc khi phù hợp. Không lộ credential frontend; giữ đối tượng ảnh, quyền và checksum. Master Guideline 29/08 đặt quy trình P0/P1, exact source, Golden, phân biệt build/runtime/release và backup. Nguồn: https://docs.google.com/document/d/1uO0dYVyqw3Cj1JMJue8CFvaNjXo2E0zi/edit và https://github.com/lengochieu1211-sudo/hnl-qltc/blob/dev/HNL-MASTER-DEVELOPMENT-GUIDELINE.md

### Tháng 9 — DEV riêng, liên kết dữ liệu, offline và desktop

03–16/09: tách DEV/PROD, Android/Defect linkage, Material AI, Runtime Golden. Chốt identity vật tư Tên chuẩn + ĐVT, ưu tiên ID ổn định, định mức Vật tư + ĐVT + canonical hạng mục; không tự gộp vật tư có nhiều đơn vị, không đổi tên làm mất liên kết. Kiểm Excel round-trip, đánh giá lỗi thiếu ID legacy và bảo toàn provenance.

17–19/09: nhập Excel fail-closed, giới hạn file và kiểm dependency; SQLite Desktop Suite chỉ mirror/cache/queue, không được giữ credential Cloud độc lập. App Sync Bridge dùng Firebase Auth/RBAC + R2, ACK phải đúng project, queue key, source hash, attempt token, photo ID và Cloud verified. Không hoàn tất pending trước server xác nhận; retry idempotent, không sinh ảnh trùng, không cho stale ACK hoàn tất lần mới. Đã có lịch sử CERTIFIED và candidate WIP khác nhau, không lấy ZIP WIP hay source cũ theo tên để thay HEAD mới.

24–28/09: quản lý Khu/Khối → Tầng tập trung, floorId/structureGroupId ổn định, đổi tên không thay ID; đa chọn cascading Khu/Khối/Tầng/Căn/Đội, cùng đội ở hai khối không gộp sai. Nhập tiếng Việt IME không normalize từng phím. Tối ưu chuyển tab: đo chi phí mount/render/effect churn, giảm khởi động lại presence/photo listener, preload phù hợp PC và mobile, không rollback DEV chỉ vì PROD nhẹ hơn. Nguồn tháng 9: https://docs.google.com/document/d/1PU_xbqD2FE-LsJvoPQR_PxQnHeL6fJfewGdo4Qk1nmc/edit ; https://docs.google.com/document/d/16ON8VUBZx-KMw0QoypztD5QudmOK94b-DP81pQIRvMk/edit ; https://docs.google.com/document/d/1G_wAO1j0PtSeddijWdduGlLoe2vXqvhXZKmCv_gVzf0/edit

### Tháng 10 — An toàn PROD, backup thật, UI sâu và xác thực

08/10: UI HNL Blue/Dark Mode, audit sâu tab chính và tab con; CI PASS không thay thế kiểm máy PC/Android hoặc restore JSON thật. Backup Long Thành có 9 Defect, 77 ảnh với 11 orphan lịch sử: không xóa orphan theo giả định; đối chiếu ID, tombstone, ảnh parent, Home/Thông báo/Mặt bằng, cache và người dùng khác sau restore. Nguồn: https://docs.google.com/document/d/1J2KTvyYQXZBPlj40JEFh9QySWhKc1A2xP_KlHaC-UrU/edit

28–29/10: PROD gate P21.24, kiểm backup Firestore 4.731 tài liệu, R2 tiến tới 429/429 objects. Bài học: backup mã hóa đọc lại SHA/CRC không chứng minh giải mã/restore; REST snapshot không atomic cần kiểm nhất quán; số key/size/ETag khác SHA từng blob; giữ private key chủ sở hữu, không upload/log. DEV BACKUP là môi trường độc lập, không dùng để thay DEV chính; lịch sử branch diverge phải so exact diff. Mobile OAuth first-party đúng origin, kiểm cả alias, login/logout/refresh/PWA. HTTP509/Hosting quota và WebView2 runtime fail phải xử lý đúng môi trường, không bypass test.

29/10: ma trận 10 nhóm: responsive Quân số, Đặt hàng, geometry phòng, ngày Defect gốc, JSON+ảnh, ortho/snap, Chat unread & account switch, Excel kho đa sheet/A3-A4/hidden ID, chia sẻ tệp Android/iOS, R2. Chốt check broad workflow để tránh deploy cả Worker/Rules khi chỉ sửa Hosting. Nguồn: https://docs.google.com/document/d/1TGSeRBL7xJglUgtlXMiVKgKAkrNb0mgXrwLsPKG0j80/edit ; https://docs.google.com/document/d/1jSXgiDIxNR06Zh1QOHOy99gphtTRwXCeKavClvEheiw/edit ; https://docs.google.com/document/d/1gEoSwOwJzHkOY8JTlcGLQ0PNIq-5-SCiKI_6j21g_bo/edit

### Tháng 11 — CAD, tiến độ, phát hành chọn lọc, hiệu năng lớn

16/11 CAD layer mapping: đại lượng diện tích/chiều dài/chu vi/số block độc lập, kiểm đơn vị và tầng; xem trước/đối chiếu trước khi ghi, không lấy tổng sai hoặc chỉnh bản vẽ gốc. PR479 ngày 21/11: bản đồ/hovers lấy subItems làm authority, chỉ fallback Khung/Tấm nếu không có; sửa hiển thị read-only không được ghi Cloud hoặc đổi ID. Chuyển chỉ delta cần thiết sang PROD, không merge toàn DEV.

23–29/11: thống nhất nút thanh công cụ Mặt bằng, safe area iOS, dropdown native, backup readback và runtime riêng; tối ưu Kho bằng index Map, lazy ảnh gần viewport, phân trang và so toàn bộ output với oracle trên 1k–50k phiếu; không tăng tốc bằng đổi công thức, thứ tự cộng hay gộp nhầm legacy unit. Nguồn: https://docs.google.com/document/d/1hDPJ3qDtvqapijnC11FerYy3f-_PyyONKs3o_Ua2blA/edit ; https://docs.google.com/document/d/1r2Yb2AVqINUjB4bWHUMn399_AZ04fA-5iRE92C68i1E/edit ; https://docs.google.com/document/d/1ALcTE3ZUcyKirl39I047teG_c_7FdmYGcXq_pzcNQpE/edit ; https://docs.google.com/document/d/1KI_ryb17ZpL7Gj8xPODtN1oiGF0bEQFfOeD5bT0Olwo/edit

### Tháng 12 — Hạng mục con, tài chính, kho và tích hợp sâu

Tồn kho hiển thị từ sổ phiếu nhưng transaction kiểm số dư theo mã; từng phát hiện phiếu legacy thiếu ID và balance thiếu làm bảng báo có tồn nhưng xuất báo 0. Quy tắc: so ledger–balance–ID–ĐVT, sửa nguyên nhân qua quy trình đối chiếu có duyệt, không bỏ kiểm tồn, không nhập bù giả, không ghi dữ liệu thật trong audit. Nguồn: https://docs.google.com/document/d/1H2Q2TlYDKDne7H9dLAoZ3ZdIniLBVWfV/edit

Danh mục con tập trung theo hạng mục chính; tên/ĐVT/đơn giá hiện hành/tỷ trọng sửa một cây bút từng dòng. Lưu công thức gốc; giá 0 khác chưa có giá. Đổi ĐVT xác nhận, giữ số KL và lịch sử thanh toán; danh mục legacy liên kết đúng ID, không nhân đôi khi có sẵn. Hạng mục con trong phòng chỉ tạo mẫu Khung/Tấm khi hợp lý và lưu danh mục khi xác nhận. Xóa chính/con có xác nhận, Undo/Redo hệ thống; tách liên kết chưa dùng thay vì ẩn dữ liệu. Kiểm nghiệm thu, kéo highlight, danh mục, Excel, báo cáo, và Kho liên quan cùng lúc.

Kho định mức vật lý dựa theo KL chính × hệ số; đội A khung, đội B tấm thì phạm vi áp dụng con được chọn riêng, không cộng công đoạn trùng. Tích tất cả có sẵn mặc định; bỏ tích tất cả là không áp dụng, không phải tất cả. Thanh toán theo đơn giá/ĐVT chuẩn, kỳ thanh toán và khối lượng giao, trạng thái đang/đã làm, ô vàng nhập công thức, không tính 100% chưa thi công. Tỷ trọng chính chỉ dùng cấu hình tổng 100% server-confirmed; chưa nhập hoặc không hợp lệ dùng trạng thái rõ ràng, không tự bịa. Nghiệm thu/Excel/PDF đồng nhất số quy đổi hiển thị và chú thích hover, không thay số gốc.

A18 ngày 27/12: kiểm phạm vi vật tư, báo cáo đúng đội, tỷ trọng chỉ dùng khi nhất quán server; lỗi hai Admin sửa đồng thời yêu cầu parent-local membership CAS và Rules kiểm đúng revision. A19/A20: sao chép từ công trường khác phải tạo ID mới cho hạng mục/danh mục con, remap tỷ trọng và phạm vi định mức, tùy chọn giá mặc định bỏ tích; không copy số liệu thi công, kho, thanh toán; giữ đích đã tồn tại. Các ứng viên mới chỉ được ghi PASS/DEV LIVE theo kết quả thực tế, không tự coi tất cả đã phát hành. Nguồn: https://docs.google.com/document/d/1O2rXeBLsoyTYcz2ugRF8A5nvY6KwhSmM/edit và PR #714 https://github.com/lengochieu1211-sudo/hnl-qltc/pull/714
