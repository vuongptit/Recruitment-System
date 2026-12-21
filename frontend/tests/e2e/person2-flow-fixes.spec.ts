import { chooseSelect, nativeSelect } from "./helpers/select";
import { expect, test, type Page, type Route } from "@playwright/test";

const gateway = "http://127.0.0.1:4173/api";
test.beforeEach(async ({ page }) => {
  await page.route("http://127.0.0.1:4173/api/auth-cookie/refresh", route => route.fulfill({
    status: 401, contentType: "application/json", body: JSON.stringify({ code: "AUTH_INVALID" }),
  }));
  await page.route("http://127.0.0.1:4173/api/notifications**", (route) => route.fulfill({
    status: 200, contentType: "application/json", body: JSON.stringify({ data: route.request().url().includes("unread-count") ? { unread_count: 0 } : [], meta: null }),
  }));
  await page.route("http://127.0.0.1:4173/api/auth/me", (route) => route.fulfill({
    status: 401, contentType: "application/json", body: JSON.stringify({ code: "AUTH_INVALID" }),
  }));
});

const jobId = "2795c0de-7908-4ab5-9bed-4c4f1cf9c211";
const companyId = "3795c0de-7908-4ab5-9bed-4c4f1cf9c212";
const accountId = "4795c0de-7908-4ab5-9bed-4c4f1cf9c213";
const applicationId = "5795c0de-7908-4ab5-9bed-4c4f1cf9c214";
const offerId = "6795c0de-7908-4ab5-9bed-4c4f1cf9c215";
const job = {
  id: jobId, companyId, title: "Remote Engineer", createdBy: accountId,
  description: "Xây dựng nền tảng tuyển dụng.", requirements: "Có kinh nghiệm TypeScript.",
  benefits: "Làm việc linh hoạt.", salaryMin: 1200, salaryMax: 2400,
  isNegotiable: false, currency: "USD", location: "Hà Nội", jobType: "REMOTE",
  experienceYears: 2, quantity: 1, skills: ["TypeScript"], deadline: "2099-12-31",
  status: "PUBLISHED", aggregateVersion: 7, rejectionReason: null,
  createdAt: "2026-08-01T00:00:00Z", updatedAt: "2026-09-01T00:00:00Z",
};

async function reply(route: Route, data: unknown, status = 200) {
  await route.fulfill({
    status,
    headers: { "content-type": "application/json", "access-control-allow-origin": "http://127.0.0.1:4173", "access-control-allow-credentials": "true", "access-control-allow-headers": "*" },
    body: JSON.stringify(status >= 400 ? data : { data, meta: null }),
  });
}

async function authenticate(page: Page, role: "CANDIDATE" | "RECRUITER", destination: string) {
  await page.route(`${gateway}/auth-cookie/login`, (route) => reply(route, { user: { id: accountId, role, email: "fixture@example.com" },
  }));
  await page.goto(`${role === "RECRUITER" ? "/recruiter/login" : "/login"}?returnTo=${encodeURIComponent(destination)}`);
  await page.getByLabel(role === "RECRUITER" ? "Email công việc" : "Email", { exact: true }).fill("fixture@example.com");
  await page.getByLabel("Mật khẩu", { exact: true }).fill("fixture-password");
  await page.getByRole("button", { name: "Đăng nhập", exact: true }).click();
  await expect(page).toHaveURL(new RegExp(destination.replace(/[.*+?^$()|[\]\\]/g, "\\$&")));
}

