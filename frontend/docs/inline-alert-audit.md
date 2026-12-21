# Kiểm toán thông báo trạng thái CareerHub — 09/12/2026

> Đây là bản kiểm toán lịch sử. Quy tắc lỗi form đã được thay thế ngày 11/12/2026: xem [kiểm toán lỗi form](form-error-audit.md) và [danh mục hiện hành](form-error-inventory.json). Số lượng và kiểm thử dưới đây mô tả phiên bản ngày 09/12, không phải mức bao phủ hiện tại.

Đã chuẩn hóa **213 vị trí JSX trên 63 file** bằng InlineAlert. Cấu trúc frontend thực tế là app/ và components/, không có thư mục src/ riêng.

## Những bất nhất đã phát hiện

| Nhóm | Hiện trạng trước chỉnh sửa | Xử lý |
| --- | --- | --- |
| notice / notice-success / notice-danger | CSS gốc padding 10px 12px, radius 8px; không bảo đảm display:flex, gap và margin-bottom. Icon và chữ ở hồ sơ Recruiter/Admin không có khoảng cách thống nhất. | Component sở hữu toàn bộ khung, icon và khoảng cách. |
| form-error / admin-field-error | Chỉ đặt màu/cỡ chữ/margin-top; thiếu khung, icon và khoảng cách dưới. | InlineAlert error; giữ ID dùng bởi aria-describedby. |
| auth-error / auth-message | Nhiều lớp ghi đè CSS; có margin âm, viền khung toàn phần; thông báo thành công/thông tin khác giao diện lỗi. | Một cấu trúc và bốn biến thể; giữ điều kiện, nội dung và liên kết. |
| Discovery saved / CSS Module banners | gap 6px, margin 0 hoặc icon 20–22px, từng trang dựng riêng. | Icon 18px, gap 10px, padding 12px 14px, margin-bottom 16px. |
| Admin legal/approval/rejection banners | Mỗi loại một class; thêm emoji/icon và đường nét đứt ở lý do bên trong. | Ánh xạ đúng severity, bỏ icon trùng và nét đứt trong lý do. |
| Company verification | Có cả icon/vỏ flex bên trong banner và hộp lý do viền đỏ. | Dùng icon của component; bỏ viền hộp lý do. |
| Inline recovery | StateFeedback inline-error có giao diện riêng. | Nhánh inline-error ủy quyền cho InlineAlert; giữ nút tải lại và trạng thái disabled. |

## Component và phạm vi giữ nguyên

- InlineAlert: success/error/warning/info, nút đóng tùy chọn, role status/alert, aria-atomic, forwardRef và các thuộc tính HTML/ARIA hiện có.
- Thông số: icon 18px, gap 10px, padding 12px 14px, radius 10px, margin-bottom 16px; chỉ viền trái 3px. Màu đúng yêu cầu. Entrance 160ms cubic-bezier(0.16,1,0.3,1), fill-mode both; reduced-motion chỉ fade.
- Giữ API, payload, điều kiện quyền/validation, nội dung thông báo, nút retry, state pending và dữ liệu nhập khi lỗi. Các nút khôi phục vẫn gọi callback cũ.
- ToastProvider đã có padding, gap, nút đóng và primitive Radix. Giữ toast sự kiện một thông báo tại một thời điểm cùng NotificationTypeIcon/getNotificationConfig; không thay icon theo success/error làm mất ánh xạ với danh sách/popover. Đây không phải banner viết tay còn sót.
- StateFeedback error/empty toàn vùng và các màn hình guard giữ bố cục riêng; chỉ inline-error đổi sang InlineAlert.
- Chat send-error nhỏ cạnh tin nhắn giữ giao diện gửi lại/biên nhận; loading, metadata, badge trạng thái, ô tìm kiếm rỗng và banner marketing không chuyển thành cảnh báo.
- Bốn đoạn admin-notice-reason còn lại là nội dung lý do nằm trong InlineAlert, không phải bốn banner độc lập. Đã bỏ nét đứt của chúng.

## Sửa tràn recruiter/profile

- Grid dùng minmax(0,1.5fr) minmax(0,1fr); các cột, header, form, vùng avatar có min-width:0/max-width:100%.
- Khu vực bảo mật cho phép nội dung email dài ngắt dòng, hàng thông tin wrap và form con co đúng chiều rộng; không cắt chữ bằng overflow:hidden.
- Đo DOM tại 1440, 1100, 901 và 390px: cột và nội dung nằm trong grid, scrollWidth không vượt clientWidth quá 1px.

## Kiểm chứng

- TypeScript: npm run typecheck — đạt.
- Playwright: **12/12** ca ở Desktop 1440×900 và Mobile 390×844 trên http://localhost:3000 — đạt, sử dụng HTTP fixture, không thao tác dữ liệu thật.
- Bao phủ bốn biến thể và reduced-motion; Recruiter lưu thành công/đóng/lỗi API/giữ input/đúng payload; Admin lưu thành công; lỗi đăng nhập và focus/aria-describedby; validation form tin tuyển dụng; Candidate lưu tùy chọn thông báo thành công/lỗi/giữ draft.
- Đã chụp và xem ảnh Recruiter desktop/mobile. Ảnh dưới frontend/test-results/inline-alerts/; component variants và lỗi đăng nhập cũng có ảnh.
- Quét AST không phát hiện InlineAlert lồng trong thẻ p. Không còn các khối notice, form-error, auth-error, auth-message hoặc admin-feedback viết tay độc lập ở app/ và components/.
- Không khẳng định đã kích hoạt từng nhánh API của cả 213 vị trí trên trình duyệt: toàn bộ được quét tĩnh, các luồng đại diện nêu trên được kiểm thử tương tác.
- Live edit, không build lại frontend/backend, không commit/push/deploy.

## Danh sách toàn bộ file và thông báo

Bảng liệt kê từng vị trí, điều kiện hiển thị và trích nội dung. Nội dung JSX đầy đủ có trong [inline-alert-inventory.json](inline-alert-inventory.json).

### frontend/app/admin/profile/page.tsx — 4 vị trí

