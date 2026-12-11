# CareerHub Design System

Cập nhật: 11/12/2026. Phạm vi: Public, Candidate, Recruiter, Admin.

## Nguồn chuẩn và cách áp dụng

Tài liệu này ghi các quyết định thiết kế đã chốt, thay thế bảng màu, hình học và motion cũ. Yêu cầu mới nhất của người dùng có ưu tiên cao hơn; khi quyết định thay đổi, cập nhật đúng mục tương ứng thay vì nối thêm quy tắc mâu thuẫn.

Đây là chuẩn mục tiêu, không phải chứng nhận mọi màn hình đã tuân thủ. CSS/component hiện hành là bằng chứng triển khai; nếu khác chuẩn, ghi nhận sai lệch và chỉ sửa trong phạm vi công việc được giao. Tài liệu không tự cấp quyền đổi backend, dữ liệu, commit hay deploy.

## Màu sắc và bề mặt

| Vai trò | Giá trị |
| --- | --- |
| Main canvas | #F1F5F9 |
| Header, Sidebar, Card chính | #FFFFFF |
| Bề mặt con | #F8FAFC; tích cực #F0FDF4 |
| Tiêu đề / KPI | #0F172A, weight 600–700 |
| Nội dung | #1E293B; dữ liệu bảng #334155 |
| Mô tả / metadata | #475569; timestamp và placeholder #64748B |
| Primary / hover | #15803D / #14532D |
| Viền input | #CBD5E1 |
| Đường phân cách chức năng | #E2E8F0 |

Không dùng đen tuyền cho chữ/nền. Một màu nhấn thương hiệu; các màu trạng thái có ý nghĩa, không trang trí pastel tùy tiện. Không dùng chữ nhạt hơn #64748B cho thông tin cần đọc; kiểm tra tương phản theo nền thật.

Card trắng, radius 12px, border none, shadow `0 1px 3px rgba(15,23,42,.06), 0 1px 2px rgba(15,23,42,.04)`. Khối con radius 8px, nền khác sắc độ, không hộp lồng hộp có viền. Ngoại lệ viền chức năng: input, logo công ty, bảng và chat header/composer theo mục riêng.

## Typography, copy và khoảng cách

- Dùng font hỗ trợ tiếng Việt đang tích hợp; ưu tiên Be Vietnam Pro hoặc Plus Jakarta Sans cho tiêu đề, Inter cho body khi thay font được yêu cầu. Không tự tải font ngoài chỉ để sửa nhỏ.
- H1 24px, bold, tracking -0.02em, leading snug. H2 16–18px semibold. Body/input 14px, line-height 1.5–1.6. Label/sidebar 13–14px medium; caption 12px.
- Mô tả dưới H1 tối đa khoảng 10–14 từ, không ngoặc giải thích hay liệt kê tính năng; `max-width: 42rem`, margin-top 8px. Cho phép wrap trên mobile, không ép nowrap gây tràn.
- Bỏ eyebrow lặp Breadcrumb; không lặp CTA, thông tin user hoặc chức năng trên cùng màn hình. Văn bản đọc dài giới hạn 60–75ch.
- Khoảng cách theo hệ 4/8px; card thông thường padding 24px, mobile 16px. Các phần tử tương đương phải dùng cùng padding. Section lớn cách 48–80px khi phù hợp mật độ trang.
- UTF-8; không giữ chuỗi mojibake. Nhãn tiếng Việt ngắn; ngày giờ vi-VN, Asia/Ho_Chi_Minh, số dạng tabular khi cần đối chiếu.

## App Shell và Header

