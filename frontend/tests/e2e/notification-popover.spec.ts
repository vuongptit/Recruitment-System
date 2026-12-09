import { test, expect } from "@playwright/test";

for (const role of ["CANDIDATE", "RECRUITER", "ADMIN"] as const) {
  test(`${role} bell popover filters unread, marks read and opens its own inbox`, async ({ page }) => {
    const items = [
      { id: "new", type: "report_created", title: "Cập nhật chưa đọc", body: "Thông tin mới của hệ thống", is_read: false, created_at: new Date(Date.now() - 300000).toISOString() },
      { id: "old", type: "company_verification_pending", title: "Cập nhật đã đọc", body: "Thông tin đã xem", is_read: true, created_at: new Date(Date.now() - 7200000).toISOString() },
    ];
    await page.addInitScript(() => {
      class QuietStream extends EventTarget { close() {} }
      window.EventSource = QuietStream as unknown as typeof EventSource;
    });
    await page.route("**/api/**", route => {
      const path = new URL(route.request().url()).pathname;
      if (path === "/api/notifications/read-all") items.forEach(item => { item.is_read = true; });
      if (path === "/api/notifications/new/read") items[0].is_read = true;
      const data = path === "/api/auth/me" ? { id: "popover-user", role, email: "popover@example.test" }
        : path === "/api/notifications" ? items
        : path.includes("unread-count") ? { unread_count: items.filter(item => !item.is_read).length }
        : path.includes("profile") ? { fullName: "Popover Fixture" } : [];
      return route.fulfill({ json: { data, meta: null } });
    });
    await page.goto(`/${role.toLowerCase()}/reports`);
    const bell = page.locator(".workspace-header").getByRole("button", { name: /^Thông báo/ });
    await bell.click();
    const popup = page.getByRole("dialog", { name: "Thông báo mới", exact: true });
    await expect(popup).toBeVisible();
    await expect(popup.locator(".notification-popover-item")).toHaveCount(2);
    const appearance = await popup.locator("[data-notification-kind]").evaluateAll(elements => elements.map(el => ({ kind: el.getAttribute("data-notification-kind"), color: getComputedStyle(el).color, background: getComputedStyle(el).backgroundColor, icon: el.querySelector("svg")?.getAttribute("class") })));
    expect(appearance.map(item => item.kind)).toEqual(["report", "company"]);
    await expect(popup.getByRole("button", { name: "Đánh dấu tất cả thông báo đã đọc" })).toHaveText("Đánh dấu đã đọc");
    await expect(popup.getByRole("button", { name: "Demo thông báo" })).toHaveCount(0);
    await expect(popup.getByText("5 phút trước", { exact: true })).toBeVisible();
    await popup.getByRole("tab", { name: "Chưa đọc", exact: true }).click();
    await expect(popup.locator(".notification-popover-item")).toHaveCount(1);
    await popup.getByRole("button", { name: "Đánh dấu tất cả thông báo đã đọc" }).click();
    await expect(popup.getByText("Bạn đã đọc hết thông báo", { exact: true })).toBeVisible();
    await popup.getByRole("tab", { name: "Tất cả", exact: true }).focus();
    await page.keyboard.press("ArrowRight");
    await expect(popup.getByRole("tab", { name: "Chưa đọc", exact: true })).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(popup).toHaveCount(0);
    await expect(bell).toBeFocused();
    await bell.click();
    const bounds = await popup.boundingBox();
    expect(bounds!.x).toBeGreaterThanOrEqual(0);
    expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(page.viewportSize()!.width);
    await page.mouse.click(2, page.viewportSize()!.height - 2);
    await expect(popup).toHaveCount(0);
    await bell.click();
    await popup.getByRole("link", { name: "Xem tất cả thông báo" }).click();
    await expect(page).toHaveURL(new RegExp(`/${role.toLowerCase()}/notifications$`));
    await expect(popup).toHaveCount(0);
    await expect(page.locator(".notification-card")).toHaveCount(2);
    expect(await page.locator(".notification-icon-box").evaluateAll(elements => elements.map(el => ({ kind: el.getAttribute("data-notification-kind"), color: getComputedStyle(el).color, background: getComputedStyle(el).backgroundColor, icon: el.querySelector("svg")?.getAttribute("class") })))).toEqual(appearance);
    const currentBell = page.locator(".workspace-header").getByRole("button", { name: "Thông báo · Về đầu trang" });
    await expect(currentBell).toHaveAttribute("aria-current", "page");
    await currentBell.click();
    await expect(popup).toHaveCount(0);
    await expect(page.locator("#notifications-title")).toBeFocused();
    await expect(page.locator(".notifications-actions .notification-demo-button")).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
  });
}

