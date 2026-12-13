# Tiến Trình Nâng Cấp AI Chatbot & Giao Diện Floating 3 Role

> Trạng thái: **Hoàn thành triển khai & kiểm thử (Phương án A — Read-Only `ChatToolRegistry` in-process + Hybrid Search + Streaming SSE + Floating UI 3 Role)**.

## 1. Tổng quan mục tiêu & Ràng buộc kiến trúc

- **Nguyên tắc Read-Only tuyệt đối**: Chatbot chỉ đọc dữ liệu nội bộ CareerHub (`GET` qua Gateway, `READ ONLY` transaction trên `pgvector`), tuyệt đối không có quyền ghi/sửa/xóa dữ liệu.
- **Không lấy ngữ cảnh trang Web hiện tại**: Không truyền `page_context` từ trình duyệt; bổ sung quy tắc rõ ràng trong System Prompt để AI hiểu nó không nhìn thấy màn hình/tab người dùng đang mở.
- **Xử lý lỗi gõ phím / Telex / viết tắt tiếng Việt**: Kết hợp khả năng hiểu ngữ cảnh của LLM (sửa lỗi kiểu `"haff nooij"` → `"Hà Nội"`, `"hoof chis minh"` → `"Hồ Chí Minh"`, `"ddaf nawngx"` → `"Đà Nẵng"`) với tầng chuẩn hóa alias địa điểm trong `chat_tools.py` và cơ chế **Relaxed Retry** khi bộ lọc quá chặt.
- **Hỗ trợ đầy đủ 3 Role (`CANDIDATE`, `RECRUITER`, `ADMIN`) & Kho tri thức nghiệp vụ CareerHub**: Mở quyền truy cập chatbot cho cả 3 vai trò, cô lập quyền tool cá nhân cho `CANDIDATE`, và bổ sung đầy đủ tri thức nghiệp vụ hệ thống.
- **Streaming Token (SSE) & Giao diện Floating mới**:
  - Endpoint `POST /chat/stream` (`text/event-stream`) qua Nginx (`proxy_buffering off`), giữ `POST /chat` tương thích ngược.
  - Icon chatbot cố định bên phải màn hình cho cả 3 role (bấm mở/tắt, bấm ra ngoài tự ẩn).
  - Xóa nút `"Trợ lý AI"` ở sidebar dashboard (`WorkspaceShell`) và footer (`PublicShell`).
  - Thay nút thu nhỏ trong hộp chat bằng nút **Phóng to / Thu gọn vừa phải** với hiệu ứng **elastic nhanh** (`360ms cubic-bezier(0.34, 1.48, 0.64, 1)`) và bố cục nội dung căn chỉnh tương ứng.

---

## 2. Nhật ký tiến trình công việc

