import { NextRequest, NextResponse } from "next/server";

const accounts = {
  CANDIDATE: { id: "demo-candidate", email: "ungvien@careerhub.test", role: "CANDIDATE" as const },
  RECRUITER: { id: "demo-recruiter", email: "nhatuyendung@careerhub.test", role: "RECRUITER" as const },
  ADMIN: { id: "demo-admin", email: "quantri@careerhub.test", role: "ADMIN" as const },
};
const jobs = [
  { id: "job-frontend-001", title: "Frontend Developer", companyName: "TechVision", company: { name: "TechVision", logoUrl: null }, location: "Hà Nội", salaryMin: 18000000, salaryMax: 25000000, currency: "VND", type: "FULLTIME", jobType: "FULL_TIME", level: "Senior", experienceYears: 3, skills: ["React", "TypeScript", "Next.js"], description: "Xây dựng sản phẩm web hiện đại cùng đội ngũ sản phẩm giàu kinh nghiệm.", status: "PUBLISHED", createdAt: "2026-12-02T08:00:00.000Z", deadline: "2027-01-30", aggregateVersion: 12 },
  { id: "job-ai-002", title: "AI Engineer", companyName: "Nova Labs", company: { name: "Nova Labs", logoUrl: null }, location: "TP. Hồ Chí Minh", salaryMin: 24000000, salaryMax: 35000000, currency: "VND", type: "FULLTIME", jobType: "FULL_TIME", level: "Mid-level", experienceYears: 2, skills: ["Python", "PyTorch", "PostgreSQL"], description: "Phát triển các sản phẩm AI và hệ thống tìm kiếm thông minh.", status: "PUBLISHED", createdAt: "2026-12-01T08:00:00.000Z", deadline: "2027-02-15", aggregateVersion: 3 },
  { id: "job-product-003", title: "Product Manager", companyName: "Mây Studio", company: { name: "Mây Studio", logoUrl: null }, location: "Đà Nẵng", salaryMin: 30000000, salaryMax: 42000000, currency: "VND", type: "REMOTE", jobType: "REMOTE", level: "Lead", experienceYears: 5, skills: ["Product strategy", "Agile", "Analytics"], description: "Dẫn dắt roadmap sản phẩm và phối hợp cùng các nhóm kỹ thuật.", status: "PUBLISHED", createdAt: "2026-11-28T08:00:00.000Z", deadline: "2027-02-01", aggregateVersion: 4 },
  { id: "job-hr-004", title: "Chuyên viên tuyển dụng", companyName: "TechVision", company: { name: "TechVision", logoUrl: null }, location: "Hà Nội", salaryMin: 14000000, salaryMax: 20000000, currency: "VND", type: "FULLTIME", jobType: "FULL_TIME", level: "Junior", experienceYears: 1, skills: ["Recruitment", "Communication"], description: "Cùng xây dựng trải nghiệm ứng viên thân thiện và hiệu quả.", status: "PUBLISHED", createdAt: "2026-11-25T08:00:00.000Z", deadline: "2027-01-15", aggregateVersion: 2 },
];
const company = { id: "cmp-techvision", name: "TechVision", shortName: "TechVision", slug: "techvision", industry: "Công nghệ thông tin", size: "201–500 nhân viên", address: "Cầu Giấy, Hà Nội", description: "Đội ngũ công nghệ phát triển sản phẩm số phục vụ hàng triệu người dùng.", website: "https://careerhub.test", taxCode: "0101234567", verifiedStatus: "VERIFIED", verificationStatus: "VERIFIED", aggregateVersion: 5, logoUrl: null, logo: null, media: [], followersCount: 1280, createdAt: "2024-01-10T00:00:00.000Z", updatedAt: "2026-12-01T00:00:00.000Z" };
const applications = [
  { id: "app-001", candidateId: "demo-candidate", candidateName: "Nguyễn Minh Anh", email: "ungvien@careerhub.test", jobId: "job-frontend-001", jobTitle: "Frontend Developer", companyName: "TechVision", status: "REVIEWING", version: 3, matchScore: 92, createdAt: "2026-12-02T08:00:00.000Z", hasCv: true },
  { id: "app-002", candidateId: "demo-candidate", candidateName: "Nguyễn Minh Anh", email: "ungvien@careerhub.test", jobId: "job-ai-002", jobTitle: "AI Engineer", companyName: "Nova Labs", status: "APPLIED", version: 1, matchScore: 78, createdAt: "2026-12-04T08:00:00.000Z", hasCv: true },
  { id: "app-003", candidateId: "demo-candidate", candidateName: "Nguyễn Minh Anh", email: "ungvien@careerhub.test", jobId: "job-product-003", jobTitle: "Product Manager", companyName: "Mây Studio", status: "INTERVIEW", version: 2, matchScore: 85, createdAt: "2026-12-05T08:00:00.000Z", hasCv: true },
];
const interviews = [{ id: "interview-001", applicationId: "app-003", candidateId: "demo-candidate", interviewerId: "demo-recruiter", roundNumber: 1, scheduledStart: "2026-12-12T03:00:00.000Z", scheduledEnd: "2026-12-12T03:45:00.000Z", timeZone: "Asia/Ho_Chi_Minh", durationMinutes: 45, mode: "ONLINE", location: null, roomUrl: "/interviews/interview-001/room", notes: "Trao đổi về kinh nghiệm sản phẩm", status: "SCHEDULED", version: 1 }];
const mockCvs = [{ id: "cv-001", title: "CV Frontend Developer", type: "ONLINE", isDefault: true, aggregateVersion: 2, createdAt: "2026-11-20T00:00:00.000Z", updatedAt: "2026-12-01T00:00:00.000Z", revisionNumber: 2, templateId: "modern", contentJson: { fullName: "Nguyễn Minh Anh", headline: "Frontend Developer", contact: "Hà Nội · ungvien@careerhub.test", summary: "Kỹ sư phần mềm với 4 năm kinh nghiệm.", sections: [{ title: "Kinh nghiệm", text: "Phát triển sản phẩm web với React và TypeScript." }] } }, { id: "cv-002", title: "CV Product Engineer", type: "UPLOAD", isDefault: false, aggregateVersion: 1, createdAt: "2026-10-15T00:00:00.000Z", revisionNumber: 1 }];
const notifications = [
  { id: "ntf-001", title: "Hồ sơ của bạn đang được xem", body: "TechVision vừa xem hồ sơ ứng tuyển Frontend Developer.", type: "application_update", is_read: false, created_at: "2026-12-06T09:30:00.000Z" },
  { id: "ntf-002", title: "Lịch phỏng vấn mới", body: "Bạn có lịch trao đổi vào ngày 12/12.", type: "interview", is_read: false, created_at: "2026-12-05T14:00:00.000Z" },
  { id: "ntf-003", title: "Gợi ý việc làm mới", body: "Có 4 công việc phù hợp với hồ sơ của bạn.", type: "job_recommendation", is_read: true, created_at: "2026-12-04T08:00:00.000Z" },
];
const users = [
  { id: "u-001", fullName: "Nguyễn Minh Anh", email: "ungvien@careerhub.test", role: "CANDIDATE", status: "ACTIVE", createdAt: "2026-10-12T00:00:00.000Z" },
  { id: "u-002", fullName: "Trần Hoàng Nam", email: "nhatuyendung@careerhub.test", role: "RECRUITER", status: "ACTIVE", createdAt: "2026-09-20T00:00:00.000Z" },
  { id: "u-003", fullName: "Lê Thu Hà", email: "ha@example.test", role: "CANDIDATE", status: "ACTIVE", createdAt: "2026-08-01T00:00:00.000Z" },
];
const adminJobStatus: Record<string, string> = { "job-frontend-001": "PUBLISHED", "job-ai-002": "PENDING_APPROVAL", "job-product-003": "PENDING_APPROVAL", "job-hr-004": "DRAFT" };
const adminCompanyStatus: Record<string, string> = { "cmp-techvision": "VERIFIED", "cmp-nova": "PENDING" };
const moderation: Record<string, boolean> = {};
const interviewsResponse = (items = interviews) => ({ items, nextCursor: null, asOf: new Date().toISOString() });
const ok = (body: unknown, status = 200) => NextResponse.json(
  status >= 400 ? body : { data: body, meta: null },
  { status },
);