test("dashboard pipeline expands and opens the selected job, stage and date range", async ({ page }, info) => {
  const jobs = Array.from({ length: 6 }, (_, i) => ({
    jobId: i ? jobId.slice(0, -1) + (i + 1) : jobId,
    jobTitle: i ? "Developer " + i : job.title,
    totalApplications: 5, statusCounts: { APPLIED: 2, INTERVIEW: 1, HIRED: 2, WITHDRAWN: 0 },
  }));
  await page.route(`${gateway}/companies/me`, route => reply(route, { id: companyId, name: "Tech" }));
  await page.route(`${gateway}/jobs/mine`, route => reply(route, [job]));
  await page.route(`${gateway}/applications/stats**`, route => reply(route, {
    range: { from: "2026-11-19T17:00:00Z", toExclusive: "2026-12-19T17:00:00Z" },
    summary: { activeJobs: { count: 6, available: true }, totalApplications: 30, hiredApplications: 12, hiredRatePercent: 40 },
    warnings: [], applicationsByJob: jobs,
  }));
  await page.route(`${gateway}/applications/?**`, route => reply(route, { items: [], totalElements: 0, totalPages: 0, page: 0, size: 10 }));
  await authenticate(page, "RECRUITER", "/recruiter/dashboard");
  const rows = page.locator("#pipeline-jobs tbody tr");
  await expect(rows).toHaveCount(5);
  await expect(page.locator("#pipeline-jobs")).not.toContainText("Đã rút");
  await expect(page.getByRole("button", { name: "Xem tất cả (6)" })).toBeVisible();
  await page.getByRole("button", { name: "Xem tất cả (6)" }).click();
  await expect(rows).toHaveCount(6);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
  await page.screenshot({ path: info.outputPath("pipeline.png") });
  const request = page.waitForRequest(req => req.url().includes("/api/applications/?"));
  await page.getByRole("link", { name: "Remote Engineer · Phỏng vấn: 1" }).click();
  const query = new URL((await request).url()).searchParams;
  expect(query.get("job_id")).toBe(jobId);
  expect(query.get("status")).toBe("INTERVIEW");
  expect(query.get("appliedFrom")).toBe("2026-11-19T17:00:00.000Z");
  expect(query.get("appliedTo")).toBe("2026-12-19T16:59:59.999Z");
});

test("candidate applications resolve employers by company ID, including closed jobs", async ({ page }) => {
  const applications = [companyId, accountId, companyId, offerId].map((companyId, index) => ({
    id: applicationId.slice(0, -1) + index, companyId, jobId: jobId.slice(0, -1) + index,
    jobTitle: "Frontend React Developer", status: "APPLIED", appliedAt: "2026-12-09T06:12:00Z",
  }));
  let lookups = 0;
  await page.route(`${gateway}/applications/my`, route => reply(route, applications));
  await page.route(`${gateway}/interviews/my**`, route => reply(route, { items: [], nextCursor: null }));
  await page.route(`${gateway}/companies/${companyId}`, route => {
    lookups++;
    return reply(route, { id: companyId, name: "An Việt Digital", logoUrl: "/logo-av.png" });
  });
  await page.route(`${gateway}/companies/${accountId}`, route => reply(route, { id: accountId, name: "Mây Xanh Cloud" }));
  await page.route(`${gateway}/companies/${offerId}`, route => reply(route, { code: "COMPANY_NOT_FOUND" }, 404));
  await page.route(`${gateway}/jobs/**`, route => reply(route, { code: "JOB_NOT_FOUND" }, 404));
  await authenticate(page, "CANDIDATE", "/candidate/applications");
  const cards = page.locator(".candidate-applications article");
  await expect(cards).toHaveCount(4);
  await expect(cards.nth(0)).toContainText("An Việt Digital");
  await expect(cards.nth(1)).toContainText("Mây Xanh Cloud");
  await expect(cards.nth(2).locator("img")).toHaveAttribute("src", "/logo-av.png");
  await expect(cards.nth(3)).toContainText("Doanh nghiệp tuyển dụng");
  expect(lookups).toBe(1);
  await page.getByPlaceholder("Tìm công việc, công ty…").fill("mây xanh");
  await expect(cards).toHaveCount(1);
  await expect(cards.first()).toContainText("Mây Xanh Cloud");
});

