import { expect, test, type Locator, type Page } from "@playwright/test";

async function anonymous(page: Page) {
  await page.route("**/api/**", route => {
    const pathname = new URL(route.request().url()).pathname;
    if (pathname.includes("/auth/me") || pathname.includes("/auth-cookie/refresh")) return route.fulfill({ status: 401, json: { code: "UNAUTHORIZED" } });
    return route.fulfill({ json: { data: [], meta: null } });
  });
}

async function plain(error: Locator) {
  await expect(error).toHaveAttribute("data-active", "true");
  await expect(error).toHaveCSS("color", "rgb(220, 38, 38)");
  await expect(error).toHaveCSS("font-weight", "400");
  await expect(error).toHaveCSS("border-top-width", "0px");
  await expect(error).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  await expect(error.locator("svg, strong, b, .inline-alert")).toHaveCount(0);
}

for (const [url, prefix] of [["/login", "login"], ["/recruiter/login", "RECRUITER"], ["/admin/login", "ADMIN"]] as const) {
  test(`${prefix} field errors keep controls still and focus the first invalid input`, async ({ page }, info) => {
    await anonymous(page);
    await page.goto(url);
    const email = page.locator(`#${prefix}-email`), password = page.locator(`#${prefix}-password`);
    const submit = page.locator('.auth-form button[type="submit"]');
    await page.evaluate(async () => { await document.fonts.ready; });
    const before = await password.boundingBox();
    const border = await email.evaluate(el => getComputedStyle(el).borderTopWidth);
    await submit.click();
    await plain(page.locator(`#${prefix}-email-error`));
    await plain(page.locator(`#${prefix}-password-error`));
    await expect(email).toBeFocused();
    await expect(email).toHaveCSS("border-top-width", border);
    await expect(email).toHaveCSS("border-color", "rgb(220, 38, 38)");
    const after = await password.boundingBox();
    expect(Math.abs(before!.y - after!.y)).toBeLessThanOrEqual(1);
    expect(before!.height).toBe(after!.height);
    const separation = await page.locator(`#${prefix}-email-error`).evaluate(error => error.getBoundingClientRect().top - error.previousElementSibling!.getBoundingClientRect().bottom);
    expect(separation).toBeGreaterThanOrEqual(4);
    expect(separation).toBeLessThanOrEqual(6);
    await email.fill("candidate@example.test");
    await expect(email).toHaveAttribute("aria-invalid", "false");
    await expect(page.locator(`#${prefix}-email-error`)).toBeEmpty();
    await expect(page.locator(`#${prefix}-password-error`)).toContainText("Nhập mật khẩu");
    await expect(page.locator('.feedback-toast[data-tone="error"]')).toHaveCount(0);
    await page.screenshot({ path: info.outputPath(`${prefix}-plain-errors.png`), fullPage: true });
  });
}

test("repeated submit sends one request and keeps the same form error visible during retry", async ({ page }, info) => {
  await anonymous(page);
  let requests = 0;
  let release: (() => void) | undefined;
  await page.route("**/api/auth-cookie/login", async route => {
    requests++;
    await new Promise<void>(resolve => { release = resolve; });
    await route.fulfill({ status: 401, json: { code: "INVALID_CREDENTIALS" } });
  });
  await page.goto("/login");
  await page.locator("#login-email").fill("candidate@example.test");
  await page.locator("#login-password").fill("incorrect-password");
  const submit = page.locator('.auth-form button[type="submit"]');
  await submit.click();
  await expect.poll(() => requests).toBe(1);
  await page.locator("form.auth-form").evaluate(form => {
    for (let index = 0; index < 8; index++) (form as HTMLFormElement).requestSubmit();
  });
  expect(requests).toBe(1);
  await expect(submit).toBeDisabled();
  release!();
  const error = page.locator("#login-error");
  await plain(error);
  const text = await error.innerText();
  const node = await error.elementHandle();
  await expect(submit).toBeEnabled();
  await error.evaluate(element => {
    element.setAttribute("data-collapses", "0");
    new MutationObserver(records => {
      if (records.some(record => record.attributeName === "data-active") && !element.hasAttribute("data-active")) element.setAttribute("data-collapses", String(Number(element.getAttribute("data-collapses")) + 1));
    }).observe(element, { attributes: true, attributeFilter: ["data-active"] });
  });
  await submit.click();
  await expect.poll(() => requests).toBe(2);
  await expect(error).toHaveText(text);
  await expect(error).toHaveAttribute("data-active", "true");
  release!();
  await expect(submit).toBeEnabled();
  expect(await node!.evaluate(element => element === document.getElementById("login-error"))).toBe(true);
  await expect(error).toHaveAttribute("data-collapses", "0");
  await expect(page.locator('.feedback-toast[data-tone="error"]')).toHaveCount(0);
  await expect(page.locator("#login-email")).toHaveAttribute("aria-invalid", "false");
  const position = await error.evaluate(element => ({ error: element.getBoundingClientRect().bottom, submit: element.closest("form")!.querySelector('button[type="submit"]')!.getBoundingClientRect().top }));
  expect(position.error).toBeLessThanOrEqual(position.submit);
  await page.screenshot({ path: info.outputPath("retry-stable-form-error.png"), fullPage: true });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect(error.locator(".error-message-content")).toHaveCSS("transition-duration", "0s");
});