- Dùng chung UnifiedHeader và shell hiện hành. Header sticky, top 0, height 64px, z-index 40, trắng, không border, shadow nhẹ tạo chiều sâu.
- Desktop: vùng logo rộng 240px, padding-left 24px trên cả Public/workspace; không phụ đề vai trò dưới CareerHub. Sidebar theo shell hiện hành, không đổi chiều rộng tùy trang.
- Header không có các nút Trang chủ, Giải pháp tuyển dụng, Quy trình, Tìm việc, Công ty hay Vào không gian làm việc. Logo dẫn về trang chủ, không tô active xanh cho logo.
- Khi đăng nhập: giữ Thông báo, Tin nhắn, menu Avatar/Tên trên mọi layout; không lặp danh tính trong sidebar. Khách có Đăng nhập/Đăng ký; đăng xuất chuyển về trang đăng nhập hoặc trang công khai, không để shell riêng tư với lời mời đăng nhập.
- Menu tài khoản: Candidate hồ sơ `/candidate/profile`, CV `/candidate/profile/cvs`, cài đặt `/candidate/settings`; Recruiter Xem hồ sơ công ty `/recruiter/company`, Cài đặt tài khoản `/recruiter/profile`; Admin chỉ Cài đặt tài khoản `/admin/profile`. Đăng xuất nằm trong dropdown.
- Sidebar trắng, không viền; active #DCFCE7, chữ #14532D semibold, vạch trái 3px #15803D. Main slate100, không bo góc/viền inset ngoài; tạo cảm giác nằm dưới navigation bằng màu nền và shadow Header.
- Shell render trước, nạp nội dung sau; role menu suy luận từ route/cache trong lúc xác minh phiên, không thay thế kiểm tra quyền. Header/sidebar không bị chặn bởi shimmer toàn màn hình.
- App cao viewport, không cuộn document trong workspace; main cuộn riêng, min-width/min-height 0. Header chạm mép phải; không dành scrollbar gutter ở html/body. Chat không để gutter rỗng. Scrollbar mảnh 6px, thumb #CBD5E1, hover #94A3B8.
- Form/settings/notifications dùng max-width 64–72rem, mx-auto, padding 24px/32px desktop, 16px mobile. Public banner/full-width search không bị nhốt trong workspace inset.

## Hình học và component dùng chung

- Toolbar/search/filter cao 38px; form input/select/submit 42px; action group trong card/bảng 36px; page header actions 40px. Ngoại lệ nút thao tác bảng duyệt công ty 32px. Box-sizing border-box.
- Grid card tương đương align-items stretch; card flex column height 100%, footer margin-top auto. Không ép kích thước avatar/icon theo quy tắc equal-height card.
- Bảng: chữ căn trái, số/tiền căn phải tabular-nums; thao tác căn phải với cột ổn định. Thead #F8FAFC, chữ #475569 11.5px semibold uppercase tracking .04em; phân cách #E2E8F0. Dòng có separator #F1F5F9, hover #F8FAFC.
- SearchInput là nguồn chung: wrapper flex gap 8px, cao 38px, padding 0 12px, radius 10px, nền #F8FAFC hoặc trắng, border 1px #CBD5E1. Focus trắng, border #15803D, ring 3px rgba(21,128,61,.14). Input trong suốt, border/outline/shadow none kể cả focus; icon 16px; nút clear 20px khi có giá trị. Không nested border.
- Thanh tìm việc hero dùng chung HomeJobSearch: từ khóa + địa điểm + nút tìm kiếm; ba cột `minmax(0, 1fr) auto auto` trên desktop, bo tròn ô và nút. Từ 760px trở xuống xếp dọc, nút tìm kiếm rộng toàn hàng và luôn hiển thị; selector theo chức năng, không theo vị trí phần tử. Public căn giữa khoảng 60% khi đủ rộng; responsive không ép gây tràn. Trang jobs hiển thị bộ lọc trước khi API xong, sát dưới header, không khoảng trống trên thừa.
- SegmentedTabs: inline-flex, width fit-content, padding/gap 4px, nền #E2E8F0, radius 10px, không viền. Item padding 6px 14px, radius 7px, 13.5px medium, nowrap; inactive #475569, active trắng #0F172A semibold shadow 0 1px 3px rgba(15,23,42,.08). Không radius 50% trên hình chữ nhật.
- ItemActionGroup: góc trên phải item, icon Sửa/Xóa 32px, radius 8px, không viền; hover sửa slate100, xóa rose100/red. Xóa có xác nhận popover tại chỗ, giữ callback nghiệp vụ; chip ngắn dùng nút × 18px.
- ExternalPlatformLink: icon nền tảng 16px + nhãn + ArrowUpRight 14px; target blank, rel noopener noreferrer; nền slate50, radius 10px, padding 8px 14px; hover emerald50, mũi tên dịch 2px/-2px.
- Làm mới dạng ghost, hover slate200 và icon rotate45deg; khi pending icon spin700ms linear, khóa nút. Mobile có thể ẩn nhãn, giữ accessible name.

