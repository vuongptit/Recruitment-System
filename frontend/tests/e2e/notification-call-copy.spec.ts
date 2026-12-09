import { expect, test } from "@playwright/test";

const callId="65cb7c6b-e0b5-4a78-8a65-ef9d645e4564";
for (const role of ["CANDIDATE","RECRUITER","ADMIN"] as const) {
  test(`${role} formats legacy and new call notifications consistently in popover, inbox and toast`,async({page},info)=>{
    const items=[
      {id:"ended",type:"new_message",title:"Tin nhắn mới",body:`[CALL_ENDED] ${callId}`,is_read:false,created_at:new Date().toISOString()},
      {id:"accepted",type:"new_message",title:"Tin nhắn mới",body:`[CALL_ACCEPTED] ${callId}`,is_read:false,created_at:new Date(Date.now()-60000).toISOString()},
      {id:"rejected",type:"new_message",title:"Cuộc gọi không được kết nối",body:"Cuộc gọi đã bị từ chối hoặc không được trả lời.",metadata:{call_action:"REJECTED",call_id:callId},is_read:true,created_at:new Date(Date.now()-120000).toISOString()},
    ];
    await page.addInitScript(()=>{
      class Stream extends EventTarget { constructor(){super();(window as unknown as {notificationTestStream:EventTarget}).notificationTestStream=this;}close(){} }
      window.EventSource=Stream as unknown as typeof EventSource;
    });
    await page.route("**/api/**",route=>{
      const path=new URL(route.request().url()).pathname;
      const data=path==="/api/auth/me"?{id:"copy-user",email:"copy@example.test",role}
        :path==="/api/notifications"?items
        :path.includes("unread-count")?{unread_count:2}
        :path.includes("profile")?{fullName:"Notification Reader"}:[];
      return route.fulfill({json:{data,meta:null}});
    });
    await page.goto(`/${role.toLowerCase()}/reports`);
    await page.locator('.notification-popover-trigger').click();
    const popup=page.locator('.notification-popover');
    await expect(popup).toBeVisible();
    for(const title of ["Cuộc gọi video đã kết thúc","Đã chấp nhận cuộc gọi","Cuộc gọi không được kết nối"])await expect(popup.getByText(title,{exact:true})).toBeVisible();
    await expect(popup).not.toContainText(callId);await expect(popup).not.toContainText('[CALL_');
    await expect(popup.locator('[data-notification-kind="call"]')).toHaveCount(3);
    await page.screenshot({path:info.outputPath('formatted-call-popover.png'),animations:"disabled"});
    await page.keyboard.press('Escape');
    await page.evaluate(callId=>{
      (window as unknown as {notificationTestStream:EventTarget}).notificationTestStream.dispatchEvent(new MessageEvent('notification',{data:JSON.stringify({id:'live-ended',type:'new_message',title:'Tin nhắn mới',body:`[CALL_ENDED] ${callId}`,is_read:false,created_at:new Date().toISOString()})}));
    },callId);
    await expect(page.locator('.push-toast-title')).toHaveText('Cuộc gọi video đã kết thúc');
    await expect(page.locator('.push-toast-description')).toHaveText('Cuộc gọi đã kết thúc.');
    await expect(page.locator('.push-toast [data-notification-kind="call"]')).toHaveCount(1);
    await page.goto(`/${role.toLowerCase()}/notifications`);
    for(const title of ["Cuộc gọi video đã kết thúc","Đã chấp nhận cuộc gọi","Cuộc gọi không được kết nối"])await expect(page.locator('.notification-card h3').getByText(title,{exact:true})).toBeVisible();
    await expect(page.locator('.notification-card')).toHaveCount(3);
    await expect(page.locator('.notification-card [data-notification-kind="call"]')).toHaveCount(3);
    await expect(page.locator('.notifications-wrapper')).not.toContainText(callId);
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBeTruthy();
    await page.screenshot({path:info.outputPath('formatted-call-inbox.png'),animations:"disabled"});
  });
}
