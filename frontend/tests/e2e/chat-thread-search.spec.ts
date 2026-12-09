import { expect, test, type Page } from "@playwright/test";

const user = "1795c0de-7908-4ab5-9bed-4c4f1cf9c211", peer = "2795c0de-7908-4ab5-9bed-4c4f1cf9c211", jobId = "3795c0de-7908-4ab5-9bed-4c4f1cf9c211", companyId = "4795c0de-7908-4ab5-9bed-4c4f1cf9c211";
const callId = "5795c0de-7908-4ab5-9bed-4c4f1cf9c211";
async function setup(page: Page, role: string, readMessageId = "two") {
  await page.addInitScript(() => {
    class Stream extends EventTarget { close() {} }
    window.EventSource = Stream as unknown as typeof EventSource;
    const Native = window.WebSocket;
    class Socket extends EventTarget { constructor(url: string | URL) { super(); if (!String(url).includes("/api/chat/ws/chat")) return new Native(url) as unknown as Socket; } close() {} }
    window.WebSocket = Socket as unknown as typeof WebSocket;
  });
  const state = { paths: [] as string[], queries: [] as string[] };
  const job = { id: jobId, companyId, createdBy: peer, companyName: "TechVision", title: "React Developer", description: "Phát triển sản phẩm tuyển dụng.", requirements: ["React và TypeScript"], benefits: ["Làm việc linh hoạt"], salaryMin: 20_000_000, salaryMax: 30_000_000, currency: "VND", isNegotiable: false, location: "Hà Nội", jobType: "FULL_TIME", experienceYears: 2, quantity: 2, skills: ["React"], deadline: "2030-12-31T17:00:00Z", status: "PUBLISHED" };
  const item = (id: string, sender: string, time: string, content: string) => ({ id, conversation_id: "thread", sender_id: sender, content, created_at: time });
  const messages = [item("one", peer, "2026-12-09T08:00:00Z", "Chào bạn!"), item("two", peer, "2026-12-09T08:00:30Z", "Mình đã nhận được hồ sơ."), item("three", peer, "2026-12-09T08:01:00Z", "Bạn có thể trao đổi vào ngày mai không?"), item("four", user, "2026-12-09T08:02:00Z", "Cảm ơn bạn."), item("five", user, "2026-12-09T08:02:30Z", "Mình có thể tham gia."), item("call-start", user, "2026-12-09T08:05:00Z", `[CALL_STARTED] ${callId}`), item("call-end", peer, "2026-12-09T08:06:00Z", `[CALL_ENDED] ${callId}`), item("next-day", peer, "2026-12-09T17:00:00Z", "Hẹn gặp bạn ở buổi phỏng vấn.")];
  const conversation = { id: "thread", title: "TechVision", is_group: false, members: [user, peer], created_at: messages[0].created_at, updated_at: messages.at(-1)!.created_at, state_version: 8, read_last: true, unread_count: 0, read_states: [{ conversation_id: "thread", user_id: peer, read_last: true, last_message_id: readMessageId, state_version: 8, display_name: "Người nhận", avatar_url: "https://images.example.test/avatar.svg" }], counterpart: { user_id: peer, kind: role === "CANDIDATE" ? "COMPANY" : "CANDIDATE", display_name: "TechVision", avatar_url: "https://images.example.test/avatar.svg", company_id: companyId } };
  await page.route("https://images.example.test/**", route => route.fulfill({ contentType: "image/svg+xml", body: '<svg xmlns="http://www.w3.org/2000/svg" width="28" height="28"><rect width="28" height="28" fill="#15803d"/></svg>' }));
  await page.route("**/api/**", async route => {
    const url = new URL(route.request().url()), path = url.pathname;
    state.paths.push(path);
    const reply = (data: unknown, meta: unknown = null) => route.fulfill({ json: { data, meta } });
    if (path === "/api/auth/me") return reply({ id: user, role, email: "thread@example.test", fullName: "Nguyễn Minh Anh" });
    if (path.includes("unread-count")) return reply({ unread_count: 0 });
    if (path === "/api/chat/chats") return reply([conversation]);
    if (path === "/api/chat/chats/thread") return reply(conversation);
    if (path.endsWith("/messages")) return reply(messages);
    if (path.endsWith("/read")) return reply({ conversation_id: "thread", user_id: user, read_last: true, last_message_id: "next-day", state_version: 9 });
    if (path.includes("jobs/search")) { state.queries.push(url.search); const empty = url.searchParams.get("q") === "nothing"; return reply({ items: empty ? [] : [job], total: empty ? 0 : 1, page: 1, limit: 10, source: "POSTGRESQL", nextCursor: null, hasMore: false }); }
    if (path === `/api/jobs/${jobId}`) return reply(job);
    if (path === `/api/companies/${companyId}`) return reply({ id: companyId, name: "TechVision", logoUrl: null, gallery: [], contacts: [] });
    if (path.includes("recommendations")) return reply({ items: [], source: "AI", nextCursor: null, fallbackReason: null });
    if (path.includes("profile")) return reply({ fullName: "Nguyễn Minh Anh" });
    return reply([]);
  });
  return state;
}

