import { test, expect, type Page } from "@playwright/test";

async function fixture(page: Page, role = "CANDIDATE") {
  await page.addInitScript(() => { class QuietStream extends EventTarget { close() {} } window.EventSource = QuietStream as unknown as typeof EventSource; });
  await page.route("**/api/**", route => {
    const path = new URL(route.request().url()).pathname;
    const data = path === "/api/auth/me" ? { id: "elevation-user", role, email: "elevation@example.test" }
      : path.includes("unread-count") ? { unread_count: 0 }
      : path.includes("profile") ? { fullName: "Elevation Fixture" } : [];
    return route.fulfill({ json: { data, meta: null } });
  });
}

for (const role of ["CANDIDATE", "RECRUITER", "ADMIN"]) test(`${role} separates chrome, white inset and content without borders`, async ({ page }, info) => {
  await fixture(page, role);
  await page.goto(`/${role.toLowerCase()}/notifications`);
  await expect(page.locator(".notifications-wrapper h1")).toBeVisible();
  const inset = page.locator(".workspace-inset");
  await expect(inset).toHaveCSS("background-color", "rgb(255, 255, 255)");
  await expect(inset).toHaveCSS("border-top-left-radius", "16px");
  await expect(inset).toHaveCSS("border-top-width", "0px");
  await expect(inset).toHaveCSS("box-shadow", /rgba\(15, 23, 42, 0\.03\)/);
  await expect(page.locator(".workspace-header")).toHaveCSS("background-color", "rgba(241, 245, 249, 0.8)");
  await expect(page.locator(".workspace-sidebar")).toHaveCSS("background-color", "rgba(241, 245, 249, 0.8)");
  await expect(page.locator(".workspace-header")).toHaveCSS("border-bottom-width", "0px");
  await expect(page.locator(".workspace-sidebar")).toHaveCSS("border-right-width", "0px");
  const header = await page.locator(".workspace-header").boundingBox();
  const canvas = await inset.boundingBox();
  expect(canvas!.y).toBeCloseTo(header!.height, 0);
  expect(canvas!.height).toBeGreaterThanOrEqual(page.viewportSize()!.height - header!.height - 1);
  if (info.project.name === "desktop-chrome") expect(canvas!.x).toBe(256);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
});

test("settings highlights only its own route, including after leaving it", async ({ page }, info) => {
  await fixture(page);
  for (const path of ["dashboard", "settings", "bookmarks"]) {
    await page.goto(`/candidate/${path}`);
    const settings = page.locator(".workspace-header .account-settings");
    await expect(settings).toBeVisible();
    if (path === "settings") {
      await expect(settings).toHaveAttribute("aria-current", "page");
      await expect(settings).toHaveCSS("background-color", "rgb(236, 253, 245)");
    } else {
      await expect(settings).not.toHaveAttribute("aria-current", "page");
      await page.mouse.move(0, 0);
      await expect(settings).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
      if (info.project.name === "desktop-chrome") {
        await settings.hover();
        await expect(settings).toHaveCSS("color", "rgb(51, 65, 85)");
      }
    }
  }
});

test("inset skeleton remains visible while route and notification data are pending", async ({ page }) => {
  await fixture(page);
  await page.goto("/candidate/settings");
  await expect(page.locator(".notification-popover-trigger")).toBeVisible();
  await page.request.get("/candidate/notifications");
  let releaseRoute!: () => void, releaseData!: () => void;
  const routeGate = new Promise<void>(resolve => { releaseRoute = resolve; });
  const dataGate = new Promise<void>(resolve => { releaseData = resolve; });
  await page.route("**/candidate/notifications?*", async route => {
    if (route.request().headers().rsc === "1") await routeGate;
    await route.continue();
  });
  // Use an HTTP-backed view: mock-mode bookmarks resolve locally without a request.
  await page.route("**/api/notifications", async route => {
    await dataGate;
    await route.fulfill({ json: { data: [{ id: "loaded", type: "system_update", title: "Thông báo đã tải", body: "Nội dung xuất hiện sau khi nhận dữ liệu.", is_read: true, created_at: new Date().toISOString() }], meta: null } });
  });
  try {
    await page.locator(".notification-popover-trigger").click();
    const link = page.locator(".notification-popover-footer a");
    await link.focus();
    await page.keyboard.press("Enter");
    const skeleton = page.locator(".route-loading .skeleton-card").first();
    await expect(skeleton).toBeVisible();
    await expect(skeleton).toHaveCSS("border-top-width", "0px");
    await expect(skeleton).toHaveCSS("background-color", "rgba(248, 250, 252, 0.7)");
    await expect(skeleton).toHaveCSS("box-shadow", /rgba\(15, 23, 42, 0\.06\)/);
    releaseRoute();
    await expect(page).toHaveURL(/\/candidate\/notifications$/);
    await expect(page.locator(".notifications-list .data-skeleton")).toBeVisible();
    releaseData();
    await expect(page.getByRole("heading", { name: "Thông báo đã tải", exact: true })).toBeVisible();
    await expect(page.locator(".data-skeleton")).toHaveCount(0);
  } finally { releaseRoute(); releaseData(); }
});
