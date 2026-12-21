import { expect, test, type Locator, type Page } from "@playwright/test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createRequire } from "node:module";
import type { InlineAlertVariant } from "../../components/InlineAlert";
import ts from "typescript";

// Compile this fixture with React's runtime; Playwright's JSX transform emits
// component-test descriptors, which cannot be rendered by react-dom/server.
const componentSource = readFileSync(resolve(__dirname, "../../components/InlineAlert.tsx"), "utf8");
const compiled = ts.transpileModule(componentSource, { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX } }).outputText;
const componentModule = { exports: {} as typeof import("../../components/InlineAlert") };
new Function("require", "exports", "module", compiled)(createRequire(resolve(__dirname, "../../package.json")), componentModule.exports, componentModule);
const { InlineAlert } = componentModule.exports;

const id = "1795c0de-7908-4ab5-9bed-4c4f1cf9c211";
async function fixture(page: Page, role: "CANDIDATE" | "RECRUITER" | "ADMIN" | null) {
  const state = { fail: false, saves: 0, savedBody: null as unknown };
  const profile = { userId: id, adminId: id, email: "long.address.for.layout.verification@example.test", fullName: "Nguyễn Minh Anh", phone: "0912345678", position: "Trưởng phòng Nhân sự", bio: "Thông tin hồ sơ kiểm thử.", department: "Nhân sự", avatarUrl: "" };
  await page.addInitScript(() => { class Stream extends EventTarget { close() {} } window.EventSource = Stream as unknown as typeof EventSource; });
  await page.route("**/api/**", async route => {
    const url = new URL(route.request().url());
    const reply = (data: unknown) => route.fulfill({ json: { data, meta: null } });
    if (url.pathname === "/api/auth/me") return role ? reply({ id, role, email: profile.email, fullName: profile.fullName, hasLocalPassword: true, verified: true }) : route.fulfill({ status: 401, json: { code: "UNAUTHORIZED" } });
    if (url.pathname === "/api/auth-cookie/refresh") return route.fulfill({ status: 401, json: { code: "UNAUTHORIZED" } });
    if (url.pathname === "/api/auth/me/recruiter-profile" || url.pathname === "/api/admin/profile") {
      if (route.request().method() === "PUT") {
        state.saves++; state.savedBody = route.request().postDataJSON();
        if (state.fail) return route.fulfill({ status: 400, json: { code: "VALIDATION_ERROR" } });
      }
      return reply(profile);
    }
    if (url.pathname.includes("unread-count")) return reply({ unread_count: 0 });
    return reply([]);
  });
  return state;
}

async function geometry(alert: Locator) {
  await expect(alert).toBeVisible();
  if (await alert.evaluate(el => el.classList.contains("error-message"))) {
    await expect(alert).toHaveCSS("color", "rgb(220, 38, 38)");
    await expect(alert).toHaveCSS("font-weight", "400");
    await expect(alert).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
    await expect(alert.locator("svg, strong, b, .inline-alert")).toHaveCount(0);
    return;
  }
  const actual = await alert.evaluate(el => {
    const s = getComputedStyle(el), icon = el.querySelector(".inline-alert-icon")!, copy = el.querySelector(".inline-alert-content")!;
    const i = icon.getBoundingClientRect(), c = copy.getBoundingClientRect(), text = getComputedStyle(copy);
    return { display: s.display, align: s.alignItems, gap: s.gap, padding: s.padding, radius: s.borderRadius, margin: s.marginBottom, left: s.borderLeftWidth, right: s.borderRightWidth, font: text.fontSize, line: text.lineHeight, iconWidth: i.width, space: c.left - i.right, duration: s.animationDuration, fill: s.animationFillMode };
  });
  expect(actual).toMatchObject({ display: "flex", gap: "10px", padding: "12px 14px", radius: "10px", margin: "16px", left: "3px", right: "0px", font: "13.5px", iconWidth: 18, duration: "0.16s", fill: "both" });
  expect(["flex-start", "flow-start"]).toContain(actual.align);
  expect(actual.space).toBeCloseTo(10, 1);
}

test("all four variants share spacing, severity, accessible roles and reduced motion", async ({ page }, info) => {
  const variants: InlineAlertVariant[] = ["success", "error", "warning", "info"];
  const colors = { success: "rgb(240, 253, 244)", error: "rgb(254, 242, 242)", warning: "rgb(255, 251, 235)", info: "rgb(248, 250, 252)" };
  const css = readFileSync(resolve(__dirname, "../../app/inline-alert.css"), "utf8");
  const html = variants.map(variant => renderToStaticMarkup(createElement(InlineAlert, { variant, onClose: () => {}, children: `Thông báo ${variant}: kiểm tra khoảng cách và nội dung dài trên điện thoại.` }))).join("");
  await page.setContent(`<style>body{margin:0;padding:24px;background:#f1f5f9;font-family:Arial,sans-serif}${css}</style>${html}`);
  for (const variant of variants) {
    const alert = page.locator(`.inline-alert[data-variant="${variant}"]`);
    await geometry(alert);
    await expect(alert).toHaveCSS("background-color", colors[variant]);
    await expect(alert).toHaveAttribute("role", variant === "error" || variant === "warning" ? "alert" : "status");
  }
  await page.screenshot({ path: info.outputPath("variants.png"), fullPage: true });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect(page.locator(".inline-alert").first()).toHaveCSS("animation-name", "inline-alert-fade");
});