| Dòng | Props / biến thể | Điều kiện | Nội dung thông báo / biến dữ liệu |
| --- | --- | --- | --- |
| 242 | variant="success" | profileSuccess | {profileSuccess} |
| 249 | variant="error" | profileError | {profileError} |
| 415 | variant="success" | passwordSuccess | {passwordSuccess} |
| 422 | variant="error" | passwordError | {passwordError} |

### frontend/app/admin/settings/page.tsx — 2 vị trí

| Dòng | Props / biến thể | Điều kiện | Nội dung thông báo / biến dữ liệu |
| --- | --- | --- | --- |
| 235 | variant="success" | successMessage | {successMessage} |
| 242 | variant="error" | errorMessage | {errorMessage} |

### frontend/app/auth/callback/page.tsx — 2 vị trí

| Dòng | Props / biến thể | Điều kiện | Nội dung thông báo / biến dữ liệu |
| --- | --- | --- | --- |
| 46 | variant="info" | pending | Đang hoàn tất đăng nhập… |
| 47 | variant="error" | error | {error} |

### frontend/app/candidate/applications/[applicationId]/page.tsx — 2 vị trí

| Dòng | Props / biến thể | Điều kiện | Nội dung thông báo / biến dữ liệu |
| --- | --- | --- | --- |
| 224 | variant="success" | withdrawSuccess | {withdrawSuccess} |
| 226 | variant="info" | Khối tĩnh / điều kiện từ component gọi | Lưu ý về đơn ứng tuyển {canWithdraw ? "Bạn có thể rút hồ sơ bất kỳ lúc nào trước khi xác nhận nhận việc (HIRED). Cập nhật hồ sơ cá nhân không tự động thay đổi đơn đã nộp." : "Hồ sơ đã kết thúc quy trình xét tuyển. Cập nhật hồ sơ cá nhân không thay đổi lịch sử đơn này."} |

### frontend/app/candidate/bookmarks/page.tsx — 1 vị trí

| Dòng | Props / biến thể | Điều kiện | Nội dung thông báo / biến dữ liệu |
| --- | --- | --- | --- |
| 66 | variant="success" | status | {status} |

### frontend/app/candidate/cvs/[cvId]/page.tsx — 1 vị trí

| Dòng | Props / biến thể | Điều kiện | Nội dung thông báo / biến dữ liệu |
| --- | --- | --- | --- |
| 53 | variant="error" | actionError | {actionError} |

### frontend/app/candidate/interviews/page.tsx — 2 vị trí

| Dòng | Props / biến thể | Điều kiện | Nội dung thông báo / biến dữ liệu |
| --- | --- | --- | --- |
| 88 | variant="success" | notice | {notice} |
| 89 | variant="error" | actionError | {actionError} Tải trạng thái mới |

### frontend/app/candidate/jobs/JobSalaryRange.tsx — 1 vị trí

| Dòng | Props / biến thể | Điều kiện | Nội dung thông báo / biến dữ liệu |
| --- | --- | --- | --- |
| 49 | variant="error" id="salary-error" | error | {error} |

### frontend/app/candidate/jobs/[jobId]/page.tsx — 3 vị trí

| Dòng | Props / biến thể | Điều kiện | Nội dung thông báo / biến dữ liệu |
| --- | --- | --- | --- |
| 169 | variant="info" | canApply | Tin này hiện không nhận thêm hồ sơ. Bạn vẫn có thể xem nội dung và tìm việc khác. |
| 184 | variant="error" | chatError / job.createdBy && account?.role === "CANDIDATE" | {chatError} |
| 192 | variant="warning" | recommendationError / canRecommend | Gợi ý tạm thời chưa sẵn sàng. Bạn vẫn có thể đọc và ứng tuyển tin này. |

### frontend/app/candidate/jobs/page.tsx — 7 vị trí

| Dòng | Props / biến thể | Điều kiện | Nội dung thông báo / biến dữ liệu |
| --- | --- | --- | --- |
| 407 | variant="error" id="skills-error" | formErrors.skills | {formErrors.skills} |
| 429 | variant="error" id="q-error" | formErrors.q | {formErrors.q} |
| 430 | variant="error" id="location-error" | formErrors.location | {formErrors.location} |
| 464 | variant="error" | activity.error | {activity.error} Tải lại danh sách đã lưu |
| 465 | variant="warning" | tooDeep &#124;&#124; (hasMore && nextOffsetTooDeep) | Đã tới giới hạn phân trang. Bạn có thể tải thêm hoặc thu hẹp bộ lọc. Tải thêm kết quả |
| 466 | variant="info" | searchRestartNotice | {searchRestartNotice} |
| 487 | variant="info" | !canRecommend | Đăng nhập bằng tài khoản ứng viên để xem gợi ý theo hồ sơ. |

### frontend/app/candidate/offers/[offerId]/page.tsx — 7 vị trí

| Dòng | Props / biến thể | Điều kiện | Nội dung thông báo / biến dữ liệu |
| --- | --- | --- | --- |
| 271 | variant="success" | offer.status === "ACCEPTED" | Chúc mừng bạn đã chấp nhận thư mời nhận việc! Phản hồi chấp thuận đã được ghi nhận thành công. Nhà tuyển dụng sẽ sớm liên hệ với bạn để hoàn tất thủ tục ký hợp đồng và chuẩn bị ngày làm việc đầu tiên. |
| 282 | variant="error" | offer.status === "DECLINED" / offer.status === "ACCEPTED" | Bạn đã từ chối thư mời nhận việc này {offer.responseNote ? 'Lý do đã gửi: "${offer.responseNote}"' : "Bạn đã từ chối lời mời nhận việc cho vị trí này."} |
| 294 | variant="warning" | isExpired &#124;&#124; offer.status === "EXPIRED" / offer.status === "DECLINED" / offer.status === "ACCEPTED" | Thư mời nhận việc đã hết thời hạn phản hồi Hạn phản hồi cho thư mời này đã kết thúc vào lúc {formattedExpiresAt} (GMT+7). Nếu bạn vẫn mong muốn làm việc tại vị trí này, vui lòng liên hệ trực tiếp với nhà tuyển dụng. |
| 443 | variant="error" id="offer-decline-error" | declineReasonError / showDeclineForm / canRespond | {declineReasonError} |
| 470 | variant="info" | !offer.status &#124;&#124; (offer.status !== "ACCEPTED" && offer.status !== "DECLINED" && !isExpired) / canRespond | Thư mời nhận việc đã kết thúc hoặc cần được tải lại trước khi phản hồi. |
| 476 | variant="success" | successMessage | {successMessage} |
| 482 | variant="warning" | responseError && recoveryView | {recoveryView.title} {recoveryView.description} {recoveryView.action.kind === "LINK" ? ( {recoveryView.action.label} ) : ( setReloadKey((value) => value + 1)} > {recoveryView.action.label} )} |