### Giai đoạn 0 — Chẩn đoán & Đồng bộ dữ liệu gốc (Hoàn thành)
- [x] Mở tiến trình SSH tunnel read-only kết nối DB server (`127.0.0.1:15432`) và tái hiện chính xác 4 nguyên nhân khiến câu hỏi `"tìm việc odoo"` trả sai trên Production.
- [x] Viết và chạy script đồng bộ [sync_jobs_es_and_vectors.py](file:///b:/Code/Project/Recruitment-System/scripts/sync_jobs_es_and_vectors.py):
  - Đồng bộ `13/13` tin tuyển dụng bị thiếu qua `job.job_index_sync` và `job.job_event_outbox`.
  - Xác nhận **`327/327`** tin `PUBLISHED` đã có vector trong `ai.job_embeddings` và **`5/5`** job Odoo đã lên Elasticsearch `job_index_v4`.

### Giai đoạn 1 — Backend `ai-service`: Read-Only `ChatToolRegistry`, Tri thức nghiệp vụ & Hybrid Search (Hoàn thành)
- [x] Tạo [chat_tools.py](file:///b:/Code/Project/Recruitment-System/services/ai-service/app/chat_tools.py) (Phương án A: `search_jobs` hỗ trợ đủ `salary_min` & `salary_max`, `get_job_market_stats` thống kê lương trung bình/min/max theo khu vực & ngành, `get_my_job_recommendations`, `search_companies`, `get_my_portal_data`, chuẩn hóa lỗi gõ Telex/viết tắt địa điểm & cô lập quyền theo role).
- [x] Mở rộng [database.py](file:///b:/Code/Project/Recruitment-System/services/ai-service/app/database.py) với `calculate_batch(cv_id, job_ids)` và `get_job_market_stats(...)` chạy trong transaction `READ ONLY` (`hasData: false` khi không có dữ liệu).
- [x] Ép buộc gắn `hasData: false` + `noDataNotice` vào context JSON bất cứ khi nào API/DB không có dữ liệu khớp để AI tuyệt đối không bịa thông tin.
- [x] Mở rộng [chat_guide.py](file:///b:/Code/Project/Recruitment-System/services/ai-service/app/chat_guide.py) với tri thức nghiệp vụ tổng quan CareerHub và quy trình chi tiết của cả 3 role (`CANDIDATE`, `RECRUITER`, `ADMIN`).
- [x] Cập nhật [chat_prompt.py](file:///b:/Code/Project/Recruitment-System/services/ai-service/app/chat_prompt.py) (quy tắc không có ngữ cảnh trang web hiện tại, hướng dẫn sửa lỗi gõ Telex/chính tả khi trích xuất tham số tool, chống bịa job khi 0 kết quả).
- [x] Cập nhật [chat_context.py](file:///b:/Code/Project/Recruitment-System/services/ai-service/app/chat_context.py), [chat_recommendation.py](file:///b:/Code/Project/Recruitment-System/services/ai-service/app/chat_recommendation.py) & [docker-compose.prod.yml](file:///b:/Code/Project/Recruitment-System/docker-compose.prod.yml) (bổ sung `CHAT_CONTEXT_GATEWAY_URL=http://api-gateway:8080`, `search_jobs_for_chat` với Relaxed Retry, `search_companies_for_chat`, `fetch_portal_topics`, và formatter danh sách job card chuẩn).

### Giai đoạn 2 — Backend `ai-service`: Streaming SSE (`POST /chat/stream`) & Xác thực 3 Role (Hoàn thành)
- [x] Mở rộng `AnthropicChatProvider` và `GeminiChatProvider` trong [chat_provider.py](file:///b:/Code/Project/Recruitment-System/services/ai-service/app/chat_provider.py) hỗ trợ multi-tool decision + `stream_text(...)`.
- [x] Mở rộng `ChatService` trong [chat_service.py](file:///b:/Code/Project/Recruitment-System/services/ai-service/app/chat_service.py) hỗ trợ `user_role`, luồng Hybrid Tool-Calling cho cả `reply(...)` và `start_stream(...)`, hủy stream / nhả fenced lock an toàn khi ngắt kết nối.
- [x] Cập nhật [main.py](file:///b:/Code/Project/Recruitment-System/services/ai-service/app/main.py): mở xác thực cho `{"CANDIDATE", "RECRUITER", "ADMIN"}` và thêm route `POST /chat/stream`.

### Giai đoạn 3 — API Gateway (Nginx) (Hoàn thành)
- [x] Thêm location unbuffered SSE cho `/ai/chat/stream` trong [nginx.conf](file:///b:/Code/Project/Recruitment-System/infra/nginx/nginx.conf) và `/api/ai/chat/stream` trong [nginx.prod.conf](file:///b:/Code/Project/Recruitment-System/infra/nginx/nginx.prod.conf).

### Giai đoạn 4 — Frontend: SSE Consumer & Giao diện Floating Chatbot 3 Role (Elastic Expand) (Hoàn thành)
- [x] Cập nhật [apiClientCore.ts](file:///b:/Code/Project/Recruitment-System/frontend/lib/apiClientCore.ts), [person2AiPublicRoutes.ts](file:///b:/Code/Project/Recruitment-System/frontend/lib/person2AiPublicRoutes.ts), [aiChatConversation.ts](file:///b:/Code/Project/Recruitment-System/frontend/lib/aiChatConversation.ts), [AiChatSources.tsx](file:///b:/Code/Project/Recruitment-System/frontend/components/AiChatSources.tsx), tạo [aiChatStream.ts](file:///b:/Code/Project/Recruitment-System/frontend/lib/aiChatStream.ts), và bổ sung `streamAiChatMessage` trong [person2Api.ts](file:///b:/Code/Project/Recruitment-System/frontend/lib/person2Api.ts).
- [x] Cập nhật [DeferredAppTools.tsx](file:///b:/Code/Project/Recruitment-System/frontend/components/DeferredAppTools.tsx), [WorkspaceShell.tsx](file:///b:/Code/Project/Recruitment-System/frontend/components/WorkspaceShell.tsx), [PublicShell.tsx](file:///b:/Code/Project/Recruitment-System/frontend/components/PublicShell.tsx) (hiện ở cả 3 role, xóa nút `"Trợ lý AI"` ở dashboard/footer).
- [x] Thiết kế lại [FloatingChatWidget.tsx](file:///b:/Code/Project/Recruitment-System/frontend/components/FloatingChatWidget.tsx) & [FloatingChatWidget.module.css](file:///b:/Code/Project/Recruitment-System/frontend/components/FloatingChatWidget.module.css) (nút icon nổi bên phải, bấm mở/tắt, bấm ra ngoài tự ẩn, nút phóng to vừa phải với hiệu ứng elastic nhanh & căn chỉnh nội dung tương ứng, nút Dừng khi đang stream) và đồng bộ streaming trên [AiAssistantScreen.tsx](file:///b:/Code/Project/Recruitment-System/frontend/components/AiAssistantScreen.tsx).

### Giai đoạn 5 — Kiểm thử tự động & Thực nghiệm trên dữ liệu thật (Hoàn thành)
- [x] Backend `ai-service` unit tests (`test_chat_*.py` + [test_chat_tools_and_streaming.py](file:///b:/Code/Project/Recruitment-System/services/ai-service/tests/unit/test_chat_tools_and_streaming.py)): **`93/93 passed`** (`0 failed`).
- [x] Frontend TypeScript check (`npx tsc --noEmit`): **exit code `0`** (`0 errors`).
- [x] Frontend API & SSE unit tests (`npm run test:api`, bao gồm [aiChatStream.test.ts](file:///b:/Code/Project/Recruitment-System/frontend/lib/aiChatStream.test.ts)): **`193/193 passed`** (`0 failed`).
- [x] Live read-only smoke test với Gemini thật + Elasticsearch thật (`https://careerhub.ddns.net`):
  - `"tìm việc odoo ở haff nooij"` → Tự sửa Telex thành `"Hà Nội"` và trả đủ **`5/5` job Odoo** kèm `mã việc <uuid>`.
  - `"CareerHub là gì? Trang web này dùng để làm gì?"` → Trả lời đầy đủ tổng quan nền tảng CareerHub.
  - `"job này lương bao nhiêu?"` → Xác nhận rõ không nhìn thấy trang/màn hình đang mở và mời người dùng nêu tên vị trí.
  - `[RECRUITER] "Quy trình xác minh công ty và đăng tin tuyển dụng trên CareerHub"` → Trả lời chính xác nghiệp vụ Recruiter, không còn bị lỗi `403`.
