import assert from 'node:assert/strict';
import {test,expect} from '@playwright/test';
import {runFixture} from '../prototype/phone-harness/server.mjs';
test.skip(!process.env.LOGBOOK_TEST_DATABASE_URL,'Requires disposable loopback logbook_ci');
test.use({browserName:'chromium',launchOptions:process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{}});
test('normal package editor New, bound edit, handoff, archive and owner restore without full-list requests',async({browser})=>{
 test.setTimeout(25000);
 const f=await runFixture({normalPackage:true});
 const contexts=[];
 try{
 const ext=[],full=[];
 const page=async role=>{
  const c=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
  contexts.push(c);
  await c.route(/^https?:/u,r=>{
   const u=new URL(r.request().url());if(u.origin!==f.origin){ext.push(1);return r.abort();}
   if(u.pathname==='/api/shared/records'&&r.request().method()==='GET')full.push(1);
   return r.continue();
  });
  const p=await c.newPage();p.setDefaultTimeout(5000);
  const cap=p.waitForResponse(x=>x.url().endsWith('/record-view'));
  await p.goto(f.origin+'/#invite='+f.roles[role].token);
  assert.deepEqual(await(await cap).json(),{contract:1,mode:'paged'});
  await expect(p.locator('#mode')).toHaveText(role==='viewer'?'唯讀連結':'共用紀錄');
  await expect(p.locator('#count')).toHaveText(role==='viewer'?'唯讀紀錄':'可編輯紀錄');
  await expect(p.locator('#model-tabs')).not.toContainText('示範');
  await expect(p.getByRole('button',{name:'讀取更多機型',exact:true})).toHaveCount(0);
  await expect(p.getByRole('button',{name:'讀取更多 Chamber',exact:true})).toHaveCount(0);
  return p;
 };
 const flush=async(p,path,op)=>{const got=p.waitForResponse(r=>r.url().endsWith(path)&&r.request().method()==='POST');await op();return got;};
 const open=async(p,action)=>{
  const g=p.getByRole('button',{name:'SYN-NOW · 已載入 1',exact:true});
  if(await g.getAttribute('aria-expanded')==='false')await g.click();
  const m=p.getByRole('button',{name:/^[0-9]{4}-[0-9]{2} · 已載入 1$/u});
  if(await m.getAttribute('aria-expanded')==='false')await m.click();
  await p.getByRole('button',{name:action,exact:true}).click();
 };
 const p=await page('editor');
 await p.locator('a.quick-add[data-start]').click();
 await expect(p.locator('#entry [name=model]')).toHaveAttribute('placeholder','輸入機型');
 await expect(p.locator('#entry [name=machine]')).toHaveAttribute('placeholder','輸入 Tool ID');
 await p.locator('#entry [name=model]').fill('SYN-NOW');
 await p.locator('#entry [name=machine]').fill('STAGE');
 await p.locator('#actions input').first().fill('synthetic native create');
 const made=await flush(p,'/api/shared/records',()=>p.locator('#save-entry').click());
 assert.equal(made.status(),201);const row=await made.json();
 await expect(p.locator('#model-tabs').getByRole('button',{name:'SYN-NOW',exact:true})).toBeVisible();
 await open(p,'編輯');
 await p.locator('#actions input').first().fill('synthetic bound edit');
 const edit=await flush(p,'/'+row.id+'/edit',()=>p.locator('#save-entry').click());
 assert.equal(edit.status(),201);assert.equal(edit.request().postDataJSON().expectedRevision,0);
 await expect(p.getByText('STAGE · synthetic bound edit',{exact:true})).toBeVisible();
 await open(p,'補驗證／交接');
 await p.getByLabel('補充內容',{exact:true}).fill('synthetic handoff');
 const handoff=await flush(p,'/'+row.id+'/updates',()=>p.getByRole('button',{name:'加到紀錄',exact:true}).click());
 assert.equal(handoff.status(),201);
 await p.getByRole('button',{name:'讀取下一段交接',exact:true}).click();
 await expect(p.getByText('synthetic handoff',{exact:true})).toBeVisible();
 await open(p,'刪除紀錄…');
 p.once('dialog',d=>d.accept());
 const archive=await flush(p,'/'+row.id+'/archive',()=>p.getByRole('button',{name:'刪除',exact:true}).click());
 assert.equal(archive.status(),201);assert.equal(archive.request().postDataJSON().expectedRevision,1);
 const o=await page('owner');
 await expect(o.getByText('管理邀請連結',{exact:true})).toBeVisible();
 await o.locator('#archived').click(); await open(o,'查看完整紀錄');
 o.once('dialog',d=>d.accept());
 const restore=await flush(o,'/'+row.id+'/restore',()=>o.getByRole('button',{name:'還原',exact:true}).click());
 assert.equal(restore.status(),201);assert.equal(restore.request().postDataJSON().expectedRevision,2);
 const v=await page('viewer');await open(v,'查看完整紀錄');
 await expect(v.getByRole('button',{name:'編輯',exact:true})).toHaveCount(0);
 await expect(v.getByRole('button',{name:'刪除紀錄…',exact:true})).toHaveCount(0);
 await expect(v.getByRole('button',{name:'刪除',exact:true})).toHaveCount(0);
 await expect(v.locator('a.quick-add[data-start]')).toBeHidden();
 assert.deepEqual(full,[]);assert.deepEqual(ext,[]);assert.equal(f.fullListCalls,0);

 }finally{await Promise.all(contexts.map(c=>c.close()));await f.close();}
});