### frontend/app/candidate/profile/ProfileViewActivity.tsx — 1 vị trí

| Dòng | Props / biến thể | Điều kiện | Nội dung thông báo / biến dữ liệu |
| --- | --- | --- | --- |
| 26 | variant="error" | state === "error" / state === null | Chưa tải được lượt xem hồ sơ. setAttempt(value => value + 1)}>Thử lại |

### frontend/app/candidate/profile/RecruiterDiscoveryCard.tsx — 3 vị trí

| Dòng | Props / biến thể | Điều kiện | Nội dung thông báo / biến dữ liệu |
| --- | --- | --- | --- |
| 94 | variant="error" | cvError / discovery | Chưa tải được danh sách CV. Mở Quản lý CV |
| 123 | variant="success" | notice | {notice} |
| 124 | variant="error" | error | {error} |

### frontend/app/candidate/profile/cvs/builder/page.tsx — 1 vị trí

| Dòng | Props / biến thể | Điều kiện | Nội dung thông báo / biến dữ liệu |
| --- | --- | --- | --- |
| 205 | variant="error" | error / loading | {error} |

### frontend/app/candidate/profile/cvs/page.tsx — 7 vị trí

| Dòng | Props / biến thể | Điều kiện | Nội dung thông báo / biến dữ liệu |
| --- | --- | --- | --- |
| 291 | variant="error" | loadError | Chưa tải được danh sách CV. Hãy đóng cửa sổ và tải lại danh sách. |
| 292 | variant="error" | uploadError | {uploadError} |
| 294 | variant="warning" | cvs.length >= 5 | Bạn đã có 5 CV. Xóa bớt trước khi thêm mới. |
| 320 | variant="success" | notice | {notice} |
| 321 | variant="error" | error && !rename && !previewCv | {error} |
| 378 | variant="error" | error / previewCv | {error} |
| 407 | variant="error" | error / rename | {error} |

### frontend/app/candidate/profile/page.tsx — 6 vị trí

