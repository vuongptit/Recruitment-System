import { test, expect } from "@playwright/test";

test("navigation responds before route and data requests complete", async ({ page }) => {
  const account = { id: "1795c0de-7908-4ab5-9bed-4c4f1cf9c211", email: "loading@example.test", role: "CANDIDATE" };
  await page.addInitScript(() => {
    class QuietStream extends EventTarget { close() {} }
    window.EventSource = QuietStream as unknown as typeof EventSource;
  });
  await page.route("**/api/**", async route => {
    const path = new URL(route.request().url()).pathname;
    const data = path === "/api/auth/me" ? account
      : path.startsWith("/api/profile/") ? { userId: account.id, fullName: "Loading Fixture" }
      : path === "/api/interviews/my" ? { items: [], nextCursor: null }
      : path === "/api/notifications/unread-count" ? { unread_count: 0 }
      : path === "/api/mock/session" ? { enabled: false }
      : [];
    await route.fulfill({ json: { data, meta: null } });
  });
  await page.goto("/candidate/dashboard");
  await expect(page.locator(".metric-grid")).toBeVisible();

  let releaseRoute!: () => void;
  let releaseData!: () => void;
  const routeGate = new Promise<void>(resolve => { releaseRoute = resolve; });
  const dataGate = new Promise<void>(resolve => { releaseData = resolve; });
  await page.route("**/candidate/bookmarks?*", async route => {
    if (route.request().headers().rsc === "1") await routeGate;
    await route.continue();
  });
  await page.route("**/api/applications/bookmarks", async route => {
    await dataGate;
    await route.fulfill({ json: { data: [{ id: "bookmark-1", jobId: "job-1", createdAt: "2026-12-01T00:00:00Z", job: {
      exists: true, title: "Frontend loading fixture", status: "PUBLISHED", acceptingApplications: true,
      companyId: null, deadline: null, location: "Hà Nội", jobType: "FULLTIME",
    } }], meta: null } });
  });
  try {
    const menu = page.getByRole("button", { name: "Mở menu", exact: true });
    if (await menu.isVisible()) await menu.click();
    const link = page.locator('.workspace-navigation a[href="/candidate/bookmarks"]');
    await link.focus();
    await page.keyboard.press("Enter");
    await expect(page.locator(".navigation-progress")).toBeVisible();
    await expect(page.locator(".route-loading").first()).toBeVisible();
    await expect(link).toHaveAttribute("data-navigation-pending", "true");
    releaseRoute();
    await expect(page).toHaveURL(/\/candidate\/bookmarks$/);
    await expect(page.getByRole("heading", { name: "Việc làm đã lưu", exact: true })).toBeVisible();
    await expect(page.locator(".navigation-progress")).toHaveCount(0);
    await expect(page.locator(".data-skeleton")).toBeVisible();
    releaseData();
    await expect(page.getByRole("heading", { name: "Frontend loading fixture" })).toBeVisible();
    await expect(page.locator(".data-skeleton")).toHaveCount(0);
    const animation = await page.locator(".stack > .panel").first().evaluate(element => getComputedStyle(element).animationName);
    expect(animation).toBe("data-arrive");
    await page.emulateMedia({ reducedMotion: "reduce" });
    await expect.poll(() => page.locator(".stack > .panel").first().evaluate(element => getComputedStyle(element).animationName)).toBe("none");
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
  } finally {
    releaseRoute();
    releaseData();
  }
});