test("recruiter save success, dismiss, server error and security card stay within main", async ({ page }, info) => {
  const state = await fixture(page, "RECRUITER");
  const browserErrors: string[] = [];
  page.on("pageerror", error => browserErrors.push(error.message));
  await page.goto("/recruiter/profile");
  await expect(page.getByLabel("Họ và tên", { exact: false }).first()).toHaveValue("Nguyễn Minh Anh");
  await expect(page.getByRole("heading", { name: "Đăng nhập và bảo mật" })).toBeVisible();
  await page.getByRole("button", { name: "Lưu thông tin cá nhân" }).click();
  const success = page.locator('.inline-alert[data-variant="success"]');
  await expect(success).toContainText("Cập nhật thông tin cá nhân nhà tuyển dụng thành công!");
  await geometry(success);
  expect(state.saves).toBe(1);
  expect(state.savedBody).toMatchObject({ fullName: "Nguyễn Minh Anh", phone: "0912345678", position: "Trưởng phòng Nhân sự" });
  await expect(success).toHaveCSS("opacity", "1");
  await page.locator(".account-breadcrumb").scrollIntoViewIfNeeded();
  await page.screenshot({ path: info.outputPath("recruiter-success.png"), fullPage: true });
  await success.getByRole("button", { name: "Đóng thông báo" }).click();
  await expect(success).toHaveCount(0);
  state.fail = true;
  await page.getByRole("button", { name: "Lưu thông tin cá nhân" }).click();
  await geometry(page.locator('.error-message[data-active]').first());
  await expect(page.locator("#recruiter-full-name")).toHaveValue("Nguyễn Minh Anh");
  for (const width of info.project.use.isMobile ? [390] : [1440, 1100, 901]) {
    await page.setViewportSize({ width, height: 900 });
    await page.waitForTimeout(200);
    const bounds = await page.locator(".account-profile-layout").evaluate(el => {
      const r = el.getBoundingClientRect();
      return { scroll: el.scrollWidth, client: el.clientWidth, columns: Array.from(el.children).map(child => { const b = child.getBoundingClientRect(); return { left: b.left-r.left, right: b.right-r.right, scroll: child.scrollWidth, width: child.clientWidth }; }) };
    });
    expect(bounds.scroll).toBeLessThanOrEqual(bounds.client + 1);
    for (const column of bounds.columns) { expect(column.left).toBeGreaterThanOrEqual(-1); expect(column.right).toBeLessThanOrEqual(1); expect(column.scroll).toBeLessThanOrEqual(column.width + 1); }
  }
  await page.screenshot({ path: info.outputPath("recruiter-error.png"), fullPage: true });
  expect(browserErrors).toEqual([]);
});

test("login validation retains linked error and immediately allows correction", async ({ page }, info) => {
  await fixture(page, null);
  await page.goto("/login");
  await page.locator(".auth-form").getByRole("button", { name: "Đăng nhập", exact: true }).click();
  const error = page.locator("#login-email-error");
  await expect(error).toContainText("Nhập địa chỉ email hợp lệ.");
  await geometry(error);
  await expect(page.locator("#login-email")).toBeFocused();
  await expect(page.locator("#login-email")).toHaveAttribute("aria-describedby", "login-email-error");
  await page.locator("#login-email").fill("candidate@example.test");
  await page.locator(".auth-form").getByRole("button", { name: "Đăng nhập", exact: true }).click();
  await expect(page.locator("#login-password-error")).toContainText("Nhập mật khẩu của bạn.");
  await page.screenshot({ path: info.outputPath("auth-validation.png"), fullPage: true });
});

test("job form exposes field validation without changing submit logic", async ({ page }) => {
  await fixture(page, "RECRUITER");
  await page.goto("/recruiter/jobs/new");
  await page.locator('form button[type="submit"]').click();
  const titleError = page.locator("#title-error");
  await geometry(titleError);
  await expect(page.locator("#title")).toHaveAttribute("aria-invalid", "true");
  await expect(page.locator("#title")).toHaveAttribute("aria-describedby", "title-error");
});

test("admin profile uses the same alert after a successful save", async ({ page }) => {
  await fixture(page, "ADMIN");
  await page.goto("/admin/profile");
  await expect(page.locator("#admin-full-name")).toHaveValue("Nguyễn Minh Anh");
  await page.getByRole("button", { name: "Lưu thông tin cá nhân" }).click();
  await geometry(page.locator('.inline-alert[data-variant="success"]').first());
});

test("candidate notification settings preserve draft and expose save success or failure", async ({ page }) => {
  await fixture(page, "CANDIDATE");
  let fail = false;
  let preferences = { applications: true, interviews: true, offers: true, messages: true, videoCalls: true };
  await page.route("**/api/notifications/preferences", async route => {
    if (route.request().method() === "PUT") {
      if (fail) return route.fulfill({ status: 400, json: { code: "VALIDATION_ERROR" } });
      preferences = route.request().postDataJSON();
    }
    return route.fulfill({ json: { data: preferences, meta: null } });
  });
  await page.goto("/candidate/settings");
  const toggle = page.getByRole("checkbox", { name: "Hồ sơ ứng tuyển" });
  await toggle.uncheck();
  await page.getByRole("button", { name: "Lưu tùy chọn" }).click();
  const success = page.locator('.inline-alert[data-variant="success"]');
  await expect(success).toContainText("Đã lưu lựa chọn thông báo.");
  await geometry(success);
  fail = true;
  await toggle.check();
  await page.getByRole("button", { name: "Lưu tùy chọn" }).click();
  await expect(success).toHaveCount(0);
  await geometry(page.locator('.error-message[data-active]').filter({ hasText: "Chưa lưu được lựa chọn" }));
  await expect(toggle).toBeChecked();
  await expect(page.getByRole("button", { name: "Lưu tùy chọn" })).toBeEnabled();
});