test("anonymous public job detail loads without any private recommendation request and preserves USD", async ({ page }) => {
  let privateReads = 0;
  await page.route(`${gateway}/jobs/recommended**`, (route) => { privateReads += 1; return reply(route, { code: "UNAUTHORIZED" }, 401); });
  await page.route(`${gateway}/jobs/${jobId}`, (route) => reply(route, job));
  await page.route(`${gateway}/companies/${companyId}`, (route) => reply(route, { code: "COMPANY_NOT_FOUND" }, 404));
  await page.goto(`/candidate/jobs/${jobId}`);
  await expect(page.getByRole("heading", { name: job.title, exact: true })).toBeVisible();
  await expect(page.getByText("1.200 – 2.400 USD", { exact: true }).first()).toBeVisible();
  await expect(page.getByText("Làm việc từ xa", { exact: true })).toBeVisible();
  expect(privateReads).toBe(0);
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  await page.screenshot({ path: test.info().outputPath("public-job-detail.png"), fullPage: true });
});

test("recruiter create sends a supported INTERNSHIP type and selected currency", async ({ page }) => {
  const writes: Record<string, unknown>[] = [];
  await page.route(`${gateway}/jobs/`, (route) => {
    writes.push(route.request().postDataJSON());
    return reply(route, { ...job, ...writes[0], status: "DRAFT", aggregateVersion: 1 }, 201);
  });
  await authenticate(page, "RECRUITER", "/recruiter/jobs/new");
  await page.locator("#title").fill("Intern Engineer");
  await page.locator("#description").fill("Phát triển tính năng có người hướng dẫn.");
  await page.locator("#requirements").fill("Biết TypeScript.");
  await page.locator("#benefits").fill("Phụ cấp và đào tạo.");
  await chooseSelect(page.locator("#jobType"), "INTERNSHIP");
  await page.locator("#currency").fill("USD");
  await page.locator("#salary").fill("1000");
  await page.locator("#salaryMax").fill("1500");
  await page.locator("#deadline").fill("2099-12-31");
  await page.getByRole("button", { name: "Lưu bản nháp", exact: true }).click();
  await expect.poll(() => writes.length).toBe(1);
  expect(writes[0]).toMatchObject({ jobType: "INTERNSHIP", currency: "USD", salaryMin: 1000, salaryMax: 1500 });
});

test("editing a REMOTE draft retains currency and sends the loaded expectedVersion", async ({ page }) => {
  const writes: Record<string, unknown>[] = [];
  await page.route(`${gateway}/jobs/mine`, (route) => reply(route, [{ ...job, status: "DRAFT" }]));
  await page.route(`${gateway}/jobs/${jobId}`, (route) => {
    writes.push(route.request().postDataJSON());
    return reply(route, { ...job, ...writes[0], status: "DRAFT", aggregateVersion: 8 });
  });
  await page.route(`${gateway}/jobs/${jobId}/publish`, (route) => reply(route, { ...job, status: "PENDING_APPROVAL", aggregateVersion: 9 }));
  await authenticate(page, "RECRUITER", `/recruiter/jobs/${jobId}/edit`);
  await expect(await nativeSelect(page.locator("#jobType"))).toHaveValue("REMOTE");
  await expect(page.locator("#currency")).toHaveValue("USD");
  await page.locator("#title").fill("Remote Engineer Updated");
  await page.getByRole("button", { name: "Lưu và gửi quản trị viên duyệt", exact: true }).click();
  await expect.poll(() => writes.length).toBe(1);
  expect(writes[0]).toMatchObject({ jobType: "REMOTE", currency: "USD", expectedVersion: 7, title: "Remote Engineer Updated" });
});

test("candidate AI recommendations link to job detail with their actual source", async ({ page }) => {
  await page.route(`${gateway}/jobs/search**`, (route) => reply(route, { items: [], total: 0, page: 1, limit: 10, source: "POSTGRESQL", hasMore: false, nextCursor: null }));
  await page.route(`${gateway}/jobs/recommended**`, (route) => reply(route, { items: [{ ...job, score: 0.9 }], source: "AI", fallbackReason: null, nextCursor: null }));
  await page.route(`${gateway}/jobs/${jobId}`, (route) => reply(route, job));
  await authenticate(page, "CANDIDATE", "/candidate/jobs");
  const link = page.getByRole("link", { name: job.title, exact: true });
  await expect(link).toHaveAttribute("href", `/candidate/jobs/${jobId}?source=AI_RECOMMENDATION`);
  await link.click();
  await expect(page).toHaveURL(new RegExp("source=AI_RECOMMENDATION"));
  await expect(page.getByRole("heading", { name: job.title, exact: true })).toBeVisible();
});

