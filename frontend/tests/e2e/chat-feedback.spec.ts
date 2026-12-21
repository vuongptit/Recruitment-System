import { test, expect, type Page, type Route } from "@playwright/test";

const chatId = "chat-001";
const reply = (route: Route, data: unknown, status = 200) => route.fulfill({ status, json: status < 400 ? { data, meta: null } : { code: "CHAT_UNAVAILABLE", message: "History unavailable" } });
const message = { id: "received-1", conversation_id: chatId, sender_id: "peer", content: "History loaded", created_at: "2026-12-08T01:00:00Z" };

async function fixture(page: Page, role = "CANDIDATE") {
  await page.addInitScript(() => {
    class QuietStream extends EventTarget { close() {} }
    window.EventSource = QuietStream as unknown as typeof EventSource;
    const Native = window.WebSocket;
    class QuietSocket extends EventTarget {
      constructor(url: string | URL) { super(); if (!String(url).includes("/api/chat/ws/chat")) return new Native(url) as unknown as QuietSocket; }
      close() {}
    }
    window.WebSocket = QuietSocket as unknown as typeof WebSocket;
  });
  await page.route("**/api/**", route => {
    const path = new URL(route.request().url()).pathname;
    return reply(route, path === "/api/auth/me" ? { id: "sender", role, email: "feedback@example.test" }
      : path.includes("unread-count") ? { unread_count: 0 }
      : path.includes("profile") ? { fullName: "Feedback Fixture" }
      : path === "/api/chat/chats" ? [{ id: chatId, title: "Peer", members: ["sender", "peer"], is_group: false, created_at: message.created_at, updated_at: message.created_at, counterpart: { user_id: "peer", kind: "COMPANY", display_name: "Peer" } }]
      : []);
  });
}

test("shimmer stays linear on GPU, chat skeleton matches bubbles and respects reduced motion", async ({ page }, info) => {
  await fixture(page);
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  await page.route("**/api/chat/chats/*/messages**", async route => { await gate; await reply(route, [message]); });
  try {
    await page.goto(`/candidate/messages?chat=${chatId}`);
    const skeleton = page.locator('.chat-message-stream .data-skeleton-chat');
    await expect(skeleton).toBeVisible();
    const line = skeleton.locator('.skeleton-line').first();
    const style = await line.evaluate(element => {
      const parent = getComputedStyle(element), shimmer = getComputedStyle(element, '::after');
      return { overflow: parent.overflow, name: shimmer.animationName, duration: shimmer.animationDuration, timing: shimmer.animationTimingFunction, count: shimmer.animationIterationCount, frames: element.getAnimations({ subtree: true }).flatMap(animation => (animation.effect as KeyframeEffect).getKeyframes()).map(frame => frame.transform).filter(Boolean) };
    });
    expect(style).toMatchObject({ overflow: "hidden", name: "shimmer", duration: "1.4s", timing: "linear", count: "infinite" });
    expect(style.frames).toContain("translateX(-100%)");
    expect(style.frames).toContain("translateX(100%)");
    await page.screenshot({ path: info.outputPath('chat-skeleton.png') });
    await page.emulateMedia({ reducedMotion: "reduce" });
    expect(await line.evaluate(element => getComputedStyle(element, '::after').animationName)).toBe("none");
    release();
    await expect(page.getByText(message.content, { exact: true })).toBeVisible();
    await expect(skeleton).toHaveCount(0);
  } finally { release(); }
});

test("send appears immediately, accepts one request and reconciles a response without client ID", async ({ page }) => {
  await fixture(page);
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  const writes: Record<string, string>[] = [];
  await page.route("**/api/chat/chats/*/messages**", async route => {
    if (route.request().method() !== "POST") return reply(route, []);
    const body = route.request().postDataJSON(); writes.push(body);
    await gate;
    await reply(route, { ...message, id: "canonical", sender_id: "sender", content: body.content }, 201);
  });
  try {
    await page.goto(`/candidate/messages?chat=${chatId}`);
    const input = page.locator('#chat-message');
    await input.fill('Optimistic unique message');
    await input.press('Enter');
    await input.press('Enter');
    await expect(page.locator('.chat-message[data-message-status="sending"]')).toHaveCount(1);
    await expect(input).toHaveValue('');
    expect(writes.length).toBe(1);
    release();
    await expect(page.locator('.chat-message[data-message-status="delivered"]')).toHaveCount(1);
    await expect(page.locator('.chat-message').getByText('Optimistic unique message', { exact: true })).toHaveCount(1);
    await expect(page.locator('.chat-message .lucide-check-check')).toBeVisible();
  } finally { release(); }
});

