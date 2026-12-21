import { expect, test, type Page } from '@playwright/test';

async function session(page: Page, role: string | null) {
  await page.route('**/api/**', route => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/api/auth/me') return route.fulfill({
      status: role ? 200 : 401,
      json: role ? { data: { id: '1795c0de-7908-4ab5-9bed-4c4f1cf9c211', email: 'scroll@example.test', role } } : { code: 'AUTH_INVALID' },
    });
    if (path === '/api/auth-cookie/refresh') return route.fulfill({ status: 401, json: { code: 'AUTH_INVALID' } });
    const data = path === '/api/admin/companies' ? Array.from({ length: 25 }, (_, id) => ({
      id: `company-${id}`, name: `Company ${id}`, taxCode: '0123456789', industry: 'Software',
      verifiedStatus: 'PENDING', createdAt: '2026-12-01T00:00:00Z',
    })) : [];
    return route.fulfill({ json: { data, meta: null } });
  });
}

for (const [role, path] of [
  ['CANDIDATE', '/candidate/applications'],
  ['RECRUITER', '/recruiter/applications'],
  ['ADMIN', '/admin/company-verifications'],
] as const) {
  test(`${role} scrolls long content beneath a full-width stationary header`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 700 });
    await session(page, role);
    await page.goto(path, { waitUntil: "domcontentloaded" });
    const content = page.locator('#workspace-content');
    await expect.poll(() => content.evaluate(el => el.scrollHeight - el.clientHeight)).toBeGreaterThan(100);
    const before = await page.locator('.workspace-header').boundingBox();
    await content.hover({ position: { x: 100, y: 100 } });
    await page.mouse.wheel(0, 500);
    await expect.poll(() => content.evaluate(el => el.scrollTop)).toBeGreaterThan(0);
    expect(await page.locator('.workspace-header').boundingBox()).toEqual(before);
    expect(await page.evaluate(() => ({
      rootScroll: document.scrollingElement!.scrollTop,
      gap: innerWidth - document.documentElement.clientWidth,
      headerRight: document.querySelector('.workspace-header')!.getBoundingClientRect().right,
    }))).toEqual({ rootScroll: 0, gap: 0, headerRight: 1440 });
  });
}

for (const path of ['/', '/register']) {
  test(`mobile ${path} keeps its footer reachable with document scrolling disabled`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 700 });
    await session(page, null);
    await page.goto(path, { waitUntil: "domcontentloaded" });
    const region = page.locator('[data-page-scroll]').first();
    await expect(region).toBeVisible();
    await expect.poll(() => region.evaluate(el => el.scrollHeight - el.clientHeight)).toBeGreaterThan(0);
    await region.evaluate(el => { el.scrollTop = el.scrollHeight; });
    const footer = page.locator('footer').last();
    await expect(footer).toBeInViewport();
    expect(await page.evaluate(() => document.scrollingElement!.scrollTop)).toBe(0);
    expect(await page.evaluate(() => innerWidth - document.documentElement.clientWidth)).toBe(0);
  });
}
