import { expect, test, type Page } from '@playwright/test';

const user = '1795c0de-7908-4ab5-9bed-4c4f1cf9c211';
const peer = '2795c0de-7908-4ab5-9bed-4c4f1cf9c211';
const chatId = '3795c0de-7908-4ab5-9bed-4c4f1cf9c211';
const applicationId = '4795c0de-7908-4ab5-9bed-4c4f1cf9c211';

async function setup(page: Page, role: string) {
  await page.addInitScript(() => {
    class Stream extends EventTarget { close() {} }
    window.EventSource = Stream as unknown as typeof EventSource;
    const Native = window.WebSocket;
    class Socket extends EventTarget { constructor(url: string | URL) { super(); if (!String(url).includes('/api/chat/ws/chat')) return new Native(url) as unknown as Socket; } close() {} }
    window.WebSocket = Socket as unknown as typeof WebSocket;
  });
  const state = { image: 'fresh-logo', pages: [] as string[], profileDenied: false };
  const identity = (image: string) => ({ user_id: peer, kind: role === 'CANDIDATE' ? 'COMPANY' : 'CANDIDATE', display_name: role === 'CANDIDATE' ? 'Current Company' : 'Current Candidate', avatar_url: `https://images.example.test/${image}.svg`, company_id: applicationId });
  const conversation = (image: string) => ({ id: chatId, title: '', is_group: false, members: [user, peer], created_at: '2026-12-09T08:00:00Z', updated_at: '2026-12-09T08:00:00Z', state_version: 1, counterpart: identity(image), read_states: [] });
  await page.route('https://images.example.test/**', route => route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><rect width="64" height="64" rx="12" fill="#15803d"/><circle cx="32" cy="32" r="16" fill="white"/></svg>' }));
  await page.route('**/api/**', async route => {
    const url = new URL(route.request().url());
    const reply = (data: unknown, meta: unknown = null) => route.fulfill({ json: { data, meta } });
    if (url.pathname === '/api/auth/me') return reply({ id: user, email: 'ui@example.test', role });
    if (url.pathname.includes('unread-count')) return reply({ unread_count: 0 });
    if (url.pathname === '/api/chat/chats') return reply([conversation('old-logo')]);
    if (url.pathname === `/api/chat/chats/${chatId}`) return reply(conversation(state.image));
    if (url.pathname.endsWith('/messages')) return reply([{ id: 'message', conversation_id: chatId, sender_id: peer, content: 'Thông tin đã được cập nhật.', created_at: '2026-12-09T08:00:00Z' }]);
    if (url.pathname.endsWith('/read')) return reply({ conversation_id: chatId, user_id: user, read_last: true, last_message_id: 'message', state_version: 2 });
    if (/^\/api\/applications\/?$/.test(url.pathname)) {
      state.pages.push(url.searchParams.get('page') || '0');
      const second = url.searchParams.get('page') === '1';
      return reply({ items: [{ id: applicationId, candidateId: second ? peer : user, jobId: applicationId, companyId: applicationId, jobTitle: 'Frontend Developer', candidateName: 'Current Candidate', appliedAt: '2026-12-09T08:00:00Z', status: 'APPLIED' }], page: second ? 1 : 0, size: 100, totalElements: 2, totalPages: 2 });
    }
    if (url.pathname.includes(`/applications/${applicationId}/views/`)) {
      if (state.profileDenied) return route.fulfill({ status: 403, json: { code: 'FORBIDDEN' } });
      return reply({ fullName: 'Current Candidate', headline: 'Frontend Developer', summary: 'Hồ sơ được ứng viên chia sẻ.', avatarUrl: 'https://images.example.test/profile.svg', githubUrl: null, linkedinUrl: null, portfolioUrl: null, skills: [], experiences: [], educations: [], projects: [], certificates: [] });
    }
    if (url.pathname.includes('profile')) return reply({ fullName: 'Signed-in User' });
    return reply([]);
  });
  return state;
}

for (const role of ['CANDIDATE', 'RECRUITER', 'ADMIN']) {
  test(`${role} list entrance never creates a transient scrollbar or blocks a real one`, async ({ page }) => {
    await setup(page, role);
    await page.goto(role === 'ADMIN' ? '/admin/notifications' : `/${role.toLowerCase()}/messages?chat=${chatId}`);
    await expect(page.getByRole('button', { name: 'Menu tài khoản' })).toBeVisible();
    const root = page.locator('.navigation-content:visible').first();
    await expect(root).toBeVisible();
    for (const height of [128, 220]) {
      const samples = await root.evaluate(async (el, height) => {
        el.querySelector('[data-motion-harness]')?.remove();
        const scroll = document.createElement('div');
        scroll.dataset.motionHarness = 'true';
        scroll.style.cssText = 'height:128px;width:240px;overflow-y:auto;scrollbar-gutter:auto;flex:none;';
        const item = document.createElement('article');
        item.style.cssText = `display:block;height:${height}px;margin:0;padding:0;box-sizing:border-box;background:white;`;
        scroll.append(item); el.append(scroll);
        const result: Array<{ overflow: string; width: number; height: number; client: number; guarded: boolean }> = [];
        const started = performance.now();
        await new Promise<void>(resolve => {
          const sample = () => {
            result.push({ overflow: getComputedStyle(scroll).overflowY, width: scroll.clientWidth, height: scroll.scrollHeight, client: scroll.clientHeight, guarded: !!scroll.dataset.motionScrollGuard });
            if (performance.now() - started < 460) requestAnimationFrame(sample); else resolve();
          };
          requestAnimationFrame(sample);
        });
        scroll.remove(); return result;
      }, height);
      expect(new Set(samples.map(sample => sample.width)).size).toBe(1);
      if (height === 128) {
        expect(samples.some(sample => sample.guarded)).toBeTruthy();
        expect(samples.every(sample => sample.overflow === 'hidden' || sample.height <= sample.client + 1)).toBeTruthy();
        expect(samples.at(-1)?.overflow).toBe('auto');
      } else {
        expect(samples.every(sample => !sample.guarded && sample.overflow === 'auto')).toBeTruthy();
      }
    }
  });
}

test('candidate chat refreshes company imagery from detail and focus snapshots', async ({ page }, info) => {
  if (!info.project.use.isMobile) await page.setViewportSize({ width: 1920, height: 1080 });
  const state = await setup(page, 'CANDIDATE');
  await page.goto(`/candidate/messages?chat=${chatId}`);
  await expect(page.locator('.chat-thread-header img')).toHaveAttribute('src', 'https://images.example.test/fresh-logo.svg');
  await expect(page.locator('.chat-conversation-item img')).toHaveAttribute('src', 'https://images.example.test/fresh-logo.svg');
  state.image = 'updated-logo';
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(page.locator('.chat-thread-header img')).toHaveAttribute('src', 'https://images.example.test/updated-logo.svg');
  const contextImage = page.locator('.chat-context-panel img');
  await expect(contextImage).toHaveAttribute('src', 'https://images.example.test/updated-logo.svg');
  await page.screenshot({ path: info.outputPath('updated-company-chat.png'), fullPage: true });
});

test('recruiter chat opens the actual shared candidate profile via an authorized application', async ({ page }, info) => {
  if (!info.project.use.isMobile) await page.setViewportSize({ width: 1920, height: 1080 });
  const state = await setup(page, 'RECRUITER');
  await page.goto(`/recruiter/messages?chat=${chatId}`);
  const link = page.getByRole('link', { name: 'Xem hồ sơ ứng viên', exact: true }).filter({ visible: true });
  await expect(link).toHaveAttribute('href', `/recruiter/candidates/${peer}`);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy();
  await expect(page.locator('.chat-thread-header')).toHaveCSS('flex-wrap', 'nowrap');
  await page.screenshot({ path: info.outputPath('recruiter-profile-link.png'), fullPage: true });
  await link.click();
  await expect(page).toHaveURL(new RegExp(`/recruiter/candidates/${peer}$`), { timeout: 15000 });
  await expect(page.getByRole('heading', { name: 'Current Candidate', exact: true })).toBeVisible();
  expect([...new Set(state.pages)]).toEqual(['0', '1']);
  await expect(page.getByRole('link', { name: 'Xem đơn ứng tuyển' })).toHaveAttribute('href', `/recruiter/applications/${applicationId}`);
  await expect(page.getByText('Trần Thị B', { exact: true })).toHaveCount(0);
});

test('profile permission failures do not reveal a candidate profile', async ({ page }) => {
  const state = await setup(page, 'RECRUITER'); state.profileDenied = true;
  await page.goto(`/recruiter/candidates/${peer}`);
  await expect(page.getByRole('alert')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Current Candidate', exact: true })).toHaveCount(0);
});
