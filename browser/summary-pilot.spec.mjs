import {test,expect} from '@playwright/test';
import {runFixture} from '../prototype/phone-harness/server.mjs';

test.skip(!process.env.LOGBOOK_TEST_DATABASE_URL,'Requires disposable local PostgreSQL');

test.use({browserName:'chromium',isMobile:true,hasTouch:true,viewport:{width:390,height:844},
 launchOptions:process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{}});
test('phone-sized real pilot flow: create, edit conflict preserves draft, bounded search/history, stale list and roles',async({browser})=>{
 const f=await runFixture(), editor=await browser.newContext({viewport:{width:390,height:844},hasTouch:true,isMobile:true}),
   second=await browser.newContext(),viewer=await browser.newContext({viewport:{width:390,height:844},hasTouch:true,isMobile:true});
 const external=[];
 async function auth(ctx,role){
  const r=await ctx.request.post(f.origin+'/api/shared/redeem',{headers:{Origin:f.origin},data:{token:f.roles[role].token}});
  expect(r.status(),'fixture redemption status').toBe(204);
  await ctx.route(/^https?:/u,route=>{
   if(new URL(route.request().url()).origin===f.origin)return route.continue();
   external.push(route.request().method());return route.abort();
  });
 }
 const post=(ctx,route,data)=>ctx.request.post(f.origin+'/api/shared/'+route,{headers:{Origin:f.origin},data});
 try{
   const dec='2026-12-31T15:59:00.000Z',seed=Array.from({length:34},(_,i)=>({
    id:'a1110000-0000-4000-8000-'+String(i+1).padStart(12,'0'),created:dec,eventAt:dec,actor:'合成',
    model:'SYN-PHONE',machine:'SEED-'+i,chamber:'Chamber-'+i,type:'保養',shift:'夜班',status:'待驗證',
    actions:['測試真空'],parts:[],updates:[],revisions:[],archived:i===33
   }));
   await f.pool.query("INSERT INTO logbook_records(id,created_at,doc) SELECT (x->>'id')::uuid,(x->>'created')::timestamptz,x FROM jsonb_array_elements($1::jsonb) x",[JSON.stringify(seed)]);
   await Promise.all([auth(editor,'editor'),auth(second,'owner'),auth(viewer,'viewer')]);
   const p=await editor.newPage(),v=await viewer.newPage();
   await p.goto(f.origin+'/');await expect(p.getByText('可編輯',{exact:true})).toBeVisible();
   await p.getByLabel('機型',{exact:true}).fill('SYN-PHONE');
   await p.getByLabel('Tool ID',{exact:true}).fill('PHONE-01');
   await p.getByLabel('事件時間').fill('2027-01-01T00:00');
   await p.getByLabel('紀錄動作').fill('合成抽氣速度偏慢');
   const response=p.waitForResponse(r=>r.url().endsWith('/api/shared/records')&&r.request().method()==='POST');
   await p.getByRole('button',{name:'新增紀錄'}).click();
   const created=await response;expect(created.status()).toBe(201);const row=await created.json();
   await expect(p.getByText('已新增合成紀錄',{exact:true})).toBeVisible();
   await p.getByLabel('全庫關鍵字').fill('真空');
   await p.getByRole('button',{name:'套用篩選'}).click();
   await expect(p.getByText('已載入 30 筆，還可繼續載入。',{exact:true})).toBeVisible();
   await p.getByRole('button',{name:'SYN-PHONE · 已載入 30',exact:true}).click();
   await p.getByRole('button',{name:'2027-01 · 已載入 1'}).click();
   const card=p.locator('article').filter({hasText:'PHONE-01'});
   await card.getByRole('button',{name:'編輯',exact:true}).click();
   await p.getByLabel('修改草稿').fill('手機修改真空');
   expect((await post(second,'records/'+row.id+'/edit',{...row,expectedRevision:0,actions:['同事更新真空']})).status()).toBe(201);
   await p.getByRole('button',{name:'儲存草稿'}).click();
   await expect(p.getByText('這筆已有較新紀錄，草稿仍保留',{exact:true})).toBeVisible();
   await expect(p.getByLabel('修改草稿')).toHaveValue('手機修改真空');
   await p.getByRole('button',{name:'重新讀取這筆'}).click();
   await expect(p.getByRole('button',{name:'確認已核對，保留目前草稿'})).toBeVisible();
   await expect(p.getByLabel('修改草稿')).toHaveValue('手機修改真空');
   p.once('dialog',d=>d.accept());
   await p.getByRole('button',{name:'確認已核對，保留目前草稿'}).click();
   await expect(p.getByText('草稿已解鎖，尚未重送',{exact:true})).toBeVisible();
   await p.getByRole('button',{name:'儲存草稿'}).click();
   await expect(p.getByText('已儲存',{exact:true})).toBeVisible();
   await p.getByRole('button',{name:'重新讀取分頁'}).click();
   await expect(p.getByText('已載入 30 筆，還可繼續載入。',{exact:true})).toBeVisible();
   await p.getByRole('button',{name:'SYN-PHONE · 已載入 30',exact:true}).click();
   await p.getByRole('button',{name:'2027-01 · 已載入 1'}).click();
   await card.getByRole('button',{name:'查看完整紀錄'}).click();
   await expect(p.getByText('PHONE-01：手機修改真空',{exact:true})).toBeVisible();
   await p.getByRole('button',{name:'讀取修改紀錄'}).click();
   await expect(p.locator('#history')).toContainText('同事更新真空');
   // Mutate through a different real authenticated context between pages.
   expect((await post(second,'records/'+row.id+'/updates',{note:'別班關鍵交接',status:'待驗證'})).status()).toBe(201);
   await p.getByRole('button',{name:'載入更多紀錄'}).click();
   await expect(p.getByText('紀錄清單有變動。請重新讀取，舊結果不會混進新的清單。',{exact:true})).toBeVisible();
   await p.getByRole('button',{name:'重新讀取分頁'}).click();
   await p.getByLabel('全庫關鍵字').fill('關鍵交接');await p.getByRole('button',{name:'套用篩選'}).click();
   await expect(p.getByText('已載入 1 筆',{exact:true})).toBeVisible();
   await p.getByRole('button',{name:'SYN-PHONE · 已載入 1',exact:true}).click();
   await p.getByRole('button',{name:'2027-01 · 已載入 1'}).click();
   await card.getByRole('button',{name:'查看完整紀錄'}).click();
   await p.getByRole('button',{name:'讀取交接紀錄'}).click();
   await expect(p.locator('#history')).toHaveText('別班關鍵交接');
   await v.goto(f.origin+'/');await expect(v.getByText('唯讀',{exact:true})).toBeVisible();
   await expect(v.getByRole('button',{name:'新增紀錄'})).toBeHidden();
   await v.getByLabel('全庫關鍵字').fill('關鍵交接');await v.getByRole('button',{name:'套用篩選'}).click();
   await v.getByRole('button',{name:'SYN-PHONE · 已載入 1',exact:true}).click();
   await v.getByRole('button',{name:'2027-01 · 已載入 1'}).click();
   await v.getByRole('button',{name:'查看完整紀錄'}).click();
   await expect(v.getByRole('button',{name:'編輯',exact:true})).toHaveCount(0);
   await expect(v.getByRole('button',{name:'補驗證／交接'})).toHaveCount(0);
   expect((await post(viewer,'records/'+row.id+'/updates',{note:'不應寫入',status:'待驗證'})).status()).toBe(403);
   expect(f.fullListCalls).toBe(0);expect(external).toEqual([]);
 }finally{await Promise.all([editor.close(),second.close(),viewer.close()]);await f.close();}
});