test("recruiter sees only the first ten suggested candidates", async ({ page }) => {
  const requests: URL[] = [];
  await page.route(`${gateway}/jobs/mine`, (route) => reply(route, [job]));
  const items = Array.from({ length: 10 }, (_, index) => ({
    candidateId: `candidate-${index}`, fullName: `Ứng viên ${index}`,
    headline: "Engineer", skills: ["TypeScript"], score: 0.9 - index / 100,
  }));
  await page.route(`${gateway}/jobs/${jobId}/recommended-candidates**`, (route) => {
    requests.push(new URL(route.request().url()));
    return reply(route, { jobId, items, nextCursor: "opaque-page-two", reason: null });
  });
  await authenticate(page, "RECRUITER", "/recruiter/candidate-recommendations");
  await expect(page.locator(".candidate-recommendation-card")).toHaveCount(10);
  await expect(page.getByRole("button", { name: "Xem thêm ứng viên", exact: true })).toHaveCount(0);
  expect(requests).toHaveLength(1);
  expect(requests[0].searchParams.get("limit")).toBe("10");
  expect(requests[0].searchParams.has("cursor")).toBe(false);
});

test("candidate opens application history then responds to a real Offer with both current versions", async ({ page }) => {
  const writes: Record<string, unknown>[] = [];
  const offer = { id: offerId, applicationId, position: job.title, salary: "25000000", startDate: "2099-12-31", note: "Chào mừng bạn.", status: "SENT", sentAt: "2026-09-10T00:00:00Z", expiresAt: "2099-12-31T00:00:00Z", version: 2, applicationVersion: 5, applicationStatus: "OFFER", fileId: null, fileUrl: null, respondedAt: null, responseNote: null };
  await page.route(`${gateway}/applications/${applicationId}`, (route) => reply(route, {
    id: applicationId, jobId, companyId, jobTitle: job.title, candidateId: accountId, status: "OFFER", version: 5, offerId, coverLetter: "Thư ứng tuyển đã gửi.", appliedAt: "2026-09-01T00:00:00Z", updatedAt: "2026-09-02T00:00:00Z",
    timeline: [{ fromStatus: "REVIEWING", toStatus: "INTERVIEW", note: "Mời trao đổi chuyên môn.", changedAt: "2026-09-02T00:00:00Z" }],
  }));
  await page.route(`${gateway}/offers/${offerId}`, (route) => reply(route, offer));
  await page.route(`${gateway}/offers/${offerId}/respond`, (route) => {
    writes.push(route.request().postDataJSON());
    return reply(route, { ...offer, status: "ACCEPTED", version: 3, applicationVersion: 6, applicationStatus: "HIRED" });
  });
  await authenticate(page, "CANDIDATE", `/candidate/applications/${applicationId}`);
  await expect(page.getByText("Mời trao đổi chuyên môn.", { exact: true })).toBeVisible();
  await page.getByRole("link", { name: "Phản hồi thư mời", exact: true }).click();
  await page.getByRole("button", { name: "Chấp nhận", exact: true }).click();
  expect(writes).toHaveLength(0);
  await page.getByRole("alertdialog").getByRole("button", { name: "Chấp nhận thư mời nhận việc", exact: true }).click();
  await expect.poll(() => writes.length).toBe(1);
  expect(writes[0]).toMatchObject({ decision: "ACCEPTED", expectedOfferVersion: 2, expectedApplicationVersion: 5 });
  await expect(page.getByText("Đã chấp nhận thư mời nhận việc.", { exact: true })).toBeVisible();
});