function selectedRole(request: NextRequest) {
  const value = request.cookies.get("careerhub_mock_role")?.value;
  return value && value in accounts ? value as keyof typeof accounts : "CANDIDATE";
}

export async function GET(request: NextRequest, context: { params: { mock: string[] } }) {
  if (process.env.MOCK_API !== "true") return ok({ code: "NOT_FOUND", message: "API route not found" }, 404);
  const path = "/" + (context.params.mock || []).join("/");
  const role = selectedRole(request);
  const user = accounts[role];
  const query = request.nextUrl.searchParams;
  if (path === "/mock/session") return ok({ enabled: true, role, user });
  if (path === "/auth/me") return ok(user);
  if (path === "/auth/me/recruiter-profile") return ok({ fullName: "Trần Hoàng Nam", phone: "0901 234 567", avatarUrl: null, companyId: company.id });
  if (path === "/admin/profile") return ok({ fullName: "Lê Thu Hà", avatarUrl: null });
  if (path === "/profile/me/view-activity") return ok({ totalViews: 38, uniqueRecruiters: 21 });
  if (path === "/profile/cvs") return ok(mockCvs);
  if (/^\/profile\/cvs\/[^/]+\/download-url$/.test(path)) return ok({ url: "/api/mock/files/cv-001.pdf" });
  if (/^\/profile\/cvs\/[^/]+$/.test(path)) return ok(mockCvs.find(cv => path.endsWith(cv.id)) || mockCvs[0]);
  if (/^\/profile\/[^/]+$/.test(path)) return ok({ userId: user.id, fullName: role === "CANDIDATE" ? "Nguyễn Minh Anh" : user.email, headline: "Frontend Developer · React / TypeScript", summary: "Kỹ sư phần mềm với 4 năm kinh nghiệm phát triển sản phẩm web, chú trọng hiệu năng và trải nghiệm người dùng.", phone: "0908 123 456", address: "Cầu Giấy, Hà Nội", githubUrl: "https://github.com", linkedinUrl: "https://linkedin.com", portfolioUrl: "https://portfolio.example", avatarUrl: null, completionPercent: 82, missingSections: ["Chứng chỉ"], educations: [{ id: "edu-1", school: "Đại học Bách Khoa Hà Nội", major: "Khoa học máy tính", startDate: "2017-09", endDate: "2021-06" }], experiences: [{ id: "exp-1", company: "Mây Studio", position: "Frontend Developer", startDate: "2022-01", isCurrent: true }], skills: [{ id: "sk-1", name: "React" }, { id: "sk-2", name: "TypeScript" }, { id: "sk-3", name: "UI/UX" }], certificates: [], projects: [{ id: "pr-1", name: "CareerHub", description: "Nền tảng tuyển dụng" }] });
  if (path === "/interviews/my" || path === "/interviews" || path === "/interviews/calendar") return ok(interviewsResponse());
  if (/^\/interviews\/[^/]+$/.test(path)) return ok(interviews[0]);
  if (path === "/notifications/stream") return new Response("retry: 60000\n: mock stream ready\n\n", { headers: { "Content-Type": "text/event-stream; charset=utf-8", "Cache-Control": "no-cache, no-transform", Connection: "keep-alive" } });
  if (path === "/notifications/unread-count") return ok({ unread_count: notifications.filter(item => !item.is_read).length, unread_message_count: 1, unread_notification_count: notifications.filter(item => !item.is_read).length });
  if (path === "/notifications") return NextResponse.json({ data: notifications, meta: { nextCursor: null, hasMore: false } });
  if (path === "/chat/chats") return ok([{ id: "chat-001", title: role === "CANDIDATE" ? "TechVision" : "Nguyễn Minh Anh", is_group: false, created_at: "2026-11-21T08:00:00.000Z", updated_at: "2026-12-06T11:00:00.000Z", last_message_at: "2026-12-06T11:00:00.000Z", last_message_content: "Cảm ơn bạn, hẹn gặp ở vòng trao đổi nhé!", unread_count: 1, counterpart: { user_id: role === "CANDIDATE" ? accounts.RECRUITER.id : accounts.CANDIDATE.id, kind: role === "CANDIDATE" ? "COMPANY" : "CANDIDATE", display_name: role === "CANDIDATE" ? "TechVision" : "Nguyễn Minh Anh", company_id: role === "CANDIDATE" ? company.id : undefined } }]);
  if (/\/messages$/.test(path)) return ok([{ id: "msg-001", conversation_id: "chat-001", sender_id: accounts.RECRUITER.id, content: "Chào bạn, hồ sơ của bạn rất phù hợp với vị trí Frontend Developer.", created_at: "2026-12-06T10:00:00.000Z" }, { id: "msg-002", conversation_id: "chat-001", sender_id: user.id, content: "Cảm ơn bạn, hẹn gặp ở vòng trao đổi nhé!", created_at: "2026-12-06T11:00:00.000Z" }]);
  if (path === "/companies/search" || path === "/companies") {
    const allCompanies = [company, { ...company, id: "cmp-nova", name: "Nova Labs", slug: "nova-labs", industry: "Trí tuệ nhân tạo", size: "51–200 nhân viên" }];
    const term = (query.get("q") || "").toLocaleLowerCase("vi");
    return ok(allCompanies.filter(item => `${item.name} ${item.industry} ${item.address}`.toLocaleLowerCase("vi").includes(term)));
  }
  if (path.startsWith("/companies/")) return ok(company);
  if (path === "/companies/mine" || path === "/companies/me") return ok({ ...company, memberRole: "OWNER" });
  if (path === "/admin/stats/snapshot") return ok({
    capturedAt: new Date().toISOString(),
    metrics: Object.fromEntries(Object.entries({
      TOTAL_ACCOUNTS: 2486, CANDIDATES: 1980, RECRUITERS: 506, VERIFIED_COMPANIES: 178,
      SEARCHABLE_JOBS: 126, PENDING_COMPANIES: 8, PENDING_JOBS: 14, OPEN_REPORTS: 3, PROCESSING_REPORTS: 2,
    }).map(([key, value]) => [key, { value, available: true, lowerBound: false }])),
  });
  if (path === "/admin/stats/activity") {
    const from = query.get("from") || "2026-11-08"; const to = query.get("to") || "2026-12-07";
    const day = new Date(`${from}T00:00:00Z`); const daily = [];
    while (day.toISOString().slice(0, 10) <= to && daily.length < 100) { const date = day.toISOString().slice(0, 10); daily.push({ stat_date: date, metric: "APPLIED", value: 6 + (daily.length % 8) }, { stat_date: date, metric: "JOBS_PUBLISHED", value: 2 + (daily.length % 4) }, { stat_date: date, metric: "HIRED", value: daily.length % 3 }); day.setUTCDate(day.getUTCDate() + 1); }
    return ok({ range: { period: query.get("period") || "30d", from, to, previousFrom: null, previousTo: null, bucket: "DAY", timezone: "UTC" }, totals: { JOBS_PUBLISHED: 126, APPLIED: 1842, INTERVIEW: 318, OFFER: 102, HIRED: 74 }, previousTotals: { JOBS_PUBLISHED: 109, APPLIED: 1608, INTERVIEW: 284, OFFER: 88, HIRED: 61 }, daily, funnel: [{ stage: "APPLIED", count: 1842, rate: 100 }, { stage: "INTERVIEW", count: 318, rate: 17.3 }, { stage: "OFFER", count: 102, rate: 5.5 }, { stage: "HIRED", count: 74, rate: 4 }], aggregatedThrough: to, firstRecordedDate: from, pendingDays: 0, liveRecalculated: true });
  }
  if (path === "/admin/audit-logs") return ok({ items: [{ id: "audit-1", action: "COMPANY_VERIFIED", actorName: "Lê Thu Hà", targetName: "TechVision", createdAt: "2026-12-06T08:00:00.000Z" }, { id: "audit-2", action: "JOB_APPROVED", actorName: "Lê Thu Hà", targetName: "Frontend Developer", createdAt: "2026-12-05T14:00:00.000Z" }] });
  if (path.startsWith("/admin/")) {
    if (path === "/admin/settings" || path === "/admin/settings/public") return ok({ siteName: "CareerHub", registrationEnabled: true, maintenanceMode: false, allowCandidateRegistration: true, allowRecruiterRegistration: true });
    const q = (query.get("q") || query.get("email") || "").toLocaleLowerCase("vi");
    const page = Math.max(Number(query.get("page") || 1), 1); const limit = Math.max(Number(query.get("limit") || 20), 1);
    const paginate = (items: Record<string, unknown>[]) => {
      const searched = items.filter(item => JSON.stringify(item).toLocaleLowerCase("vi").includes(q));
      const status = query.get("status");
      const filtered = !status || status === "ALL" ? searched : searched.filter(item => String(item.status || item.verifiedStatus || item.verificationStatus) === status);
      return { items: filtered.slice((page - 1) * limit, page * limit), total: filtered.length };
    };
    if (path.includes("companies")) return ok(paginate([company, { ...company, id: "cmp-nova", name: "Nova Labs", slug: "nova-labs", verifiedStatus: adminCompanyStatus["cmp-nova"], verificationStatus: adminCompanyStatus["cmp-nova"], isSuspended: moderation["cmp-nova"] ?? false }]));
    if (path.includes("jobs")) return ok(paginate(jobs.map(item => ({ ...item, status: adminJobStatus[item.id] || item.status, isSuspended: moderation[item.id] ?? false }))));
    if (path.includes("reports")) return ok(paginate([{ id: "rep-001", type: "MISLEADING_CONTENT", reason: "Thông tin tuyển dụng chưa rõ ràng", status: "OPEN", createdAt: "2026-12-05T08:00:00.000Z" }, { id: "rep-002", type: "SPAM", reason: "Nội dung trùng lặp", status: "PROCESSING", createdAt: "2026-12-04T08:00:00.000Z" }]));
    if (path.includes("users")) return ok(paginate(users));
    return ok({ items: [], total: 0 });
  }
  if (path === "/jobs/search") {
    const term = (query.get("q") || query.get("keyword") || "").toLocaleLowerCase("vi");
    const location = (query.get("location") || "").toLocaleLowerCase("vi");
    const salaryMin = Number(query.get("salaryMin") || 0); const salaryMax = Number(query.get("salaryMax") || Number.MAX_SAFE_INTEGER);
    const skills = (query.get("skills") || "").split(",").map(value => value.trim().toLocaleLowerCase("vi")).filter(Boolean);
    const years = query.get("experienceYears"); const band = query.get("experienceBand"); const type = query.get("jobType");
    const list = jobs.filter(job => {
      const text = `${job.title} ${job.companyName} ${job.location} ${job.skills.join(" ")}`.toLocaleLowerCase("vi");
      const yearMatch = band === "5_PLUS" ? job.experienceYears >= 5 : band ? job.experienceYears <= Number(band) : !years || job.experienceYears <= Number(years);
      return text.includes(term) && job.location.toLocaleLowerCase("vi").includes(location)
        && job.salaryMax >= salaryMin && job.salaryMin <= salaryMax
        && skills.every(skill => job.skills.some(value => value.toLocaleLowerCase("vi").includes(skill)))
        && yearMatch && (!type || job.jobType === type);
    }).sort((a, b) => query.get("sort") === "SALARY_DESC" ? b.salaryMax - a.salaryMax : b.createdAt.localeCompare(a.createdAt));
    const page = Math.max(Number(query.get("page") || 1), 1); const limit = Math.max(Number(query.get("limit") || 10), 1); const offset = (page - 1) * limit;
    const items = list.slice(offset, offset + limit).map(job => ({ id: job.id, companyId: job.id === "job-frontend-001" || job.id === "job-hr-004" ? company.id : `cmp-${job.id}`, companyName: job.companyName, title: job.title, jobType: job.jobType, location: job.location, experienceYears: job.experienceYears, salaryMin: job.salaryMin, salaryMax: job.salaryMax, currency: job.currency, isNegotiable: false, description: job.description, requirements: job.skills.join("\n"), benefits: "Bảo hiểm sức khỏe\nLinh hoạt thời gian", skills: job.skills, deadline: job.deadline, status: job.status, aggregateVersion: job.aggregateVersion, createdAt: job.createdAt, updatedAt: job.createdAt }));
    return ok({ items, total: list.length, page, limit, source: "POSTGRESQL", hasMore: offset + limit < list.length, nextCursor: null });
  }
  if (path === "/jobs/mine") return ok(jobs.map(item => ({ ...item, status: item.id === "job-frontend-001" ? "PUBLISHED" : item.id === "job-ai-002" ? "PENDING_APPROVAL" : "DRAFT" })));
  if (/^\/jobs\/[^/]+$/.test(path)) return ok(jobs.find(item => path.endsWith(item.id)) || jobs[0]);
  if (path === "/applications/mine" || path === "/applications" || path === "/applications/bookmarks") return ok(applications);
  if (path === "/calls") return ok([]);
  if (path === "/auth/me/recruiter-company" || path === "/companies/by-user/demo-recruiter") return ok({ ...company, memberRole: "OWNER" });
  if (path === "/admin/companies") return ok({ items: [company], total: 1 });
  return ok({ items: [], total: 0, mock: true });
}

