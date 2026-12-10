import { expect, test, type Page, type Route } from "@playwright/test";
const api = "http://127.0.0.1:4173/api";
const self = "1795c0de-7908-4ab5-9bed-4c4f1cf9c211";
const candidate = "2795c0de-7908-4ab5-9bed-4c4f1cf9c211";
const company = "3795c0de-7908-4ab5-9bed-4c4f1cf9c211";
const chat = "4795c0de-7908-4ab5-9bed-4c4f1cf9c211";
const fileId = "5795c0de-7908-4ab5-9bed-4c4f1cf9c211";
const reply = (route: Route, data: unknown, status = 200) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify({ data, meta: null }) });
async function setup(page: Page) {
  await page.addInitScript(() => {
    class Stream extends EventTarget {
      constructor() { super(); (window as any).__chatStream = this; setTimeout(() => this.dispatchEvent(new MessageEvent("connected", {data:"{}"})), 10); }
      close() {}
    }
    (window as any).EventSource = Stream;
    (window as any).__typingSent = [];
  });
  const conversation = { id: chat, title: "Chat", is_group: false, company_id: company, candidate_id: candidate, members: [company, candidate], active_company_members: [self], created_at: "2026-12-10T00:00:00Z", updated_at: "2026-12-10T00:00:00Z", counterpart: { kind: "CANDIDATE", user_id: candidate, display_name: "Minh Anh" } };
  await page.route(api + "/**", route => reply(route, {}, 404));
  await page.route(api + "/auth/me", route => reply(route, { id: self, role: "RECRUITER", email: "typing@example.test" }));
  await page.route(api + "/notifications/unread-count", route => reply(route, { unread_count: 0 }));
  await page.route(api + "/chat/chats", route => reply(route, [conversation]));
  await page.route(api + "/chat/chats/" + chat, route => reply(route, conversation));
  await page.route(api + "/chat/chats/*/messages**", route => reply(route, []));
  await page.route(api + "/chat/chats/" + chat + "/typing", async route => {
    await page.evaluate(body => (window as any).__typingSent.push(body), route.request().postDataJSON());
    return reply(route, {});
  });
  await page.route(api + "/calls/invitations", route => reply(route, []));
  await page.route(api + "/calls/conversations/" + chat + "/current", route => reply(route, null));
  await page.goto(`/recruiter/messages?chat=${chat}`);
  await expect(page.locator("#chat-message")).toBeEnabled();
}
async function emit(page: Page, connection: string, name: string, type = "typing_start", sequence = 1) {
  await page.evaluate(({ chat, connection, name, type, sequence }) => (window as any).__chatStream.dispatchEvent(new MessageEvent(type, { data: JSON.stringify({ type, conversation_id: chat, user_id: connection, display_name: name, connection_id: connection, sequence, expires_at: new Date(Date.now() + 8000).toISOString() }) })), { chat, connection, name, type, sequence });
}
test("typing stops on empty input and preserves the other employee", async ({ page }, info) => {
  await setup(page);
  await page.locator("#chat-message").fill("Xin chào");
  await expect.poll(() => page.evaluate(() => (window as any).__typingSent.some((e: any) => e.type === "typing_start"))).toBe(true);
  await page.locator("#chat-message").fill("");
  await expect.poll(() => page.evaluate(() => (window as any).__typingSent.some((e: any) => e.type === "typing_stop"))).toBe(true);
  await emit(page, "employee-a", "Lan"); await emit(page, "employee-b", "Hà");
  await expect(page.locator(".chat-typing")).toContainText("Lan, Hà đang nhập");
  await emit(page, "employee-a", "Lan", "typing_stop", 2);
  await expect(page.locator(".chat-typing")).toHaveText("Hà đang nhập…");
  await emit(page, "employee-a", "Lan", "typing_start", 1);
  await expect(page.locator(".chat-typing")).toHaveText("Hà đang nhập…");
  await emit(page, "employee-b", "Hà", "typing_stop", 1);
  await expect(page.locator(".chat-typing")).toHaveText("");
  await emit(page, "employee-b", "Hà", "typing_start", 1);
  await expect(page.locator(".chat-typing")).toHaveText("");
  await emit(page, "employee-b", "Hà", "typing_start", 2);
  await expect(page.locator(".chat-typing")).toHaveText("Hà đang nhập…");
  await page.screenshot({ path: info.outputPath("typing.png"), fullPage: true });
  await expect(page.locator(".chat-typing")).toHaveText("", { timeout: 10000 });
});
test("attachment-only message uploads, sends fileId, and displays the saved document", async ({ page }, info) => {
  await setup(page);
  await page.route(api + "/files/signature", route => reply(route, { fileId, uploadUrl: "https://api.cloudinary.com/v1_1/fixture/raw/upload", apiKey: "fixture", signature: "fixture", expiresAt: new Date(Date.now() + 600000).toISOString(), maxBytes: 10485760, allowedFormats: ["pdf"], params: {} }));
  await page.route("https://api.cloudinary.com/**", route => route.fulfill({ status: 200, body: "{}" }));
  await page.route(api + "/files/", route => reply(route, { id: fileId, originalFilename: "cv.pdf", mimeType: "application/pdf", bytes: 20 }));
  let sendAttempts = 0;
  let clientMessageId = "";
  await page.route(api + "/chat/chats/" + chat + "/messages", route => {
    if (route.request().method() !== "POST") return reply(route, []);
    const body = route.request().postDataJSON(); expect(body.file_id).toBe(fileId); expect(body.content).toBe("");
    sendAttempts++;
    if (sendAttempts === 1) { clientMessageId = body.client_message_id; return reply(route, { code: "TEMPORARY_FAILURE" }, 503); }
    expect(body.client_message_id).toBe(clientMessageId);
    return reply(route, { id: "saved-message", conversation_id: chat, sender_id: self, content: "", client_message_id: body.client_message_id, created_at: new Date().toISOString(), attachment: { file_id: fileId, filename: "cv.pdf", mime_type: "application/pdf", bytes: 20 } });
  });
  await page.locator('input[type="file"]').setInputFiles({ name: "cv.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.7 fixture") });
  await expect(page.locator(".chat-upload-draft")).toContainText("Tệp sẵn sàng gửi");
  await page.locator(".chat-send-button").click();
  await page.getByRole("button", { name: "Thử gửi lại tin nhắn", exact: true }).click();
  await expect(page.locator(".chat-attachment")).toContainText("cv.pdf");
  await expect(page.locator(".chat-attachment button")).toBeEnabled();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
  await page.screenshot({ path: info.outputPath("file-message.png"), fullPage: true });
});