## StatusBadge

Inline-flex, gap 6px, padding 4px 10px, radius 9999px, 12.5px semibold, nowrap, không viền; chấm 6px. Dùng component/mapping chung cho cả ba vai trò.

| Nhóm | Nền / chữ / chấm |
| --- | --- |
| Tiếp nhận | #E0F2FE / #075985 / #0284C7 |
| Đang xử lý | #FEF3C7 / #92400E / #D97706 |
| Lịch hẹn | #EDE9FE / #5B21B6 / #7C3AED |
| Đề nghị | #CCFBF1 / #115E59 / #0D9488 |
| Thành công | #DCFCE7 / #166534 / #16A34A |
| Từ chối/cảnh báo | #FEE2E2 / #991B1B / #DC2626 |
| Trung tính | #E2E8F0 / #334155 / #64748B |

Lịch sử đã kết thúc dùng trung tính, không còn badge chờ xác nhận.

## Motion và chuyển trang

- Micro 150ms, nội dung tab/data 200ms; easing cubic-bezier(.16,1,.3,1). Animate transform/opacity/stroke-dashoffset và màu/shadow; không animate kích thước/margin/padding thường xuyên.
- Tab/sidebar active ngay lúc click, không chờ fetch; indicator trượt nhẹ 180ms, không đổi chiều cao.
- Single-layer motion: wrapper trang/tab chỉ fade .6→1 trong 140ms; từng card/row animate-data-enter opacity0, translateY8px→0, 200ms both. Không cha/con cùng trượt; key bản ghi ổn định, không key theo fetching/random/time/JSON.
- Stagger tối đa 5 bước, 25ms/bước; fill-mode both tránh lóe trước delay. Tránh remount dữ liệu khi state phụ thay đổi; cập nhật data/loading đồng bộ.
- Dropdown/popover mở từ top opacity0, translateY(-4px) scale(.98)→normal trong 150ms; account dropdown 200ms; đóng 100ms, giữ mounted qua exit. Item hover nền 120ms. Một chevron, không native chevron chồng custom.
- Checkbox active scale .94, nền chuyển 150ms; SVG tick vẽ 180ms. Focus giữ border-width 1px, ring ngoài không nhảy layout.
- Job card hover translateY(-2px), shadow mềm 180ms; bookmark active scale .9, saved nền xanh/icon trắng.
- Tôn trọng prefers-reduced-motion: tắt dịch chuyển/bounce/shimmer khi cần, chỉ fade. Không hứa 120Hz nếu chưa đo; không bật will-change thường trực cho mọi card.
- Preview ảnh/PDF trong tin nhắn khi đóng phóng nhẹ từ tâm và mờ dần 180ms; nền phủ mờ dần cùng nhịp. Khi giảm chuyển động, chỉ mờ dần.

## Loading, Empty, Error

