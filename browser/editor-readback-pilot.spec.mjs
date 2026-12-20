import {test,expect} from '@playwright/test';
import {runFixture} from '../prototype/phone-harness/server.mjs';
test.skip(!process.env.LOGBOOK_TEST_DATABASE_URL,'Requires disposable loopback fixture');
test.use({browserName:'chromium',isMobile:true,hasTouch:true,viewport:{width:390,height:844},
 launchOptions:process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{}});
test('isolated editor preview binds edits and reopens same record after filtered readback, never falls back',async({browser})=>{
 test.setTimeout(25000);
 const f=await runFixture({editorReadbackFixture:true});
 const c=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
 try{
  const same={Origin:f.origin};
  const auth=async(role)=>{const out=await fetch(f.origin+'/api/shared/redeem',{method:'POST',headers:{...same,'Content-Type':'application/json'},body:JSON.stringify({token:f.roles[role].token})});
   expect(out.status).toBe(204);return out.headers.get('set-cookie').split(';')[0];};
  const owner=await auth('owner');
  const signIn=await c.request.post(f.origin+'/api/shared/redeem',{headers:same,data:{token:f.roles.editor.token}});
  expect(signIn.status()).toBe(204);
  const post=async(cookie,route,data)=>{const r=await fetch(f.origin+'/api/shared/'+route,{method:'POST',headers:{...same,'Content-Type':'application/json',Cookie:cookie},body:JSON.stringify(data)});
   expect(r.status).toBe(201);return r.json();};
  const fixture={model:'SYN-PHONE',machine:'SYN-EDIT',chamber:'Fixture Chamber',type:'保養',shift:'夜班',actions:['合成真空初稿'],parts:['SYN-1'],eventAt:'2026-12-31T23:59'};
  const row=await post(owner,'records',fixture);
  await post(owner,'records',{...fixture,machine:'SYN-OTHER',actions:['合成旁機']});
  const seen=[],external=[];
  await c.route(/^https?:/u,route=>{
   const u=new URL(route.request().url());
   if(u.origin!==f.origin){external.push(1);return route.abort();}
   if(u.pathname.startsWith('/api/shared/'))seen.push([u.pathname,route.request().method()]);
   return route.continue();
  });
  const p=await c.newPage();await p.goto(f.origin+'/');
  await expect(p.getByText('可編輯',{exact:true})).toBeVisible();
  await p.getByLabel('全庫關鍵字').fill('真空');await p.getByRole('button',{name:'套用篩選'}).click();
  await expect(p.getByText('已載入 1 筆',{exact:true})).toBeVisible();
  const open=async()=>{
   await p.getByRole('button',{name:'SYN-PHONE · 已載入 1',exact:true}).click();
   await p.getByRole('button',{name:'2026-12 · 已載入 1',exact:true}).click();
   await p.getByRole('button',{name:'編輯',exact:true}).click();
  };
  await open();
  await p.getByLabel('修改草稿').fill('合成真空已確認');
  const before=seen.length;
  await p.getByRole('button',{name:'儲存草稿'}).click();
  await expect(p.getByText('已儲存，已重新讀取同一筆紀錄',{exact:true})).toBeVisible();
  await expect(p.getByText('SYN-EDIT：合成真空已確認',{exact:true})).toBeVisible();
  expect(seen.slice(before)).toEqual([
   ['/api/shared/records/'+row.id+'/edit','POST'],['/api/shared/record-summaries','POST'],['/api/shared/records/'+row.id,'GET']]);
  await open();await p.getByLabel('修改草稿').fill('合成真空待確認');
  await post(owner,'records/'+row.id+'/edit',{...fixture,actions:['別人真空更正'],expectedRevision:1});
  const conflictBefore=seen.length;
  await p.getByRole('button',{name:'儲存草稿'}).click();
  await expect(p.getByText('這筆已有較新紀錄，草稿仍保留',{exact:true})).toBeVisible();
  await expect(p.getByLabel('修改草稿')).toHaveValue('合成真空待確認');
  expect(seen.slice(conflictBefore)).toEqual([['/api/shared/records/'+row.id+'/edit','POST']]);
  expect(seen.some(([path,method])=>path==='/api/shared/records'&&method==='GET')).toBe(false);
  expect(external).toEqual([]);expect(f.fullListCalls).toBe(0);
 }finally{await c.close();await f.close();}
});
