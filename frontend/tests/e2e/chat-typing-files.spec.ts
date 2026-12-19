import { expect, test, type Page, type Route } from "@playwright/test";
const api = "http://127.0.0.1:4173/api";
const self = "1795c0de-7908-4ab5-9bed-4c4f1cf9c211";
const candidate = "2795c0de-7908-4ab5-9bed-4c4f1cf9c211";
const company = "3795c0de-7908-4ab5-9bed-4c4f1cf9c211";
const chat = "4795c0de-7908-4ab5-9bed-4c4f1cf9c211";
const fileId = "5795c0de-7908-4ab5-9bed-4c4f1cf9c211";
const reply = (route: Route, data: unknown, status = 200) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify({ data, meta: null }) });
async function setup(page: Page, configure?: (page: Page) => Promise<void>) {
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
  await configure?.(page);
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

test("received PDF requests a fresh signed URL and loads directly from Cloudinary", async ({ page }) => {
  const messageId = "65cb7c6b-e0b5-4a78-8a65-ef9d645e4564";
  const path = `/chat/chats/${chat}/messages/${messageId}/attachment/download-url?inline=true`;
  const cloudinary = "https://res.cloudinary.com/fixture/raw/authenticated/received-cv.pdf?signature=fixture";
  let grants = 0, previews = 0;
  let denied = false;
  await setup(page, async page => {
    await page.route(api + "/chat/chats/" + chat + "/messages**", route => reply(route, [{
      id: messageId, conversation_id: chat, sender_id: candidate, content: "CV gửi bạn",
      created_at: "2026-12-10T00:00:00Z",
      attachment: { file_id: fileId, filename: "received-cv.pdf", mime_type: "application/pdf", bytes: 1024 },
    }]));
    await page.route(api + path, route => {
      expect(route.request().method()).toBe("POST");
      grants++;
      if (denied) return reply(route, { code: "FORBIDDEN" }, 403);
      return reply(route, { url: `${cloudinary}&grant=${grants}`, expiresAt: "2027-01-01T00:00:00Z" });
    });
    await page.route(cloudinary + "&grant=*", route => {
      previews++;
      return route.fulfill({ contentType: "application/pdf", body: "%PDF-1.7\nPDF fixture" });
    });
  });
  await page.locator('.chat-message[data-outgoing="false"] .chat-attachment-card').click();
  const preview = page.getByRole("dialog", { name: "received-cv.pdf", exact: true });
  await expect(preview.locator("iframe")).toHaveAttribute("src", `${cloudinary}&grant=1`);
  await expect.poll(() => previews).toBe(1);
  await expect(preview.getByRole("button", { name: "Tải xuống", exact: true })).toBeVisible();
  await preview.getByRole("button", { name: "Đóng", exact: true }).click();
  await expect(preview).toBeHidden();
  const card = page.locator('.chat-message[data-outgoing="false"] .chat-attachment-card');
  await card.click();
  await expect(preview.locator("iframe")).toHaveAttribute("src", `${cloudinary}&grant=2`);
  await expect.poll(() => previews).toBe(2);
  await preview.getByRole("button", { name: "Đóng", exact: true }).click();
  await expect(preview).toBeHidden();
  denied = true;
  await card.click();
  await expect(page.locator(".chat-attachment-error")).toBeVisible();
  await expect(card).toBeEnabled();
  await expect(preview).toBeHidden();
  expect(grants).toBe(3);
  expect(previews).toBe(2);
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
  await expect(page.getByRole("complementary", {name:"Cuộc gọi đang diễn ra"})).toContainText("Cuộc gọi đang diễn ra");
  current = null;
  await page.waitForFunction(() => Boolean((window as any).__chatStream));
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

for (const variant of ["landscape", "portrait", "broken", "denied-url"] as const) {
  test(`image ${variant} preserves preview and scroll geometry through delayed loading`, async ({ page }, info) => {
    let releaseURL!: () => void, releaseImage!: () => void;
    const urlGate = new Promise<void>(resolve => { releaseURL = resolve; });
    const imageGate = new Promise<void>(resolve => { releaseImage = resolve; });
    let imageRequests = 0;
    await setup(page, async page => {
      await page.addInitScript(() => {
        (window as any).__mediaLoadPositions = [];
        document.addEventListener("load", event => {
          const target = event.target as HTMLElement;
          if (!target?.matches?.(".chat-attachment-preview img")) return;
          const stream = document.querySelector(".chat-message-stream")!;
          (window as any).__mediaLoadPositions.push({ height: stream.scrollHeight, top: stream.scrollTop, gap: stream.scrollHeight - stream.scrollTop - stream.clientHeight });
        }, true);
      });
      const messages = Array.from({ length: 25 }, (_, index) => ({
        id: `media-${index}`, conversation_id: chat, sender_id: candidate,
        content: index === 24 ? "" : `Tin nhắn ${index}`,
        created_at: new Date(Date.parse("2026-12-10T00:00:00Z") + index * 60000).toISOString(),
        ...(index === 24 ? { attachment: { file_id: fileId, filename: "photo.png", mime_type: "image/png", bytes: 1024 } } : {}),
      }));
      await page.route(api + "/chat/chats/" + chat + "/messages**", route => reply(route, messages));
      await page.route(api + "/chat/chats/" + chat + "/messages/media-24/attachment/download-url?inline=true", async route => {
        await urlGate;
        if (variant === "denied-url") return reply(route, { code: "FORBIDDEN" }, 403);
        return reply(route, { url: "https://media.example.test/delayed.svg" });
      });
      await page.route("https://media.example.test/delayed.svg", async route => {
        imageRequests++;
        await imageGate;
        if (variant === "broken") return route.fulfill({ contentType: "image/png", body: "invalid image" });
        const [width, height] = variant === "portrait" ? [120, 640] : [640, 120];
        return route.fulfill({ contentType: "image/svg+xml", body: `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="100%" height="100%" fill="#15803d"/></svg>` });
      });
    });
    const preview = page.locator(".chat-attachment-preview");
    const stream = page.locator(".chat-message-stream");
    const geometry = () => stream.evaluate(el => ({ height: el.scrollHeight, top: el.scrollTop, gap: el.scrollHeight - el.scrollTop - el.clientHeight }));
    await expect(preview).toBeVisible();
    await expect(preview).toContainText("Đang tải ảnh");
    await expect.poll(async () => (await geometry()).gap).toBeLessThanOrEqual(1);
    const before = await geometry(), bounds = await preview.boundingBox();
    expect(bounds!.height).toBeGreaterThan(100);
    await page.screenshot({ path: info.outputPath("image-waiting.png"), fullPage: true });
    releaseURL();
    if (variant === "denied-url") {
      await expect(preview.getByRole("alert")).toBeVisible();
    } else {
      await expect.poll(() => imageRequests).toBe(1);
      expect(await geometry()).toEqual(before);
      // Loading while reading older messages must also leave that position alone.
      if (variant === "portrait") await stream.evaluate(el => { el.scrollTop = 100; });
      const positionBeforeDecode = await geometry();
      releaseImage();
      if (variant === "broken") await expect(preview.getByRole("alert")).toContainText("Ảnh chưa tải được");
      else {
        await expect(preview).toHaveAttribute("data-ready", "true");
        await expect(page.locator('.chat-attachment[data-media="image"] .chat-attachment-card')).toHaveCount(0);
        await expect(preview.locator("img")).toHaveCSS("object-fit", "contain");
        const atLoad = await page.evaluate(() => (window as any).__mediaLoadPositions);
        expect(atLoad).toHaveLength(1);
        expect(atLoad[0]).toEqual(positionBeforeDecode);
        if (variant === "landscape") {
          await preview.click();
          const lightbox = page.getByRole("dialog", { name: "photo.png", exact: true });
          await expect(lightbox.locator(".chat-attachment-lightbox-img")).toBeVisible();
          await lightbox.getByRole("button", { name: "Đóng", exact: true }).click();
          await expect(lightbox).toBeHidden();
        }
      }
      expect(await geometry()).toEqual(positionBeforeDecode);
    }
    const afterBounds = await preview.boundingBox();
    expect(afterBounds!.width).toBeCloseTo(bounds!.width, 1);
    expect(afterBounds!.height).toBeCloseTo(bounds!.height, 1);
    expect((await geometry()).height).toBe(before.height);
    await expect(preview).toHaveAttribute("aria-busy", "false");
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
    await page.screenshot({ path: info.outputPath("image-result.png"), fullPage: true });
  });
}
