import { test, expect } from "@playwright/test";

test("candidate workspace keeps the same header and navigation across routes", async ({ page }, info) => {
  await page.addInitScript(() => {
    class QuietStream extends EventTarget { close() {} }
    window.EventSource = QuietStream as unknown as typeof EventSource;
  });
  await page.route("**/api/**", route => {
    const path = new URL(route.request().url()).pathname;
    const data = path === "/api/auth/me" ? { id: "header-user", email: "header@example.test", role: "CANDIDATE" }
      : path.startsWith("/api/profile/") ? { fullName: "Header Fixture" }
      : path.includes("unread-count") ? { unread_count: 0 }
      : path === "/api/jobs/search" ? { items: [], total: 0, hasMore: false, nextCursor: null, source: "POSTGRESQL" }
      : path === "/api/companies/search" ? []
      : path === "/api/interviews/my" ? { items: [], nextCursor: null } : [];
    return route.fulfill({ json: { data, meta: null } });
  });
  let headerHeight: number | undefined;
  let brandX: number | undefined;
  for (const path of ["dashboard", "jobs", "companies", "bookmarks", "notifications", "messages"]) {
    await page.goto(`/candidate/${path}`);
    const header = page.locator(".workspace-header");
    await expect(header.getByRole("button", { name: "Menu tài khoản", exact: true })).toBeVisible();
    await expect(header.locator(".logout-button, .account-settings")).toHaveCount(0);
    await expect(header.locator('a[href="/candidate/jobs"],a[href="/candidate/companies"]')).toHaveCount(0);
    await expect(header.locator(".brand")).toHaveAttribute("href", "/candidate/dashboard");
    const bounds = await header.boundingBox();
    const brand = await header.locator(".brand").boundingBox();
    headerHeight ??= bounds!.height;
    brandX ??= brand!.x;
    expect(bounds!.height).toBe(headerHeight);
    expect(brand!.x).toBe(brandX);
    const nav = page.getByRole("navigation", { name: "Khu vực ứng viên" });
    if (info.project.name === "mobile-chrome") {
      await expect(nav).toBeHidden();
      await page.getByRole("button", { name: "Mở menu", exact: true }).click();
    } else {
      await expect(page.locator(".workspace-menu-button")).toBeHidden();
      await expect(page.locator(".workspace-menu-overlay")).toHaveCount(0);
    }
    await expect(nav.getByRole("link", { name: "Tìm việc", exact: true })).toBeVisible();
    await expect(nav.getByRole("link", { name: "Công ty", exact: true })).toBeVisible();
    if (info.project.name === "mobile-chrome") await page.keyboard.press("Escape");
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
  }
  if (info.project.name === "mobile-chrome") {
    await page.getByRole("button", { name: "Mở menu", exact: true }).click();
    await page.setViewportSize({ width: 1440, height: 960 });
    await expect(page.locator(".workspace-menu-open")).toHaveCount(0);
    await expect.poll(() => page.evaluate(() => document.body.style.overflow)).not.toBe("hidden");
  }
});
