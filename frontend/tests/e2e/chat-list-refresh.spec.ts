import { expect, test } from '@playwright/test';

const accountId = '1795c0de-7908-4ab5-9bed-4c4f1cf9c211';

for (const role of ['CANDIDATE', 'RECRUITER'] as const) {
  test(`${role} preserves the open thread and refreshes only the conversation list`, async ({ page }) => {
    let listRequests = 0;
    let finishRefresh: (() => void) | undefined;
    let holdRefresh = false;
    await page.route('**/api/**', async route => {
      const path = new URL(route.request().url()).pathname;
      let data: unknown = [];
      if (path === '/api/auth/me') data = { id: accountId, email: 'chat@example.test', role };
      else if (path === '/api/chat/chats') {
        listRequests++;
        if (holdRefresh) await new Promise<void>(resolve => { finishRefresh = resolve; });
        data = ['chat-001', 'chat-002'].map(id => ({
          id, title: id, is_group: false, members: [accountId, 'peer'],
          counterpart: { kind: 'COMPANY', user_id: 'peer', display_name: id },
          updated_at: '2026-12-09T00:00:00Z', last_message_content: 'Hello',
        }));
      } else if (path.endsWith('/messages')) data = [{
        id: 'message-001', conversation_id: 'chat-001', sender_id: 'peer',
        content: 'Conversation stays visible', created_at: '2026-12-09T00:00:00Z',
      }];
      await route.fulfill({ json: { data, meta: null } });
    });
    await page.goto(`/${role.toLowerCase()}/messages?chat=chat-001`, { waitUntil: "domcontentloaded" });
    await expect(page.locator('.chat-conversation-item')).toHaveCount(2);
    await expect(page.getByText('Conversation stays visible', { exact: true })).toBeVisible();
    await expect(page.locator('.chat-list-refresh')).toBeEnabled();

    const previousRequests = listRequests;
    await page.locator('header a[title="Tin nhắn"]').click();
    await expect(page).toHaveURL(/messages\?chat=chat-001$/);
    await expect(page.locator('.messages-route-skeleton')).toHaveCount(0);
    expect(listRequests).toBe(previousRequests);

    holdRefresh = true;
    await page.locator('.chat-list-refresh').click();
    await expect(page.locator('.chat-list-body .data-region-progress[role="progressbar"]')).toBeVisible();
    await expect(page.locator('.chat-conversation-feed')).toHaveCSS('opacity', '0.45');
    await expect(page.locator('.navigation-route')).toHaveCSS('opacity', '1');
    await expect(page.getByText('Conversation stays visible', { exact: true })).toBeVisible();
    await expect(page.locator('.chat-list-loading')).toHaveCount(0);
    await expect.poll(() => !!finishRefresh).toBe(true);
    finishRefresh!();
    await expect(page.locator('.chat-list-body .data-region-progress[role="progressbar"]')).toHaveCount(0);
    await expect(page.locator('.chat-conversation-item').first()).toHaveCSS('opacity', '1');
    await page.locator('.chat-conversation-item').nth(1).hover();
    await expect(page.locator('.chat-conversation-item').nth(1)).toHaveCSS('background-color', 'rgb(226, 232, 240)');
  });
}
