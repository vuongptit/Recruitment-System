import { test, expect } from "@playwright/test";

test("AI opens over the page from navigation without moving content or covering the composer", async ({ page }, info) => {
  await page.addInitScript(() => {
    class QuietStream extends EventTarget { close() {} }
    window.EventSource = QuietStream as unknown as typeof EventSource;
  });
  await page.route("**/api/**", route => {
    const path = new URL(route.request().url()).pathname;
    const data = path === "/api/auth/me" ? { id: "ai-layout-user", email: "candidate@example.test", role: "CANDIDATE" }
      : path.startsWith("/api/profile/") ? { fullName: "Nguyễn Minh Anh" }
      : path.includes("unread-count") ? { unread_count: 0 }
      : path === "/api/chat/chats" ? [{ id: "layout-chat", title: "TechVision", is_group: false, members: ["ai-layout-user", "peer"], created_at: "2026-12-08T00:00:00Z", updated_at: "2026-12-08T00:00:00Z", counterpart: { user_id: "peer", kind: "COMPANY", display_name: "TechVision" } }]
      : path === "/api/interviews/my" ? { items: [], nextCursor: null } : [];
    return route.fulfill({ json: { data, meta: null } });
  });
  await page.goto("/candidate/dashboard", { waitUntil: "domcontentloaded" });
  await expect(page.locator(".workspace-header .account-avatar")).toBeAttached();
  const content = page.locator(".workspace-page");
  const before = await content.boundingBox();
  if (info.project.name === "mobile-chrome") await page.getByRole("button", { name: "Mở menu", exact: true }).click();
  const launcher = page.getByRole("button", { name: "Mở Trợ lý AI CareerHub", exact: true });
  await expect(launcher).toBeVisible();
  expect(await launcher.evaluate(element => getComputedStyle(element).position)).not.toBe("fixed");
  await launcher.click();
  const dialog = page.getByRole("dialog", { name: "Hộp thoại Trợ lý AI CareerHub" });
  await expect(dialog).toBeVisible();
  const after = await content.boundingBox();
  expect(after!.x).toBeCloseTo(before!.x, 0);
  expect(after!.width).toBeCloseTo(before!.width, 0);
  await expect(dialog.locator(":focus")).toHaveCount(1);
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  if (info.project.name === "mobile-chrome") await expect(page.getByRole("button", { name: "Mở menu", exact: true })).toBeFocused();
  else await expect(launcher).toBeFocused();

  await page.goto("/candidate/messages?chat=layout-chat", { waitUntil: "domcontentloaded" });
  await expect(page.locator(".messages-workspace")).toBeVisible();
  await expect(page.locator(".workspace-ai-dock .ai-assistant-trigger")).toHaveCount(1);
  await expect(page.locator('button[class*="fabButton"]')).toHaveCount(0);
  await expect(page.locator(".messages-workspace .ai-assistant-trigger, .chat-composer-tools .ai-chat-inline-trigger")).toHaveCount(0);
});