test("existing evaluation is fetched and shown instead of inviting a duplicate submission", async ({ page }) => {
  await page.route(`${gateway}/jobs/mine`, (route) => reply(route, [{ ...job, status: "CLOSED" }]));
  await page.route(`${gateway}/applications/?**`, (route) => reply(route, { items: [{ id: applicationId, jobId, candidateId: accountId, jobTitle: job.title, status: "INTERVIEW", version: 3, appliedAt: "2026-09-01T00:00:00Z" }], page: 0, size: 20, totalElements: 1, totalPages: 1 }));
  await page.route(`${gateway}/applications/${applicationId}/evaluations`, (route) => reply(route, [{ id: "evaluation-one", applicationId, evaluatorId: accountId, score: 88, criteria: { technical: 90, communication: 85, culture: 90 }, note: "Ghi chú đánh giá đã lưu.", createdAt: "2026-09-02T00:00:00Z" }]));
  await authenticate(page, "RECRUITER", `/recruiter/jobs/${jobId}`);
  await page.getByText("CV, đánh giá và trao đổi", { exact: true }).click();
  await page.getByRole("button", { name: "Xem và đánh giá ứng viên", exact: true }).click();
  await expect(page.getByText("Ghi chú đánh giá đã lưu.", { exact: true })).toBeVisible();
  await expect(page.getByText("Bạn đã đánh giá", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Lưu đánh giá", exact: true })).toHaveCount(0);
});


test("published Job edits require confirmation and do not call publish after backend requeues them", async ({ page }) => {
  let updates = 0;
  let publishes = 0;
  await page.route(`${gateway}/jobs/mine`, (route) => reply(route, [job]));
  await page.route(`${gateway}/jobs/${jobId}`, (route) => {
    updates += 1;
    return reply(route, { ...job, ...route.request().postDataJSON(), status: "PENDING_APPROVAL", aggregateVersion: 8 });
  });
  await page.route(`${gateway}/jobs/${jobId}/publish`, (route) => { publishes += 1; return reply(route, { code: "INVALID_TRANSITION" }, 409); });
  await authenticate(page, "RECRUITER", `/recruiter/jobs/${jobId}/edit`);
  await page.locator("#title").fill("Published Engineer Updated");
  await page.getByRole("button", { name: "Lưu thay đổi", exact: true }).click();
  await expect(page.getByRole("alertdialog")).toBeVisible();
  expect(updates).toBe(0);
  await page.getByRole("alertdialog").getByRole("button", { name: "Lưu và gửi duyệt lại", exact: true }).click();
  await expect(page.getByText("Đã lưu thay đổi. Tin đang chờ quản trị viên duyệt trước khi công khai.", { exact: true })).toBeVisible();
  expect(updates).toBe(1);
  expect(publishes).toBe(0);
});

test("closed job can reopen from the recruiter workspace with a new deadline", async ({ page }) => {
  await page.route(`${gateway}/jobs/mine`, (route) => reply(route, [{ ...job, status: "CLOSED", deadline: "2020-01-01" }]));
  await page.route(`${gateway}/companies/by-user/${accountId}`, (route) => reply(route, { companyId, memberRole: "OWNER", verifiedStatus: "VERIFIED" }));
  await page.route(`${gateway}/jobs/${jobId}/reopen`, (route) => {
    expect(route.request().method()).toBe("PATCH");
    expect(route.request().postDataJSON()).toEqual({ deadline: "2099-12-31" });
    return reply(route, { ...job, aggregateVersion: 8 });
  });
  await authenticate(page, "RECRUITER", "/recruiter/jobs");
  await chooseSelect(page.getByLabel("Trạng thái", { exact: true }), "CLOSED");
  await page.getByRole("button", { name: "Mở lại tin", exact: true }).click();
  const dialog = page.getByRole("alertdialog");
  await expect(dialog.getByLabel("Hạn nộp hồ sơ")).toHaveValue("");
  await dialog.getByLabel("Hạn nộp hồ sơ").fill("2099-12-31");
  await dialog.getByRole("button", { name: "Mở lại tin" }).click();
  await expect(page.getByText(/Đã mở lại tin/)).toBeVisible();
  await expect(await nativeSelect(page.getByLabel("Trạng thái", { exact: true }))).toHaveValue("PUBLISHED");
  await expect(page.getByRole("row").filter({ hasText: job.title })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: test.info().outputPath("recruiter-job-management.png"), fullPage: true });
});

test("deadline-only edits keep a published Job public without the re-review dialog", async ({ page }) => {
  const bodies: Record<string, unknown>[] = [];
  await page.route(`${gateway}/jobs/mine`, (route) => reply(route, [job]));
  await page.route(`${gateway}/jobs/${jobId}`, (route) => {
    const body = route.request().postDataJSON() as Record<string, unknown>;
    bodies.push(body);
    return reply(route, { ...job, ...body, status: "PUBLISHED", aggregateVersion: 8 });
  });
  await authenticate(page, "RECRUITER", `/recruiter/jobs/${jobId}/edit`);
  await page.locator("#deadline").fill("2099-06-30");
  await page.getByRole("button", { name: "Lưu thay đổi", exact: true }).click();
  await expect(page.getByText("Đã lưu thay đổi.", { exact: true })).toBeVisible();
  await expect(page.getByRole("alertdialog")).toHaveCount(0);
  expect(bodies).toHaveLength(1);
  expect(bodies[0]).toMatchObject({ deadline: "2099-06-30", expectedVersion: 7, title: job.title, requirements: job.requirements });
});

test("private recommendation failure never hides a successfully loaded public Job", async ({ page }) => {
  await page.route(`${gateway}/jobs/${jobId}`, (route) => reply(route, job));
  await page.route(`${gateway}/jobs/recommended**`, (route) => reply(route, { code: "RECOMMENDATION_UNAVAILABLE" }, 503));
  await page.route(`${gateway}/profile/cvs**`, (route) => reply(route, []));
  await page.route(`${gateway}/applications/bookmarks`, (route) => reply(route, []));
  await authenticate(page, "CANDIDATE", `/candidate/jobs/${jobId}`);
  await expect(page.getByRole("heading", { name: job.title, exact: true })).toBeVisible();
  await expect(page.getByText("Gợi ý tạm thời chưa sẵn sàng. Bạn vẫn có thể đọc và ứng tuyển tin này.", { exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Ứng tuyển", exact: true })).toBeVisible();
});

test("an empty fallback retains NO_ACTIVE_CV guidance instead of a blank recommendation panel", async ({ page }) => {
  await page.route(`${gateway}/jobs/search**`, (route) => reply(route, { items: [], total: 0, page: 1, limit: 10, source: "POSTGRESQL", hasMore: false, nextCursor: null }));
  await page.route(`${gateway}/jobs/recommended**`, (route) => reply(route, { items: [], source: "LATEST", fallbackReason: "NO_ACTIVE_CV", nextCursor: null }));
  await authenticate(page, "CANDIDATE", "/candidate/jobs");
  await expect(page.getByText("Chưa có CV đang hoạt động", { exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "Mở quản lý CV", exact: true })).toHaveAttribute("href", "/candidate/profile/cvs");
});

test("job suggestions show three ranked items and expand to ten without a second request", async ({ page }, info) => {
  const cvOptions = [{ id: jobId, title: "backend.pdf" }, { id: applicationId, title: "platform.pdf" }];
  const items = Array.from({ length: 10 }, (_, index) => ({
    ...job,
    id: `${jobId.slice(0, -1)}${index}`,
    title: `Gợi ý ${index + 1}`,
    score: 0.9 - index * 0.1,
    skills: ["Java", "Docker"],
    match: { skills: ["Java"], role: index === 0, cv: true },
  }));
  const searchParams: URLSearchParams[] = [];
  await page.route(`${gateway}/jobs/search**`, route => reply(route, { items: [], total: 0, source: "POSTGRESQL", hasMore: false }));
  await page.route(`${gateway}/jobs/recommended**`, route => {
    const params = new URL(route.request().url()).searchParams;
    searchParams.push(params);
    const secondCv = params.get("selectedCvId") === applicationId;
    return reply(route, {
      items: secondCv ? [
        { ...items[3], score: 0.84 },
        ...items.slice(0, 2).map(item => ({ ...item, score: null, match: undefined })),
      ] : items,
      source: "AI", fallbackReason: null, nextCursor: "next-suggestions",
      context: { selectedCvId: secondCv ? applicationId : jobId, cvOptions, cvCompared: true, profileCompletion: 78, profileSkills: ["Java"] },
    });
  });
  await authenticate(page, "CANDIDATE", "/candidate/jobs");
  const suggestions = page.locator("#suitable-jobs");
  await suggestions.scrollIntoViewIfNeeded();
  await expect(suggestions.getByRole("link", { name: /^Gợi ý \d$/ })).toHaveText(["Gợi ý 1", "Gợi ý 2", "Gợi ý 3"]);
  const cvPicker = suggestions.getByRole("combobox", { name: "CV dùng để gợi ý" });
  await expect(await nativeSelect(cvPicker)).toHaveValue(jobId);
  await expect(suggestions.getByText("Hoàn thiện 78%", { exact: true })).toBeVisible();
  await expect(suggestions.getByText("3 tin", { exact: true })).toBeVisible();
  await expect(suggestions.getByRole("article").first()).toContainText("1 kỹ năng trùng với hồ sơ");
  await expect(suggestions.getByText(/^\d+% phù hợp$/)).toHaveText(["90% phù hợp", "80% phù hợp", "70% phù hợp"]);
  const more = suggestions.getByRole("button", { name: "Xem thêm 7 việc làm phù hợp" });
  await expect(more).toBeVisible();
  expect(searchParams.at(-1)?.get("limit")).toBe("10");
  expect(searchParams.at(-1)?.get("strategy")).toBe("PROFILE_CV");
  expect(searchParams.some(params => params.has("cursor"))).toBe(false);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1)).toBe(true);
  await suggestions.screenshot({ path: info.outputPath("suggestions.png"), animations: "disabled" });
  const requestCount = searchParams.length;
  await more.click();
  await expect(suggestions.getByRole("article")).toHaveCount(10);
  await expect(suggestions.getByRole("link", { name: /^Gợi ý \d+$/ })).toHaveText(items.map(item => item.title));
  await expect(more).toHaveCount(0);
  expect(searchParams).toHaveLength(requestCount);
  await chooseSelect(cvPicker, applicationId);
  await expect(suggestions.getByRole("link", { name: /^Gợi ý \d$/ })).toHaveText(["Gợi ý 4", "Gợi ý 1", "Gợi ý 2"]);
  await expect(suggestions.getByText("Tin mới bổ sung", { exact: true })).toHaveCount(2);
  await expect(suggestions.getByText(/^\d+% phù hợp$/)).toHaveText(["84% phù hợp"]);
  await expect(suggestions.getByText("Chưa có điểm so khớp với CV.", { exact: true })).toHaveCount(2);
  await expect(await nativeSelect(cvPicker)).toHaveValue(applicationId);
  expect(searchParams.at(-1)?.get("selectedCvId")).toBe(applicationId);
  await expect(page).toHaveURL(/\/candidate\/jobs$/);
});

test("an Offer expiring while its confirmation is open is not sent", async ({ page }) => {
  let responses = 0;
  await page.clock.setFixedTime(new Date("2099-01-01T00:00:00Z"));
  await page.route(`${gateway}/offers/${offerId}`, (route) => reply(route, {
    id: offerId, applicationId, position: job.title, salary: "25000000",
    startDate: "2099-12-31", note: null, status: "SENT",
    expiresAt: "2099-01-01T00:01:00Z", version: 2,
    applicationVersion: 5, applicationStatus: "OFFER",
  }));
  await page.route(`${gateway}/offers/${offerId}/respond`, (route) => {
    responses += 1;
    return reply(route, { code: "OFFER_EXPIRED" }, 409);
  });
  await authenticate(page, "CANDIDATE", `/candidate/offers/${offerId}`);
  await page.getByRole("button", { name: "Chấp nhận", exact: true }).click();
  await expect(page.getByRole("alertdialog")).toBeVisible();
  await page.clock.setFixedTime(new Date("2099-01-01T00:01:01Z"));
  await page.getByRole("alertdialog").getByRole("button", { name: "Chấp nhận thư mời nhận việc", exact: true }).click();
  await expect(page.getByText("Thư mời nhận việc đã hết hạn", { exact: true })).toBeVisible();
  await expect(page.getByRole("alertdialog")).toHaveCount(0);
  expect(responses).toBe(0);
});
