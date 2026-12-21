import { chooseSelect, nativeSelect } from "./helpers/select";
import { expect, test, type Page, type Route } from "@playwright/test";

const api = "http://127.0.0.1:4173/api";
const userId = "1795c0de-7908-4ab5-9bed-4c4f1cf9c211";
const applicationId = "2795c0de-7908-4ab5-9bed-4c4f1cf9c211";
const jobId = "3795c0de-7908-4ab5-9bed-4c4f1cf9c211";
const interviewId = "4795c0de-7908-4ab5-9bed-4c4f1cf9c211";
const application = { id: applicationId, jobId, companyId: jobId, candidateId: userId,
  jobTitle: "Backend Engineer live fixture", status: "INTERVIEW", version: 4,
  appliedAt: "2026-10-01T00:00:00Z", updatedAt: "2026-10-01T00:00:00Z", matchScore: null };
const interview = { id: interviewId, applicationId, roundNumber: 1,
  scheduledStart: "2030-01-15T02:30:00Z", scheduledEnd: "2030-01-15T03:15:00Z",
  timeZone: "Asia/Ho_Chi_Minh", durationMinutes: 45, mode: "OFFLINE", location: "Fixture office", status: "SCHEDULED" };
const appointmentLocal = new Date(Date.now() + 2 * 86400000 + 7 * 3600000).toISOString().slice(0,16);
const updatedLocal = new Date(Date.now() + 3 * 86400000 + 7 * 3600000).toISOString().slice(0,16);
const reply = (route: Route, data: unknown, status = 200) => route.fulfill({ status, contentType: "application/json",
  body: JSON.stringify(status < 400 ? { data, meta: null } : data) });

async function login(page: Page, role: "CANDIDATE" | "RECRUITER" | "ADMIN", destination: string) {
  await page.route(api + "/auth/me", r => reply(r, { code: "AUTH_INVALID" }, 401));
  await page.route(api + "/auth-cookie/refresh", r => reply(r, { code: "AUTH_INVALID" }, 401));
  await page.route(api + "/notifications**", r => reply(r, r.request().url().includes("unread-count") ? { unread_count: 0 } : []));
  await page.route(api + "/profile/" + userId, r => reply(r, { fullName: "Fixture Candidate" }));
  await page.route(api + "/auth-cookie/login", r => reply(r, { user: { id: userId, email: "fixture@example.test", role } }));
  await page.goto((role === "ADMIN" ? "/admin/login" : role === "RECRUITER" ? "/recruiter/login" : "/login") + "?returnTo=" + encodeURIComponent(destination));
  await page.getByLabel(role === "ADMIN" ? "Email quản trị" : role === "RECRUITER" ? "Email công việc" : "Email", { exact: true }).fill("fixture@example.test");
  await page.getByLabel("Mật khẩu", { exact: true }).fill("FixturePassword123");
  await page.getByRole("button", { name: "Đăng nhập", exact: true }).click();
  await expect(page).toHaveURL("http://127.0.0.1:4173" + destination);
}

for (const role of ["CANDIDATE", "RECRUITER", "ADMIN"] as const) {
  test(`${role} inbox displays legacy system notifications in Vietnamese and preserves user text and read actions`, async ({ page }) => {
    await login(page, role, `/${role.toLowerCase()}/notifications`);
    let marked = false;
    const rows = () => [
      { id: userId, type: "APPLICATION_STATUS_CHANGED", title: "Application status updated", body: "The application for Backend Engineer is now REVIEWING.",
        metadata: { application_id: applicationId }, is_read: marked, created_at: "2026-11-13T03:00:00Z" },
      { id: interviewId, type: "INTERVIEW_SCHEDULED", title: "Interview scheduled", body: "A new interview has been scheduled. Open the app for details.",
        metadata: { interview_id: interviewId, application_id: applicationId }, is_read: true, created_at: "2026-11-13T02:00:00Z" },
      { id: jobId, type: "new_message", title: "Tin nhắn mới", body: "Please bring your CV. Java & TypeScript.",
        metadata: { conversation_id: jobId }, is_read: true, created_at: "2026-11-13T01:00:00Z" },
    ];
    await page.route(api + "/notifications**", route => {
      const url = new URL(route.request().url());
      if (route.request().method() === "PATCH") { marked = true; return reply(route, {}); }
      return reply(route, url.pathname.endsWith("unread-count") ? { unread_count: marked ? 0 : 1 } : rows());
    });
    const refresh = page.getByRole("button", { name: "Tải lại thông báo", exact: true });
    await expect(refresh).toBeEnabled();
    await refresh.click();
    const inbox = page.getByRole("region", { name: "Danh sách thông báo" });
    await expect(inbox.getByRole("heading", { name: "Trạng thái hồ sơ ứng tuyển đã cập nhật" })).toBeVisible();
    await expect(inbox.getByText("Hồ sơ ứng tuyển vị trí Backend Engineer đã chuyển sang trạng thái: Đang xem xét.", { exact: true })).toBeVisible();
    await expect(inbox.getByRole("heading", { name: "Lịch phỏng vấn mới" })).toBeVisible();
    await expect(inbox.getByText("Please bring your CV. Java & TypeScript.", { exact: true })).toBeVisible();
    await expect(inbox).not.toContainText(/Application status updated|Interview scheduled|REVIEWING/);
    const applicationNotice = inbox.getByRole("article").filter({ has: page.getByRole("heading", { name: "Trạng thái hồ sơ ứng tuyển đã cập nhật" }) });
    if (role === "ADMIN") await expect(applicationNotice.getByRole("link")).toHaveCount(0);
    else await expect(applicationNotice.getByRole("link", { name: "Xem chi tiết" })).toHaveAttribute("href", `/${role.toLowerCase()}/applications/${applicationId}`);
    await applicationNotice.getByRole("button", { name: "Đánh dấu đã đọc", exact: true }).click();
    await expect(applicationNotice.getByText("Đã đọc", { exact: true })).toBeVisible();
    expect(marked).toBe(true);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  });
}

