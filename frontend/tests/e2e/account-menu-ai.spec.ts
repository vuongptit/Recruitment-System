import { expect, test, type Page } from '@playwright/test';

async function fixture(page: Page, role = 'CANDIDATE') {
  const state = { logoutRequests: 0, loggedIn: true };
  await page.route('**/api/**', async route => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/api/auth-cookie/logout') { state.logoutRequests++; state.loggedIn = false; }
    if ((path === '/api/auth/me' && !state.loggedIn) || path === '/api/auth-cookie/refresh') {
      await route.fulfill({ status: 401, json: { code: 'AUTH_INVALID' } }); return;
    }
    const data = path === '/api/auth/me' ? { id: '1795c0de-7908-4ab5-9bed-4c4f1cf9c211', email: 'account@example.test', role }
      : path === '/api/profile/cvs' ? []
      : path === '/api/profile/me/view-activity' ? { totalViews: 0, uniqueRecruiters: 0, recentViews: [] }
      : path.includes('profile') ? { fullName: 'Account Fixture', experiences: [], educations: [], projects: [], certificates: [], skills: [] }
      : path.includes('unread-count') ? { unread_count: 0 } : [];
    await route.fulfill({ json: { data, meta: null } });
  });
  return state;
}

for (const role of ['CANDIDATE', 'RECRUITER', 'ADMIN']) {
  test(`${role} has one accessible account menu with role-correct destinations`, async ({ page }) => {
    await fixture(page, role);
    await page.goto(`/${role.toLowerCase()}/notifications`, { waitUntil: 'domcontentloaded' });
    const trigger = page.getByRole('button', { name: 'Menu tài khoản', exact: true });
    await expect(trigger).toBeVisible({ timeout: 15000 });
    const before = page.url();
    await trigger.click();
    await expect(trigger).toHaveAttribute('aria-expanded', 'true');
    const menu = page.getByRole('menu', { name: 'Tài khoản', exact: true });
    await expect(menu).toBeVisible();
    expect(page.url()).toBe(before);
    await expect(menu.getByRole('menuitem', { name: 'Xem hồ sơ', exact: true })).toHaveAttribute('href', `/${role.toLowerCase()}/profile`);
    await expect(menu.getByRole('menuitem', { name: 'Quản lý CV', exact: true })).toHaveCount(role === 'CANDIDATE' ? 1 : 0);
    await expect(menu.locator('.logout-button')).toHaveCSS('color', 'rgb(220, 38, 38)');
    await expect(page.locator('.workspace-header .account-settings, .workspace-header .logout-button, .workspace-header .header-create-job')).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(trigger).toBeFocused();
    await expect(menu).toHaveCount(0);
    await trigger.press('ArrowDown');
    await expect(menu.getByRole('menuitem').first()).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(menu.getByRole('menuitem').nth(1)).toBeFocused();
    await page.locator('h1').first().click();
    await expect(menu).toHaveCount(0);
  });
}

test('candidate profile keeps CV navigation in the sidebar and account dropdown', async ({ page }) => {
  await fixture(page);
  await page.goto('/candidate/profile', { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('heading', { name: 'CV của tôi', exact: true })).toBeVisible();
  await expect(page.locator('.workspace-page a[href^="/candidate/profile/cvs"]')).toHaveCount(0);
  await expect(page.locator('.workspace-sidebar a[href="/candidate/profile/cvs"]')).toHaveCount(1);
  await page.getByRole('button', { name: 'Menu tài khoản', exact: true }).click();
  await expect(page.getByRole('menu', { name: 'Tài khoản', exact: true })).toHaveCSS('opacity', '1');
  await expect(page.getByRole('menuitem', { name: 'Cài đặt tài khoản', exact: true })).toHaveAttribute('href', '/candidate/settings');
  await page.screenshot({ path: '../scratch/account-dropdown-desktop.png' });
});

test('account menu remains available and contained on mobile', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await fixture(page);
  await page.goto('/candidate/notifications', { waitUntil: 'domcontentloaded' });
  await page.getByRole('button', { name: 'Menu tài khoản', exact: true }).click();
  const menu = page.getByRole('menu', { name: 'Tài khoản', exact: true });
  await expect(menu).toBeVisible();
  await expect(menu).toHaveCSS('opacity', '1');
  const bounds = await menu.boundingBox();
  expect(bounds!.x).toBeGreaterThanOrEqual(0);
  expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(390);
  await page.screenshot({ path: '../scratch/account-dropdown-mobile.png' });
});

test('logout in the dropdown calls the existing logout endpoint once', async ({ page }) => {
  const state = await fixture(page);
  await page.goto('/candidate/notifications', { waitUntil: 'domcontentloaded' });
  await page.getByRole('button', { name: 'Menu tài khoản', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Đăng xuất', exact: true }).click();
  await expect.poll(() => state.logoutRequests).toBe(1);
  await expect(page).toHaveURL(/\/login$/, { timeout: 15000 });
  expect(state.logoutRequests).toBe(1);
});

test('mobile AI opens from the sidebar and dismisses through the backdrop', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await fixture(page);
  await page.goto('/candidate/profile', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('.ai-assistant-trigger')).toBeEnabled();
  await expect(page.getByRole('button', { name: 'Menu tài khoản', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Mở menu', exact: true }).click();
  await page.locator('.ai-assistant-trigger').click();
  const dialog = page.getByRole('dialog', { name: 'Hộp thoại Trợ lý AI CareerHub' });
  await expect(dialog).toBeVisible();
  const bounds = await dialog.boundingBox();
  expect(bounds!.x).toBeGreaterThanOrEqual(0);
  expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(390);
  await expect(page.locator('.workspace-menu-open')).toHaveCount(0);
  await page.getByRole('button', { name: 'Đóng Trợ lý AI', exact: true }).click({ position: { x: 3, y: 100 } });
  await expect(page.locator('#careerhub-ai-dialog')).toHaveCount(0);
});

for (const motion of ['no-preference', 'reduce'] as const) {
  test(`AI toggles, dismisses outside, keeps its draft and never shifts content (${motion})`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: motion });
    await fixture(page);
    await page.goto('/candidate/profile', { waitUntil: 'domcontentloaded' });
    const trigger = page.locator('.workspace-sidebar .ai-assistant-trigger');
    const bounds = await page.locator('.workspace-content').boundingBox();
    await trigger.click();
    const dialog = page.locator('#careerhub-ai-dialog');
    await expect(dialog).toHaveAttribute('data-state', 'open');
    await expect(trigger).toHaveAttribute('aria-expanded', 'true');
    await dialog.locator('textarea').fill('Draft stays intact');
    await trigger.click();
    await expect(dialog).toHaveCount(0);
    await expect(trigger).toHaveAttribute('aria-expanded', 'false');
    await trigger.click();
    await expect(dialog.locator('textarea')).toHaveValue('Draft stays intact');
    const after = await page.locator('.workspace-content').boundingBox();
    expect(after!.x).toBe(bounds!.x);
    expect(after!.width).toBe(bounds!.width);
    await page.locator('h1').first().click();
    await expect(dialog).toHaveCount(0);
    await trigger.click();
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(trigger).toBeFocused();
  });
}