test("live notification shows a toast once and can be dismissed", async ({ page }) => {
  await page.addInitScript(() => {
    const streams: EventSource[] = [];
    (window as unknown as { notificationStreams: EventSource[] }).notificationStreams = streams;
    class TestStream extends EventTarget { constructor() { super(); streams.push(this as unknown as EventSource); } close() {} }
    window.EventSource = TestStream as unknown as typeof EventSource;
  });
  await page.route("**/api/**", route => {
    const path = new URL(route.request().url()).pathname;
    const data = path === "/api/auth/me" ? { id: "toast-user", role: "CANDIDATE", email: "toast@example.test" }
      : path.includes("unread-count") ? { unread_count: 0 } : path.includes("profile") ? { fullName: "Toast Fixture" } : [];
    return route.fulfill({ json: { data, meta: null } });
  });
  await page.goto("/candidate/reports");
  await expect.poll(() => page.evaluate(() => (window as unknown as { notificationStreams: EventSource[] }).notificationStreams?.length ?? 0)).toBe(1);
  await page.evaluate(() => {
    const data = JSON.stringify({ id: "live-1", type: "system", title: "Cập nhật trực tiếp", body: "Nội dung thông báo mới", is_read: false, created_at: new Date().toISOString() });
    const stream = (window as unknown as { notificationStreams: EventSource[] }).notificationStreams[0];
    stream.dispatchEvent(new MessageEvent("notification", { data }));
    stream.dispatchEvent(new MessageEvent("notification", { data }));
  });
  await expect(page.locator(".push-toast")).toHaveCount(1);
  await expect(page.locator(".push-toast-title")).toHaveText("Cập nhật trực tiếp");
  await page.getByRole("button", { name: "Đóng thông báo", exact: true }).click();
  await expect(page.locator(".push-toast")).toHaveCount(0);
  await page.mouse.move(0, 0);
  await page.evaluate(() => {
    const stream = (window as unknown as { notificationStreams: EventSource[] }).notificationStreams[0];
    stream.dispatchEvent(new MessageEvent("notification", { data: JSON.stringify({ id: "live-2", type: "system", title: "Thông báo tự ẩn", body: "Tự đóng sau thời gian hiển thị", is_read: false, created_at: new Date().toISOString() }) }));
  });
  await expect(page.locator(".push-toast")).toHaveCount(1);
  await expect(page.locator(".push-toast")).toHaveCount(0, { timeout: 8000 });
});

test("notification row read action appears on hover or keyboard focus and remains available on touch", async ({ page }, info) => {
  let read = false;
  await page.addInitScript(() => { class QuietStream extends EventTarget { close() {} } window.EventSource = QuietStream as unknown as typeof EventSource; });
  await page.route("**/api/**", route => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/api/notifications/report/read") read = true;
    const data = path === "/api/auth/me" ? { id: "row-user", role: "ADMIN", email: "row@example.test" }
      : path === "/api/notifications" ? [{ id: "report", type: "REPORT_CREATED", title: "Báo cáo vi phạm mới", body: "Kiểm tra tin tuyển dụng được báo cáo.", is_read: read, created_at: new Date().toISOString() }]
      : path.includes("unread-count") ? { unread_count: read ? 0 : 1 } : path.includes("profile") ? { fullName: "Row Fixture" } : [];
    return route.fulfill({ json: { data, meta: null } });
  });
  await page.goto("/admin/notifications");
  const row = page.locator(".notification-card");
  const markRead = row.getByRole("button", { name: "Đánh dấu đã đọc", exact: true });
  const actions = row.locator(".notification-row-actions");
  await expect(row).toBeVisible();
  if (info.project.name === "desktop-chrome") {
    await page.mouse.move(0, 0);
    await expect(actions).toHaveCSS("opacity", "0");
    await row.hover();
    await expect(actions).toHaveCSS("opacity", "1");
    await page.mouse.move(0, 0);
    await row.getByRole("link", { name: /^Xem chi tiết:/ }).focus();
    await expect(actions).toHaveCSS("opacity", "1");
  } else await expect(actions).toHaveCSS("opacity", "1");
  await markRead.click();
  await expect(markRead).toHaveCount(0);
  await expect(row).not.toHaveClass(/unread/);
});