test("Candidate calendar reads actual scoped API rows and presents GMT+7 without a fake online room", async ({ page }) => {
  await page.route(api + "/interviews/my**", route => {
    const url = new URL(route.request().url());
    expect(url.searchParams.get("view")).toBe("ALL");
    expect(url.searchParams.has("candidateId")).toBe(false);
    return reply(route, { items: [interview], nextCursor: null });
  });
  await login(page, "CANDIDATE", "/candidate/interviews");
  await expect(page.getByRole("heading", { name: "Lời mời phỏng vấn" })).toBeVisible();
  await expect(page.getByText(/09:30/)).toBeVisible();
  await expect(page.getByText(/Fixture office/)).toBeVisible();
  await expect(page.getByRole("link", { name: "Xem đơn ứng tuyển" })).toHaveAttribute("href", "/candidate/applications/" + applicationId);
  await expect(page.getByRole("link", { name: "Vào phòng phỏng vấn" })).toHaveCount(0);
  await expect(page.getByText("Công ty Cổ phần Mộc Công Nghệ")).toHaveCount(0);
});

test("Recruiter application list reads the company pipeline without a fake fixture or job filter", async ({ page }) => {
  await page.route(api + "/applications/**", route => {
    const url = new URL(route.request().url());
    expect(url.searchParams.has("job_id")).toBe(false);
    return reply(route, { items: [application], totalElements: 1, page: 0, size: 20, totalPages: 1 });
  });
  await login(page, "RECRUITER", "/recruiter/applications");
  await expect(page.getByRole("link", { name: "Chi tiết và lịch sử" })).toHaveAttribute("href", "/recruiter/applications/" + applicationId);
  await expect(page.getByRole("link", { name: "Xem lịch phỏng vấn" })).toBeVisible();
  await expect(page.getByText("Nguyễn Văn A", { exact: true })).toHaveCount(0);
});

