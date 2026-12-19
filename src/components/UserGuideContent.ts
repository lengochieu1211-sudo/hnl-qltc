/**
 * HNL QLTC – in-app, read-only user guide.
 * UI labels follow the current shipped controls. Test screenshots use
 * synthetic data; uncaptured topics keep a labelled diagram.
 */
export interface GuideTopic {
  id: string;
  title: string;
  summary: string;
  steps: string[];
  pcEntry?: string;
  mobileEntry?: string;
  pcSteps?: string[];
  mobileSteps?: string[];
  verify?: string[];
  imageCaption?: string;
  mobileNote?: string;
  caution?: string;
  example?: string;
  desktopImage?: string;
  mobileImage?: string;
}
export interface GuideGroup {
  id: string;
  title: string;
  summary: string;
  desktopEntry: string;
  mobileEntry: string;
  topics: GuideTopic[];
}
const T = (id: string, title: string, summary: string, steps: string[], extra: Partial<GuideTopic> = {}): GuideTopic => ({id,title,summary,steps,...extra});
const image = (name: string) => `/user-guide/${name}.webp`;

export const guideGroups: GuideGroup[] = [
  {
    id:'start',title:'Bắt đầu & điều hướng',summary:'Đăng nhập, dự án, khác biệt giao diện PC và điện thoại.',
    desktopEntry:'Trên PC, sử dụng thanh điều hướng dọc phía trái hoặc tiêu đề của không gian làm việc.',
    mobileEntry:'Trên điện thoại, sử dụng thanh điều hướng dưới màn hình; các mục bổ sung nằm trong «Thêm».',
    topics:[
      T('login','Đăng nhập tài khoản Google','Đăng nhập đúng tài khoản được mời vào dự án.',[
        'Mở Web HNL QLTC hoặc ứng dụng, chọn Đăng nhập bằng Google.',
        'Chọn tài khoản Google đã được ADMIN cấp quyền; hoàn tất xác thực trên trang đăng nhập.',
        'Đợi danh sách dự án và dữ liệu đồng bộ xuất hiện rồi mới thực hiện công việc.',
        'Nếu không thấy dự án, kiểm tra đúng email và nhờ ADMIN xác nhận lời mời; không tự tạo dữ liệu thay thế.'
      ],{desktopImage:image('login-desktop'),mobileImage:image('login-mobile'),example:'Tài khoản mới chưa được cấp quyền vẫn có thể đăng nhập nhưng chưa chắc thấy dự án.'}),
      T('projects','Chọn và chuyển dự án','Tránh ghi báo cáo, ảnh hoặc phiếu kho nhầm dự án.',[
        'Mở danh sách dự án từ khu vực tiêu đề/quản lý dự án.',
        'Kiểm tra tên, khu vực và thành viên của dự án trước khi chọn.',
        'Chuyển dự án và đợi dữ liệu dự án đích tải đủ.',
        'Xác nhận lại tên dự án trước khi thêm Defect, quân số, phiếu hoặc ảnh.'
      ],{desktopImage:image("projects-coverage-dev"), imageCaption:"Ảnh chụp danh sách Dự án của tôi với hai công trường mẫu.", caution:'Không nhập dữ liệu vào dự án khác chỉ vì dự án cần dùng chưa hiển thị.'}),
      T('pc-navigation','Điều hướng giao diện PC','Thanh trái, bảng nội dung và cửa sổ chức năng.',[
        'Nhìn thanh điều hướng dọc bên trái, chọn Trang chủ, Mặt bằng, Quân số, Kho hoặc Khối lượng.',
        'Các mục Checklist, Trao đổi, HNL AI (nếu được bật), Cài đặt nằm trong cùng hệ điều hướng.',
        'Trong một mục, dùng tab, bộ lọc, nút Mở/Đóng của đúng bảng chức năng.',
        'Sau khi thao tác trong hộp thoại, bấm Đóng hoặc trở lại; kiểm tra thông báo lưu thành công.'
      ],{desktopImage:image('desktop-modern-pc'),mobileImage:image('mobile'),mobileNote:'Giao diện điện thoại thay thanh trái bằng thanh điều hướng dưới; không cố thu nhỏ PC để tìm nút.'}),
      T('mobile-navigation','Điều hướng trên điện thoại','Thanh dưới, mục Thêm và các cửa sổ dạng tấm.',[
        'Chạm biểu tượng Trang chủ, Mặt bằng, Quân số hoặc Kho ở thanh dưới.',
        'Chạm Thêm để mở Khối lượng, Checklist, Trao đổi, HNL AI hoặc Cài đặt nếu các mục được hiển thị.',
        'Cuộn dọc nội dung; mở từng thẻ/cửa sổ để xem chức năng bên trong.',
        'Sử dụng nút Đóng hoặc thao tác Back của hệ thống để trở về đúng màn hình.'
      ],{mobileImage:image('mobile'),mobileNote:'Không cần bật “Trang web cho máy tính”; nên dùng giao diện di động mặc định.'}),
      T("guide-search","Tìm thao tác trong sổ tay","Tìm theo tên nút hoặc chức năng đang dùng.",[
        "Chọn Máy tính (PC) hoặc Điện thoại để xem đường dẫn cho máy đang dùng.",
        "Gõ tên nút, chẳng hạn «Xuất JSON», «Bảng chỉnh nhanh» hoặc «Chia sẻ báo cáo quân số».",
        "Mở chủ đề khớp ở mục lục. Làm từng bước, đọc phần Kiểm tra sau thao tác trước khi đóng."
      ],{desktopImage:image("guide-search-coverage-dev"), imageCaption:"Ảnh chụp ô tìm trong sổ tay và kết quả cho Bảng chỉnh nhanh.", pcEntry:"Cài đặt → Hướng dẫn sử dụng & Trợ giúp.",
        mobileEntry:"Thêm → Cài đặt → Hướng dẫn sử dụng & Trợ giúp.",
        verify:["Ảnh chụp và sơ đồ có nhãn khác nhau; chưa có ảnh không có nghĩa là tính năng không tồn tại."]}),
      T('sync-status','Đọc trạng thái đồng bộ','Phân biệt dữ liệu mới trên máy và dữ liệu đã có trên Cloud.',[
        'Xem biểu tượng/trạng thái kết nối và thông tin đồng bộ hiện trên giao diện.',
        'Nếu đang offline, giữ ứng dụng và dữ liệu cục bộ; không coi dữ liệu là đã xuất hiện ở thiết bị khác.',
        'Khi có mạng, mở Trung tâm đồng bộ trong Cài đặt để đối chiếu trạng thái và hàng đợi.',
        'Đăng nhập thiết bị khác để kiểm tra dữ liệu/ảnh thật sau khi đồng bộ hoàn tất.'
      ],{desktopImage:image("sync-status-coverage-dev"), imageCaption:"Ảnh chụp cảnh báo ngoại tuyến và hai thay đổi mẫu đang chờ Firestore.", caution:'Không đóng ứng dụng hoặc xóa bộ nhớ khi còn tác vụ chờ.'})
    ]
  },
  {
    id:'home',title:'Trang chủ & thông báo',summary:'Tổng quan tiến độ, nhắc hạn và truy cập nhanh.',
    desktopEntry:'Chọn Trang chủ ở thanh điều hướng trái.',
    mobileEntry:'Chạm Trang chủ tại thanh dưới cùng.',
    topics:[
      T('dashboard','Đọc bảng tổng quan','Nắm tình hình dự án và số liệu cần xử lý.',[
        'Xác nhận đang ở đúng dự án, thời điểm và phạm vi dữ liệu.',
        'Đọc các chỉ số tiến độ, Defect, quân số hoặc kho nếu được hiển thị.',
        'Chạm/bấm vào thẻ tổng quan hoặc lối tắt để mở phân hệ gốc.',
        'Đối chiếu số liệu chi tiết tại phân hệ trước khi dùng cho nghiệm thu hoặc báo cáo.'
      ],{desktopImage:image("dashboard-coverage-dev"), imageCaption:"Tổng quan công trường trên DEV với hai dự án mẫu."}),
      T('notifications','Trung tâm thông báo','Theo dõi cập nhật tiến độ, việc cần làm và Defect.',[
        'Mở Trung tâm thông báo từ biểu tượng hoặc khu vực thông báo.',
        'Chọn nhóm/thẻ thông báo và dùng bộ lọc để tìm nội dung liên quan.',
        'Mở mục nguồn để xem thông tin chi tiết, tình trạng và thời hạn.',
        'Sau khi xử lý, quay về kiểm tra thông báo có cập nhật đúng hay không.'
      ],{desktopImage:image('pc-notification-center-live-buttons')}),
      T('deadlines','Cảnh báo công việc đến hạn','Đọc thời hạn và chuyển đến đúng bản ghi.',[
        'Xác định ngày đến hạn, trạng thái và căn/tầng/đội liên quan.',
        'Mở bản ghi gốc để kiểm tra tình trạng thực tế và người phụ trách.',
        'Nếu có quyền, cập nhật tiến độ/ghi chú đúng phạm vi cho phép.',
        'Đối chiếu cảnh báo sau đồng bộ; không chỉ dựa vào số tổng quan.'
      ],{desktopImage:image("deadlines-coverage-dev"), imageCaption:"Thông báo nổi về đến hạn trên hạng mục mẫu. Chưa cập nhật trạng thái công việc."}),
      T('shortcuts','Truy cập nhanh đúng phân hệ','Đi thẳng đến dữ liệu cần thao tác.',[
        'Từ Trang chủ, chọn lối tắt hoặc mở trực tiếp mục tương ứng ở menu.',
        'Kiểm tra bộ lọc dự án/khu/tầng đã áp dụng trước đó.',
        'Chọn bản ghi cần xem, thao tác hoặc xuất báo cáo.',
        'Dùng quay lại để không đánh mất vị trí đang làm việc.'
      ],{desktopImage:image("shortcuts-coverage-dev"), imageCaption:"Ảnh chụp vùng Cảnh báo và thao tác nhanh ở Trang chủ."})
    ]
  },
  {
    id:'floorplan',title:'Mặt bằng, căn & Defect',summary:'Mặt bằng PDF/ảnh, tầng/căn, điểm lỗi, ảnh và nghiệm thu.',
    desktopEntry:'Chọn Mặt bằng trên thanh điều hướng trái.',
    mobileEntry:'Chạm Mặt bằng ở thanh điều hướng dưới.',
    topics:[
      T("floor-list","Chọn đúng khu, tầng và căn","Xác nhận đúng vị trí trước khi xem hoặc chấm điểm trên mặt bằng.",[
        "Kiểm tra tên công trình ở đầu màn hình.",
        "Mở bộ lọc khu/khối. Tên bộ lọc có thể là Xưởng theo cấu hình dự án; bỏ chọn «Tất cả» nếu chỉ cần một khu.",
        "Chọn tầng trong khu vừa lọc, chờ bản vẽ hiển thị. Nếu cần, mở danh sách căn và chọn đúng mã căn.",
        "Khi đổi khu, kiểm tra lại tầng và căn đang chọn trước khi ghi dữ liệu."
      ],{mobileImage:image('floor-list-guide3-393x852'), imageCaption:"Ảnh chụp Mặt bằng trên khung điện thoại mô phỏng, với bản vẽ và tầng mẫu.", verify:["Tên khu và tên tầng đúng với bản vẽ.","Bản vẽ đã tải; vị trí căn khớp hồ sơ trước khi thêm Defect."],
        caution:"Hai khu có thể cùng tên Tầng 1. Đừng chỉ dựa vào tên tầng."}),
      T('floor-upload','Thêm hoặc thay mặt bằng','Quản lý bản vẽ đúng quyền và không mất liên kết.',[
        'Mở phần quản lý mặt bằng của tầng.',
        'Nếu được cấp quyền, chọn chức năng thêm/thay và chọn ảnh/PDF nguồn.',
        'Kiểm tra bản xem trước, hướng xoay và mức độ rõ chữ trước khi lưu.',
        'Sau khi đồng bộ, mở lại trên một thiết bị khác để xác nhận ảnh đã tải thật.'
      ],{desktopImage:image("floor-upload-coverage-dev"), imageCaption:"Ảnh chụp giao diện máy tính trên DEV với dữ liệu mẫu.", caution:'EDITOR/VIEWER không được tự vượt quyền quản lý mặt bằng; không xóa ảnh cũ trước khi bản mới được xác minh.'}),
      T('floor-zoom','Thu phóng và di chuyển bản vẽ','Xem đúng vị trí, tránh đánh dấu lệch.',[
        'Chọn mặt bằng rồi phóng lớn khu vực cần kiểm tra.',
        'Dùng chuột/cuộn hoặc thao tác hai ngón trên điện thoại để phóng/thu phù hợp.',
        'Di chuyển đến đúng căn, quan sát góc và tỷ lệ hiện tại.',
        'Trước khi thêm điểm, kiểm tra lại vị trí của nó sau thao tác zoom.'
      ],{desktopImage:image("floor-zoom-coverage-dev"), imageCaption:"Ảnh chụp giao diện máy tính trên DEV với dữ liệu mẫu.", mobileNote:'Trên điện thoại dùng hai ngón để phóng/thu; hạn chế chạm nhầm vào điểm Defect khi đang kéo bản vẽ.'}),
      T("map-layers","Sắp lớp vùng Highlight","Đổi vùng nằm trên khi bản vẽ có nhiều vùng chồng nhau.",[
        "Ở Mặt bằng thi công, mở đúng tầng và dùng nút Lớp trên bản vẽ.",
        "Khi có nhiều vùng trùng vị trí, chọn đúng vùng và hạng mục. Dùng Đưa lên một lớp hoặc Đưa xuống một lớp; có thể đưa lên trên cùng hoặc xuống dưới cùng.",
        "Đối chiếu vùng ưu tiên hiển thị. Việc sắp lớp không thay đổi số lượng, nghiệm thu hay thứ tự căn/phòng trong bảng."
      ],{desktopImage:image("map-layers-coverage-dev"), imageCaption:"Ảnh chụp giao diện máy tính trên DEV với dữ liệu mẫu.", "verify":["Quan sát lại vùng chồng lấn sau lưu và mở lại cùng tầng."],"caution":"Không dùng chức năng sắp lớp để sửa tên tầng, đổi hạng mục hoặc thay số liệu."}),
      T('room-create','Quản lý căn hoặc khu vực','Danh sách căn, ID và trạng thái theo tầng.',[
        'Mở danh sách căn của mặt bằng đang chọn.',
        'Tìm căn bằng mã/tên; kiểm tra thuộc đúng khu và tầng.',
        'Để đặt căn mới, bấm Tạo căn mới trước, sau đó chọn vị trí trên bản vẽ. Bấm Hủy đặt căn nếu không muốn tiếp tục.',
        'Kiểm tra ID liên kết, hạng mục và dữ liệu Defect/Checklist sau khi lưu.'
      ],{desktopImage:image('room-create-guide3-1280x800'), mobileImage:image('room-create-guide3-393x852'), imageCaption:"Ảnh chụp chế độ đặt căn trên bản vẽ mẫu, chưa chọn vị trí và chưa lưu.", caution:'Không xóa hoặc tạo lại căn để sửa tên; điều đó có thể ảnh hưởng liên kết lịch sử.'}),
      T("room-quantity-formulas","Công thức và đơn vị khối lượng căn/phòng","Nhập và kiểm tra riêng hạng mục chính, hạng mục con.",[
        "Mở đúng Căn / Phòng trên Mặt bằng thi công và xác định hạng mục chính, công đoạn cần nhập.",
        "Nhập số hoặc công thức vào ô khối lượng có hỗ trợ, ví dụ 12*5+8. Kiểm tra kết quả và đơn vị ở đúng dòng.",
        "Nếu dùng Đo vẽ khối lượng hoặc tự tính theo vùng tổng, kiểm tra vùng nguồn và đơn vị trước khi áp dụng. Không dùng kết quả diện tích cho dòng có đơn vị khác nếu chưa có hệ số phù hợp.",
        "Lưu rồi mở lại chính căn để đối chiếu công thức nếu có, số quy đổi và ĐVT của cả hạng mục chính và công đoạn."
      ],{desktopImage:image("room-quantity-formulas-coverage-dev"), imageCaption:"Ảnh chụp giao diện máy tính trên DEV với dữ liệu mẫu.", "example":"12*5+8 cho kết quả 68. Với hạng mục đo m², 68 m² không đồng nghĩa với 68 bộ.","caution":"Đừng sửa ô công thức thành số nếu còn cần giữ cách tính; các dòng không có quyền hoặc đã chốt có thể không chỉnh trực tiếp."}),
      T("room-main-category-correction","Đổi hạng mục chính của căn/phòng","Sửa phân loại mà không vô tình tính khối lượng hai lần.",[
        "Kiểm tra căn, hạng mục chính đang ghi khối lượng và hạng mục chính muốn chuyển sang.",
        "Trong Bảng chỉnh nhanh Căn / Phòng, nếu cột Hạng mục chính cho sửa, chọn mục mới. Đối chiếu đơn vị và công thức trước khi xác nhận.",
        "Đọc cảnh báo nếu mục đích đã có số liệu hoặc khác đơn vị. Dừng nếu không xác định được sẽ giữ giá trị nào.",
        "Sau khi lưu và đồng bộ, mở lại căn và kiểm tra tổng ở cả hạng mục cũ lẫn mới."
      ],{desktopImage:image("room-main-category-correction-coverage-dev"), imageCaption:"Ảnh chụp giao diện máy tính trên DEV với dữ liệu mẫu.", "verify":["Sau khi lưu, đối chiếu cả hai hạng mục trong Khối lượng: số ở mục cũ đã giảm đúng và mục mới đã nhận đúng."],"caution":"Không đánh dấu hoàn tất nếu tổng cũ còn hiện. Đừng nhập thêm khối lượng bù để che số trùng; lưu mã căn để quản trị kiểm tra."}),
      T('defect-create','Tạo Defect tại căn','Ghi lỗi, vị trí, người phụ trách và thời hạn.',[
        'Chọn đúng tầng/căn hoặc vị trí trên mặt bằng và mở chức năng thêm Defect.',
        'Nhập nhóm lỗi, nội dung ngắn gọn, tình trạng và thời hạn khi có.',
        'Đính kèm ảnh hiện trạng rõ vị trí; kiểm tra ảnh trước khi lưu.',
        'Lưu bản ghi, kiểm tra có trong danh sách Defect rồi đối chiếu trên thiết bị khác.'
      ],{desktopImage:image("defect-create-coverage-dev"), imageCaption:"Ảnh chụp giao diện máy tính trên DEV với dữ liệu mẫu.", example:'Ví dụ: Trần thạch cao phòng A-101 – thiếu vít, kèm ảnh chụp rõ khu vực.'}),
      T('defect-update','Cập nhật và nghiệm thu Defect','Giữ lịch sử, ảnh và đúng tiến độ công việc.',[
        'Mở Defect từ danh sách hoặc dấu trên mặt bằng.',
        'Đọc trạng thái hiện có, lịch sử và các ảnh đính kèm.',
        'Chỉnh đúng trường được phân quyền; bổ sung ảnh hoàn thành nếu cần.',
        'Lưu, kiểm tra trạng thái/ngày hạn và xác nhận trên tài khoản khác.'
      ],{desktopImage:image("defect-update-coverage-dev"), imageCaption:"Ảnh chụp các nút trạng thái, nghiệm thu và lưu trong Defect mẫu.", caution:'Khi nhiều người cùng sửa, cần kiểm tra giá trị mới nhất; không ghi đè trạng thái vừa được người khác cập nhật.'}),
      T("defect-date-vs-state","Phân biệt Defect mới và Defect chưa xử lý","Nhìn ngày tạo và tình trạng xử lý riêng.",[
        "Mở Mặt bằng Defect và kiểm tra đúng tầng, căn và ngày tạo.",
        "Dấu mới chỉ phản ánh Defect được tạo trong ngày. Đọc cột trạng thái để biết lỗi còn chưa xử lý hay đã nghiệm thu.",
        "Đổi kiểu hiển thị nếu cần so sánh nhiều lỗi; mở một dòng để xem chi tiết. Kiểu hiển thị Căn / Phòng và Defect có thể được lưu riêng."
      ],{desktopImage:image("defect-date-vs-state-coverage-dev"), imageCaption:"Ảnh chụp giao diện máy tính trên DEV với dữ liệu mẫu.", "verify":["Một lỗi tạo hôm qua có thể không còn dấu mới nhưng vẫn chưa xử lý."]}),
      T('defect-photo','Ảnh Defect và đồng bộ Cloud','Ảnh phải tải được ở thiết bị khác, không chỉ thấy thumbnail cục bộ.',[
        'Mở Defect, chọn Thêm ảnh từ máy ảnh/thư viện.',
        'Chờ ảnh hoàn tất quá trình tải và lưu metadata liên kết.',
        'Đóng/mở lại Defect, thử ảnh toàn kích thước.',
        'Đăng nhập tài khoản thứ hai trên thiết bị khác để kiểm tra file ảnh thật.'
      ],{desktopImage:image("defect-photo-coverage-dev"), imageCaption:"Ảnh chụp khu vực Ảnh trước và Ảnh sau trong Defect mẫu.", caution:'Không xóa ảnh Cloud hoặc bản gốc nếu chưa có kiểm tra tham chiếu, size và checksum.'}),
      T('floor-export','Xuất bản vẽ, Defect và báo cáo','Kiểm tra phạm vi xuất và ảnh kèm theo.',[
        'Mở chức năng xuất báo cáo/đánh dấu trên mặt bằng tương ứng.',
        'Chọn phạm vi tầng/căn, loại báo cáo và điều kiện lọc.',
        'Xem trước bố cục, chú giải và vị trí marker tránh che số phòng.',
        'Xuất PDF/Excel, mở tệp để kiểm tra tên, số liệu và ảnh đã có.'
      ],{desktopImage:image("floor-export-coverage-dev"), imageCaption:"Ảnh chụp giao diện máy tính trên DEV với dữ liệu mẫu."})
    ]
  },
  {
    id:'crew',title:'Quân số & nhật ký thi công',summary:'Ghi nhận nhân lực, ảnh hiện trường, nhật ký và báo cáo.',
    desktopEntry:'Chọn Quân số ở thanh điều hướng trái.',
    mobileEntry:'Chạm Quân số ở thanh dưới.',
    topics:[
      T("crew-daily","Ghi nhận quân số theo ngày và ca","Nhập số người thực tế theo đội, vị trí và ca.",[
        "Mở Quân số, chọn ngày báo cáo rồi bấm Ghi nhận quân số.",
        "Chọn đội, khu/tầng và hạng mục. Điền nhiệm vụ hoặc công đoạn thực hiện theo đúng vị trí.",
        "Nhập số người vào các ca Sáng, Chiều, Tối theo thực tế; chỉ điền ghi chú và ảnh khi cần.",
        "Lưu, rồi mở lại đúng dòng của ngày và đội để kiểm tra."
      ],{desktopImage:image('crew-daily-guide2-1280x800'), mobileImage:image('crew-daily-guide2-393x852'), imageCaption:"Ảnh chụp màn Ghi Nhận Quân Số Mới với đội và số liệu mẫu.", verify:["Đúng ngày, đội và vị trí.","Các ô ca khớp với nhật ký hiện trường; tổng ca không phải số người duy nhất."],
        example:"Đội A: 5 người ca sáng và 5 người ca chiều có thể là cùng 5 người."}),
      T('crew-photos','Gắn ảnh nhật ký hiện trường','Minh chứng thực tế theo đúng bản ghi.',[
        'Mở mục quân số/nhật ký phù hợp.',
        'Chọn ảnh hiện trường, kiểm tra ngày, góc chụp và nội dung.',
        'Lưu và theo dõi đồng bộ đến khi ảnh không còn trong hàng chờ.',
        'Đăng nhập thiết bị khác để thử xem ảnh gốc.'
      ],{desktopImage:image("crew-photos-coverage-dev"), imageCaption:"Ảnh chụp giao diện máy tính trên DEV với dữ liệu mẫu."}),
      T('crew-history','Lịch sử nhật ký','Tra lại ngày, tầng và nội dung cũ.',[
        'Mở lịch sử nhật ký thi công và chọn mốc thời gian cần tìm.',
        'Lọc theo tầng/đội, đối chiếu nhật ký với báo cáo thực tế.',
        'Mở bản ghi để xem ảnh và thông tin chi tiết.',
        'Nếu chỉnh sửa bản ghi cũ, kiểm tra quyền và lịch sử thay đổi.'
      ],{desktopImage:image("crew-history-coverage-dev"), imageCaption:"Ảnh chụp giao diện máy tính trên DEV với dữ liệu mẫu."}),
      T("crew-copy","Sao chép quân số sang ngày khác","Kiểm tra ngày nguồn và ngày đích trước khi xác nhận.",[
        "Đọc ngày đang mở; đó là ngày nguồn. Chọn ngày đích trong cửa sổ sao chép.",
        "Kiểm tra phạm vi bản ghi và cảnh báo nếu ngày đích đã có dữ liệu.",
        "Chỉ xác nhận sau khi đối chiếu ngày, đội và nội dung cần sao chép.",
        "Mở ngày đích để đối chiếu từng đội và ca."
      ],{desktopImage:image("crew-copy-coverage-dev"), imageCaption:"Ảnh chụp giao diện máy tính trên DEV với dữ liệu mẫu.", pcEntry:"Quân số → Sao chép quân số.",
        mobileEntry:"Quân số → Sao chép.",
        caution:"Nếu chọn sao chép đè cả ngày, bản ghi ngày đích có thể bị thay. Kiểm tra ngày đích trước."}),
      T("crew-report","Xuất hoặc chia sẻ báo cáo quân số","Lọc đúng phạm vi và xem trước trước khi gửi.",[
        "Chọn Ngày hoặc Khoảng ngày, rồi kiểm tra công trình và đội được chọn.",
        "Mở bảng xem trước; đối chiếu ngày, đội, tên tầng và số người từng ca.",
        "Chọn Nội dung, Ảnh hoặc Excel. Nếu dùng Excel, chọn Tải Excel hoặc Chia sẻ Excel.",
        "Mở tệp đã tải để kiểm tra trước khi gửi."
      ],{pcEntry:"Quân số → Chia sẻ báo cáo quân số.",
        mobileEntry:"Quân số → Chia sẻ.",
        desktopImage:image('crew-share-1280x800'),
        mobileImage:image('crew-share-393x852'),
        verify:["Tệp mở được và đúng khoảng ngày, đúng đội.","Nếu chỉ sửa số liệu, dùng màn Quân số hoặc Quản lý dữ liệu, không sửa trong bảng xem trước báo cáo."]})
    ]
  },
  {
    id:'warehouse',title:'Kho vật tư & phiếu',summary:'Danh mục, nhập/xuất, tồn kho, yêu cầu và thùng rác phiếu.',
    desktopEntry:'Chọn Kho ở thanh điều hướng bên trái.',
    mobileEntry:'Chạm Kho ở thanh điều hướng dưới.',
    topics:[
      T("stock-catalog","Tra danh mục vật tư và thiết bị","Xem đúng nhóm, đơn vị và số liệu trước khi lập phiếu.",[
        "Chọn Vật tư hoặc Thiết bị trong danh mục.",
        "Gõ tên để lọc. Mở dòng cần xem và so sánh tên, đơn vị, nhóm với chứng từ.",
        "Dùng số liệu ở cột nhập, xuất và tồn để đối chiếu; chuyển Nhật ký nhập/xuất nếu cần xem mã phiếu."
      ],{pcEntry:"Kho → Danh mục kho.",
        mobileEntry:"Kho → Danh mục.",
        desktopImage:image('catalog-click-1280x800'),
        mobileImage:image('catalog-click-393x852'),
        verify:["Không nhầm cùng tên nhưng khác vật tư/thiết bị hoặc khác đơn vị."]}),
      T("stock-in","Tạo phiếu nhập kho","Ghi nhận từ chứng từ nhập, không dùng màn Đặt hàng.",[
        "Ở Kho, bấm Nhập kho; chọn Vật tư hoặc Thiết bị, rồi chọn mặt hàng.",
        "Kiểm tra đơn vị tính, nhập số lượng, ngày, người/nguồn giao và ghi chú theo chứng từ.",
        "Lưu một lần, rồi vào Nhật ký nhập/xuất tìm mã phiếu vừa tạo.",
        "Mở phiếu và so lại mặt hàng, đơn vị và số lượng với chứng từ."
      ],{desktopImage:image("stock-in-coverage-dev"), imageCaption:"Ảnh chụp giao diện máy tính trên DEV với dữ liệu mẫu.", verify:["Phiếu thuộc đúng công trình, đúng loại Nhập và đúng số lượng."],
        caution:"Nếu ứng dụng còn báo chờ hoặc mất mạng, tìm phiếu vừa lưu trước khi nhập lại."}),
      T("stock-out","Tạo phiếu xuất kho","Ghi mặt hàng xuất cho đúng đội và mục đích.",[
        "Ở Kho, bấm Xuất kho; chọn Vật tư hoặc Thiết bị và đúng dòng hàng.",
        "Nhập số lượng, ngày và người nhận. Chọn mục đích và liên kết khu/tầng/đội nếu biểu mẫu yêu cầu.",
        "So đơn vị với phiếu gốc; kiểm tra số tồn khả dụng trước khi lưu.",
        "Tìm lại mã phiếu trong Nhật ký nhập/xuất và đối chiếu số tồn sau khi lưu."
      ],{desktopImage:image("stock-out-coverage-dev"), imageCaption:"Ảnh chụp giao diện máy tính trên DEV với dữ liệu mẫu.", verify:["Đúng đơn vị, người nhận và mục đích.","Tồn thay đổi theo số lượng trên phiếu đã lưu."],
        caution:"Không nhập lại phiếu nếu đang chờ đồng bộ; tra Nhật ký trước."}),
      T("stock-quick-edit","Sửa nhiều phiếu trong Bảng chỉnh nhanh","Chọn đúng loại phiếu, xem dòng thay đổi và xác nhận trước khi lưu.",[
        "Chọn tab Nhập kho hoặc Xuất kho. Kiểm tra số dòng và bộ lọc.",
        "Chỉnh các ô được phép. Cột Tên hiện tại chỉ để xem; lấy mã phiếu làm mốc đối chiếu.",
        "Bấm Lưu thay đổi. Nếu có hộp xác nhận, đọc lại số dòng và bấm Đồng ý khi đúng.",
        "Trở lại Nhật ký và đối chiếu từng mã phiếu sau khi cập nhật."
      ],{pcEntry:"Kho → Quản lý dữ liệu → Bảng chỉnh nhanh.",
        mobileEntry:"Kho → Quản lý dữ liệu → Bảng chỉnh nhanh. Vuốt ngang trong bảng để xem Tên hiện tại, ĐVT và Số lượng.",
        verify:["Mã phiếu, loại phiếu và đơn vị sau lưu đúng với phần đã duyệt."],
        desktopImage:image('warehouse-quick-edit-1280x800'), mobileImage:image('warehouse-quick-edit-393x852'),
        imageCaption:"Ảnh chụp Bảng chỉnh nhanh trên bản DEV với dữ liệu mẫu. Ảnh điện thoại dùng khung màn hình mô phỏng.",
        caution:"Không xóa hàng loạt khi bộ lọc đang ẩn các dòng đã chọn."}),
      T("stock-journal-views","Đổi cách xem Nhật ký nhập xuất kho","So sánh nhanh phiếu bằng Danh sách hoặc Chi tiết.",[
        "Trong Nhật ký nhập xuất kho, chọn Danh sách hoặc Chi tiết ở phần Hiển thị.",
        "Lọc ngày, Nhập kho/Xuất kho và loại Vật tư/Thiết bị. Dùng mã phiếu để mở đúng chứng từ.",
        "Trên điện thoại, cuộn ngang bảng Chi tiết để xem ĐVT, vị trí và các cột còn lại; xem số trang đang lọc trước khi chọn hàng loạt."
      ],{mobileImage:image("stock-journal-views-coverage-dev"), imageCaption:"Ảnh chụp khung điện thoại mô phỏng trên DEV với dữ liệu mẫu.", "verify":["Cùng mã phiếu và số lượng phải khớp ở hai chế độ."],"caution":"Đổi tên hiển thị trong danh mục không phải tạo mã hàng hoặc mã phiếu mới; không sửa ĐVT trên phiếu để tự quy đổi."}),
      T("stock-balance","Đối chiếu tồn kho và định mức","Phân biệt số tồn thực tế và nhu cầu theo định mức.",[
        "Kho → Tồn kho hoặc Danh mục; kiểm tra cùng mặt hàng và cùng đơn vị.",
        "Đối chiếu tổng nhập, tổng xuất và phiếu điều chỉnh hoặc khôi phục đã xác nhận.",
        "Nếu chứng từ còn đơn vị cũ thì xem riêng từng đơn vị. Chỉ quy đổi khi có hệ số đã được xác nhận.",
        "Nếu vẫn lệch, ghi lại mã phiếu, thời điểm và trạng thái đồng bộ trước khi báo người quản trị."
      ],{mobileImage:image("stock-balance-coverage-dev"), imageCaption:"Ảnh chụp khung điện thoại mô phỏng trên DEV với dữ liệu mẫu.", example:"Định mức 100 tấm không phải 100 hộp. Khi chưa xác nhận số tấm mỗi hộp, giữ hai đơn vị riêng.",
        caution:"Không chỉnh trực tiếp số dư để che phiếu thiếu hoặc sai chứng từ."}),
      T("stock-request","Đặt hàng và nhu cầu vật tư","Bản nháp đặt hàng không phải phiếu nhập/xuất kho.",[
        "Ở Kho, mở Đặt hàng nếu nút này được hiển thị và chọn tab vật tư hoặc thiết bị.",
        "Kiểm tên, đơn vị và lượng dự kiến; nếu nhập khối lượng theo đơn vị, kiểm riêng cột kg.",
        "Xem trạng thái bản nháp và kết quả đồng bộ trước khi chia sẻ hoặc xuất.",
        "Khi hàng thực tế về, lập phiếu Nhập kho riêng theo chứng từ."
      ],{desktopImage:image('stock-request-guide2-1280x800'), mobileImage:image('stock-request-guide2-393x852'), imageCaption:"Ảnh chụp Đặt hàng vật tư / thiết bị. Đây là bản lập đơn, không phải phiếu nhập kho.", verify:["Đổi bản nháp đặt hàng không tự làm tăng hoặc giảm số tồn."]}),
      T('stock-export','Xuất/chia sẻ phiếu kho','Tải Excel/PDF đúng biểu mẫu.',[
        'Mở phiếu hoặc danh sách phiếu và chọn thao tác Xuất/Chia sẻ.',
        'Chọn định dạng PDF, Excel hoặc ảnh nếu màn hình cung cấp.',
        'Kiểm tra các tùy chọn phạm vi, loại phiếu và định dạng số.',
        'Mở tệp đã xuất để kiểm tra số chứng từ, hàng/cột và số liệu.'
      ],{desktopImage:image('voucher-export-1280x800'),mobileImage:image('voucher-export-393x852')}),
      T('stock-restore','Khôi phục phiếu đã xóa','Khôi phục từ thùng rác và kiểm tra tồn.',[
        'Mở Cài đặt → Thùng rác → Phiếu nhập/xuất kho bằng tài khoản quản trị.',
        'Lọc/tìm đúng số phiếu; xem ngày và các dòng vật tư.',
        'Chọn khôi phục khi được phân quyền, kiểm tra thông báo.',
        'Đối chiếu số lượng, trạng thái và tồn kho sau khi khôi phục.'
      ],{mobileImage:image("stock-restore-coverage-dev"), imageCaption:"Ảnh chụp phạm vi Phiếu nhập/xuất kho và nút Khôi phục của phiếu mẫu.", caution:'Không xóa vĩnh viễn phiếu để giải quyết số dư chưa khớp; cần bảo toàn chứng từ.'}),
      T('stock-paper','In mẫu phiếu và chứng từ','Xem trước bố cục chứng từ.',[
        'Mở phiếu cần in và xem trước khổ giấy.',
        'Kiểm tra thông tin đơn vị, bảng vật tư, người giao/nhận.',
        'Chọn xuất/in khi các trường quan trọng đã đủ.',
        'So sánh bản in với dữ liệu trong danh sách phiếu.'
      ],{desktopImage:image('voucher-paper-1280x800'),mobileImage:image('voucher-paper-393x852')})
    ]
  },
  {
    id:'volume',title:'Khối lượng & định mức',summary:'Khối lượng công việc, chỉnh nhanh, Excel và vật tư dự tính.',
    desktopEntry:'Chọn Khối lượng trong thanh trái.',
    mobileEntry:'Mở Thêm ở thanh dưới rồi chọn Khối lượng.',
    topics:[
      T('volume-list','Danh sách khối lượng','Theo dõi hạng mục, tầng, đơn vị và giá trị.',[
        'Chọn dự án/khu/tầng và mở danh sách Khối lượng.',
        'Kiểm tra tên hạng mục, nhóm việc, đơn vị đo và số lượng.',
        'Dùng bộ lọc/sắp xếp để so sánh các dòng liên quan.',
        'Đối chiếu báo cáo với dòng nguồn trước khi quyết định khối lượng nghiệm thu.'
      ],{mobileImage:image('volume-list-guide2-393x852'), imageCaption:"Ảnh chụp dạng Thẻ ở Khối lượng thi công trên màn hình điện thoại mô phỏng."}),
      T("volume-team-detail","Xem và xuất khối lượng theo đội","Đọc đúng số theo đội và kiểm tra phạm vi tệp xuất riêng.",[
        "Trong Khối lượng thi công, mục Hiển thị có Thẻ, Danh sách và Chi tiết. Chọn kiểu phù hợp rồi bấm Xem chi tiết ở hạng mục cần kiểm tra.",
        "Trong cửa sổ chi tiết, lọc Khu/Khối, Tầng, Căn / Phòng và Đội. Chọn Tất cả đội nếu muốn xem toàn bộ.",
        "Trước khi xuất PDF/Excel, kiểm riêng Phạm vi & bộ lọc báo cáo. Không suy ra đội đang xem trong cửa sổ chi tiết sẽ được giữ trong tệp. Mở tệp và đối chiếu với một căn, đội và đơn vị đã biết."
      ],{desktopImage:image("volume-team-detail-coverage-dev"), imageCaption:"Ảnh chụp giao diện máy tính trên DEV với dữ liệu mẫu.", "verify":["Đối chiếu một căn, đội, số lượng và ĐVT trên màn hình với tệp đã xuất."],"caution":"Web PROD chưa có bản đồng nhất PDF/Excel theo đội của DEV. Không dùng tổng toàn dự án làm số riêng cho đội."}),
      T('volume-edit','Thêm/sửa khối lượng công việc','Giữ liên kết ID tầng và hạng mục.',[
        'Mở dòng hoặc chức năng thêm khối lượng.',
        'Chọn hạng mục, tầng/khu và nhập thông số hoặc khối lượng.',
        'Kiểm tra đơn vị, công thức và các liên kết liên quan.',
        'Lưu, mở lại dòng để xác nhận ID tầng không đổi khi chỉ sửa ô khác.'
      ],{desktopImage:image("volume-edit-coverage-dev"), imageCaption:"Ảnh chụp giao diện máy tính trên DEV với dữ liệu mẫu.", caution:'Nếu các khu có tên tầng giống nhau, cần xác nhận đúng Khu/Khối trước khi lưu.'}),
      T("quick-edit","Bảng chỉnh nhanh khối lượng","Sửa nhiều dòng theo đúng tầng, hạng mục và đơn vị.",[
        "Kiểm tra bộ lọc tầng, khu hoặc phạm vi đang dùng.",
        "Nhìn bậc hạng mục chính/con trước khi chỉnh; đọc đơn vị ở đúng hàng.",
        "Chỉ đổi những ô cần thiết. Xem dòng đã sửa trước khi bấm Lưu thay đổi và đọc hộp xác nhận.",
        "Quay lại Khối lượng để đối chiếu lại hàng và đơn vị ở đúng tầng."
      ],{desktopImage:image("quick-edit-coverage-dev"), imageCaption:"Ảnh chụp giao diện máy tính trên DEV với dữ liệu mẫu.", pcEntry:"Khối lượng → Quản lý dữ liệu → Bảng chỉnh nhanh.",
        mobileEntry:"Thêm → Khối lượng → Quản lý dữ liệu → Bảng chỉnh nhanh.",
        mobileNote:"Có thể cuộn ngang bảng; đừng nhập lệch cột ĐVT và khối lượng.",
        verify:["Chỉnh đúng hạng mục chính/con, không đổi phạm vi do bộ lọc."]}),
      T("excel-io","Nhập/xuất Excel khối lượng","Phân biệt file báo cáo và file dùng để chỉnh sửa rồi nhập lại.",[
        "Trong Khối lượng, dùng Xuất hạng mục để chỉnh sửa nếu cần nhập lại. File báo cáo không thay mẫu nhập.",
        "Giữ các cột mã nhận diện, tầng và đơn vị khi chỉnh Excel. Không điền số nếu chưa rõ dấu thập phân.",
        "Khi nhập lại, đọc màn xem trước: dòng thêm, dòng sửa và dòng có xung đột.",
        "Xác nhận sau khi đối chiếu phạm vi, rồi mở lại một vài hàng đại diện để kiểm."
      ],{desktopImage:image("excel-io-coverage-dev"), imageCaption:"Ảnh chụp giao diện máy tính trên DEV với dữ liệu mẫu.", caution:"Đừng sửa hoặc bỏ cột mã nhận diện để ghép theo tên khi nhiều tầng/hạng mục giống nhau."}),
      T('norms','Định mức vật tư','Dùng định mức theo hạng mục và phiên bản.',[
        'Mở Kho → Thiết lập. Cũng có thể mở Kho → Danh mục kho (điện thoại: Danh mục) → Thiết lập vật tư.',
        'Chọn hạng mục và định mức tương ứng, đối chiếu đơn vị.',
        'Thay đổi định mức khi được phân quyền và hiểu ảnh hưởng vật tư dự tính.',
        'Kiểm tra nhu cầu vật tư cập nhật và các dòng vừa thay đổi.'
      ],{desktopImage:image("norms-coverage-dev"), imageCaption:"Ảnh chụp giao diện máy tính trên DEV với dữ liệu mẫu."}),
      T('material-need','Tính nhu cầu vật tư','Từ khối lượng sang nhu cầu mua/cấp vật tư.',[
        'Trong Kho, mở Gợi ý vật tư tổng hợp → Nhu cầu theo phạm vi.',
        'Chọn phạm vi dự án/khu/tầng/hạng mục.',
        'Kiểm tra định mức, hệ số và kết quả tổng hợp.',
        'Xuất hoặc chuyển danh sách nhu cầu sau khi đối chiếu kho và dữ liệu nguồn.'
      ],{desktopImage:image("material-need-coverage-dev"), imageCaption:"Ảnh chụp giao diện máy tính trên DEV với dữ liệu mẫu."})
    ]
  },
  {
    id:'checklist',title:'Checklist & tiến độ',summary:'Kiểm tra công việc, trạng thái và lịch sử theo tầng/căn.',
    desktopEntry:'Chọn Checklist ở thanh điều hướng trái (nếu tài khoản có mục này).',
    mobileEntry:'Chạm Thêm rồi chọn Checklist (nếu được hiển thị).',
    topics:[
      T('checklist-list','Mở checklist theo tầng/căn','Kiểm đúng vị trí thi công.',[
        'Chọn dự án, tầng và căn cần kiểm tra.',
        'Mở bảng Checklist, xác định hạng mục theo yêu cầu nghiệm thu.',
        'Kiểm tra trạng thái từng dòng và ghi chú hiện trường.',
        'Nếu chưa thấy checklist, kiểm tra quyền và bộ lọc trước khi tạo mới.'
      ],{desktopImage:image("checklist-list-coverage-dev"), imageCaption:"Ảnh chụp giao diện máy tính trên DEV với dữ liệu mẫu."}),
      T('checklist-update','Cập nhật trạng thái kiểm tra','Đúng hạng mục, đúng quyền người thực hiện.',[
        'Mở dòng checklist, đọc tiêu chí và trạng thái cũ.',
        'Đối chiếu thực tế rồi đánh dấu trạng thái phù hợp.',
        'Bổ sung ghi chú/ảnh nếu form cung cấp và lưu.',
        'Kiểm tra trạng thái khi mở lại hoặc đồng bộ ở thiết bị khác.'
      ],{desktopImage:image("checklist-update-coverage-dev"), imageCaption:"Ảnh chụp giao diện máy tính trên DEV với dữ liệu mẫu.", caution:'VIEWER không được thay đổi nội dung; không chỉnh dữ liệu hoàn thành thay người không có quyền.'}),
      T('checklist-progress','Tiến độ theo căn và tầng','Đọc tổng hợp theo trạng thái công việc.',[
        'Dùng bộ lọc tầng/căn và nhóm hạng mục.',
        'Đối chiếu số mục hoàn thành, đang làm và chưa làm.',
        'Mở từng mục có vấn đề để xem lý do và thời điểm.',
        'Chỉ dùng số tổng hợp sau khi đồng bộ đủ dữ liệu mới nhất.'
      ],{desktopImage:image("checklist-progress-coverage-dev"), imageCaption:"Ảnh chụp giao diện máy tính trên DEV với dữ liệu mẫu."}),
      T('checklist-history','Lịch sử và xuất checklist','Truy xuất nguồn ghi nhận.',[
        'Chọn đúng bộ lọc và mở lịch sử/báo cáo nếu giao diện có.',
        'Kiểm tra tên hạng mục, căn, tầng, người cập nhật và ngày.',
        'Chọn loại xuất khi được hỗ trợ.',
        'Đối chiếu bản xuất với danh sách checklist hiện hành.'
      ],{desktopImage:image("checklist-history-coverage-dev"), imageCaption:"Ảnh chụp giao diện máy tính trên DEV với dữ liệu mẫu."})
    ]
  },
  {
    id:'chat',title:'Trao đổi & liên hệ',summary:'Tin nhắn, tệp đính kèm, thông báo và hàng đợi offline.',
    desktopEntry:'Chọn Trao đổi ở thanh điều hướng trái.',
    mobileEntry:'Mở Thêm rồi chọn Trao đổi.',
    topics:[
      T('chat-read','Xem hội thoại dự án','Theo dõi tin theo đúng hội thoại và dự án.',[
        'Mở Trao đổi và chọn cuộc trò chuyện cần xem.',
        'Đọc thời gian, người gửi và các tệp đính kèm.',
        'Dùng danh sách hội thoại hoặc tìm kiếm nếu có.',
        'Đối chiếu dữ liệu khi chuyển tài khoản hoặc thiết bị.'
      ],{desktopImage:image("chat-read-coverage-dev"), imageCaption:"Ảnh chụp phòng trao đổi của một công trường mẫu chưa có tin nhắn.", }),
      T('chat-send','Gửi tin nhắn và ảnh','Theo dõi xác nhận Cloud của tin.',[
        'Chọn đúng cuộc trò chuyện, nhập nội dung.',
        'Gắn ảnh/tệp nếu cần và xem trước trước khi gửi.',
        'Bấm Gửi, đợi trạng thái được lưu hoặc đồng bộ.',
        'Kiểm tra nội dung xuất hiện từ tài khoản nhận trước khi đóng phiên.'
      ],{desktopImage:image("chat-send-coverage-dev"), imageCaption:"Ảnh chụp ô soạn tin mẫu và nút gửi. Chưa gửi nội dung.", caution:'Nếu đang mất mạng, không coi “đã xếp hàng” là đã gửi. Sao chép nội dung quan trọng trước khi tải lại trang.'}),
      T('chat-offline','Tin nhắn khi mất mạng','An toàn với mạng yếu, tránh thất lạc.',[
        'Kiểm tra trạng thái mạng trước khi gửi nội dung quan trọng.',
        'Nếu có cảnh báo chờ, giữ nguyên bản nháp hoặc sao chép nội dung quan trọng bên ngoài.',
        'Khi mạng trở lại, mở hội thoại và kiểm tra tin đã có trên thiết bị khác.',
        'Nếu không thấy tin, ghi nhận thời điểm/tài khoản để hỗ trợ kỹ thuật kiểm tra.'
      ],{desktopImage:image("chat-offline-coverage-dev"), imageCaption:"Ảnh chụp giao diện máy tính trên DEV với dữ liệu mẫu.", caution:'Chức năng này đang được audit an toàn outbox; không hướng dẫn xóa cache, đăng xuất hay reload khi còn tin chưa được xác nhận.'}),
      T("chat-retry-draft","Gửi lại tin nhắn chưa gửi","Giữ nội dung nháp khi ứng dụng báo gửi lỗi.",[
        "Mở Chat trong đúng dự án và kiểm tra tài khoản đang dùng. Đọc cảnh báo nếu ứng dụng vẫn giữ nội dung trên thiết bị.",
        "Khi mạng đã ổn định và quyền dự án đúng, bấm Gửi lại ở tin nhắn lỗi. Không gửi thêm một bản sao khi tin cũ còn đang gửi.",
        "Kiểm tra tin đã xuất hiện trong cuộc trò chuyện và mở ảnh đính kèm nếu có."
      ],{desktopImage:image("chat-retry-draft-coverage-dev"), imageCaption:"Ảnh chụp nút Gửi lại sau lỗi chưa đăng nhập của tài khoản mô phỏng.", "caution":"Không xóa bộ nhớ, đăng xuất hoặc đổi dự án khi còn nội dung chưa gửi mà bạn muốn giữ."}),
      T('member-contact','Liên hệ thành viên','Gọi/nhắn khi có số điện thoại và được cấp quyền.',[
        'Tìm thành viên từ Trung tâm bảo mật & phân quyền hoặc thẻ liên hệ liên quan.',
        'Mở Liên hệ; chọn thao tác được hiển thị tùy nền tảng.',
        'Xác minh đúng tên/số điện thoại trước khi mở ứng dụng bên ngoài.',
        'Nếu không thấy số, kiểm tra quyền truy cập; không suy luận thông tin cá nhân.'
      ],{desktopImage:image("member-contact-coverage-dev"), imageCaption:"Ảnh chụp Liên hệ nhanh của thành viên mẫu chưa có số điện thoại.", caution:'VIEWER không được truy cập thông tin liên hệ riêng tư.'})
    ]
  },
  {
    id:'settings',title:'Cài đặt, dữ liệu & khôi phục',summary:'Thông tin dự án, sao lưu, đồng bộ, Health Center và thùng rác.',
    desktopEntry:'Bấm Cài đặt ở cuối thanh điều hướng bên trái.',
    mobileEntry:'Mở Thêm rồi chọn Cài đặt.',
    topics:[
      T('settings-project','Thông tin dự án','Tên dự án, địa điểm, nhà thầu và người kiểm tra.',[
        'Mở Cài đặt, phần Thông tin dự án.',
        'Xác minh tên dự án, địa điểm, tên nhà thầu và người kiểm tra.',
        'Nếu là ADMIN, chỉnh trường cần thiết và lưu.',
        'Kiểm tra tên hiển thị/báo cáo sau đồng bộ trên thiết bị khác.'
      ],{desktopImage:image("settings-project-coverage-dev"), imageCaption:"Ảnh chụp giao diện máy tính trên DEV với dữ liệu mẫu.", caution:'EDITOR và VIEWER chỉ xem thông tin dự án; không tự vượt quyền.'}),
      T("settings-sync","Trung tâm đồng bộ và sao lưu","Đọc trạng thái chờ trước khi xuất hoặc khôi phục dữ liệu.",[
        "Mở Trung tâm đồng bộ & sao lưu trong Cài đặt.",
        "Kiểm tra kết nối, hàng đợi và ảnh chưa được xác nhận nếu màn hình có hiển thị.",
        "Nếu còn tác vụ chờ, đợi mạng ổn định trước khi lấy tệp làm bản lưu chính.",
        "Khi cần lưu bản JSON để dùng lại, mở chức năng Xuất bản sao JSON theo hướng dẫn dưới đây."
      ],{desktopImage:image('settings-sync-guide2-1280x800'), mobileImage:image('settings-sync-guide2-393x852'), imageCaption:"Ảnh chụp Trung tâm đồng bộ & sao lưu trên môi trường mẫu chưa xác thực.", verify:["Không coi bản ghi nhìn thấy trên một máy là đã đến máy khác khi ứng dụng còn báo chờ."]}),
      T("settings-json-export","Xuất bản sao JSON","Lưu riêng một công trình hoặc nhiều công trình để khôi phục sau.",[
        "Kiểm tra đang chọn đúng công trình. Bấm Xuất bản sao JSON.",
        "Chọn Dự án hiện tại, Chọn nhiều dự án hoặc Tất cả dự án và kiểm lại danh sách.",
        "Bấm Xuất JSON. Đợi ứng dụng đọc dữ liệu, đóng gói và báo lưu tệp.",
        "Mở tệp đã tải hoặc kiểm tra tên, mốc ngày và dung lượng trước khi cất."
      ],{desktopImage:image('settings-json-export-guide2-1280x800'), mobileImage:image('settings-json-export-guide2-393x852'), imageCaption:"Ảnh chụp bước chọn phạm vi bản sao, trước khi bấm Xuất JSON.", pcEntry:"Mở cửa sổ quản lý công trình → Nhập / Xuất dữ liệu.",
        mobileEntry:"Mở quản lý công trình → Nhập / Xuất dữ liệu; cuộn đến khu vực nút JSON.",
        verify:["Đúng công trình/phạm vi, tệp JSON đã xuất xong và mở được."],
        caution:"Trong chế độ Firebase-only, cần có mạng và quyền ADMIN để kiểm tra dữ liệu máy chủ. Nếu ứng dụng báo không xác minh được dữ liệu hoặc ảnh, không dùng một tệp cũ để ghi đè."}),
      T("settings-json-restore","Khôi phục từ JSON","Kiểm tra nội dung tệp và dự án đích trước khi ghi.",[
        "Bấm Khôi phục từ JSON và chọn đúng tệp trên máy.",
        "Ở bước xem trước, kiểm tên/mã công trình, thời điểm và số bản ghi theo nhóm.",
        "Nếu tệp trùng mã dự án đã có, đọc các lựa chọn ở từng dòng; chọn Tạo dự án mới độc lập để thử nếu thấy tùy chọn đó. Nếu dự án chưa có, kiểm tra kỹ mặc định giữ mã gốc trước khi xác nhận.",
        "Sau khôi phục, đối chiếu thử Quân số, Kho, Khối lượng và một ảnh mặt bằng."
      ],{desktopImage:image('settings-json-restore-guide2-1280x800'), mobileImage:image('settings-json-restore-guide2-393x852'), imageCaption:"Ảnh chụp bước xem trước tệp mẫu có dự án chưa có trên máy; chưa thực hiện khôi phục.", pcEntry:"Mở cửa sổ quản lý công trình → Nhập / Xuất dữ liệu.",
        mobileEntry:"Mở quản lý công trình → Nhập / Xuất dữ liệu; cuộn đến khu vực nút JSON.",
        verify:["Kiểm đúng dự án đích và một số dữ liệu, ảnh đại diện."],
        caution:"Không chọn Thay Thế Toàn Bộ (Full Replace) hoặc Ghi đè hoàn toàn bằng dữ liệu tệp nếu chưa sao lưu và xác nhận phạm vi. Nếu lỗi giữa chừng, đối chiếu phần đã ghi; đừng mặc định ứng dụng tự hoàn tác."}),
      T('settings-health','Health Center – kiểm tra dữ liệu','Phát hiện bất nhất trước khi sửa.',[
        'Mở Cài đặt → Trung tâm kiểm tra dữ liệu (Health Center).',
        'Chạy hoặc xem kết quả kiểm tra theo khả năng giao diện.',
        'Đọc phân loại lỗi/cảnh báo và danh sách bản ghi ảnh hưởng.',
        'Chỉ áp dụng sửa chữa an toàn sau khi xem preview/phạm vi và có bản sao lưu.'
      ],{desktopImage:image("settings-health-coverage-dev"), imageCaption:"Ảnh chụp giao diện máy tính trên DEV với dữ liệu mẫu.", caution:'Không dùng thao tác repair hàng loạt trên dữ liệu thật chỉ vì bảng báo bất nhất.'}),
      T('settings-diagnostic','Chẩn đoán hệ thống','Lấy thông tin tình trạng phục vụ hỗ trợ kỹ thuật.',[
        'Mở phần nhật ký/chẩn đoán ở Cài đặt nếu có.',
        'Chọn xem kết nối, dữ liệu Cloud và trạng thái đồng bộ.',
        'Chỉ xuất gói log cần thiết, kiểm tra thông tin nhạy cảm trước khi chia sẻ.',
        'Không xóa log/bộ nhớ khi còn việc đang chờ đồng bộ.'
      ],{desktopImage:image("settings-diagnostic-coverage-dev"), imageCaption:"Ảnh chụp giao diện máy tính trên DEV với dữ liệu mẫu."}),
      T('settings-templates','Quản lý mẫu','Mẫu đội, hạng mục, định mức, vật tư, thiết bị.',[
        'Mở Cài đặt → Quản lý mẫu.',
        'Chọn đúng loại mẫu muốn chỉnh.',
        'Kiểm tra các bản ghi đang dùng mẫu trước khi đổi tên/nội dung.',
        'Lưu mẫu và thử trên một bản ghi phù hợp; tránh xóa mẫu đang có liên kết.'
      ],{desktopImage:image("settings-templates-coverage-dev"), imageCaption:"Ảnh chụp giao diện máy tính trên DEV với dữ liệu mẫu."}),
      T('settings-format','Định dạng số & ngày tháng','Dấu nghìn, dấu thập phân và lịch.',[
        'Mở Cài đặt → Cài đặt định dạng số & ngày tháng.',
        'Chọn kiểu số Việt Nam (1.234,56) hoặc quốc tế (1,234.56).',
        'Chọn kiểu ngày hiển thị phù hợp hồ sơ.',
        'Xem lại phiếu và Excel trước khi xuất để tránh đọc sai số lượng.'
      ],{desktopImage:image("settings-format-coverage-dev"), imageCaption:"Ảnh chụp giao diện máy tính trên DEV với dữ liệu mẫu."}),
      T('settings-images','Chất lượng ảnh & dung lượng','Ảnh mặt bằng, Defect và Quân số có nhu cầu khác nhau.',[
        'Mở Cài đặt → Chất lượng ảnh & dung lượng.',
        'Chọn chất lượng phù hợp riêng cho Mặt bằng, Defect hoặc Quân số.',
        'Kiểm tra ảnh mới tải lên rõ chữ và chi tiết hiện trường.',
        'Đối chiếu dung lượng, thời gian đồng bộ và ảnh thật trên thiết bị khác.'
      ],{desktopImage:image("settings-images-coverage-dev"), imageCaption:"Ảnh chụp giao diện máy tính trên DEV với dữ liệu mẫu."}),
      T("project-photo-library","Thư viện ảnh dự án: xem, lọc và tải gốc","Tra ảnh đã đồng bộ từ Mặt bằng, Quân số, Defect và Kho.",[
        "Mở Cài đặt → Thư viện ảnh dự án trong đúng công trình. Kiểm tra có mạng và tài khoản được cấp quyền vào dự án.",
        "Lọc theo Nguồn ảnh, Tầng hoặc Đội, hoặc tìm theo tên và ghi chú. Danh sách và Chi tiết không tự tải ảnh gốc; chế độ Biểu tượng có thể tải ảnh gốc của mục đang hiện rồi thu nhỏ trên máy.",
        "Bấm Xem để mở hoặc Tải ảnh để lưu tệp. Nếu chọn nhiều ảnh, kiểm số ảnh đang chọn (tối đa 30), bấm Tải ảnh đã chọn. Nhiều ảnh được đóng thành ZIP."
      ],{desktopImage:image("project-photo-library-prod-pc"), mobileImage:image("project-photo-library-prod-mobile"), imageCaption:"Ảnh chụp giao diện kiểm thử theo bản PROD, với dự án mẫu và ảnh thử đã đồng bộ.", "pcEntry":"Cài đặt → Thư viện ảnh dự án.","mobileEntry":"Thêm → Cài đặt → Thư viện ảnh dự án.","verify":["Mở tệp hoặc ZIP vừa tải và đối chiếu nguồn ảnh, ngày và dự án."],"caution":"Mạng yếu nên dùng Danh sách hoặc Chi tiết. Ảnh đời cũ có thể hiện trong danh sách nhưng chưa đọc được; không xóa ảnh hoặc bản ghi để thử lại."}),
      T("project-photo-recovery","Khôi phục ảnh thư viện từ Thùng rác","Phân biệt gỡ ảnh đính kèm và xóa bản ghi gốc.",[
        "Nếu thao tác xóa ảnh được cấp quyền, đọc hộp xác nhận: ảnh có thể bị gỡ khỏi phần đính kèm của bản ghi gốc nhưng bản ghi đó không bị xóa.",
        "Khi cần phục hồi, tài khoản quản trị mở Cài đặt → Thùng rác → Ảnh đã xóa, đợi xác minh rồi chọn ảnh cần Khôi phục.",
        "Mở lại bản ghi gốc và bấm xem ảnh cỡ đầy đủ; đừng chỉ dựa vào thông báo thành công. Một số ảnh đời cũ thiếu dữ liệu có thể không mở được. Ảnh mặt bằng gốc quản lý tại Mặt bằng, không xóa bằng Thư viện ảnh."
      ],{desktopImage:image("project-photo-trash-prod-pc"), mobileImage:image("project-photo-trash-prod-mobile"), imageCaption:"Khu vực Ảnh đã xóa, nút Khôi phục và Dọn ảnh đã xóa trên giao diện kiểm thử theo bản PROD.", "verify":["Kiểm đúng công trình, đúng bản ghi và mở được ảnh gốc."],"caution":"Chỉ ADMIN được khôi phục hoặc dọn ảnh trong Thùng rác. Xóa vĩnh viễn làm mất khả năng khôi phục trong ứng dụng; không xóa tệp vật lý dùng chung trên R2."}),
      T('settings-trash','Thùng rác & phục hồi','Khôi phục trước khi xóa vĩnh viễn.',[
        'Mở Cài đặt → Thùng rác.',
        'Lọc đúng bản ghi/phiếu cần khôi phục và kiểm tra thông tin liên quan.',
        'ADMIN mở Ảnh đã xóa. Chọn Khôi phục hoặc Xóa vĩnh viễn trên từng ảnh. Nút Dọn ảnh đã xóa chỉ dọn ảnh trong phần này, không dọn phiếu kho hay bản ghi khác. Tệp Cloud dùng chung vẫn được giữ.',
        'Khôi phục nếu có thể, sau đó xác minh trạng thái nguồn và ảnh.',
        'Chỉ cân nhắc xóa vĩnh viễn sau kiểm toán tham chiếu dữ liệu/ảnh và bản sao lưu.'
      ],{desktopImage:image("project-photo-trash-prod-pc"), mobileImage:image("project-photo-trash-prod-mobile"), imageCaption:"Ảnh chụp Thùng rác kiểm thử theo bản PROD với dữ liệu mẫu.", caution:'Không xóa Cloud “mù”; dữ liệu/ảnh có thể còn được bản ghi khác tham chiếu.'})
    ]
  },
  {
    id:'security',title:'Phân quyền & thành viên',summary:'ADMIN/EDITOR/VIEWER, PIN, điện thoại và bảo mật dữ liệu.',
    desktopEntry:'Mở Trung tâm bảo mật & phân quyền từ khu vực quản trị dự án.',
    mobileEntry:'Mở menu quản lý/bảo mật dự án rồi chọn Trung tâm bảo mật & phân quyền nếu tài khoản được phép.',
    topics:[
      T('roles','Hiểu ba vai trò','ADMIN quản lý; EDITOR cập nhật theo quyền; VIEWER chỉ xem.',[
        'Đọc vai trò hiện tại của tài khoản trong Trung tâm bảo mật.',
        'ADMIN quản trị thành viên và các thiết lập được cấp; EDITOR chỉ sửa các nghiệp vụ cho phép.',
        'VIEWER không được thao tác sửa/xóa và không được thấy một số dữ liệu riêng tư.',
        'Nếu thiếu chức năng, kiểm tra vai trò trước; không dùng tài khoản khác để bỏ qua kiểm soát.'
      ],{desktopImage:image("roles-coverage-dev"), imageCaption:"Ảnh chụp bảng so sánh ADMIN, EDITOR và VIEWER trước khi đăng nhập.", }),
      T('security-members','Quản lý thành viên dự án','Mời và xác nhận đúng tài khoản.',[
        'Vào danh sách thành viên của đúng dự án.',
        'ADMIN kiểm tra email, tên và vai trò trước khi thêm/mời.',
        'Kiểm tra lời mời được chấp nhận và vai trò sau đồng bộ.',
        'Khi thu hồi quyền, kiểm tra lại truy cập từ phiên đang đăng nhập.'
      ],{desktopImage:image("security-members-coverage-dev"), imageCaption:"Ảnh chụp giao diện máy tính trên DEV với dữ liệu mẫu.", caution:'Không nâng quyền tự động khi chưa có xác nhận của ADMIN.'}),
      T('security-phone','Thêm/sửa số điện thoại thành viên','Cùng hàng Liên hệ – Reset PIN – Xóa trên PC Modern.',[
        'ADMIN mở Trung tâm bảo mật & phân quyền, tìm thành viên theo email.',
        'Trên PC Modern, bấm Thêm/Sửa số điện thoại ở ngay bên trái Liên hệ; trên di động nút nằm dưới thẻ thành viên.',
        'Nhập số điện thoại chính xác, lưu bằng trình chỉnh sửa hiện có.',
        'Mở lại để xác nhận; với tài khoản VIEWER, thông tin liên hệ riêng tư không được hiển thị.'
      ],{desktopImage:image("security-phone-coverage-dev"), imageCaption:"Ảnh chụp giao diện máy tính trên DEV với dữ liệu mẫu.", mobileNote:'Nút sửa số điện thoại ở dưới thẻ trên điện thoại và PC Classic, không nằm cùng hàng PC Modern.',caution:'Chỉ ADMIN có quyền quản lý mới được cập nhật liên hệ.'}),
      T('security-pin','PIN ứng dụng và Reset PIN','Khóa ứng dụng, không thay quyền Cloud.',[
        'Mở phần PIN hoặc thao tác Reset PIN của thành viên theo quyền.',
        'Đọc cảnh báo về hiệu lực của PIN sau khi thiết bị kết nối.',
        'Thực hiện xác nhận theo form và kiểm tra đăng nhập/mở khóa lại.',
        'Không chia sẻ PIN hoặc mã xác thực qua chat, ảnh chụp màn hình.'
      ],{desktopImage:image('pc-security-center-live-buttons')}),
      T('security-delete','Gỡ thành viên khỏi dự án','Bảo vệ quyền và dữ liệu đã có.',[
        'ADMIN xác định đúng email và dự án trước thao tác xóa/gỡ.',
        'Đọc cảnh báo xác nhận, kiểm tra phạm vi quyền bị thu hồi.',
        'Chỉ xác nhận khi đã chắc chắn, sau đó kiểm tra danh sách.',
        'Xác nhận bản ghi lịch sử/ảnh và quyền các thành viên khác không thay đổi.'
      ],{desktopImage:image("security-delete-coverage-dev"), imageCaption:"Ảnh chụp giao diện máy tính trên DEV với dữ liệu mẫu.", caution:'Gỡ quyền không đồng nghĩa được phép xóa dữ liệu lịch sử hoặc ảnh của thành viên.'})
    ]
  },
  {
    id:'advanced',title:'HNL AI, xuất dữ liệu & an toàn',summary:'Trợ lý AI (nếu được bật), báo cáo tổng hợp và xử lý rủi ro.',
    desktopEntry:'Chọn mục tương ứng trong thanh trái hoặc chức năng Xuất tại phân hệ đang dùng.',
    mobileEntry:'Chọn Thêm → mục tương ứng hoặc thao tác Xuất tại màn hình hiện tại.',
    topics:[
      T('ai-use','Trợ lý HNL AI (nếu được bật)','Hỏi về dữ liệu và kiểm tra nguồn.',[
        'Mở HNL AI nếu menu và tài khoản được cấu hình cho chức năng này.',
        'Nhập câu hỏi nêu rõ dự án, phạm vi tầng và loại số liệu.',
        'Đọc kết quả và các nguồn tham chiếu nếu hiển thị.',
        'Đối chiếu số liệu quan trọng với bảng gốc; không dùng trả lời AI để trực tiếp xóa/sửa dữ liệu.'
      ],{desktopImage:image("ai-use-coverage-dev"), imageCaption:"Ảnh chụp màn hình Trợ lý HNL AI với dự án mẫu. Không gửi câu hỏi hoặc dữ liệu ra ngoài.", caution:'AI có thể nhầm số liệu hoặc phạm vi; không coi là bằng chứng nghiệm thu độc lập.'}),
      T("reports","Xuất báo cáo PDF & Excel","Giới hạn đúng phạm vi và kiểm tra tệp trước khi gửi.",[
        "Trong Xuất báo cáo PDF & Excel, mở Phạm vi & bộ lọc báo cáo. Chọn Khu/Khối nếu có, rồi chọn Tầng và Căn / Phòng. Nếu có bộ lọc Đội, kiểm tra số liệu trong chính tệp xuất; không giả định tệp đồng nhất với đội đang xem trên màn hình.",
        "Chỉ lọc trạng thái, hạng mục, người tạo hoặc ngày ở mục Defect trong phạm vi trên nếu cần. Các bộ lọc này không loại bớt hạng mục khối lượng hay dòng quân số.",
        "Trong Hạng mục chọn xuất báo cáo, chọn các phần cần có. Nếu xuất PDF, kiểm tra thêm Sắp xếp từng phần trong PDF.",
        "Bấm Nội dung để xem trước nếu cần, rồi bấm PDF hoặc Excel. Trên điện thoại, cuộn trong cửa sổ báo cáo để thấy các nút xuất."
      ],{verify:["Mở tệp vừa tải: kiểm tra tên dự án, tầng/căn, số liệu, đơn vị và phần ảnh đã chọn.","Nếu kết quả rộng hơn dự kiến, kiểm tra lại phạm vi chung. Bộ lọc Defect chỉ tác động phần Defect và phụ lục ảnh Defect."],
        desktopImage:image('room-export-1280x800'), mobileImage:image('room-export-393x852'),
        imageCaption:"Ảnh chụp cửa sổ Xuất báo cáo PDF & Excel trên DEV với dữ liệu mẫu. Không phải ảnh công trình thật."}),
      T('offline-reconnect','Làm việc offline và kết nối lại','Không mất ảnh, phiếu và trạng thái chờ.',[
        'Trước khi mất mạng, mở đúng dự án và kiểm tra dữ liệu đang được lưu cục bộ.',
        'Trong offline, theo dõi trạng thái bản ghi/ảnh chờ, hạn chế thay đổi quan trọng đồng thời trên nhiều máy.',
        'Khi kết nối lại, mở màn hình đồng bộ và đợi có xác nhận thành công.',
        'Dùng tài khoản/thiết bị thứ hai đối chiếu bản ghi và tệp ảnh thực tế.'
      ],{desktopImage:image("offline-reconnect-coverage-dev"), imageCaption:"Ảnh chụp trạng thái đang gửi thay đổi chờ sau khi mô phỏng có mạng lại.", caution:'Không xóa cache, đăng xuất hoặc gỡ ứng dụng nếu đang còn hàng đợi chưa xác nhận Cloud.'}),
      T('safe-delete','Xóa vĩnh viễn trong Thùng rác','Phân biệt bỏ khả năng khôi phục trong ứng dụng và xóa tệp Cloud.',[
        'Xác định đúng bản ghi/phiếu/ảnh, dự án và mốc sao lưu.',
        'Kiểm tra thùng rác, lịch sử khôi phục, chứng từ và các liên kết liên quan.',
        'Đọc cảnh báo trước khi đồng ý. Với ảnh, xác nhận này bỏ khả năng khôi phục trong ứng dụng; tệp Cloud có thể được giữ lại để tránh mất ảnh dùng chung.',
        'Nếu chưa chắc dữ liệu không còn cần thiết, bấm Hủy và kiểm tra lại bản ghi gốc hoặc bản sao lưu.'
      ],{desktopImage:image("project-photo-trash-prod-pc"), mobileImage:image("project-photo-trash-prod-mobile"), imageCaption:"Ảnh chụp vùng Ảnh đã xóa và nút Xóa vĩnh viễn trên giao diện kiểm thử theo bản PROD. Tệp Cloud dùng chung được giữ lại.", caution:'Không dùng thao tác dọn Thùng rác để kết luận tệp vật lý đã bị xóa trên Cloud.'})
    ]
  }
];

export const getGuideTopicCount = () => guideGroups.reduce((count, group) => count + group.topics.length, 0);
