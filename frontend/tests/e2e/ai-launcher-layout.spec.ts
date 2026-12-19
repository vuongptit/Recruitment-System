import { test, expect, type Page } from "@playwright/test";

async function setup(page: Page, role: "CANDIDATE" | "RECRUITER" | "ADMIN") {
  const conversation = {
    id: "layout-chat", title: "TechVision", is_group: false, can_video_call: true, members: ["ai-layout-user", "peer"],
    created_at: "2026-12-08T00:00:00Z", updated_at: "2026-12-08T00:00:00Z",
    counterpart: { user_id: "peer", kind: role === "CANDIDATE" ? "COMPANY" : "CANDIDATE", display_name: "TechVision" },
  };
  await page.addInitScript(() => {
    class QuietStream extends EventTarget { close() {} }
    window.EventSource = QuietStream as unknown as typeof EventSource;
  });
  await page.route("**/api/**", route => {
    const path = new URL(route.request().url()).pathname;
    const data = path === "/api/auth/me" ? { id: "ai-layout-user", email: "candidate@example.test", role }
      : path.startsWith("/api/profile/") ? { fullName: "Nguyễn Minh Anh" }
      : path.includes("unread-count") ? { unread_count: 0 }
      : path === "/api/chat/chats" ? [conversation]
      : path === "/api/chat/chats/layout-chat" ? conversation
      : path === "/api/calls/conversations/layout-chat/current" ? null
      : path === "/api/interviews/my" ? { items: [], nextCursor: null } : [];
    return route.fulfill({ json: { data, meta: null } });
  });
}

test("dashboard AI opens without shifting the page", async ({ page }) => {
  await setup(page, "CANDIDATE");
  await page.goto("/candidate/dashboard");
  const launcher = page.getByRole("button", { name: "Mở Trợ lý AI CareerHub" });
  await expect(launcher).toBeVisible();
  const content = page.locator(".workspace-content").first();
  await expect(content).toBeVisible();
  const before = await content.boundingBox();
  await launcher.click();
  const dialog = page.getByRole("dialog", { name: "Hộp thoại Trợ lý AI CareerHub" });
  await expect(dialog).toBeVisible();
  const after = await content.boundingBox();
  expect(after!.x).toBeCloseTo(before!.x, 0);
  expect(after!.width).toBeCloseTo(before!.width, 0);
  await expect(dialog.locator(":focus")).toHaveCount(1);
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(launcher).toBeFocused();
});

test("admin has no AI launcher after deferred tools initialize", async ({ page }) => {
  await setup(page, "ADMIN");
  await page.goto("/admin/notifications");
  await expect(page.getByRole("button", { name: "Menu tài khoản" })).toBeVisible();
  await page.evaluate(() => new Promise<void>(resolve => requestIdleCallback(() => resolve())));
  await expect(page.locator('[aria-controls="careerhub-ai-dialog"]')).toHaveCount(0);
  await expect(page.locator("body")).not.toHaveClass(/candidate-ai-enabled/);
});

for (const role of ["CANDIDATE", "RECRUITER"] as const) {
  test(role + " can start video in a legacy chat while AI is hidden", async ({ page }) => {
    await setup(page, role);
    const portal = "/" + role.toLowerCase();
    await page.route("**/api/calls/conversations/layout-chat", route => {
      expect(route.request().method()).toBe("POST");
      return route.fulfill({ status: 201, json: { data: { id: "test-call" } } });
    });
    await page.goto(portal + "/messages?chat=layout-chat");
    await page.getByRole("button", { name: "Gọi video", exact: true }).click();
    await expect(page).toHaveURL(portal + "/calls/test-call?chat=layout-chat");
    await expect(page.locator('[aria-controls="careerhub-ai-dialog"]')).toHaveCount(0);
  });

  test(role + " hides AI only while a conversation is selected", async ({ page }, info) => {
    await setup(page, role);
    const messages = "/" + role.toLowerCase() + "/messages";
    await page.goto(messages);
    const launcher = page.locator('[aria-controls="careerhub-ai-dialog"]');
    await expect(launcher).toBeVisible();
    await page.locator(".chat-conversation-item").first().click();
    const composer = page.locator(".chat-composer");
    await expect(composer).toBeVisible();
    await expect(launcher).toHaveCount(0);
    await composer.locator("#chat-message").fill("Xin chào");
    const send = composer.getByRole("button", { name: "Gửi tin nhắn" });
    await send.click({ trial: true });
    await composer.getByRole("button", { name: "Chọn emoji" }).click();
    await send.click({ trial: true });
    if (info.project.use.isMobile) await page.getByRole("button", { name: "Quay lại", exact: true }).click();
    else await page.goto(messages);
    await expect(launcher).toBeVisible();
  });
}