test("a nonempty draft keeps typing until the tab is hidden", async ({ page }) => {
  await setup(page);
  await page.locator("#chat-message").fill("Bản nháp đang soạn");
  await page.waitForTimeout(5200);
  const events = await page.evaluate(() => (window as any).__typingSent as {type:string}[]);
  expect(events.filter(event => event.type === "typing_start").length).toBeGreaterThanOrEqual(3);
  expect(events.some(event => event.type === "typing_stop")).toBe(false);
  await page.evaluate(() => { Object.defineProperty(document, "visibilityState", { configurable:true, value:"hidden" }); document.dispatchEvent(new Event("visibilitychange")); });
  await expect.poll(() => page.evaluate(() => (window as any).__typingSent.at(-1)?.type)).toBe("typing_stop");
});

test("active call card is temporary and a later call may restart at version one", async ({ page }) => {
  await setup(page);
  let current: Record<string,unknown> | null = { id:"call-one", conversation_id:chat, status:"active",version:5,participant_count:3,can_join:true };
  await page.route(api + "/calls/conversations/" + chat + "/current", route => reply(route,current));
  await page.evaluate(() => window.dispatchEvent(new Event("sse_reconnected")));
  await expect(page.getByRole("complementary", {name:"Cuộc gọi đang diễn ra"})).toContainText("3 người đang tham gia");
  current = null;
  await page.evaluate(({chat}) => (window as any).__chatStream.dispatchEvent(new MessageEvent("call.updated", {data:JSON.stringify({id:"call-one",conversation_id:chat,status:"ended",version:6})})), {chat});
  await expect(page.getByRole("complementary", {name:"Cuộc gọi đang diễn ra"})).toHaveCount(0);
  current = { id:"call-two", conversation_id:chat,status:"waiting",version:1,participant_count:1,can_join:true };
  await page.evaluate(() => window.dispatchEvent(new Event("sse_reconnected")));
  await expect(page.getByRole("link", {name:"Tham gia",exact:true})).toHaveAttribute("href", `/recruiter/calls/call-two?chat=${chat}`);
});

test("incoming call places avatar beside name and red/green actions", async ({ page }, info) => {
  await setup(page);
  await page.route(api + "/calls/invitations", route => reply(route,[{id:"incoming",conversation_id:chat,status:"waiting",version:1,can_reject:true,caller:{display_name:"Minh Anh",avatar_url:""}}]));
  await page.evaluate(() => window.dispatchEvent(new Event("sse_reconnected")));
  const card = page.getByRole("region", {name:"Cuộc gọi đến"});
  await expect(card).toContainText("Minh Anh");
  await expect(card.getByRole("button",{name:"Từ chối",exact:true})).toBeVisible();
  await expect(card.getByRole("button",{name:"Từ chối",exact:true})).toHaveCSS("background-color", "rgb(220, 38, 38)");
  await expect(card.getByRole("button",{name:"Chấp nhận",exact:true})).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
  await page.screenshot({path:info.outputPath("incoming-call.png"),fullPage:true});
});

test("recruiter can open a candidate chat without an application", async ({ page }) => {
  await setup(page);
  await page.route(api + "/applications/**", route => reply(route, { items: [], page: 0, size: 100, totalElements: 0, totalPages: 0 }));
  await page.route(api + "/chat/chats", route => {
    if (route.request().method() !== "POST") return reply(route, []);
    expect(route.request().postDataJSON()).toMatchObject({ member_ids: [candidate], is_group: false });
    return reply(route, { id: chat });
  });
  await page.goto(`/recruiter/candidates/${candidate}`);
  await expect(page.getByText("Chưa có hồ sơ được chia sẻ", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Nhắn tin", exact: true }).click();
  await expect(page).toHaveURL(`/recruiter/messages?chat=${chat}`);
});