test("registration and password recovery expose individual errors", async ({ page }) => {
  await anonymous(page);
  for (const [route, field] of [["/register", "register-name"], ["/recruiter/register", "recruiter-name"], ["/forgot-password", "forgot-email"], ["/reset-password#token=fixture-token", "reset-password"]] as const) {
    await page.goto(route);
    await page.locator('.auth-form button[type="submit"]').click();
    await plain(page.locator(`#${field}-error`));
    await expect(page.locator(`#${field}`)).toBeFocused();
    await expect(page.locator('form .inline-alert[data-variant="error"]')).toHaveCount(0);
  }
});

test("moving from registration to OTP starts a fresh validation stage", async ({ page }) => {
  await anonymous(page);
  let verifications = 0;
  await page.route("**/api/auth/register", route => route.fulfill({ json: { data: { registrationId: "fixture-registration" }, meta: null } }));
  await page.route("**/api/auth/otp/verify", route => { verifications++; return route.fulfill({ status: 400, json: { code: "INVALID_OTP" } }); });
  await page.goto("/register");
  await page.locator("#register-name").fill("Nguyễn Minh Anh");
  await page.locator("#register-email").fill("candidate@example.test");
  await page.locator("#register-password").fill("Password123");
  await page.locator("#register-confirm").fill("Password123");
  await page.locator("#register-terms").check();
  await page.locator('.auth-form button[type="submit"]').click();
  await expect(page.locator("#register-otp")).toBeVisible();
  await expect(page.locator("#register-otp-error")).not.toHaveAttribute("data-active", "true");
  await page.locator('.auth-form button[type="submit"]').click();
  await plain(page.locator("#register-otp-error"));
  await expect(page.locator("#register-otp")).toBeFocused();
  expect(verifications).toBe(0);
});

test("search validation sits below its visible control and colors the wrapper", async ({ page }, info) => {
  await anonymous(page);
  await page.route("**/api/jobs/search**", route => route.fulfill({ json: { data: { items: [], total: 0, page: 1, limit: 10, hasMore: false }, meta: null } }));
  await page.goto(`/candidate/jobs?q=${"x".repeat(201)}`);
  const keyword = page.locator("#home-job-keyword");
  await expect(keyword).toBeVisible();
  // URL parsing clamps old drafts; bypass only the browser limit to exercise the validation guard.
  await keyword.evaluate(element => element.removeAttribute("maxlength"));
  await keyword.fill("x".repeat(201));
  await page.getByRole("search").getByRole("button", { name: "Tìm kiếm", exact: true }).click();
  const error = page.locator("#q-error");
  await plain(error);
  await expect(keyword).toBeFocused();
  await expect(keyword).toHaveAttribute("aria-describedby", "q-error");
  const wrapper = keyword.locator("..");
  await expect(wrapper).toHaveCSS("border-color", "rgb(220, 38, 38)");
  const input = await wrapper.boundingBox(), message = await error.boundingBox();
  expect(message!.y - input!.y - input!.height).toBeGreaterThanOrEqual(4);
  expect(message!.y - input!.y - input!.height).toBeLessThanOrEqual(6);
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
  await page.screenshot({ path: info.outputPath("search-field-error.png"), fullPage: true });
});