for (const example of [
  { type: "company_verification", kind: "company", icon: "lucide-building-2", color: "rgb(29, 78, 216)", title: "Công ty mới chờ xác minh" },
  { type: "demo_error", kind: "error", icon: "lucide-circle-alert", color: "rgb(190, 18, 60)", title: "Thử hiển thị lỗi" },
  { type: "system_update", kind: "system", icon: "lucide-settings", color: "rgb(71, 85, 105)", title: "Cập nhật hệ thống" },
]) test(`${example.kind} has identical visuals in bottom toast, feed and popover`, async ({ page }) => {
  const items: Array<Record<string, unknown>> = [];
  await page.addInitScript(() => {
    const streams: EventSource[] = [];
    (window as unknown as { notificationStreams: EventSource[] }).notificationStreams = streams;
    class Stream extends EventTarget { constructor() { super(); streams.push(this as unknown as EventSource); } close() {} }
    window.EventSource = Stream as unknown as typeof EventSource;
  });
  await page.route("**/api/**", route => {
    const path = new URL(route.request().url()).pathname;
    const data = path === "/api/auth/me" ? { id: "config-user", role: "ADMIN", email: "config@example.test" }
      : path === "/api/notifications" ? items : path.includes("unread-count") ? { unread_count: items.length }
      : path.includes("profile") ? { fullName: "Config Fixture" } : [];
    return route.fulfill({ json: { data, meta: null } });
  });
  // Live SSE intentionally avoids duplicate toasts while the inbox itself is visible.
  await page.goto("/admin/reports");
  await expect.poll(() => page.evaluate(() => (window as unknown as { notificationStreams: EventSource[] }).notificationStreams?.length ?? 0)).toBe(1);
  const notification = { id: "config-event", type: example.type, title: example.title, body: "Một sự kiện xuất hiện ở cả ba vị trí.", is_read: false, created_at: new Date().toISOString() };
  items.push(notification);
  await page.evaluate(item => {
    (window as unknown as { notificationStreams: EventSource[] }).notificationStreams[0].dispatchEvent(new MessageEvent("notification", { data: JSON.stringify(item) }));
  }, notification);
  const toastIcon = page.locator(".push-toast-icon");
  const feedIcon = page.locator(".notification-icon-box");
  await expect(toastIcon).toHaveAttribute("data-notification-kind", example.kind);
  await expect(toastIcon).toHaveCSS("color", example.color);
  await expect(toastIcon.locator("svg")).toHaveClass(new RegExp(example.icon));
  const signature = await toastIcon.evaluate(el => ({ color: getComputedStyle(el).color, background: getComputedStyle(el).backgroundColor, svg: el.querySelector("svg")?.getAttribute("class") }));
  const detail = page.locator(".push-toast-link");
  await expect(detail).toHaveText("Xem chi tiết");
  await expect(detail).toHaveCSS("text-decoration-line", "none");
  await expect(detail.locator("svg")).toHaveClass(/lucide-arrow-up-right/);
  const toastBounds = await page.locator(".push-toast-viewport").boundingBox();
  const toolbarBounds = await page.locator(".workspace-header").boundingBox();
  expect(toastBounds!.y).toBeGreaterThanOrEqual(toolbarBounds!.y + toolbarBounds!.height);
  expect(page.viewportSize()!.height - toastBounds!.y - toastBounds!.height).toBeLessThanOrEqual(30);
  await page.goto("/admin/notifications");
  await expect(feedIcon).toHaveAttribute("data-notification-kind", example.kind);
  expect(await feedIcon.evaluate(el => ({ color: getComputedStyle(el).color, background: getComputedStyle(el).backgroundColor, svg: el.querySelector("svg")?.getAttribute("class") }))).toEqual(signature);
  await page.goto("/admin/reports");
  await page.locator(".notification-popover-trigger").click();
  const popupIcon = page.locator(".notification-popover-item-icon");
  await expect(popupIcon).toHaveAttribute("data-notification-kind", example.kind);
  expect(await popupIcon.evaluate(el => ({ color: getComputedStyle(el).color, background: getComputedStyle(el).backgroundColor, svg: el.querySelector("svg")?.getAttribute("class") }))).toEqual(signature);
});