for (const role of ["CANDIDATE", "RECRUITER"]) test(`${role} grouped thread geometry, dates, system pills and exact read markers`, async ({ page }, info) => {
  await setup(page, role);
  await page.goto(`/${role.toLowerCase()}/messages?chat=thread`);
  const stream = page.locator(".chat-message-stream");
  await expect(page.locator('[data-message-id="next-day"]')).toBeVisible();
  await expect(stream).toHaveCSS("background-color", "rgb(241, 245, 249)");
  await expect(page.locator(".chat-date-divider")).toHaveCount(2);
  const rows = ["one", "two", "three"].map(id => page.locator(`[data-message-id="${id}"]`));
  await expect(rows[0]).toHaveAttribute("data-cluster", "start");
  await expect(rows[1]).toHaveAttribute("data-cluster", "middle");
  await expect(rows[2]).toHaveAttribute("data-cluster", "end");
  for (const row of rows.slice(0, 2)) await expect(row.locator(".chat-message-avatar-slot .chat-identity-avatar")).toHaveCount(0);
  await expect(rows[2].locator(".chat-message-avatar-slot .chat-identity-avatar")).toHaveCount(1);
  const incoming = rows[0].locator(".chat-bubble"), outgoing = page.locator('[data-message-id="four"] .chat-bubble');
  await expect(incoming).toHaveCSS("border-top-width", "0px");
  await expect(incoming).toHaveCSS("padding", "8px 14px");
  await expect(outgoing).toHaveCSS("background-color", "rgb(21, 128, 61)");
  const rects = await Promise.all(rows.map(row => row.locator(".chat-bubble").boundingBox()));
  expect(Math.abs(rects[0]!.x - rects[2]!.x)).toBeLessThan(1);
  expect(rects[1]!.y - rects[0]!.y - rects[0]!.height).toBeCloseTo(3, 0);
  const avatar = rows[1].locator(".chat-reader-avatar");
  await expect(avatar).toBeVisible();
  await expect(avatar).toHaveCSS("width", "14px");
  await expect(avatar).toHaveCSS("border-radius", "9999px");
  const markerGeometry = await rows[1].evaluate(el => {
    const bubble = el.querySelector('.chat-bubble')!.getBoundingClientRect();
    const marker = el.querySelector('.chat-reader-avatar')!.getBoundingClientRect();
    return { left: marker.left - bubble.left, gap: marker.top - bubble.bottom };
  });
  expect(Math.abs(markerGeometry.left)).toBeLessThanOrEqual(1);
  expect(markerGeometry.gap).toBeCloseTo(3, 0);
  await expect(stream).toHaveCSS("scrollbar-gutter", "auto");
  await expect(page.locator('.chat-conversation-feed')).toHaveCSS("scrollbar-gutter", "auto");
  await expect(page.locator('[data-message-id="five"] .chat-send-status .lucide-check')).toHaveCount(1);
  await expect(rows[0].locator("time")).toHaveCSS("visibility", "hidden");
  await incoming.hover();
  await expect(rows[0].locator("time")).toHaveCSS("visibility", "visible");
  await expect(rows[0].locator("time")).toHaveText("15:00");
  const pill = page.locator(".chat-system-pill");
  await expect(pill).toHaveCount(1);
  await expect(pill).toContainText("Cuộc gọi video đã kết thúc");
  await expect(page.locator(".chat-system-message .chat-identity-avatar")).toHaveCount(0);
  await expect(page.locator(".chat-thread-header")).toHaveCSS("height", "64px");
  await expect(page.locator(".chat-composer")).toHaveCSS("padding-top", "12px");
  await page.locator("#chat-message").focus();
  await expect(page.locator("#chat-message")).toHaveCSS("border-top-color", "rgb(21, 128, 61)");
  await page.screenshot({ path: info.outputPath(`thread-${role}.png`), fullPage: true });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy();
});

