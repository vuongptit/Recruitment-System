import { test, expect } from "@playwright/test";

test("recruiter profile keeps the avatar compact and saves the existing form fields", async ({ page }, info) => {
  if (info.project.name === "desktop-chrome") await page.setViewportSize({ width: 1440, height: 900 });
  const email = "hr@example.test";
  let profile = { id: "profile-fixture", email, fullName: "Nguyễn Minh Anh", phone: "0912345678", position: "Trưởng phòng Nhân sự", bio: "Trao đổi cơ hội nghề nghiệp", avatarUrl: "" };
  let saved: Record<string, string> | undefined;
  await page.addInitScript(() => {
    class QuietStream extends EventTarget { close() {} }
    window.EventSource = QuietStream as unknown as typeof EventSource;
  });
  await page.route("**/api/**", route => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/api/auth/me/recruiter-profile" && route.request().method() === "PUT") {
      saved = route.request().postDataJSON();
      profile = { ...profile, ...saved };
    }
    const data = path === "/api/auth/me" ? { id: profile.id, email, role: "RECRUITER", verified: true }
      : path === "/api/auth/me/recruiter-profile" ? profile
      : path.includes("unread-count") ? { unread_count: 0 } : [];
    return route.fulfill({ json: { data, meta: null } });
  });
  await page.goto("/recruiter/profile");
  const save = page.getByRole("button", { name: "Lưu thông tin cá nhân", exact: true });
  await expect(save).toBeVisible();
  await expect(page.getByText("NHÀ TUYỂN DỤNG · TÀI KHOẢN", { exact: true })).toHaveCount(0);
  await expect(page.locator('.account-profile-form input[type="url"]')).toHaveCount(0);
  await expect(page.locator("#recruiter-position")).toHaveAttribute("placeholder", "VD: Trưởng phòng Nhân sự");
  const badge = page.locator(".account-card-header .badge").first();
  expect(await badge.evaluate(element => getComputedStyle(element).whiteSpace)).toBe("nowrap");
  const emailInput = page.getByLabel("Email tài khoản", { exact: true });
  await expect(emailInput).toHaveValue(email);
  await expect(emailInput).toHaveAttribute("readonly", "");
  await expect(emailInput).toBeEnabled();
  await expect(page.getByText("Đã xác thực", { exact: true })).toBeVisible();
  expect(await emailInput.evaluate(element => getComputedStyle(element).backgroundColor)).toBe("rgb(248, 250, 252)");
  if (info.project.name === "desktop-chrome") expect((await save.boundingBox())!.y + (await save.boundingBox())!.height).toBeLessThanOrEqual(900);
  await page.screenshot({ path: info.outputPath("profile.png"), fullPage: true, animations: "disabled" });

  const file = page.locator('input[type="file"]');
  await file.setInputFiles({ name: "invalid.txt", mimeType: "text/plain", buffer: Buffer.from("invalid") });
  await expect(page.locator(".account-card").first().getByRole("alert")).toContainText("JPG hoặc PNG");
  await file.setInputFiles({ name: "too-large.jpg", mimeType: "image/jpeg", buffer: Buffer.alloc(2 * 1024 * 1024 + 1) });
  await expect(page.locator(".account-card").first().getByRole("alert")).toContainText("2MB");
  await file.setInputFiles({ name: "avatar.png", mimeType: "image/png", buffer: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j1ZkAAAAASUVORK5CYII=", "base64") });
  await expect(page.getByRole("img", { name: "Ảnh đại diện nhà tuyển dụng", exact: true })).toHaveAttribute("src", /^data:image\/png/);
  await page.locator("#recruiter-position").fill("Chuyên viên tuyển dụng");
  await save.click();
  await expect(page.getByRole("status")).toContainText("Cập nhật thông tin cá nhân nhà tuyển dụng thành công");
  expect(saved?.position).toBe("Chuyên viên tuyển dụng");
  expect(saved?.avatarUrl).toMatch(/^data:image\/png/);
  expect(saved).not.toHaveProperty("email");
  expect(saved).not.toHaveProperty("avatarInputUrl");
  const currentPassword = page.locator("#current-password");
  await currentPassword.locator("..").getByRole("button").click();
  await expect(currentPassword).toHaveAttribute("type", "text");
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
});