test("failed send turns red, retry is left of bubble, reuses ID and preserves a new draft", async ({ page }, info) => {
  await fixture(page);
  const writes: Record<string, string>[] = [];
  await page.route("**/api/chat/chats/*/messages**", async route => {
    if (route.request().method() !== "POST") return reply(route, []);
    const body = route.request().postDataJSON(); writes.push(body);
    return writes.length === 1 ? reply(route, null, 503) : reply(route, { ...message, id: "retry-success", sender_id: "sender", content: body.content }, 201);
  });
  await page.goto(`/candidate/messages?chat=${chatId}`);
  const input = page.locator('#chat-message');
  await input.fill('Retry this message'); await input.press('Enter');
  const failed = page.locator('.chat-message[data-message-status="failed"]');
  await expect(failed).toBeVisible();
  expect(writes.length).toBe(1);
  const retry = failed.locator('.chat-retry-button');
  const bubble = failed.getByText('Retry this message', { exact: true });
  const left = await retry.boundingBox(), right = await bubble.boundingBox();
  expect(left!.x + left!.width).toBeLessThanOrEqual(right!.x);
  await expect(bubble).toHaveCSS('background-color', 'rgb(255, 241, 242)');
  await page.screenshot({ path: info.outputPath('chat-send-failed.png') });
  await input.fill('Keep my next draft');
  await retry.click();
  await expect(page.locator('.chat-message[data-message-status="delivered"]')).toHaveCount(1);
  expect(writes.length).toBe(2);
  expect(writes[1].client_message_id).toBe(writes[0].client_message_id);
  await expect(input).toHaveValue('Keep my next draft');
  await expect(page.locator('.chat-message').getByText('Retry this message', { exact: true })).toHaveCount(1);
  await expect(page.locator('.chat-send-error')).toHaveCount(0);
});

test("successful background history recovery removes its previous load error", async ({ page }) => {
  await fixture(page);
  let recovered = false;
  await page.route("**/api/chat/chats/*/messages**", route => recovered ? reply(route, [message]) : reply(route, null, 400));
  await page.clock.install();
  await page.goto(`/candidate/messages?chat=${chatId}`);
  await expect(page.locator('.chat-message-stream .notice-danger')).toBeVisible();
  recovered = true;
  await page.clock.runFor(10_100);
  await expect(page.getByText(message.content, { exact: true })).toBeVisible();
  await expect(page.locator('.chat-message-stream .notice-danger')).toHaveCount(0);
});

for (const [role, from, to] of [
  ["CANDIDATE", "/candidate/bookmarks", "/candidate/jobs"],
  ["RECRUITER", "/recruiter/profile", "/recruiter/jobs"],
  ["ADMIN", "/admin/settings", "/admin/users"],
]) test(`${role} highlights destination before route completes and animates a shared highlight`, async ({ page }, info) => {
  await fixture(page, role);
  await page.goto(from);
  await expect(page.locator('.workspace-navigation')).toBeAttached();
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  await page.route(`**${to}?*`, async route => { if (route.request().headers().rsc === "1") await gate; await route.continue(); });
  try {
    const menu = page.locator('.workspace-menu-button');
    if (await menu.isVisible()) await menu.click();
    const target = page.locator(`.workspace-navigation a[href="${to}"]`);
    await target.focus(); await page.keyboard.press('Enter');
    await expect(target).toHaveAttribute('aria-current', 'page');
    await expect(page.locator(`.workspace-navigation a[href="${from}"]`)).not.toHaveAttribute('aria-current', 'page');
    await expect(page.locator('.navigation-progress')).toBeVisible();
    await expect(page).toHaveURL(new RegExp(from + '$'));
    const highlight = page.locator('.workspace-nav-highlight');
    await expect(highlight).toHaveCSS('transition-duration', '0.14s, 0.14s, 0.1s');
    if (info.project.name === 'desktop-chrome') await expect(highlight).toBeVisible();
    release();
    await expect(page).toHaveURL(new RegExp(to + '$'));
    await expect(target).toHaveAttribute('aria-current', 'page');
  } finally { release(); }
});