test("recruiter home search, filters and public job details never enter the candidate workspace", async ({ page }, info) => {
  const state = await setup(page, "RECRUITER");
  await page.goto("/");
  await expect(page.getByRole("button", { name: "Menu tài khoản" })).toBeVisible();
  const search = page.getByRole("search", { name: "Tìm kiếm việc làm" });
  await expect(search).toHaveAttribute("action", "/recruiter/job-search");
  await search.getByRole("searchbox", { name: "Vị trí hoặc kỹ năng" }).fill("React");
  await search.getByRole("button", { name: "Tìm kiếm", exact: true }).click();
  await expect(page).toHaveURL(/\/recruiter\/job-search\?/);
  const card = page.locator("article").filter({ has: page.getByRole("heading", { name: "React Developer" }) }).first();
  await expect(card).toBeVisible();
  const resultSearch = page.getByRole("search", { name: "Tìm kiếm việc làm" });
  await resultSearch.getByRole("searchbox", { name: "Vị trí hoặc kỹ năng" }).fill("nothing");
  await resultSearch.getByRole("button", { name: "Tìm kiếm", exact: true }).click();
  await expect(page).toHaveURL(/\/recruiter\/job-search\?[^#]*q=nothing/);
  await expect(card).toHaveCount(0);
  await resultSearch.getByRole("searchbox", { name: "Vị trí hoặc kỹ năng" }).fill("React");
  await resultSearch.getByRole("button", { name: "Tìm kiếm", exact: true }).click();
  await expect(card).toBeVisible();
  await expect(page.getByText("Bạn không có quyền truy cập", { exact: true })).toHaveCount(0);
  await expect(page.locator('a[href*="/candidate/profile"]:visible')).toHaveCount(0);
  await expect(page.locator(".data-region-content").first()).toHaveAttribute("aria-busy", "false");
  await expect(page.locator(".data-region-content").first()).toHaveCSS("opacity", "1");
  await expect(card).toHaveCSS("opacity", "1");
  await page.screenshot({ path: info.outputPath("recruiter-search.png"), fullPage: true });
  await card.getByRole("link").click();
  await expect(page).toHaveURL(new RegExp(`/recruiter/job-search/${jobId}\\?`));
  await expect(page.getByRole("heading", { name: "React Developer", exact: true })).toBeVisible();
  await expect(page.locator("#job-application")).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Ứng tuyển ngay" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Tìm việc làm", exact: true })).toHaveAttribute("href", /\/recruiter\/job-search\?/);
  expect(state.paths.some(path => /\/api\/(profile\/cvs|applications|ai\/.*recommend)/.test(path))).toBeFalsy();
  expect(state.queries.some(query => new URLSearchParams(query).get("q") === "React")).toBeTruthy();
});

for (const role of ["CANDIDATE", "RECRUITER"]) test(role + " read avatar below outgoing right corner", async ({ page }, info) => {
  await setup(page, role, "five");
  await page.goto('/' + role.toLowerCase() + '/messages?chat=thread');
  const row = page.locator('[data-message-id="five"]');
  await expect(row.locator('.chat-reader-avatar')).toBeVisible();
  const geometry = await row.evaluate(el => {
    const bubble = el.querySelector('.chat-bubble')!.getBoundingClientRect();
    const avatar = el.querySelector('.chat-reader-avatar')!.getBoundingClientRect();
    return { right: avatar.right - bubble.right, gap: avatar.top - bubble.bottom };
  });
  expect(Math.abs(geometry.right)).toBeLessThanOrEqual(1);
  expect(geometry.gap).toBeCloseTo(3, 0);
  await expect(row.locator('.chat-send-status .lucide-check')).toHaveCount(0);
  await page.screenshot({ path: info.outputPath('outgoing-read-' + role + '.png'), fullPage: true });
});
