import { expect, test, type Page } from '@playwright/test';

async function setup(page: Page) {
  const state = { enabled: 0, fail: false, hold: false, release: undefined as (() => void) | undefined, writes: [] as unknown[] };
  await page.route('**/api/**', async route => {
    const path = new URL(route.request().url()).pathname;
    let data: unknown = [];
    if (path === '/api/auth/me') data = { id: '1795c0de-7908-4ab5-9bed-4c4f1cf9c211', role: 'CANDIDATE', email: 'candidate@example.test' };
    else if (path === '/api/notifications/settings') {
      if (route.request().method() === 'PATCH') {
        state.writes.push(route.request().postDataJSON());
        if (state.hold) await new Promise<void>(resolve => { state.release = resolve; });
        if (state.fail) { await route.fulfill({ status: 400, json: { code: 'SETTINGS_UNAVAILABLE' } }); return; }
        state.enabled = route.request().postDataJSON().emailEnabled;
      }
      data = { userId: '1795c0de-7908-4ab5-9bed-4c4f1cf9c211', emailEnabled: state.enabled };
    } else if (path.includes('profile')) data = { fullName: 'Settings Fixture' };
    await route.fulfill({ json: { data, meta: null } });
  });
  return state;
}

for (const viewport of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
  test(`email toggle persists 0/1 with stacked cards at ${viewport.width}px`, async ({ page }) => {
    await page.setViewportSize(viewport);
    const state = await setup(page);
    await page.goto('/candidate/settings', { waitUntil: 'domcontentloaded' });
    const toggle = page.getByRole('switch', { name: 'Nhận thông báo qua email' });
    await expect(toggle).toBeEnabled({ timeout: 15000 });
    await expect(toggle).not.toBeChecked();
    const notification = await page.getByRole('region', { name: 'Thông báo', exact: true }).boundingBox();
    const security = await page.getByRole('region', { name: 'Bảo mật', exact: true }).boundingBox();
    expect(security!.y).toBeGreaterThan(notification!.y + notification!.height);
    expect(security!.x).toBeCloseTo(notification!.x, 0);
    expect(security!.width).toBeCloseTo(notification!.width, 0);
    const control = await toggle.boundingBox();
    expect(control!.x).toBeGreaterThan(notification!.x + notification!.width / 2);
    await toggle.click();
    await expect(toggle).toBeChecked();
    await expect(toggle).toBeEnabled({ timeout: 15000 });
    expect(state.writes).toEqual([{ emailEnabled: 1 }]);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(toggle).toBeEnabled({ timeout: 15000 });
    await expect(toggle).toBeChecked();
    await toggle.focus();
    await page.keyboard.press('Space');
    await expect(toggle).not.toBeChecked();
    await expect(toggle).toBeEnabled({ timeout: 15000 });
    expect(state.writes).toEqual([{ emailEnabled: 1 }, { emailEnabled: 0 }]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: `../scratch/email-settings-${viewport.width}.png` });
  });
}

test('failed save rolls back the switch and retry succeeds without duplicate requests', async ({ page }) => {
  const state = await setup(page);
  await page.goto('/candidate/settings', { waitUntil: 'domcontentloaded' });
  const toggle = page.getByRole('switch', { name: 'Nhận thông báo qua email' });
  await expect(toggle).toBeEnabled({ timeout: 15000 });
  state.hold = true;
  state.fail = true;
  await toggle.click();
  await expect(toggle).toBeChecked();
  await expect(toggle).toBeDisabled();
  await expect.poll(() => !!state.release).toBe(true);
  state.release!();
  await expect(toggle).not.toBeChecked();
  await expect(page.locator('.state-feedback[role="alert"]')).toContainText('Chưa lưu được tùy chọn');
  expect(state.writes).toHaveLength(1);
  state.fail = false;
  state.hold = false;
  await page.getByRole('button', { name: 'Tải lại', exact: true }).click();
  await expect(toggle).toBeChecked();
  await expect(toggle).toBeEnabled({ timeout: 15000 });
  await expect(page.locator('.state-feedback[data-variant="inline-error"]')).toHaveCount(0);
  expect(state.writes).toHaveLength(2);
});
