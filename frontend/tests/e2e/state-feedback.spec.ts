import { expect, test, type Page } from '@playwright/test';
import { activityFixture, snapshotFixture } from './helpers/adminDashboard';

async function setup(page: Page, initial: 'data' | 'empty' | 'error' = 'data', role = 'ADMIN') {
  const control = { mode: initial, hold: false, release: undefined as (() => void) | undefined };
  await page.route('**/api/**', async route => {
    const path = new URL(route.request().url()).pathname;
    let data: unknown = [];
    if (path === '/api/auth/me') data = { id: '1795c0de-7908-4ab5-9bed-4c4f1cf9c211', role, email: 'states@example.test' };
    else if (path === '/api/admin/users' || path === '/api/chat/chats') {
      if (control.hold) await new Promise<void>(resolve => { control.release = resolve; });
      if (control.mode === 'error') { await route.fulfill({ status: 400, json: { code: 'BAD_REQUEST', message: 'Fixture unavailable' } }); return; }
      data = control.mode === 'empty' ? [] : path.includes('/admin/')
        ? [{ id: 'record-1', email: 'record@example.test', role: 'CANDIDATE', is_verified: true }]
        : [{ id: 'chat-001', is_group: false, members: ['1795c0de-7908-4ab5-9bed-4c4f1cf9c211', 'peer'], counterpart: { kind: 'COMPANY', user_id: 'peer', display_name: 'Fixture company' }, last_message_content: 'Hello', updated_at: '2026-12-09T00:00:00Z' }];
    }
    await route.fulfill({ json: { data, meta: { total: Array.isArray(data) ? data.length : 0 } } });
  });
  return control;
}

test('admin error and empty feedback share the borderless surface and retry works', async ({ page }) => {
  const control = await setup(page, 'error');
  await page.goto('/admin/users', { waitUntil: 'domcontentloaded' });
  const feedback = page.locator('.state-feedback[data-variant="error"]');
  await expect(feedback).toBeVisible();
  await expect(feedback).toHaveCSS('border-top-width', '0px');
  await expect(feedback).toHaveCSS('min-height', '260px');
  await page.screenshot({ path: '../scratch/state-feedback-error.png' });
  control.mode = 'empty';
  await feedback.getByRole('button').click();
  await expect(page.locator('.state-feedback[data-variant="empty"]')).toBeVisible();
  await expect(feedback).toHaveCount(0);
});

test('admin refetch retains rows and headings, with an inset progress lane and no new skeleton', async ({ page }) => {
  const control = await setup(page);
  await page.goto('/admin/users', { waitUntil: 'domcontentloaded' });
  await expect(page.getByText('record@example.test', { exact: true })).toBeVisible();
  const row = page.locator('.admin-table tbody');
  const before = await row.boundingBox();
  control.hold = true;
  await page.getByRole('button', { name: 'Làm mới', exact: true }).click();
  await expect(row).toHaveCSS('opacity', '0.45');
  await expect(page.locator('.admin-table thead')).toHaveCSS('opacity', '1');
  await expect(page.locator('.navigation-route:not([hidden])')).toHaveCSS('opacity', '1');
  expect(await page.locator('.admin-table thead').evaluate(el => getComputedStyle(el, '::after').content)).toBe('none');
  await expect(page.locator('.table-skeleton-row')).toHaveCount(0);
  const progress = page.locator('.data-region-progress[role="progressbar"]');
  await expect(progress).toBeVisible();
  expect(await progress.evaluate(el => el.getBoundingClientRect().top - el.parentElement!.getBoundingClientRect().top)).toBe(6);
  expect((await row.boundingBox())!.y).toBe(before!.y);
  await page.screenshot({ path: '../scratch/state-feedback-refetch.png' });
  await expect.poll(() => !!control.release).toBe(true);
  control.release!();
  await expect(row).toHaveCSS('opacity', '1');
  await expect(progress).toHaveCount(0);
});

test('admin dashboard preserves KPI values during refresh and after a refresh error', async ({ page }) => {
  await setup(page);
  let hold = false;
  let fail = false;
  let release: (() => void) | undefined;
  await page.route('**/api/admin/stats/**', async route => {
    if (route.request().url().includes('/snapshot')) {
      if (hold) await new Promise<void>(resolve => { release = resolve; });
      if (fail) { await route.fulfill({ status: 400, json: { code: 'BAD_REQUEST' } }); return; }
      await route.fulfill({ json: { data: snapshotFixture, meta: null } });
    } else await route.fulfill({ json: { data: activityFixture(), meta: null } });
  });
  await page.goto('/admin?period=30d', { waitUntil: 'domcontentloaded' });
  const value = page.locator('.admin-snapshot-metrics .admin-metric strong').first();
  await expect(value).toHaveText('1.234');
  hold = true;
  fail = true;
  await page.getByRole('button', { name: 'Làm mới', exact: true }).click();
  await expect(page.locator('.data-region[data-refreshing="true"]').first()).toBeVisible();
  await expect(value).toHaveText('1.234');
  await expect.poll(() => !!release).toBe(true);
  release!();
  await expect(page.locator('.admin-current-panel .state-feedback[data-variant="inline-error"]')).toBeVisible();
  await expect(value).toHaveText('1.234');
});

test('initial table skeleton is delayed, static, borderless, and removed after success', async ({ page }) => {
  const control = await setup(page);
  control.hold = true;
  await page.goto('/admin/users', { waitUntil: 'domcontentloaded' });
  await expect.poll(() => !!control.release).toBe(true);
  const skeleton = page.locator('.table-skeleton-row').first();
  await expect(skeleton).toBeVisible();
  await expect(skeleton).toHaveCSS('animation-delay', '0.15s');
  await expect(skeleton).toHaveCSS('transform', 'none');
  await expect(skeleton.locator('td').first()).toHaveCSS('border-top-width', '0px');
  control.release!();
  await expect(page.getByText('record@example.test', { exact: true })).toBeVisible();
  await expect(page.locator('.table-skeleton-row')).toHaveCount(0);
});

test('mobile error feedback fits the viewport and remains keyboard operable', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await setup(page, 'error');
  await page.goto('/admin/users', { waitUntil: 'domcontentloaded' });
  const feedback = page.locator('.state-feedback[data-variant="error"]');
  await expect(feedback).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await feedback.getByRole('button').focus();
  await expect(feedback.getByRole('button')).toBeFocused();
  await page.screenshot({ path: '../scratch/state-feedback-mobile.png' });
});

for (const role of ['CANDIDATE', 'RECRUITER']) {
  test(`${role} chat refetch keeps conversations behind progress without a large spinner`, async ({ page }) => {
    const control = await setup(page, 'data', role);
    await page.goto(`/${role.toLowerCase()}/messages`, { waitUntil: 'domcontentloaded' });
    await expect(page.locator('.chat-conversation-item')).toHaveCount(1);
    control.hold = true;
    await page.locator('.chat-list-refresh').click();
    const region = page.locator('.chat-list-body .data-region');
    await expect(region.locator('.data-region-progress')).toHaveCSS('opacity', '1');
    await expect(region.locator('.data-region-content')).toHaveCSS('opacity', '0.45');
    await expect(page.locator('.chat-conversation-item')).toHaveCount(1);
    await expect(page.locator('.chat-list-loading, .chat-list-skeleton')).toHaveCount(0);
    await expect.poll(() => !!control.release).toBe(true);
    control.release!();
    await expect(region.locator('.data-region-content')).toHaveCSS('opacity', '1');
  });
}
