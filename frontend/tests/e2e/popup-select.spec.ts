import { test, expect } from "@playwright/test";
import { chooseSelect } from "./helpers/select";

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    class QuietStream extends EventTarget { close() {} }
    window.EventSource = QuietStream as unknown as typeof EventSource;
  });
  await page.route("**/api/**", route => {
    const path = new URL(route.request().url()).pathname;
    const data = path === "/api/auth/me" ? { id: "demo-user", role: "CANDIDATE", email: "fixture@example.test" }
      : path.startsWith("/api/profile/") ? { fullName: "Popup Fixture" }
      : path.includes("unread-count") ? { unread_count: 0 } : [];
    return route.fulfill({ json: { data, meta: null } });
  });
});

test("select changes the existing form state and supports keyboard dismissal", async ({ page }) => {
  await page.goto("/candidate/reports");
  const control = page.getByRole("combobox", { name: "Loại đối tượng" });
  await chooseSelect(control, "COMPANY");
  await expect(control).toHaveText(/Công ty/);
  await expect(page.locator("main select.styled-select-native")).toHaveValue("COMPANY");
  await control.focus();
  await page.keyboard.press("ArrowDown");
  await expect(page.getByRole("listbox")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("listbox")).toHaveCount(0);
  await expect(control).toBeFocused();
  await control.click();
  const popup = await page.getByRole("listbox").boundingBox();
  expect(popup!.x).toBeGreaterThanOrEqual(0);
  expect(popup!.x + popup!.width).toBeLessThanOrEqual(page.viewportSize()!.width);
});

test("select remains operable in a native modal top layer", async ({ page }) => {
  await page.goto("/candidate/reports");
  const control = page.getByRole("combobox", { name: "Loại đối tượng" });
  await expect(control).toBeVisible();
  // Mount the existing control in a modal host to exercise top-layer positioning.
  await control.evaluate(element => {
    const host = document.createElement("dialog");
    host.setAttribute("aria-label", "Popup test host");
    document.body.append(host);
    host.append(element.closest("label")!);
    host.showModal();
  });
  await chooseSelect(control, "USER");
  await expect(control).toHaveText(/Tài khoản/);
  await control.click();
  await expect(page.locator("dialog:modal [role=listbox]")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator("dialog:modal [role=listbox]")).toHaveCount(0);
  await expect(page.locator("dialog:modal")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator("dialog:modal")).toHaveCount(0);
});
