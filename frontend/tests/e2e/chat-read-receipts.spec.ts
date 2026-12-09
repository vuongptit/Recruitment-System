import { expect, test, type Page } from "@playwright/test";
import type { ChatMessage, ChatReadState } from "../../lib/chatApi";

const chatId="receipt-chat", userId="receipt-user", peerId="receipt-peer";
const message=(index:number):ChatMessage=>({id:`message-${String(index).padStart(3,"0")}`,conversation_id:chatId,sender_id:index%2?peerId:userId,content:`Conversation message ${index}`,created_at:new Date(Date.UTC(2026,11,9,8,index)).toISOString(),state_version:index});

async function setup(page:Page,size=3){
  await page.addInitScript(()=>{
    class Stream extends EventTarget {constructor(){super();(window as unknown as {testStream:EventTarget}).testStream=this;}close(){}}
    window.EventSource=Stream as unknown as typeof EventSource;
    const Native=window.WebSocket;
    class Socket extends EventTarget {constructor(url:string|URL){super();if(!String(url).includes('/api/chat/ws/chat'))return new Native(url) as unknown as Socket;}close(){}}
    window.WebSocket=Socket as unknown as typeof WebSocket;
  });
  const data={messages:Array.from({length:size},(_,i)=>message(i+1)),reads:[] as string[],cursors:[] as string[],writes:[] as Record<string,string>[],failSend:false,hold:undefined as Promise<void>|undefined};
  const states:ChatReadState[]=[{conversation_id:chatId,user_id:userId,read_last:false,last_message_id:null,state_version:0},{conversation_id:chatId,user_id:peerId,read_last:true,last_message_id:data.messages.at(-1)!.id,state_version:size,display_name:"Personal Reader"}];
  const conversation=()=>({id:chatId,title:"Company",is_group:false,members:[userId,peerId],created_at:data.messages[0].created_at,updated_at:data.messages.at(-1)!.created_at,state_version:size,read_last:states[0].read_last,unread_count:states[0].read_last?0:1,read_states:states,counterpart:{user_id:peerId,kind:"COMPANY",display_name:"Company"}});
  await page.route('**/api/**',async route=>{
    const request=route.request(),url=new URL(request.url()),path=url.pathname;
    const reply=(value:unknown,status=200,meta:unknown=null)=>route.fulfill({status,json:{data:value,meta}});
    if(path==='/api/auth/me')return reply({id:userId,email:'receipt@example.test',role:'CANDIDATE'});
    if(path==='/api/chat/unread-count')return reply({unread_count:states[0].read_last?0:1});
    if(path.includes('unread-count'))return reply({unread_count:0,unread_message_count:9});
    if(path==='/api/chat/chats')return reply([conversation()]);
    if(path===`/api/chat/chats/${chatId}`)return reply(conversation());
    if(path.endsWith(`/${chatId}/read`)){data.reads.push(path);Object.assign(states[0],{read_last:true,last_message_id:data.messages.at(-1)?.id,state_version:size+data.reads.length});return reply(states[0]);}
    if(path.endsWith(`/${chatId}/messages`)){
      if(request.method()==='POST'){
        const body=request.postDataJSON();data.writes.push(body);if(data.hold)await data.hold;
        if(data.failSend)return route.fulfill({status:400,json:{code:'SEND_FAILED'}});
        const saved={...message(100),id:'persisted-message',sender_id:userId,client_message_id:body.client_message_id,content:body.content};data.messages.push(saved);return reply(saved,201);
      }
      const cursor=url.searchParams.get('cursor');if(cursor)data.cursors.push(cursor);
      const index=cursor?data.messages.findIndex(m=>`${m.created_at}|${m.id}`===cursor):data.messages.length;
      const items=data.messages.slice(Math.max(0,index-20),index);
      if(cursor)await new Promise(resolve=>setTimeout(resolve,150));
      return reply(items,200,{nextCursor:index>20?`${items[0].created_at}|${items[0].id}`:null});
    }
    if(path.includes('profile'))return reply({fullName:'Current User'});
    return reply([]);
  });
  return data;
}

async function emitRead(page:Page,id:string,version:number){
  await page.evaluate(({chatId,peerId,id,version})=>{
    (window as unknown as {testStream:EventTarget}).testStream.dispatchEvent(new MessageEvent('conversation.read',{data:JSON.stringify({conversation_id:chatId,user_id:peerId,read_last:true,last_message_id:id,state_version:version})}));
  },{chatId,peerId,id,version});
}