| Dòng | Props / biến thể | Điều kiện | Nội dung thông báo / biến dữ liệu |
| --- | --- | --- | --- |
| 303 | variant="error" | error | {error} |
| 470 | variant="success" | notice | {notice} |
| 497 | variant="error" | avatarError / (!loadError &#124;&#124; profile) / loading && !profile | {avatarError} Bạn có thể chọn lại ảnh bằng nút máy ảnh. |
| 499 | variant="info" | avatarNotice / (!loadError &#124;&#124; profile) / loading && !profile | {avatarNotice} |
| 521 | variant="error" | error / editingGeneral / (!loadError &#124;&#124; profile) / loading && !profile | {error} |
| 566 | variant="error" | cvError / (!loadError &#124;&#124; profile) / loading && !profile | Chưa tải được danh sách CV. Mở trang quản lý để thử lại. |

### frontend/app/candidate/settings/page.tsx — 2 vị trí

| Dòng | Props / biến thể | Điều kiện | Nội dung thông báo / biến dữ liệu |
| --- | --- | --- | --- |
| 118 | variant="success" | feedback === "saved" / draft / loadFailed | Đã lưu lựa chọn thông báo. |
| 119 | variant="error" | feedback === "error" / draft / loadFailed | Chưa lưu được lựa chọn. Vui lòng thử lại. |

### frontend/app/forgot-password/page.tsx — 2 vị trí

| Dòng | Props / biến thể | Điều kiện | Nội dung thông báo / biến dữ liệu |
| --- | --- | --- | --- |
| 39 | variant="info" | done | Nếu email đủ điều kiện, bạn sẽ nhận được liên kết đặt lại mật khẩu. |
| 40 | variant="error" id="forgot-error" | error | {error} |

### frontend/app/login/page.tsx — 1 vị trí

| Dòng | Props / biến thể | Điều kiện | Nội dung thông báo / biến dữ liệu |
| --- | --- | --- | --- |
| 100 | variant="error" id="login-error" | error | {error} |

### frontend/app/recruiter/applications/[applicationId]/interview/page.tsx — 4 vị trí

| Dòng | Props / biến thể | Điều kiện | Nội dung thông báo / biến dữ liệu |
| --- | --- | --- | --- |
| 210 | variant="success" | notice | {notice} |
| 211 | variant="error" | error | {error} |
| 233 | variant="success" | fbNotice / current && current.status !== "CANCELLED" && current.status !== "NO_SHOW" | {fbNotice} |
| 234 | variant="error" | fbError / current && current.status !== "CANCELLED" && current.status !== "NO_SHOW" | {fbError} |

### frontend/app/recruiter/applications/[applicationId]/offer/page.tsx — 4 vị trí

| Dòng | Props / biến thể | Điều kiện | Nội dung thông báo / biến dữ liệu |
| --- | --- | --- | --- |
| 308 | variant="error" | attachmentError / submitted | {attachmentError} |
| 312 | variant="error" | formError / submitted | {formError} |
| 314 | variant="warning" | application.status === "INTERVIEW" && interviewPassed === false / submitted | Chưa đủ điều kiện gửi thư mời nhận việc. Ứng viên cần hoàn tất buổi phỏng vấn và có kết quả đánh giá Đạt (PASS) trước khi gửi thư mời.{" "} Mở trang phỏng vấn để đánh giá |
| 321 | variant="error" | submitError / submitted | Chưa gửi được thư mời nhận việc. {submitError} |

### frontend/app/recruiter/company/new/page.tsx — 8 vị trí

| Dòng | Props / biến thể | Điều kiện | Nội dung thông báo / biến dữ liệu |
| --- | --- | --- | --- |
| 74 | variant="error" id="company-create-name-error" | errors.name | {errors.name} |
| 80 | variant="error" id="company-create-tax-code-error" | errors.taxCode | {errors.taxCode} |
| 86 | variant="error" id="company-create-industry-error" | errors.industry | {errors.industry} |
| 92 | variant="error" id="company-create-size-error" | errors.size | {errors.size} |
| 98 | variant="error" id="company-create-website-error" | errors.website | {errors.website} |
| 104 | variant="error" id="company-create-address-error" | errors.address | {errors.address} |
| 111 | variant="error" id="company-create-description-error" | errors.description | {errors.description} |
| 115 | variant="error" className="span-2" | submitError | Chưa tạo được hồ sơ. {toUserMessage(submitError)} {alreadyMember ? Mở hồ sơ hiện có : null} |

### frontend/app/recruiter/company/page.tsx — 13 vị trí

| Dòng | Props / biến thể | Điều kiện | Nội dung thông báo / biến dữ liệu |
| --- | --- | --- | --- |
| 451 | variant="success" | status | {status} |
| 456 | variant="error" | saveError | Chưa lưu được hồ sơ. {saveError} |
| 461 | variant="error" | verificationError | Chưa gửi lại được hồ sơ. {verificationError} |
| 471 | variant="error" aria-live="polite" | verification.tone === "danger" | {verification.title} {verification.description} {verification.rejectReason ? ( Lý do từ chối: {verification.rejectReason} ) : null} {verification.canResubmit && memberRole === "OWNER" ? ( {resubmitting ? "Đang gửi lại…" : "Gửi lại để xác minh"} ) : null} |
| 497 | variant="warning" aria-live="polite" | verification.tone === "warning" / verification.tone === "danger" | {verification.title} {verification.description} |
| 556 | variant="info" | editing && memberRole === "OWNER" | Hồ sơ pháp lý Đổi tên hoặc mã số thuế khi đã xác minh sẽ đưa công ty về trạng thái chờ duyệt. |
| 577 | variant="error" id="company-name-error" | errors.name / editing && memberRole === "OWNER" | {errors.name} |
| 593 | variant="error" id="tax-code-error" | errors.taxCode / editing && memberRole === "OWNER" | {errors.taxCode} |
| 608 | variant="error" id="company-industry-error" | errors.industry / editing && memberRole === "OWNER" | {errors.industry} |
| 624 | variant="error" id="company-size-error" | errors.size / editing && memberRole === "OWNER" | {errors.size} |
| 643 | variant="error" id="company-website-error" | errors.website / editing && memberRole === "OWNER" | {errors.website} |
| 659 | variant="error" id="company-address-error" | errors.address / editing && memberRole === "OWNER" | {errors.address} |
| 676 | variant="error" id="company-description-error" | errors.description / editing && memberRole === "OWNER" | {errors.description} |

### frontend/app/recruiter/dashboard/page.tsx — 1 vị trí

| Dòng | Props / biến thể | Điều kiện | Nội dung thông báo / biến dữ liệu |
| --- | --- | --- | --- |
| 65 | variant="warning" key={warning.code} | dashboard | Dữ liệu đang được hiển thị một phần. {dashboardWarningView(warning.code)} |

### frontend/app/recruiter/jobs/RecruiterCandidateRecommendations.tsx — 1 vị trí

| Dòng | Props / biến thể | Điều kiện | Nội dung thông báo / biến dữ liệu |
| --- | --- | --- | --- |
| 64 | variant="info" | !available | Gợi ý ứng viên chỉ khả dụng khi tin đang công khai và còn hạn nhận hồ sơ. |

### frontend/app/recruiter/jobs/[jobId]/edit/page.tsx — 16 vị trí

| Dòng | Props / biến thể | Điều kiện | Nội dung thông báo / biến dữ liệu |
| --- | --- | --- | --- |
| 198 | variant="warning" | Khối tĩnh / điều kiện từ component gọi | Bạn không có quyền chỉnh sửa tin này vì tin do thành viên khác trong công ty tạo. Chỉ người tạo tin hoặc Chủ sở hữu công ty mới có quyền sửa tin. |
| 225 | variant="warning" aria-labelledby="job-review-feedback" | job.rejectionReason && editable | Góp ý từ quản trị viên {job.rejectionReason} Góp ý sẽ được giữ để đối chiếu cho đến khi tin được gửi duyệt lại thành công. |
| 232 | variant="info" | !editable | Tin không còn ở trạng thái có thể sửa. Trạng thái hiện tại: {jobStatusLabel(job.status)} |
| 237 | variant="success" | successMessage | {successMessage} |
| 239 | variant="error" | mutationError | Chưa hoàn tất cập nhật tin. {mutationError} {savedForSubmission ? { void submitForReview(); }}>Thử gửi quản trị viên duyệt : null} |
| 270 | variant="error" id="title-error" | attempted && errors.title | {errors.title} |
| 275 | variant="error" id="location-error" | attempted && errors.location | {errors.location} |
| 289 | variant="error" id="experienceYears-error" | attempted && errors.experienceYears | {errors.experienceYears} |
| 294 | variant="error" id="quantity-error" | attempted && errors.quantity | {errors.quantity} |
| 299 | variant="error" id="deadline-error" | attempted && errors.deadline | {errors.deadline} |
| 305 | variant="error" id="currency-error" | attempted && errors.currency | {errors.currency} |
| 315 | variant="error" id="salary-error" | attempted && errors.salary / !draft.isNegotiable | {errors.salary} |
| 322 | variant="error" id="skills-error" | attempted && errors.skills | {errors.skills} |
| 327 | variant="error" id="description-error" | attempted && errors.description | {errors.description} |
| 332 | variant="error" id="requirements-error" | attempted && errors.requirements | {errors.requirements} |
| 337 | variant="error" id="benefits-error" | attempted && errors.benefits | {errors.benefits} |

### frontend/app/recruiter/jobs/[jobId]/preview/page.tsx — 2 vị trí

| Dòng | Props / biến thể | Điều kiện | Nội dung thông báo / biến dữ liệu |
| --- | --- | --- | --- |
| 86 | variant="info" | canManage / job | Đây là bản xem trước nội dung đã lưu. Bạn có thể chỉnh sửa hoặc quản lý trạng thái tin ở bước tiếp theo. |
| 88 | variant="info" | canManage / job | Bạn đang xem chi tiết tin tuyển dụng do thành viên khác trong công ty tạo (chế độ chỉ xem). |

### frontend/app/recruiter/jobs/new/page.tsx — 14 vị trí

| Dòng | Props / biến thể | Điều kiện | Nội dung thông báo / biến dữ liệu |
| --- | --- | --- | --- |
| 58 | variant="success" | createdJob | Đã lưu bản nháp “{createdJob.title}”. Trạng thái hiện tại: {jobStatusLabel(createdJob.status)} . Tin chưa được công khai. Kiểm tra và gửi duyệt Về danh sách |
| 64 | variant="error" | attempted && Object.keys(errors).length > 0 | Kiểm tra lại {Object.keys(errors).length} nhóm thông tin chưa hợp lệ. |
| 65 | variant="error" | errorMessage | Chưa lưu được bản nháp. {errorMessage} |
| 71 | variant="error" id="title-error" | attempted && errors.title | {errors.title} |
| 76 | variant="error" id="location-error" | attempted && errors.location | {errors.location} |
| 90 | variant="error" id="experienceYears-error" | attempted && errors.experienceYears | {errors.experienceYears} |
| 95 | variant="error" id="quantity-error" | attempted && errors.quantity | {errors.quantity} |
| 100 | variant="error" id="deadline-error" | attempted && errors.deadline | {errors.deadline} |
| 109 | variant="error" id="currency-error" | attempted && errors.currency | {errors.currency} |
| 120 | variant="error" id="salary-error" | attempted && errors.salary / !values.isNegotiable | {errors.salary} |
| 127 | variant="error" id="skills-error" | attempted && errors.skills | {errors.skills} |
| 132 | variant="error" id="description-error" | attempted && errors.description | {errors.description} |
| 137 | variant="error" id="requirements-error" | attempted && errors.requirements | {errors.requirements} |
| 142 | variant="error" id="benefits-error" | attempted && errors.benefits | {errors.benefits} |

### frontend/app/recruiter/jobs/page.tsx — 5 vị trí

| Dòng | Props / biến thể | Điều kiện | Nội dung thông báo / biến dữ liệu |
| --- | --- | --- | --- |
| 193 | variant="info" | membershipLoading | Đang xác định phạm vi tin theo vai trò công ty… |
| 196 | variant={scope.tone} | Khối tĩnh / điều kiện từ component gọi | {scope.label} {scope.description} |
| 198 | variant="warning" | !membershipLoading && membershipError | Chưa xác định được phạm vi vai trò. {membershipError} |
| 253 | variant="success" | actionStatus | {actionStatus} |
| 254 | variant="error" | actionError | Chưa đổi được trạng thái tin. {actionError} |

### frontend/app/recruiter/profile/page.tsx — 2 vị trí

| Dòng | Props / biến thể | Điều kiện | Nội dung thông báo / biến dữ liệu |
| --- | --- | --- | --- |
| 187 | variant="success" onClose={() => setProfileSuccess("")} | profileSuccess | {profileSuccess} |
| 194 | variant="error" | profileError | {profileError} |

### frontend/app/register/page.tsx — 3 vị trí

| Dòng | Props / biến thể | Điều kiện | Nội dung thông báo / biến dữ liệu |
| --- | --- | --- | --- |
| 107 | variant="warning" | notice | {notice} |
| 124 | variant="error" | error | {error} |
| 125 | variant="info" | notice | {notice} |

### frontend/app/reset-password/page.tsx — 2 vị trí

| Dòng | Props / biến thể | Điều kiện | Nội dung thông báo / biến dữ liệu |
| --- | --- | --- | --- |
| 57 | variant="success" | done | Mật khẩu đã được cập nhật. Hãy đăng nhập lại. |
| 63 | variant="error" | error | {error} |

### frontend/components/AccountSecuritySettings.tsx — 2 vị trí

| Dòng | Props / biến thể | Điều kiện | Nội dung thông báo / biến dữ liệu |
| --- | --- | --- | --- |
| 127 | variant="error" | error / open | {error} |
| 128 | variant="success" | saved / open | Đã đổi mật khẩu. |

### frontend/components/AdminWorkspace.tsx — 3 vị trí

| Dòng | Props / biến thể | Điều kiện | Nội dung thông báo / biến dữ liệu |
| --- | --- | --- | --- |
| 363 | variant="success" | notice | {notice} |
| 808 | variant="error" | editError / editingCompany | {editError} |
| 969 | variant="error" id="admin-command-error" | commandError / command | {commandError} |

### frontend/components/AiAssistantScreen.tsx — 4 vị trí

| Dòng | Props / biến thể | Điều kiện | Nội dung thông báo / biến dữ liệu |
| --- | --- | --- | --- |
| 154 | variant="warning" | cooldownSeconds > 0 | Bạn đã gửi quá nhanh. Có thể gửi lại sau {cooldownSeconds} giây . |
| 155 | variant="error" | error | {error} |
| 161 | variant="error" id="ai-chat-message-error" | validationAttempted && draftValidation.errorMessage | {draftValidation.errorMessage} |
| 170 | variant="warning" | Khối tĩnh / điều kiện từ component gọi | Tải lại trang hoặc bắt đầu hội thoại mới sẽ xóa các tin nhắn đang hiển thị. |

### frontend/components/ApplicationJourney.tsx — 1 vị trí

| Dòng | Props / biến thể | Điều kiện | Nội dung thông báo / biến dữ liệu |
| --- | --- | --- | --- |
| 205 | variant="info" | ordered.length | Chưa có lịch sử chuyển bước được ghi nhận. Trạng thái hiện tại hiển thị ở trên. |

### frontend/components/ApplicationOfferSummary.tsx — 5 vị trí

| Dòng | Props / biến thể | Điều kiện | Nội dung thông báo / biến dữ liệu |
| --- | --- | --- | --- |
| 146 | variant="success" | offer.status === "ACCEPTED" | {candidate ? "Bạn đã chấp nhận thư mời nhận việc này!" : "Ứng viên đã chấp nhận thư mời nhận việc"} {candidate ? "Chúc mừng bạn! Nhà tuyển dụng sẽ sớm liên hệ để hướng dẫn bạn hoàn tất các thủ tục nhận việc và chuẩn bị cho ngày làm việc đầu tiên." : "Ứng viên đã đồng ý với các điều kiện đãi ngộ và thời gian bắt đầu làm việc. Nhà tuyển dụng có thể chuyển trạn |
| 162 | variant="error" | offer.status === "DECLINED" / offer.status === "ACCEPTED" | {candidate ? "Bạn đã từ chối thư mời nhận việc này" : "Ứng viên đã từ chối thư mời nhận việc"} {offer.responseNote ? 'Lý do phản hồi: "${offer.responseNote}"' : candidate ? "Bạn đã từ chối thư mời nhận việc cho vị trí này." : "Ứng viên không cung cấp thêm lý do cụ thể."} |
| 180 | variant="warning" | isExpired &#124;&#124; offer.status === "EXPIRED" / offer.status === "DECLINED" / offer.status === "ACCEPTED" | Thư mời nhận việc đã hết hạn Thời hạn phản hồi cho thư mời này đã kết thúc vào{" "} {formatApplicationDate(offer.expiresAt)}. |
| 191 | variant="info" | isExpired &#124;&#124; offer.status === "EXPIRED" / offer.status === "DECLINED" / offer.status === "ACCEPTED" | {candidate ? "Thư mời đang chờ bạn xem xét và phản hồi" : "Thư mời đã được gửi và đang chờ ứng viên phản hồi"} Hạn phản hồi: {formatApplicationDate(offer.expiresAt)} (GMT+7). {candidate ? " Vui lòng phản hồi trước khi hết thời hạn quy định." : " Vui lòng theo dõi hoặc liên hệ ứng viên nếu sắp hết hạn."} |
| 300 | variant="info" | candidate | Trạng thái thư mời tách biệt với bước xét tuyển hồ sơ. Khi ứng viên chấp nhận hoặc từ chối, nhà tuyển dụng có thể chuyển trạng thái hồ sơ tại trang chi tiết ứng viên. |

### frontend/components/ApplyForm.tsx — 6 vị trí

| Dòng | Props / biến thể | Điều kiện | Nội dung thông báo / biến dữ liệu |
| --- | --- | --- | --- |
| 88 | variant="info" | !loading && !cvError && cvs.length === 0 | Bạn chưa có CV hoạt động. Xem hướng dẫn chuẩn bị CV |
| 89 | variant="error" | cvError | {cvError} setReload((value) => value + 1)}>Tải lại CV |
| 100 | variant={submitted ? "success" : "error"} | message | {message} |
| 102 | variant="warning" | cooldown | {cooldown.title} {cooldown.description} Có thể nộp lại: {cooldown.eligibleAtLabel} |
| 107 | variant="warning" | isAlreadyApplied | Bạn đã ứng tuyển vị trí này. Hồ sơ của bạn đang được nhà tuyển dụng xem xét và xử lý. Theo dõi hồ sơ đã gửi |
| 117 | variant="error" | responseError && !cooldown && !isAlreadyApplied | Chưa gửi được hồ sơ. {toUserMessage(responseError)} |

### frontend/components/BookmarkButton.tsx — 2 vị trí

| Dòng | Props / biến thể | Điều kiện | Nội dung thông báo / biến dữ liệu |
| --- | --- | --- | --- |
| 48 | variant="error" | error | {error} setReload((value) => value + 1)}>Tải lại trạng thái |
| 49 | variant="success" | !error && !loading && saved | Việc làm đã nằm trong danh sách đã lưu. |

### frontend/components/CompanyFollowButton.tsx — 1 vị trí

| Dòng | Props / biến thể | Điều kiện | Nội dung thông báo / biến dữ liệu |
| --- | --- | --- | --- |
| 149 | variant="error" | error | {error} |

### frontend/components/CompanyInvitationAcceptance.tsx — 3 vị trí

| Dòng | Props / biến thể | Điều kiện | Nội dung thông báo / biến dữ liệu |
| --- | --- | --- | --- |
| 66 | variant="success" aria-live="polite" | Khối tĩnh / điều kiện từ component gọi | ĐÃ THAM GIA {membership.name} Bạn đã tham gia với vai trò {companyMemberRoleLabel(membership.memberRole)} . Trạng thái công ty: {companyVerificationView(membership.verifiedStatus).title}. Mở hồ sơ công ty |
| 84 | variant="error" | failure | {failure.title} {failure.description} {failure.action === "OPEN_COMPANY" ? ( {failure.actionLabel} ) : failure.action === "RETRY" ? ( { void acceptToken(); }}>{failure.actionLabel} ) : ( {failure.actionLabel} )} |
| 118 | variant="error" id="accept-token-error" | tokenError | {tokenError} |

### frontend/components/CompanyMediaLibrary.tsx — 3 vị trí

| Dòng | Props / biến thể | Điều kiện | Nội dung thông báo / biến dữ liệu |
| --- | --- | --- | --- |
| 93 | variant="info" | items.length === 0 | Thư viện chưa có ảnh hoặc video. |
| 94 | variant="success" | status | {status} |
| 95 | variant="error" | error | {error} |

### frontend/components/CompanyMediaUploader.tsx — 2 vị trí

| Dòng | Props / biến thể | Điều kiện | Nội dung thông báo / biến dữ liệu |
| --- | --- | --- | --- |
| 136 | variant="success" | status | {status} |
| 137 | variant="error" | error | {error}{attempt.current?.uploaded ? " Tệp đã được gửi; thử lại sẽ tiếp tục bước kiểm tra hoặc lưu." : ""} |

### frontend/components/CompanyMemberInvitation.tsx — 4 vị trí

| Dòng | Props / biến thể | Điều kiện | Nội dung thông báo / biến dữ liệu |
| --- | --- | --- | --- |
| 77 | variant="success" | status | {status} |
| 78 | variant="error" | requestError | Chưa tạo được lời mời. {requestError} |
| 82 | variant="warning" | invitation | Mã lời mời chỉ hiển thị trong lần này Đóng hoặc tải lại trang sẽ không lấy lại được mã. Mời lại cùng email sẽ vô hiệu mã cũ. |
| 125 | variant="error" id="member-email-error" | emailError / invitation | {emailError} |

### frontend/components/CompanyMemberManagement.tsx — 3 vị trí

| Dòng | Props / biến thể | Điều kiện | Nội dung thông báo / biến dữ liệu |
| --- | --- | --- | --- |
| 122 | variant="success" | status | {status} |
| 123 | variant="error" | actionError | Chưa hoàn tất thao tác. {actionError} |
| 126 | variant="info" | !loading && !loadError && !canManage | Vai trò thành viên Bạn có thể xem hồ sơ công ty. Việc mời, xóa thành viên và chuyển quyền quản lý dành cho chủ sở hữu. |

### frontend/components/ConfirmationDialog.tsx — 1 vị trí

| Dòng | Props / biến thể | Điều kiện | Nội dung thông báo / biến dữ liệu |
| --- | --- | --- | --- |
| 72 | variant="error" | error | {error} |

### frontend/components/ConflictRecoveryPanel.tsx — 1 vị trí

| Dòng | Props / biến thể | Điều kiện | Nội dung thông báo / biến dữ liệu |
| --- | --- | --- | --- |
| 26 | variant="warning" aria-labelledby={headingId} | Khối tĩnh / điều kiện từ component gọi | CẦN BẠN QUYẾT ĐỊNH {resourceName} vừa được người khác sửa {snapshot.localVersion !== null && snapshot.serverVersion !== null ? ( v{snapshot.localVersion} → v{snapshot.serverVersion} ) : null} Dữ liệu bạn nhập vẫn được giữ. Hệ thống đã tải bản mới nhất để bạn so sánh và chưa tự gửi lại thay đổi. So sánh dữ liệu bạn nhập với bản mới nhất trên hệ thống Trường B |

### frontend/components/FloatingChatWidget.tsx — 5 vị trí

| Dòng | Props / biến thể | Điều kiện | Nội dung thông báo / biến dữ liệu |
| --- | --- | --- | --- |
| 322 | variant="warning" | featureState === "hidden" / (isOpen &#124;&#124; isPresent) | Tính năng Trợ lý AI hiện chưa sẵn sàng trên hệ thống. |
| 327 | variant="warning" | featureState === "forbidden" / (isOpen &#124;&#124; isPresent) | Quyền truy cập dành riêng cho tài khoản ứng viên. |
| 332 | variant="warning" | featureState === "reauthenticate" / (isOpen &#124;&#124; isPresent) | Phiên đăng nhập đã hết hạn. Vui lòng{" "} đăng nhập lại . |
| 436 | variant="warning" | cooldownSeconds > 0 / (isOpen &#124;&#124; isPresent) | Bạn đã gửi quá nhanh. Có thể gửi lại sau {cooldownSeconds} giây . |
| 443 | variant="error" | error / (isOpen &#124;&#124; isPresent) | {error} |

### frontend/components/ItemActionGroup.tsx — 1 vị trí

| Dòng | Props / biến thể | Điều kiện | Nội dung thông báo / biến dữ liệu |
| --- | --- | --- | --- |
| 26 | variant="error" | error | {error} |

### frontend/components/MessagesScreen.tsx — 2 vị trí

| Dòng | Props / biến thể | Điều kiện | Nội dung thông báo / biến dữ liệu |
| --- | --- | --- | --- |
| 1080 | variant="error" | olderError / selectedId | {olderError} void loadOlder()}>Thử lại |
| 1321 | variant="error" | actionError / selectedId | {actionError} |

### frontend/components/NotificationPopover.tsx — 1 vị trí

| Dòng | Props / biến thể | Điều kiện | Nội dung thông báo / biến dữ liệu |
| --- | --- | --- | --- |
| 54 | variant="error" | error | {error} void refresh()}>Thử lại |

### frontend/components/NotificationProvider.tsx — 1 vị trí

| Dòng | Props / biến thể | Điều kiện | Nội dung thông báo / biến dữ liệu |
| --- | --- | --- | --- |
| 321 | variant="error" | callError / ownsInbox && incomingCall | {callError} |

### frontend/components/RecruiterApplicationPipeline.tsx — 6 vị trí

| Dòng | Props / biến thể | Điều kiện | Nội dung thông báo / biến dữ liệu |
| --- | --- | --- | --- |
| 324 | variant="error" | filterError | {filterError} |
| 325 | variant="info" | driftNotice | {driftNotice} |
| 342 | variant="success" | actionStatus | {actionStatus} |
| 343 | variant="error" | actionError | Chưa hoàn tất thao tác. {actionError} |
| 452 | variant="warning" | matchState | AI chưa sẵn sàng. {matchState.message} {matchState.polling ? "Tự thử lại sau 5s…" : ""} |
| 545 | variant="error" id={'reject-error-${application.id}'} | validationErrors[application.id] / hasRejectAction | {validationErrors[application.id]} |

### frontend/components/RecruiterCvAccess.tsx — 2 vị trí

| Dòng | Props / biến thể | Điều kiện | Nội dung thông báo / biến dữ liệu |
| --- | --- | --- | --- |
| 69 | variant="success" | status | {status} |
| 70 | variant="error" | error | {error} |

### frontend/components/RecruiterEvaluation.tsx — 1 vị trí

| Dòng | Props / biến thể | Điều kiện | Nội dung thông báo / biến dữ liệu |
| --- | --- | --- | --- |
| 104 | variant="error" id={'evaluation-error-${applicationId}'} | error / loaded && !loading && !loadError && !evaluated / open | {error} |

### frontend/components/RecruiterProfileAccess.tsx — 1 vị trí

| Dòng | Props / biến thể | Điều kiện | Nội dung thông báo / biến dữ liệu |
| --- | --- | --- | --- |
| 89 | variant="error" | error | {error} void load(viewId)}>Thử lại |

### frontend/components/RecruiterRegisterPage.tsx — 4 vị trí

| Dòng | Props / biến thể | Điều kiện | Nội dung thông báo / biến dữ liệu |
| --- | --- | --- | --- |
| 93 | variant="warning" | notice | {notice} |
| 95 | variant="error" | error | {error} |
| 113 | variant="error" | error | {error} |
| 114 | variant="info" | notice | {notice} |

### frontend/components/ReportScreen.tsx — 2 vị trí

| Dòng | Props / biến thể | Điều kiện | Nội dung thông báo / biến dữ liệu |
| --- | --- | --- | --- |
| 110 | variant="success" | done | Báo cáo đã được ghi nhận để quản trị viên xem xét. |
| 115 | variant="error" | error | {error} |

### frontend/components/RoleLoginPage.tsx — 2 vị trí

| Dòng | Props / biến thể | Điều kiện | Nội dung thông báo / biến dữ liệu |
| --- | --- | --- | --- |
| 113 | variant="error" id="portal-login-error" | error | {error} |
| 116 | variant="info" | isAdmin | Sử dụng tài khoản quản trị được cấp. Không chia sẻ thông tin đăng nhập với người khác. |

### frontend/components/StateFeedback.tsx — 1 vị trí

| Dòng | Props / biến thể | Điều kiện | Nội dung thông báo / biến dữ liệu |
| --- | --- | --- | --- |
| 19 | variant="error" | Khối tĩnh / điều kiện từ component gọi | {title && {title} } {description && {description} } {children} {onRetry ? {actionLabel ?? "Tải lại"} : href && actionLabel ? {actionLabel} : null} |

### frontend/components/admin/AdminDashboard.tsx — 3 vị trí

| Dòng | Props / biến thể | Điều kiện | Nội dung thông báo / biến dữ liệu |
| --- | --- | --- | --- |
| 290 | variant="error" | dateError | {dateError} |
| 295 | variant="error" | exportError | {exportError} |
| 326 | variant="warning" | activity.pendingDays > 0 / activity / activityError && !activity / activityLoading && !activity | {activity.liveRecalculated ? 'Số liệu kỳ này được tính trực tiếp từ sự kiện đã ghi nhận vì còn ${activity.pendingDays} ngày chờ tổng hợp.' : 'Có ${activity.pendingDays} ngày chờ tổng hợp. Số liệu hoạt động hiện có thể chưa đầy đủ.'} |

### frontend/components/admin/AdminDataTable.tsx — 9 vị trí

| Dòng | Props / biến thể | Điều kiện | Nội dung thông báo / biến dữ liệu |
| --- | --- | --- | --- |
| 710 | variant="info" | subTab === "overview" | Hồ sơ pháp lý Đổi tên hoặc mã số thuế khi đã xác minh sẽ đưa công ty về trạng thái chờ duyệt. |
| 720 | variant="warning" aria-live="polite" | verifiedStatus === "PENDING" && !isSuspended / subTab === "overview" | Đang chờ xác minh Hồ sơ đã được gửi và đang chờ Admin xem xét. |
| 726 | variant="success" aria-live="polite" | verifiedStatus === "VERIFIED" && !isSuspended / subTab === "overview" | Đã xác minh Hồ sơ công ty đã được kiểm duyệt và xác thực hợp lệ trên hệ thống. |
| 734 | variant="error" aria-live="polite" | verifiedStatus === "REJECTED" && !isSuspended / subTab === "overview" | Đã từ chối xác minh Hồ sơ doanh nghiệp đã bị từ chối yêu cầu xác thực. {rejectReason && ( Lý do từ chối: {rejectReason} )} |
| 745 | variant="error" aria-live="polite" | isSuspended / subTab === "overview" | Doanh nghiệp đang bị đình chỉ Công ty đang tạm thời bị ẩn khỏi hệ thống. {suspensionReason && ( Lý do đình chỉ: {suspensionReason} )} |
| 1354 | variant="warning" aria-live="polite" | status === "PENDING_APPROVAL" && !isSuspended | ⏳ Tin tuyển dụng đang chờ phê duyệt Tin tuyển dụng do nhà tuyển dụng đăng tải đang chờ Quản trị viên xem xét nội dung và phê duyệt để xuất bản công khai. |
| 1363 | variant="success" aria-live="polite" | status === "PUBLISHED" && !isSuspended | ✅ Tin tuyển dụng đang hoạt động Tin đã được duyệt và đang xuất bản trên hệ thống. Ứng viên có thể xem và nộp hồ sơ ứng tuyển. |
| 1372 | variant="error" aria-live="polite" | status === "REJECTED" && !isSuspended | ❌ Tin tuyển dụng đã bị từ chối Tin không đạt tiêu chuẩn phê duyệt hoặc vi phạm chính sách đăng tuyển. {Boolean(row.rejectionReason) && ( Lý do từ chối: {String(row.rejectionReason)} )} |
| 1383 | variant="error" aria-live="polite" | isSuspended | 🚫 Tin tuyển dụng đang bị gỡ bỏ Tin đã bị tạm dừng hiển thị đối với ứng viên và cộng đồng. {Boolean(row.suspensionReason) && ( Lý do gỡ: {String(row.suspensionReason)} )} |

### frontend/components/discovery/LocationPicker.tsx — 1 vị trí

| Dòng | Props / biến thể | Điều kiện | Nội dung thông báo / biến dữ liệu |
| --- | --- | --- | --- |
| 70 | variant="error" | error / loading / !provinceCode | Chưa tải được danh sách xã/phường. setReload(current => current + 1)}>Thử lại |