- Loading lần đầu chưa có data: skeleton đúng cấu trúc thật, margin/padding/toạ độ header và card tương ứng; không khung chung áp cho mọi route. Skeleton không slide, chỉ fade120ms; card trắng không viền radius12.
- Anti-flicker 150ms, cleanup timer; một nhánh loại trừ skeleton hoặc dữ liệu. Khi xong, skeleton fade-out một lần rồi data-enter một lần; không tái hiện skeleton giữa chừng hay animation cha/con hai nhịp.
- Shimmer dùng pseudo-element overflow hidden, transform translateX(-100%)→translateX(100%), linear infinite 1.4–1.6s; nền #E2E8F0, vệt sáng #F1F5F9/trắng dịu; không animate background-position gây khựng.
- Refetch/lọc/phân trang có data: giữ dữ liệu, opacity .45, pointer-events none, không blur, không reset []; progress2px #15803D trong vùng card có khoảng đệm, không đè tiêu đề. Thead giữ nguyên. Hoàn tất trả opacity1, entrance một lớp nếu có nội dung mới.
- Top progress chỉ do điều hướng/tương tác tải chủ động, chạy trái→phải, không từ giữa; polling/SSE nền không kích hoạt. Không chiếm layout.
- Trang chủ/login/signup/forgot-password không shimmer: render khung ngay, spinner giữa vùng nội dung khi cần. Button action/search live dùng spinner16px spin700ms, khóa đúng phạm vi.
- StateFeedback error/empty căn giữa, padding48px 24px, min-height260px, không viền đỏ/nét đứt; icon48px. Lỗi có mô tả hữu ích và Thử lại; empty CTA nếu phù hợp. Inline-error nền #FEF2F2 radius8 padding12px 16px, không viền.
- InlineAlert dùng cho thông báo trạng thái và lỗi tải/phục hồi ngoài form: gap10px, padding12px 14px, radius10px, margin-bottom16px, icon18px; chữ13.5px/1.45 medium; trái3px. Success #F0FDF4/#14532D/#16A34A; error #FEF2F2/#991B1B/#DC2626; warning #FFFBEB/#92400E/#D97706; info #F8FAFC/#1E293B/#475569. Entrance160ms một nhịp; không thêm icon trùng. Không dùng component hoặc class inline-alert cho lỗi trường hay lỗi chung của form.
- ErrorMessage cho mọi lỗi form: chỉ chữ #DC2626, 12.5px/18px, weight400; không icon, chữ đậm, nền, khung hoặc padding kiểu banner. Lỗi trường ngay dưới control, cách6px; giữ slot tối thiểu18px khi rỗng và cho phép xuống dòng. Lỗi chung dưới trường cuối và trên nhóm nút Submit. Fade150ms, reduced-motion tắt transition; không expand/slide.
- Validation gắn aria-invalid và aria-describedby, giữ liên kết trợ giúp. Chỉ đổi màu viền control/wrapper sang đỏ, không đổi độ dày; ring3px đỏ .12 khi focus. Submit sai focus control sai đầu tiên; lỗi chung ngoài vùng nhìn cuộn tới trong container hiện hành. Không đổi API lỗi thành danh sách rỗng/thành công.
- Form dùng chốt ref đồng bộ để ngăn request trùng, khóa nút khi pending và công bố aria-busy. Giữ thông báo trong lúc thử lại; cùng lỗi không remount/chớp tắt/chạy lại entrance. Kiểm tra lại trường đã sửa sau Submit; xóa lỗi chung khi thành công hoặc dữ liệu liên quan làm lỗi hết hiệu lực.

## Notifications và AI