test('read avatars track the peer including their own message, timestamps only on hover, no read toast',async({page},info)=>{
  await setup(page);
  await page.goto(`/candidate/messages?chat=${chatId}`);
  const incoming=page.locator('[data-message-id="message-003"]');
  await expect(incoming.locator('.chat-reader-avatar')).toBeVisible();
  const sent=page.locator('[data-message-id="message-002"]');
  await expect(sent.locator('.chat-send-status .lucide-check')).toHaveCount(1);
  await expect(page.locator('.lucide-check-check')).toHaveCount(0);
  await expect(sent.locator('time')).toHaveCSS('opacity','0');
  if(!info.project.use.isMobile){await sent.locator('.chat-bubble').hover();await expect(sent.locator('time')).toHaveCSS('opacity','1');await page.locator('.chat-thread-header').hover();await expect(sent.locator('time')).toHaveCSS('opacity','0');}
  await emitRead(page,'message-002',10);
  await expect(sent.locator('.chat-reader-avatar')).toBeVisible();
  await expect(incoming.locator('.chat-reader-avatar')).toHaveCount(0);
  await emitRead(page,'message-001',1);
  await expect(sent.locator('.chat-reader-avatar')).toBeVisible();
  await expect(page.locator('.push-toast')).toHaveCount(0);
  await expect(page.locator('.chat-composer .ai-assistant-trigger')).toHaveCount(0);
  const avatar=sent.locator('.chat-reader-avatar');await expect(avatar).toHaveCSS('border-radius','50%');
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBeTruthy();
  await page.screenshot({path:info.outputPath('read-receipts.png'),fullPage:true});
});

test('optimistic send persists once and failed retry is circular, left-aligned and reuses its ID',async({page},info)=>{
  const data=await setup(page);await page.goto(`/candidate/messages?chat=${chatId}`);
  let release!:()=>void;data.hold=new Promise(resolve=>{release=resolve;});data.failSend=true;
  const input=page.locator('#chat-message');await input.fill('Retry receipt message');await input.press('Enter');
  await expect(page.locator('[data-message-status="sending"]')).toHaveCount(1);await input.press('Enter');
  await expect.poll(()=>data.writes.length).toBe(1);release();
  const failed=page.locator('[data-message-status="failed"]');await expect(failed).toBeVisible();
  const retry=failed.locator('.chat-retry-button'),bubble=failed.locator('.chat-bubble');
  const rb=await retry.boundingBox(),bb=await bubble.boundingBox();expect(Math.abs(bb!.x-rb!.x-rb!.width-8)).toBeLessThan(2);expect(rb!.width).toBe(rb!.height);
  await page.screenshot({path:info.outputPath('failed-retry.png'),fullPage:true});
  data.failSend=false;data.hold=undefined;await input.fill('Next draft');await retry.click();
  await expect(page.locator('[data-message-id="persisted-message"]')).toHaveCount(1);await expect(failed).toHaveCount(0);
  expect(data.writes[1].client_message_id).toBe(data.writes[0].client_message_id);await expect(input).toHaveValue('Next draft');
});

test('scrolling to the top loads the next cursor and retains the visible message position',async({page})=>{
  const data=await setup(page,45);await page.goto(`/candidate/messages?chat=${chatId}`);
  const stream=page.locator('.chat-message-stream');await expect(page.locator('[data-message-id="message-045"]')).toBeVisible();
  await stream.evaluate(el=>{el.scrollTop=0;});
  const before=await page.locator('[data-message-id="message-026"]').boundingBox();
  await expect.poll(()=>data.cursors.length).toBe(1);await expect(page.locator('[data-message-id="message-006"]')).toBeAttached();
  const after=await page.locator('[data-message-id="message-026"]').boundingBox();expect(Math.abs(after!.y-before!.y)).toBeLessThanOrEqual(2);
  await expect(page.locator('.chat-message-stream .chat-bubble-skeleton')).toHaveCount(0);
  expect(data.cursors[0]).toContain('|message-026');
  await stream.evaluate(el=>{el.scrollTop=0;});await expect(page.locator('[data-message-id="message-001"]')).toBeAttached();
  expect(data.cursors[1]).toContain('|message-006');
});

test('new messages stay unread while reading older history and focus reconciles the latest message',async({page})=>{
  const data=await setup(page,45);await page.goto(`/candidate/messages?chat=${chatId}`);
  await expect(page.locator('[data-message-id="message-045"]')).toBeVisible();
  await expect.poll(()=>data.reads.length).toBeGreaterThan(0);
  await page.locator('.chat-message-stream').evaluate(el=>{el.scrollTop=0;});
  await expect(page.locator('[data-message-id="message-006"]')).toBeAttached();
  const before=data.reads.length;
  const latest={...message(46),sender_id:peerId};data.messages.push(latest);
  await page.evaluate(payload=>{
    (window as unknown as {testStream:EventTarget}).testStream.dispatchEvent(new MessageEvent('chat.message',{data:JSON.stringify({...payload,message_id:payload.id})}));
  },latest);
  await expect(page.locator('[data-message-id="message-046"]')).toBeAttached();
  await page.waitForTimeout(200);
  expect(data.reads.length).toBe(before);
  await page.locator('.chat-thread-header').click();
  await page.locator('#chat-message').focus();
  await expect.poll(()=>data.reads.length).toBeGreaterThan(before);
});
