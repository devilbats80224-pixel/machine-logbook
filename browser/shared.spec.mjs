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