- Toast/Popover/List cùng mapping notification.type cho icon, màu, badgeLabel. Không dùng success/error tổng quát ghi đè bản sắc sự kiện. Không lộ raw CALL_* hoặc UUID thành nội dung UI.
- Phản hồi thao tác độc lập dùng toast riêng hiện có ở giữa mép trên, không vào inbox: hộp trắng gọn, icon thành công xanh/lỗi đỏ/thông tin xanh dương. Toast trượt từ trên xuống với nảy nhẹ, tự mờ sau 4 giây; phản hồi mới đẩy phản hồi cũ xuống và đóng phản hồi cũ ngay. Lỗi nhập liệu và lỗi gửi form hiển thị bằng ErrorMessage trong form, không phát thêm toast; riêng hai ô từ khóa và địa điểm trong HomeJobSearch báo lỗi bằng feedback toast hiện có, không giữ vùng lỗi bên dưới, vẫn đánh dấu aria-invalid và focus ô sai. Giữ nguyên component, vị trí và animation của hai hệ thống toast hiện có.
- Toast chỉ một cái tại một thời điểm; cái mới thay cái cũ tại chỗ. Bottom-right, viewport trong suốt, đủ rộng và overflow visible để không phát sinh scrollbar gây giật. Hộp trắng không viền, radius12, shadow mềm như card; không tô toàn hộp theo trạng thái.
- Toast vào trượt ngang có nảy rất nhẹ (ngoại lệ có chủ đích), 200ms; ra translateY8px + fade140ms. Không blur/backdrop nặng. Link thống nhất Xem chi tiết ↗ không underline; hành động lịch hẹn dẫn đúng trang lịch phỏng vấn theo vai trò.
- Popover khoảng380px có max-width theo viewport, radius16; segmented Tất cả/Chưa đọc, item không card lồng, unread emerald50 nhẹ + dot6px, giờ tương đối; Đánh dấu đã đọc có nhãn và cuối có Xem tất cả. Đang ở trang thông báo tránh mở bản sao danh sách thừa.
- List một bề mặt trắng, item gọn, phân biệt unread; thao tác phụ chỉ hiện hover/focus-within, trên touch vẫn truy cập được. Nội dung đúng vai trò.
- Demo chỉ môi trường test/dev: fixed bottom16px left16px z50, không trong popover/toolbar sản phẩm. Không gửi email hoặc mutate dữ liệu thật để lấy screenshot.
- AI trigger chỉ ở sidebar trái; không trong header/composer chat, không đè card/nút gửi. Dock overlay không đẩy nội dung; toggle/click ngoài đóng, scale từ góc dưới phải + fade300ms, reduced-motion. Không kích hoạt loading trang khi mở AI.

## Hồ sơ ứng tuyển và hồ sơ cá nhân

- Candidate applications không có card trắng lớn bọc toàn danh sách; tiêu đề/search/tabs trực tiếp trên canvas. Mỗi đơn card trắng radius12, gap16px, vạch trái4px theo trạng thái.
- Header card: company avatar48px radius10, logo object-fit contain; fallback monogram/màu ổn định theo tên. Bên trái job16px bold + company13.5px; bên phải StatusBadge + thời gian nộp12.5px. Metadata lương/địa điểm/hình thức/CV chỉ khi API có dữ liệu, không hardcode dữ liệu giả.
- Stepper giữ5 bước, connector2px: completed xanh16A34A, futureCBD5E1; node28px. Active xanh/white ring4pxDCFCE7; future slate100/viền94A3B8. Next-step trung tính khi chờ, tím khi phỏng vấn, xanh khi offer/success, đỏ hoặc trung tính khi từ chối/rút.
- Kinh nghiệm/học vấn/dự án/chứng chỉ dùng action chung; sửa toggle mở xuống/đóng lên, không tạo khoảng trống khi đóng. Mô tả dự án là text, skill chip slate100 không viền.
- Recruiter profile: min-width0 cho hai cột, không tràn; avatar cạnh Tải ảnh lên + JPG/PNG tối đa2MB, không khung nét đứt/URL lộ thiên; badge role nowrap; email readonly nền slate50 + Đã xác thực. Settings notifications/security xếp dọc full-width, nội dung trái/toggle iPhone phải.

## Tin nhắn: cấu trúc, mốc đọc và hành vi