test("candidate online calendar uses Vietnamese mode labels without exposing transport names", async ({ page }) => {
  await page.route(api + "/interviews/my**", route => reply(route, { items: [{ ...interview, mode: "ONLINE", location: null }], nextCursor: null }));
  await login(page, "CANDIDATE", "/candidate/interviews");
  await expect(page.getByText("Phỏng vấn trực tuyến", { exact: true })).toBeVisible();
  await expect(page.locator("main")).not.toContainText(/Video Room|LiveKit|WebRTC|ONLINE|OFFLINE/);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test("recruiter interview options use Vietnamese labels and preserve mode values", async ({ page }) => {
  await page.route(api + "/applications/" + applicationId, route => reply(route, application));
  await page.route(api + "/interviews?**", route => reply(route, { items: [], nextCursor: null }));
  await login(page, "RECRUITER", `/recruiter/applications/${applicationId}/interview`);
  const mode = page.getByRole("combobox", { name: "Hình thức phỏng vấn", exact: true });
  await expect(await nativeSelect(mode)).toHaveValue("ONLINE");
  await mode.click();
  await expect(page.getByRole("option", { name: "Phỏng vấn trực tuyến", exact: true })).toHaveAttribute("data-option-value", "ONLINE");
  await expect(page.getByRole("option", { name: "Phỏng vấn trực tiếp", exact: true })).toHaveAttribute("data-option-value", "OFFLINE");
  await page.keyboard.press("Escape");
  await chooseSelect(mode, "OFFLINE");
  await expect(page.getByLabel("Địa điểm phỏng vấn", { exact: true })).toBeVisible();
  await expect(page.locator("main")).not.toContainText(/Video Room|LiveKit|WebRTC/);
});

test("single appointment is confirmed by the candidate and a recruiter correction needs new consent", async ({ page, context }, testInfo) => {
  test.setTimeout(120_000);
  let records: (typeof interview & { confirmedAt?: string | null; scheduleRevision?: number; rescheduleReason?: string; reschedulePreferredSlots?: string[] })[] = [];
  const revisionId = "5795c0de-7908-4ab5-9bed-4c4f1cf9c211";
  const candidate = await context.browser()!.newPage({ viewport: testInfo.project.use.viewport, locale: "vi-VN", timezoneId: "Asia/Ho_Chi_Minh" });
  async function mock(target: Page) {
    await target.route(api + "/applications/" + applicationId, route => reply(route, application));
    await target.route(api + "/applications/my", route => reply(route, [application]));
    await target.route(api + "/interviews**", route => {
      const request = route.request();
      const pathname = new URL(request.url()).pathname;
      if (request.method() === "GET") return reply(route, { items: records, nextCursor: null });
      if (pathname === "/api/interviews" && request.method() === "POST") {
        const body = request.postDataJSON();
        expect(body.timeZone).toBe("Asia/Ho_Chi_Minh");
        expect(body.roundNumber).toBe(1);
        expect(records).toHaveLength(0);
        records = [{ ...interview, mode: body.mode, location: body.location, roundNumber: body.roundNumber, scheduledStart: body.scheduledStart, scheduledEnd: new Date(Date.parse(body.scheduledStart) + body.durationMinutes * 60000).toISOString(), scheduleRevision: 1 }];
        return reply(route, records[0], 201);
      }
      const id = pathname.split("/")[3];
      const current = records.find(record => record.id === id)!;
      if (pathname.endsWith("/confirm")) {
        expect(current.status).toBe("SCHEDULED");
        current.status = "CONFIRMED"; current.confirmedAt = new Date().toISOString();
        return reply(route, current);
      }
      const body = request.postDataJSON();
      if (pathname.endsWith("/reschedule")) {
        expect(current.status).toBe("CONFIRMED");
        expect(body.preferredSlots).toBeUndefined();
        current.status = "CANCELLED";
        const next = { ...interview, id: revisionId, roundNumber: current.roundNumber, mode: body.mode, location: body.location, scheduleRevision: 2, confirmedAt: null, scheduledStart: body.scheduledStart, scheduledEnd: new Date(Date.parse(body.scheduledStart) + body.durationMinutes * 60000).toISOString() };
        records.push(next);
        return reply(route, next);
      }
      throw new Error("Unexpected interview request " + pathname);
    });
  }
  try {
    await mock(page); await mock(candidate);
    await login(page, "RECRUITER", `/recruiter/applications/${applicationId}/interview`);
    await chooseSelect(page.getByRole("combobox", { name: "Hình thức phỏng vấn", exact: true }), "OFFLINE");
    await page.getByLabel("Ngày giờ phỏng vấn (GMT+7)", { exact: true }).fill(appointmentLocal);
    await page.getByLabel("Địa điểm phỏng vấn", { exact: true }).fill("Văn phòng CareerHub, tầng 3");
    await page.getByRole("button", { name: "Gửi lịch phỏng vấn", exact: true }).click();
    await expect(page.getByText("Đã gửi lịch phỏng vấn. Đang chờ ứng viên xác nhận.", { exact: true })).toBeVisible();
    await login(candidate, "CANDIDATE", "/candidate/interviews");
    await candidate.getByRole("button", { name: "Xác nhận tham gia", exact: true }).click();
    await expect(candidate.getByRole("article")).toContainText("Đã xác nhận");
    await expect(candidate.getByRole("button", { name: "Xin dời lịch", exact: true })).toHaveCount(0);
    await expect(candidate.getByRole("button", { name: "Hủy lịch", exact: true })).toHaveCount(0);
    await expect(candidate.getByRole("button", { name: "Xác nhận tham gia", exact: true })).toHaveCount(0);
    await page.getByRole("button", { name: "Làm mới", exact: true }).click();
    await expect(page.getByRole("button", { name: "Gửi lịch phỏng vấn", exact: true })).toHaveCount(0);
    await expect(page.getByLabel("Vòng phỏng vấn", { exact: true })).toHaveCount(0);
    await expect(page.getByRole("button", { name: /Chấm điểm|Tạo vòng|Tạo lịch mới/ })).toHaveCount(0);
    await page.getByRole("button", { name: "Sửa lịch hẹn", exact: true }).click();
    await page.getByLabel("Ngày giờ phỏng vấn (GMT+7)", { exact: true }).fill(updatedLocal);
    await page.getByRole("button", { name: "Lưu và gửi lại lịch", exact: true }).click();
    await expect(page.getByText("Đã gửi lịch phỏng vấn. Đang chờ ứng viên xác nhận.", { exact: true })).toBeVisible();
    await candidate.getByRole("button", { name: "Làm mới", exact: true }).click();
    await candidate.getByRole("button", { name: "Cần xác nhận", exact: true }).click();
    await expect(candidate.getByRole("article")).toHaveCount(1);
    await expect(candidate.getByRole("article")).toContainText("Lịch cập nhật lần 1");
    await candidate.getByRole("button", { name: "Xác nhận tham gia", exact: true }).click();
    await expect(candidate.getByRole("article")).toHaveCount(0);
    await candidate.getByRole("button", { name: "Tất cả", exact: true }).click();
    await page.getByRole("button", { name: "Làm mới", exact: true }).click();
    await expect(page.getByRole("region", { name: "Lịch phỏng vấn hiện tại" }).getByRole("article").first()).toContainText("Đã xác nhận");
    for (const [target, role] of [[page, "recruiter"], [candidate, "candidate"]] as const) {
      expect(await target.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      await target.evaluate(() => { if (document.activeElement instanceof HTMLElement) document.activeElement.blur(); window.scrollTo(0, 0); });
      await target.screenshot({ path: testInfo.outputPath(role + "-interviews.png"), fullPage: true });
    }
  } finally { await candidate.context().close(); }
});

test("Recruiter schedules via API, preserves GMT+7 and retries a failed request with the same id", async ({ page }) => {
  await page.route(api + "/applications/" + applicationId, r => reply(r, application));
  await page.route(api + "/interviews?**", route => reply(route, { items: [], nextCursor: null }));
  const bodies: Record<string, unknown>[] = [];
  await page.route(api + "/interviews", route => {
    bodies.push(route.request().postDataJSON());
    return bodies.length === 1 ? reply(route, { code: "INTERVIEW_UNAVAILABLE" }, 503) : reply(route, interview, 201);
  });
  await login(page, "RECRUITER", "/recruiter/applications/" + applicationId + "/interview");
  await expect(page.getByLabel("Vòng phỏng vấn")).toHaveCount(0);
  await page.getByLabel("Ngày giờ phỏng vấn (GMT+7)").fill(appointmentLocal);
  await chooseSelect(page.getByRole("combobox", { name: "Hình thức phỏng vấn", exact: true }), "OFFLINE");
  await page.getByLabel("Địa điểm").fill("Fixture office");
  await page.getByRole("button", { name: "Gửi lịch phỏng vấn" }).click();
  await expect(page.getByRole("alert").first()).toBeVisible();
  expect(bodies).toHaveLength(1);
  await expect(page.getByLabel("Địa điểm")).toHaveValue("Fixture office");
  await page.getByRole("button", { name: "Gửi lịch phỏng vấn" }).click();
  await expect(page.getByText("Đã gửi lịch phỏng vấn. Đang chờ ứng viên xác nhận.", { exact: true })).toBeVisible();
  expect(bodies).toHaveLength(2);
  expect(bodies[1]).toEqual(bodies[0]);
  expect(bodies[0]).toMatchObject({ applicationId, scheduledStart: appointmentLocal + ":00+07:00", timeZone: "Asia/Ho_Chi_Minh", durationMinutes: 45, mode: "OFFLINE", roundNumber: 1 });
});

test("Recruiter detail loads the stored application and hides scheduling for a terminal stage", async ({ page }) => {
  await page.route(api + "/applications/" + applicationId, r => reply(r, { ...application, status: "HIRED" }));
  await login(page, "RECRUITER", "/recruiter/applications/" + applicationId);
  await expect(page.getByRole("heading", { name: application.jobTitle })).toBeVisible();
  await expect(page.getByText("Đã nhận việc", { exact: true }).first()).toBeVisible();
  await expect(page.getByRole("link", { name: "Đặt lịch phỏng vấn" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Tạo thư mời nhận việc" })).toHaveCount(0);
  await expect(page.getByText("nguyenvana@example.com")).toHaveCount(0);
});

test("Opening a candidate profile records a view only on demand and reuses its ID on retry", async ({ page }, testInfo) => {
  const views: string[] = [];
  await page.route(api + "/applications/" + applicationId, r => reply(r, application));
  await page.route(`${api}/profile/applications/${applicationId}/views/*`, route => {
    expect(route.request().method()).toBe("POST");
    views.push(route.request().url());
    if (views.length === 1) return reply(route, { code: "APPLICATION_SERVICE_UNAVAILABLE" }, 503);
    return reply(route, {
      fullName: "Nguyễn Văn An", headline: "Lập trình viên Backend", summary: "Kinh nghiệm phát triển API",
      experiences: [{ id: "experience", position: "Lập trình viên", companyName: "Công ty mẫu", startDate: "2022-09-22", endDate: "2027-04-22" }],
      skills: [{ id: "skill", name: "Java", level: "Nâng cao" }],
      educations: [], certificates: [], projects: [], githubUrl: "https://github.com/example",
    });
  });
  await login(page, "RECRUITER", `/recruiter/applications/${applicationId}`);
  const open = page.getByRole("button", { name: "Xem hồ sơ ứng viên" });
  await expect(open).toBeVisible();
  expect(views).toHaveLength(0);
  await open.click();
  const dialog = page.getByRole("dialog", { name: "Hồ sơ ứng viên" });
  await dialog.getByRole("button", { name: "Thử lại" }).click();
  await expect(dialog.getByRole("heading", { name: "Nguyễn Văn An" })).toBeVisible();
  await expect(dialog.getByRole("heading", { name: "Giới thiệu bản thân" })).toBeVisible();
  await expect(dialog.getByText("22/09/2022 — 22/04/2027")).toBeVisible();
  await expect(dialog.getByRole("heading", { name: "Kỹ năng chuyên môn" })).toBeVisible();
  await expect(dialog.getByRole("link", { name: "GitHub" })).toBeVisible();
  expect(await dialog.evaluate(element => element.scrollWidth <= element.clientWidth + 1)).toBe(true);
  await dialog.screenshot({ path: testInfo.outputPath("recruiter-candidate-profile.png") });
  expect(views[1]).toBe(views[0]);
  await page.keyboard.press("Escape");
  await expect(dialog).not.toBeVisible();
  await open.click();
  await expect(dialog.getByText("Kinh nghiệm phát triển API")).toBeVisible();
  expect(views).toHaveLength(3);
  expect(views[2]).not.toBe(views[0]);
});

test("Recruiter CV preview uses an authorized fresh Cloudinary URL and closes denied popups", async ({ page, context }) => {
  await page.route("**/api/**", route => reply(route, { code: "FIXTURE_NOT_FOUND" }, 404));
  await page.route(api + "/applications/" + applicationId, route => reply(route, { ...application, status: "HIRED" }));
  await page.route(api + `/applications/${applicationId}/interviews**`, route => reply(route, { items: [], nextCursor: null }));
  await page.route(api + `/applications/${applicationId}/cv`, route => reply(route, {
    cvId: jobId, title: "Private submitted CV", type: "UPLOAD", isDeleted: true, createdAt: "2026-10-01T00:00:00Z",
  }));
  const signedUrl = "https://res.cloudinary.com/fixture/raw/authenticated/submitted-cv.pdf?signature=fixture";
  let grants = 0, denied = false;
  await page.route(api + `/applications/${applicationId}/cv/download-url?inline=true`, route => {
    grants++;
    if (denied) return reply(route, { code: "APPLICATION_ACCESS_DENIED" }, 403);
    return reply(route, { cvId: jobId, url: `${signedUrl}&grant=${grants}`,
      expiresAt: new Date(Date.now() + (grants === 1 ? -10000 : 300000)).toISOString() });
  });
  await context.route(signedUrl + "&grant=*", route => route.fulfill({ contentType: "application/pdf", body: "%PDF-1.7\nfixture" }));
  await login(page, "RECRUITER", "/recruiter/applications/" + applicationId);
  const button = page.getByRole("button", { name: "Xem CV", exact: true });
  const popupPromise = page.waitForEvent("popup");
  await button.click();
  const popup = await popupPromise;
  await expect(popup).toHaveURL(`${signedUrl}&grant=2`);
  await expect(page.locator(".cv-access")).toContainText("Private submitted CV");
  await popup.close();
  denied = true;
  const deniedPopupPromise = page.waitForEvent("popup");
  await button.click();
  const deniedPopup = await deniedPopupPromise;
  await expect.poll(() => deniedPopup.isClosed()).toBe(true);
  await expect(page.locator(".cv-access").getByRole("alert")).toBeVisible();
  await expect(button).toBeEnabled();
  expect(grants).toBe(3);
});
