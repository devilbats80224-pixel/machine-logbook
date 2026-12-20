
import {test,expect} from '@playwright/test';
import {setupShared} from '../test/shared-fixture.mjs';
test.skip(!process.env.LOGBOOK_TEST_DATABASE_URL,'Requires local PostgreSQL');
test.use({viewport:{width:390,height:844},isMobile:true,hasTouch:true,browserName:'chromium',launchOptions:process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{}});
test('two separate browser sessions share a record; outsider and revoked session cannot read it',async({browser})=>{
 const f=await setupShared();
 const writer=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
 const reader=await browser.newContext();
 const anonymous=await browser.newContext();
 try{
   const w=await writer.newPage();await w.goto(f.origin+'/#invite='+f.editor.token);
   await expect(w.getByRole('heading',{name:'查紀錄'})).toBeVisible();
   expect(w.url()).toBe(f.origin+'/');
   await w.getByRole('link',{name:'記一筆',exact:true}).click();
   await w.getByLabel('機型',{exact:true}).fill('DEMO-FAMILY');
   await w.locator('#entry').getByLabel('Tool ID',{exact:true}).fill('BROWSER-TOOL-9');
   await w.getByLabel('Action 1',{exact:true}).fill('手機新增假紀錄');
   await w.getByRole('button',{name:'儲存紀錄'}).click();
   await expect(w.getByText('手機新增假紀錄',{exact:true})).toBeVisible();
   const a=await anonymous.newPage();await a.goto(f.origin);
   await expect(a.getByText('請從管理者給你的邀請連結進入，不用建立帳號。')).toBeVisible();
   await expect(a.getByText('手機新增假紀錄',{exact:true})).toHaveCount(0);
   const v=await reader.newPage();await v.goto(f.origin+'/#invite='+f.viewer.token);
   await expect(v.getByText('手機新增假紀錄',{exact:true})).toBeVisible();
   await expect(v.getByRole('link',{name:'記一筆',exact:true})).toHaveCount(0);
   await expect(v.getByRole('button',{name:'編輯',exact:true})).toHaveCount(0);
   await f.pool.query('UPDATE logbook_invites SET revoked_at=now() WHERE id=$1',[f.viewer.id]);
   await v.reload();
   await expect(v.getByText('請從管理者給你的邀請連結進入，不用建立帳號。')).toBeVisible();
   await expect(v.getByText('手機新增假紀錄',{exact:true})).toHaveCount(0);
 }finally{await Promise.all([writer.close(),reader.close(),anonymous.close()]);await f.close();}
});

test('optional unlimited link reopens after bounded session and can be individually revoked',async({browser})=>{
 const f=await setupShared({legacy:true});
 const cs=await Promise.all([browser.newContext(),browser.newContext(),browser.newContext()]);
 const [owner,reader,finite]=await Promise.all(cs.map(x=>x.newPage()));
 const requestUrls=[];reader.on('request',r=>requestUrls.push(r.url()));
 const prompt='請從管理者給你的邀請連結進入，不用建立帳號。';
 try{
  await owner.goto(f.origin+'/#invite='+f.owner.token);
  await owner.getByText('管理邀請連結',{exact:true}).click();
  await expect(owner.getByLabel('有效時間')).toHaveValue('30');
  await owner.getByLabel('對象或用途').fill('示範不限期');
  await owner.getByLabel('權限').selectOption('viewer');
  await owner.getByLabel('有效時間').selectOption('unlimited');
  await owner.getByRole('button',{name:'產生邀請連結'}).click();
  const field=owner.getByLabel('只顯示這次，請複製後傳給對方');
  await expect(field).toBeVisible();
  const link=await field.inputValue();
  await reader.goto(link);await expect(reader.getByRole('heading',{name:'查紀錄'})).toBeVisible();
  expect(reader.url()===f.origin+'/').toBe(true);
  const readBound=await f.pool.query("SELECT count(*)::int AS n FROM logbook_sessions s JOIN logbook_invites i ON i.id=s.invite_id WHERE i.label=$1 AND i.expires_at IS NULL AND s.expires_at>now() AND s.expires_at<=now()+interval '7 days'",['示範不限期']);
  expect(readBound.rows[0].n).toBe(1);
  await f.pool.query("UPDATE logbook_sessions s SET expires_at=now()-interval '1 second' FROM logbook_invites i WHERE s.invite_id=i.id AND i.label=$1",['示範不限期']);
  await reader.reload();await expect(reader.getByText(prompt)).toBeVisible();
  await reader.goto(link);await expect(reader.getByRole('heading',{name:'查紀錄'})).toBeVisible();
  await finite.goto(f.origin+'/#invite='+f.viewer.token);
  await expect(finite.getByRole('heading',{name:'查紀錄'})).toBeVisible();
  owner.once('dialog',d=>d.accept());
  await owner.locator('.invite-manager li').filter({hasText:'示範不限期'}).getByRole('button',{name:'停用'}).click();
  await expect(owner.locator('.invite-manager li').filter({hasText:'示範不限期'})).toContainText('已停用');
  await reader.reload();await expect(reader.getByText(prompt)).toBeVisible();
  await reader.goto(link);await expect(reader.getByText('邀請連結已過期或停用，請向管理者索取新連結。')).toBeVisible();
  await finite.reload();await expect(finite.getByRole('heading',{name:'查紀錄'})).toBeVisible();
  const token=new URLSearchParams(new URL(link).hash.slice(1)).get('invite');
  expect(requestUrls.every(url=>!url.includes(token))).toBe(true);
  const oldValid=await f.pool.query("SELECT label FROM logbook_invites WHERE expires_at>now() AND label IN ($1,$2)",['示範不限期','示範訪客']);
  expect(oldValid.rows).toEqual([{label:'示範訪客'}]);
 }finally{await Promise.all(cs.map(x=>x.close()));await f.close();}
});