- Candidate/Recruiter chung MessagesScreen. Messages-list trắng; SearchInput nền #F1F5F9; hover/active item radius có margin, không sát cạnh. Context đối phương căn giữa ngang. Feed ngoài trắng; vùng cuộn bong bóng #F1F5F9.
- Thread header64px trắng, border-bottom1pxE2E8F0. Composer trắng padding12px16px, border-top1pxE2E8F0; input slate50 radius20px, borderCBD5E1, focus trắng/green. Không nút AI ở đây.
- Incoming trắng/chữ0F172A/shadow 0 1px 2px rgba(15,23,42,.05), outgoing15803D/white; không viền. Padding8px14px, font14px/1.45, max-width68%, wrap từ dài.
- Cùng sender dưới3 phút và cùng ngày GMT+7: nhóm, gap3px; nhóm khác14px. Avatar nhóm28px chỉ tin cuối; slot36px giữ thẳng lề cho các tin trước. Bubble radius16px, góc tiếp giáp4px ở cạnh sender.
- Cuộc gọi đang diễn ra dùng card tạm lấy từ video-service khi mở hội thoại và cập nhật qua SSE. Card có nút tham gia, biến mất khi kết thúc; không lưu message, tăng unread hay đổi preview. Marker CALL_* cũ được giữ trong dữ liệu lịch sử nhưng không render thành card. Date divider Hôm nay/Hôm qua/dd/MM/yyyy theo GMT+7; giờHH:mm khi hover/focus, không thường trực dưới mọi tin.
- Avatar đã xem tròn14px, nằm ngoài và dưới đúng last_message_id, cách3px: tin mình gửi căn góc phải; tin nhận căn góc trái. Đọc giữa đoạn giữ avatar tại đó, kể cả tin của chính người đọc. Call receipt ở dưới pill, không nằm bên trong.
- Chỉ một tick ở đuôi loạt tin gửi thành công chưa đọc, không tick mỗi tin/không double tick. Đọc rồi hiện avatar thay tick. Optimistic send tức thì, đối soát client_message_id tránh trùng; lỗi đỏ + retry tròn bên trái có margin.
- Lên đầu tự lấy lịch sử, giữ scroll anchor. Lỗi list/thread/send tách riêng và tự hết khi request tương ứng thành công.
- Skeleton list/thread khớp cột thật, không thêm khối phía trên header. Refresh đoạn chat dùng spinner giữa cột và làm mờ dữ liệu sau, không shimmer trượt ngang/nhân đôi layout.
- Phân biệt avatar cá nhân với logo công ty; không lấy companyId làm userId. Thiếu ảnh dùng fallback, không giả URL. Nút chat chỉ hiện khi có recipient và quyền hợp lệ; Admin chưa có luồng chat thì không giả vờ hỗ trợ.