export async function POST(request: NextRequest, context: { params: { mock: string[] } }) { return mutate(request, context); }
export async function PUT(request: NextRequest, context: { params: { mock: string[] } }) { return mutate(request, context); }
export async function PATCH(request: NextRequest, context: { params: { mock: string[] } }) { return mutate(request, context); }
export async function DELETE(request: NextRequest, context: { params: { mock: string[] } }) { return mutate(request, context); }

async function mutate(request: NextRequest, context: { params: { mock: string[] } }) {
  if (process.env.MOCK_API !== "true") return ok({ code: "NOT_FOUND" }, 404);
  const path = "/" + (context.params.mock || []).join("/");
  const body = await request.json().catch(() => ({})) as Record<string, unknown>;
  if (path === "/mock/session") {
    const role = String(body.role || "CANDIDATE").toUpperCase() as keyof typeof accounts;
    if (!(role in accounts)) return ok({ code: "INVALID_ROLE" }, 400);
    const response = ok({ enabled: true, role, user: accounts[role] });
    response.cookies.set("careerhub_mock_role", role, { httpOnly: true, sameSite: "lax", path: "/", maxAge: 60 * 60 * 12 });
    return response;
  }
  if (path === "/auth-cookie/login" || path === "/auth-cookie/refresh" || path === "/auth-cookie/verify") return ok({ user: accounts[selectedRole(request)] });
  if (path === "/auth/register") {
    const role = body.role === "RECRUITER" ? "RECRUITER" : "CANDIDATE";
    const response = ok({ registrationId: "registration-demo" }, 201);
    response.cookies.set("careerhub_mock_role", role, { httpOnly: true, sameSite: "lax", path: "/", maxAge: 60 * 60 * 12 });
    return response;
  }
  if (path === "/auth/forgot-password" || path === "/auth/reset-password" || path === "/auth/otp/resend") return ok({ success: true, message: "Thao tác demo đã hoàn tất." });
  if (path === "/profile/cvs") {
    const cv = { id: `cv-${Date.now()}`, title: String(body.title || "CV mới"), type: "UPLOAD", isDefault: mockCvs.length === 0, aggregateVersion: 1, createdAt: new Date().toISOString(), revisionNumber: 1 };
    mockCvs.unshift(cv);
    return ok(cv, 201);
  }
  const cvMatch = path.match(/^\/profile\/cvs\/([^/]+)(?:\/default)?$/);
  if (cvMatch) {
    const cv = mockCvs.find(item => item.id === cvMatch[1]);
    if (request.method === "DELETE") {
      const index = mockCvs.findIndex(item => item.id === cvMatch[1]); if (index >= 0) mockCvs.splice(index, 1);
      if (mockCvs[0] && !mockCvs.some(item => item.isDefault)) mockCvs[0].isDefault = true;
      return ok({ deletionMode: "DELETED" });
    }
    if (cv) { if (path.endsWith("/default")) mockCvs.forEach(item => { item.isDefault = item.id === cv.id; }); else if (typeof body.title === "string") cv.title = body.title; cv.aggregateVersion += 1; }
    return ok(cv || mockCvs[0]);
  }
  const companyMatch = path.match(/^\/admin\/companies\/([^/]+)\/verify$/);
  if (companyMatch) {
    adminCompanyStatus[companyMatch[1]] = body.decision === "REJECT" ? "REJECTED" : "VERIFIED";
    return ok({ id: companyMatch[1], verifiedStatus: adminCompanyStatus[companyMatch[1]], aggregateVersion: company.aggregateVersion + 1 });
  }
  const jobStatusMatch = path.match(/^\/admin\/jobs\/([^/]+)\/(approve|reject)$/);
  if (jobStatusMatch) {
    adminJobStatus[jobStatusMatch[1]] = jobStatusMatch[2] === "approve" ? "PUBLISHED" : "REJECTED";
    return ok({ id: jobStatusMatch[1], status: adminJobStatus[jobStatusMatch[1]], aggregateVersion: 2 });
  }
  const moderationMatch = path.match(/^\/admin\/(?:jobs|companies)\/([^/]+)\/moderation$/);
  if (moderationMatch) {
    moderation[moderationMatch[1]] = Boolean(body.suspended);
    return ok({ id: moderationMatch[1], isSuspended: moderation[moderationMatch[1]], aggregateVersion: Number(body.expectedVersion || 1) + 1 });
  }
  const joinMatch = path.match(/^\/interviews\/([^/]+)\/join$/);
  if (joinMatch) return ok({ token: "mock-room-token", livekit_url: "ws://127.0.0.1:9", room_name: "careerhub-demo-interview", room_url: `http://localhost:3000/interviews/${joinMatch[1]}/room`, interview: interviews[0] });
  if (/\/notifications\/[^/]+\/read$/.test(path) || path.endsWith("/notifications/read-all")) return ok({ success: true });
  if (path.startsWith("/jobs/") || path === "/jobs") return ok(jobs.find(job => path.includes(job.id)) || { ...jobs[0], ...body, status: "PENDING_APPROVAL" }, 201);
  if (path.includes("/applications")) return ok({ ...applications[0], ...body, status: "REVIEWING", version: 4 }, 201);
  if (path.includes("/interviews")) return ok({ ...interviews[0], ...body, id: "interview-002", status: "SCHEDULED", version: 1 }, 201);
  if (path.includes("/messages") || path.endsWith("/chats")) return ok({ id: `msg-${Date.now()}`, conversation_id: path.split("/").at(-2) || "chat-001", sender_id: selectedRole(request) === "CANDIDATE" ? accounts.CANDIDATE.id : accounts.RECRUITER.id, content: body.content || body.message || "Tin nhắn demo đã gửi", created_at: new Date().toISOString() }, 201);
  if (path.includes("/companies")) return ok({ ...company, ...body, aggregateVersion: company.aggregateVersion + 1 });
  if (path.startsWith("/profile/")) return ok({ userId: selectedRole(request), ...body, completionPercent: 88 });
  if (path.includes("/calls")) return ok({ id: "call-demo-001", status: "RINGING" }, 201);
  if (path === "/auth-cookie/logout") return ok({ success: true });
  return ok({ success: true, message: "Đã lưu trong phiên mock.", ...body });
}