test('owner resumes at the plain root from another site in the same browser; new browser gets safe guidance', async({browser})=>{
 const f=await setupShared();
 // A different site, fulfilled locally; no external DNS or requests.
 const outside='https://launcher.invalid/';
 const owner=await browser.newContext(), visitor=await browser.newContext();
 try{
   const first=await owner.newPage();
   const management='管理邀請連結';
   await first.goto(f.origin+'/#invite='+f.owner.token);
   await expect(first.getByText(management,{exact:true})).toBeVisible();
   expect(first.url()).toBe(f.origin+'/');
   await first.close();
   async function viaLauncher(ctx){
     const p=await ctx.newPage();
     await p.route(outside,route=>route.fulfill({contentType:'text/html; charset=utf-8',
       body:'<a href="'+f.origin+'/">機台日誌</a>'}));
     await p.goto(outside);
     await p.getByRole('link',{name:'機台日誌'}).click();
     return p;
   }
   const resumed=await viaLauncher(owner);
   await expect(resumed.getByText(management,{exact:true})).toBeVisible();
   expect(resumed.url()).toBe(f.origin+'/');
   const anonymous=await viaLauncher(visitor);
   await expect(anonymous.getByText('請從管理者給你的邀請連結進入，不用建立帳號。')).toBeVisible();
   await expect(anonymous.getByText(management,{exact:true})).toHaveCount(0);
   await expect(anonymous.getByText('管理者請開啟原本私下收到的管理連結；同事請使用原邀請連結。')).toBeVisible();
   await f.pool.query('UPDATE logbook_sessions SET expires_at=now()-interval \'1 second\' WHERE invite_id=$1',[f.owner.id]);
   const expired=await viaLauncher(owner);
   await expect(expired.getByText('管理者請開啟原本私下收到的管理連結；同事請使用原邀請連結。')).toBeVisible();
   await expect(expired.getByText(management,{exact:true})).toHaveCount(0);
 }finally{
   await Promise.all([owner.close(),visitor.close()]);
   await f.close();
 }
});

test('phone can paste the original owner link when the launcher lost the fragment',async({browser})=>{
 const f=await setupShared();
 const owner=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
 try{
  const page=await owner.newPage(), outgoing=[];
  page.on('request',r=>{if(r.method()==='POST'&&new URL(r.url()).pathname==='/api/shared/redeem')outgoing.push(r.url());});
  await page.goto(f.origin+'/');
  const address=page.getByLabel('管理或邀請連結');
  await expect(address).toBeVisible();
  await address.fill('https://unrelated.example/#invite='+f.owner.token);
  await page.getByRole('button',{name:'使用連結進入'}).click();
  await expect(page.getByText('請複製完整的機台日誌管理或邀請連結，再貼到這裡。')).toBeVisible();
  expect(outgoing).toEqual([]);
  await address.fill(f.origin+'/#invite='+f.owner.token);
  await page.getByRole('button',{name:'使用連結進入'}).click();
  await expect(page.getByText('管理邀請連結',{exact:true})).toBeVisible();
  await expect(address).toHaveValue('');
  expect(outgoing.length).toBe(1);
  expect(outgoing.every(url=>!url.includes(f.owner.token))).toBe(true);
  expect(page.url()).toBe(f.origin+'/');
  await page.reload();
  await expect(page.getByText('管理邀請連結',{exact:true})).toBeVisible();
 }finally{await owner.close();await f.close();}
});

test('stale bookmarked launch does not hide independently valid owner session',async({browser})=>{
 const f=await setupShared();
 const ownerContext=await browser.newContext();
 const anonymous=await browser.newContext();
 const expired='邀請連結已過期或停用，請向管理者索取新連結。';
 try{
   const owner=await ownerContext.newPage();
   await owner.goto(f.origin+'/#invite='+f.owner.token);
   await expect(owner.getByText('管理邀請連結',{exact:true})).toBeVisible();
   await f.pool.query('UPDATE logbook_invites SET revoked_at=now() WHERE id=$1',[f.viewer.id]);
   const stale=f.origin+'/#invite='+f.viewer.token;
   const launcher=await ownerContext.newPage();
   const outsider=await anonymous.newPage();
   await launcher.goto(stale);
   await outsider.goto(stale);
   await expect(outsider.getByText(expired)).toBeVisible();
   await expect(outsider.getByText('管理邀請連結',{exact:true})).toHaveCount(0);
   await expect(launcher.getByText('管理邀請連結',{exact:true})).toBeVisible({timeout:2500});
   await expect(launcher.getByText(expired)).toBeHidden();
   expect(launcher.url()).toBe(f.origin+'/');
   await launcher.reload();
   await expect(launcher.getByText('管理邀請連結',{exact:true})).toBeVisible();
   const serviceError=await ownerContext.newPage();
   await serviceError.route('**/api/shared/redeem',route=>route.fulfill({status:503,json:{error:'暫時不可用'}}));
   await serviceError.goto(stale);
   await expect(serviceError.getByText('共用服務暫時無法使用，請稍候再試。')).toBeVisible();
   await expect(serviceError.getByText('管理邀請連結',{exact:true})).toHaveCount(0);
   await f.pool.query(`UPDATE logbook_sessions SET expires_at=now()-interval '1 second' WHERE invite_id=$1`,[f.owner.id]);
   const expiredOwner=await ownerContext.newPage();
   await expiredOwner.goto(stale);
   await expect(expiredOwner.getByText(expired)).toBeVisible();
   await expect(expiredOwner.getByText('管理邀請連結',{exact:true})).toHaveCount(0);
 }finally{await Promise.all([ownerContext.close(),anonymous.close()]);await f.close();}
});