- Chat gửi bằng HTTP, nhận sự kiện qua một SSE chung mỗi tab tại notification-service; tin nhắn và mốc đọc không tạo thông báo inbox/toast hay tăng badge thông báo. Badge chat lấy số hội thoại chưa đọc từ chat-service, phía công ty dùng chung mốc đọc.
- Chat hiển thị “Công ty đang nhập…” cho ứng viên; nhân viên thấy tên đồng nghiệp/ứng viên, loại chính mình và gộp nhiều tab cùng người. Hai tên đầu và “và N người khác” trên một dòng. Trạng thái nằm trên composer, giữ chỗ 22px. Ô soạn còn chữ ở tab hiện thì gia hạn mỗi 2 giây, không dừng vì ngừng gõ; xóa trắng, gửi thành công, đổi hội thoại/trang hoặc ẩn tab thì dừng. Phía nhận mất SSE xóa ngay và tự hết hạn sau 8 giây không nhận gia hạn.
- Nút nhắn tin trên profile ứng viên không phụ thuộc đơn ứng tuyển hoặc tải được hồ sơ riêng. Profile công ty cho ứng viên tạo/mở hội thoại dùng chung với công ty.
- Card cuộc gọi đến đặt avatar trái, tên và hai nút dưới tên ở phải: Từ chối đỏ, Chấp nhận xanh, chiều cao bằng nhau; desktop rộng tối đa 360px, mobile chừa lề 12px. Rời phòng chỉ rời cá nhân; kết thúc cho tất cả là thao tác riêng của người tạo, có xác nhận.
- Mỗi tin chat có tối đa một ảnh hoặc tài liệu, kèm chữ tùy chọn. Composer hiển thị tên tệp, tiến trình, thử lại và bỏ tệp; bong bóng hiển thị ảnh xem trước hoặc thẻ tài liệu với tên/dung lượng. Tải qua quyền hội thoại và URL riêng tư ngắn hạn.
- Preview ảnh giữ khung tỷ lệ 7:6 (tối đa 280×240px, thu theo bong bóng trên mobile) ngay từ khi có metadata, kể cả đang gửi, chờ URL, tải ảnh hoặc lỗi. Ảnh ngang/dọc giữ tỷ lệ bằng object-fit contain, không cắt; fade150ms trong khung, reduced-motion tắt fade. Không đổi chiều cao khung hoặc ép cuộn khi ảnh tải xong; lỗi ảnh nằm trong khung đã giữ chỗ.
- Ảnh trong chat là nút mở preview trực tiếp, hỗ trợ bàn phím; không thêm thẻ/nút “Xem ảnh” bên dưới. PDF/tài liệu vẫn có thẻ tên tệp. FilePreviewDialog dùng chung cho chat, CV đã lưu và PDF vừa chọn; giữ hiệu ứng đóng preview hiện có (phóng nhẹ + fade180ms, reduced-motion chỉ fade).
- CV đã lưu của ứng viên và CV nhà tuyển dụng xem qua hồ sơ ứng tuyển đều xin URL ký `download-url?inline=true` sau kiểm tra quyền, rồi trình duyệt mở trực tiếp Cloudinary; không dùng route trung chuyển PDF. Mỗi lần mở xin URL mới, kiểm tra HTTPS và hạn dùng; lỗi xin URL hiển thị tại trang gọi và đóng tab trống nếu có. Nút tải xuống giữ chế độ attachment.
- Cửa sổ tải CV dùng cùng hiệu ứng đóng preview; vùng kéo thả cao tối thiểu248px, bấm hoặc Enter/Space mở chọn tệp, không dùng FilePicker tại đây. Chọn PDF hợp lệ thì vùng kéo thả được thay hoàn toàn bằng pill radius8px gồm icon PDF, tên một dòng có phần đuôi mờ khi tràn và nút X bỏ tệp; bỏ tệp thì hiện lại vùng chọn. Chỉ PDF vừa chọn từ máy dùng blob URL cục bộ, thu hồi khi đổi/bỏ tệp. PDF nhận trong chat xin URL có chữ ký qua API download-url?inline=true có kiểm tra quyền hội thoại, sau đó iframe tải trực tiếp từ Cloudinary; không trung chuyển nội dung PDF qua frontend server. Mỗi lần mở PDF xin URL mới; nút tải xuống giữ chế độ attachment. Giữ quy tắc CV PDF tối đa5MiB và checkpoint tải lại hiện hành.
- Trong phòng gọi từ chat, ô camera và chia sẻ màn hình của nhân viên dùng tên công ty; ô ứng viên dùng tên hồ sơ. Trong lúc tải danh tính dùng nhãn chung, không lấy UUID hoặc UUID rút gọn làm tên.

## Route và kiểm chứng

- Public tìm việc theo vai trò: Candidate /candidate/jobs; Recruiter /recruiter/job-search và chi tiết tương ứng. Dùng component chung, không dẫn Recruiter vào workspace Candidate; không hiện apply/CV/recommendations riêng Candidate bên Recruiter.
- Chỉ sửa phạm vi được giao, giữ auth/session/API contracts. Tái sử dụng primitive hiện có thay vì thêm thư viện hoặc CSS global để vá riêng một trang.
- Sau sửa UI: typecheck và Playwright liên quan; chụp và xem desktop/mobile, kiểm tra loading/empty/error và overflow. Fixture là bằng chứng frontend, không chứng nhận backend thật. Không báo toàn hệ thống đạt chuẩn chỉ từ vài screenshot.
- Không build/restart frontend/backend mock khi live edit đủ; build production tại CI/CD khi được yêu cầu phát hành. Chỉ commit/push/deploy khi người dùng yêu cầu.
