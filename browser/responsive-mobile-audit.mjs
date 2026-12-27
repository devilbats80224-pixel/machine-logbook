import assert from 'node:assert/strict';
import {chromium,webkit,devices,expect} from '@playwright/test';
import {runFixture} from '../prototype/phone-harness/server.mjs';
import {mkdir,readdir,writeFile,readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {join} from 'node:path';
const out=process.env.SOP_CAPTURE_DIR;if(!out)throw Error('Specify isolated hosted screenshot directory');await mkdir(out,{recursive:true});assert.deepEqual(await readdir(out),[]);
const H=b=>createHash('sha256').update(b).digest('hex'),captures=[],source={html:H(await readFile('dist/shared/index.html')),app:H(await readFile('dist/shared/app.mjs')),css:H(await readFile('dist/shared/style.css'))};
const tls={key:await readFile(process.env.SOP_FIXTURE_TLS_KEY),cert:await readFile(process.env.SOP_FIXTURE_TLS_CERT)};
const responsive=[];
for(const [mode,engine,width] of [[chromium,"chromium"],[webkit,"webkit"]].flatMap(([engine,name])=>[320,375,390,430].map(w=>[name+"-"+w,engine,w]))){
 const f=await runFixture({normalPackage:true,tls});let browser,context,visitor,phase="browser-boot";
 try{
  browser=await engine.launch();const opts={viewport:{width,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:1,serviceWorkers:'block',ignoreHTTPSErrors:true};
  context=await browser.newContext(opts);visitor=await browser.newContext(opts);let outward=0;const errors=[];
  for(const c of [context,visitor])await c.route(/^https?:/,r=>{if(r.request().url().startsWith(f.origin+'/'))return r.continue();outward++;return r.abort();});
  const p=await context.newPage();p.on('pageerror',e=>errors.push(e.name));const reader=await visitor.newPage();reader.on('pageerror',e=>errors.push(e.name));
  phase="owner-session";
  await p.goto(f.origin+'/#invite='+f.roles.owner.token);await expect(p.getByRole('heading',{name:'查紀錄'})).toBeVisible();assert.equal(p.url(),f.origin+'/');
  async function shot(file,target,label){
   await target.scrollIntoViewIfNeeded();const b=await target.boundingBox(),v=p.viewportSize();assert.ok(b&&v&&b.x>=-1&&b.x+b.width<=v.width+2&&b.y>=-1&&b.y+b.height<=v.height+2,mode+' '+file+' '+JSON.stringify(b));assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth),width,mode+' overflow '+file);

  }
  const openGroup=async()=>{
   const g=p.getByRole('button',{name:'DEMO-FAMILY · 已載入 1',exact:true});await g.waitFor();if(await g.getAttribute('aria-expanded')==='false')await g.click();
   const m=p.getByRole('button',{name:/^[0-9]{4}-[0-9]{2} · 已載入 1$/u});if(await m.getAttribute('aria-expanded')==='false')await m.click();
  };
  async function write(path,operation){const response=p.waitForResponse(r=>r.url().endsWith(path)&&r.request().method()==='POST');await operation();const reply=await response;assert.equal(reply.status(),201);return reply;}
  phase="record-create";
  await p.getByRole('link',{name:'記一筆',exact:true}).click();await p.getByLabel('機型',{exact:true}).fill('DEMO-FAMILY');await p.locator('#entry').getByLabel('Tool ID',{exact:true}).fill('DEMO-EDIT');await p.getByLabel('Action 1',{exact:true}).fill('合成測試：待編輯紀錄');const made=await write('/api/shared/records',()=>p.getByRole('button',{name:'儲存紀錄'}).click());const id=(await made.json()).id;assert.ok(id);
  phase="record-edit";await openGroup();const edit=p.getByRole('button',{name:'編輯',exact:true});await shot('05-edit',edit,'⑤ 編輯紀錄');await edit.click();await expect(p.getByRole('heading',{name:'編輯紀錄'})).toBeVisible();
  await p.getByLabel('Action 1',{exact:true}).fill('合成測試：已修改紀錄');await p.evaluate(()=>document.activeElement?.blur());phase='record-save-edit';const save=p.getByRole('button',{name:'儲存更正',exact:true});await shot('05-save-edit',save,'⑤ 儲存更正');await write('/'+id+'/edit',()=>save.click());await openGroup();await expect(p.getByText('DEMO-EDIT · 合成測試：已修改紀錄',{exact:true})).toBeVisible();
  phase="record-handoff";const handoff=p.getByRole('button',{name:'補驗證／交接',exact:true});await shot('05-handoff',handoff,'⑤ 補驗證／交接');await handoff.click();await p.getByLabel('結果').selectOption('已復機');await p.getByLabel('補充內容').fill('合成演示：已核對結果');await p.evaluate(()=>document.activeElement?.blur());const add=p.getByRole('button',{name:'加到紀錄'});await shot('05-handoff-save',add,'⑤ 加到紀錄');await write('/'+id+'/updates',()=>add.click());await p.getByRole('button',{name:'讀取下一段交接',exact:true}).click();await expect(p.getByText('合成演示：已核對結果',{exact:false})).toBeVisible();
  phase="record-archive";const del=p.getByRole('button',{name:'刪除',exact:true});await shot('06-delete',del,'⑥ 刪除（可還原）');p.once('dialog',d=>d.accept());await write('/'+id+'/archive',()=>del.click());
  // The POST receipt arrives before the actual paged lifecycle refresh.
  // Reopen the archived owner after the visible archive state settles;
  // after restoration reopen the genuine current detail rather than
  // assuming a stale selection is still displayed.
  phase="record-archive-readback";await expect(p.getByRole('button',{name:'DEMO-FAMILY · 已載入 1',exact:true})).toHaveCount(0);
  phase="record-restore-open";await p.locator('#archived').click();await openGroup();await p.getByRole('button',{name:'查看完整紀錄',exact:true}).click();
  const restore=p.getByRole('button',{name:'還原',exact:true});await shot('06-restore',restore,'⑥ 已刪除可還原');p.once('dialog',d=>d.accept());phase="record-restore-write";await write('/'+id+'/restore',()=>restore.click());await expect(p.getByRole('button',{name:'DEMO-FAMILY · 已載入 1',exact:true})).toHaveCount(0);
  phase="record-restore-reopen";await p.reload();await expect(p.getByRole('heading',{name:'查紀錄'})).toBeVisible();await openGroup();await p.getByRole('button',{name:'查看完整紀錄',exact:true}).click();await expect(p.getByText('DEMO-EDIT · 合成測試：已修改紀錄',{exact:true})).toBeVisible();
  phase="invite-manager";
  const manage=p.getByText('管理邀請連結',{exact:true});await shot('07-manage',manage,'⑦ 管理邀請連結');await manage.click();await p.getByLabel('對象或用途').fill('合成教學唯讀');await p.getByLabel('權限').selectOption('viewer');await p.getByLabel('有效時間').selectOption('unlimited');await p.evaluate(()=>document.activeElement?.blur());
  phase="invite-create";
  const create=p.getByRole('button',{name:'產生邀請連結'});await shot('07-create',create,'⑦ 產生邀請連結');await create.click();
  // Credential is never present in pixels or logs. Use native password mask
  // solely during the genuine screenshot; actual synthetic link still tested.
  phase="invite-mask";
  const field=p.getByLabel('只顯示這次，請複製後傳給對方'),link=await field.inputValue();assert.ok(link.startsWith(f.origin+'/#invite='));await field.evaluate(el=>el.type='password');await assert.equal(await field.getAttribute('type'),'password');
  const copy=p.getByRole('button',{name:'複製',exact:true});await shot('07-copy',copy,'⑦ 複製（連結已遮蔽）');await field.evaluate(el=>el.type='text');await copy.click();await expect(p.locator('#feedback')).toContainText(/已複製邀請連結|請手動複製選取的連結/);
  phase="viewer-redeem";
  await reader.goto(link);await expect(reader.getByRole('heading',{name:'查紀錄'})).toBeVisible();assert.equal(reader.url(),f.origin+'/');await expect(reader.getByRole('button',{name:'編輯',exact:true})).toHaveCount(0);
  // Reload removes the one-time invitation value from the owner screen.
  phase="invite-reopen";
  await p.reload();await p.getByText('管理邀請連結',{exact:true}).click();const invited=p.locator('.invite-manager li').filter({hasText:'合成教學唯讀'});await expect(invited).toContainText('不限期');await expect(p.getByLabel('只顯示這次，請複製後傳給對方')).toHaveCount(0);
  phase="invite-revoke";
  const revoke=invited.getByRole('button',{name:'停用'});await shot('07-revoke',revoke,'⑦ 停用邀請');p.once('dialog',d=>d.accept());await revoke.click();await expect(invited).toContainText('已停用');await reader.reload();await expect(reader.getByText('請從管理者給你的邀請連結進入，不用建立帳號。')).toBeVisible();
  assert.equal(outward,0);assert.equal(f.fullListCalls,0);assert.deepEqual(errors,[]);responsive.push({mode,width,actualRecordEdit:true,actualArchiveRestore:true,actualInviteRevoke:true,outward:0});
 } catch(error){throw Error("Synthetic actual guide "+mode+" first held stage "+phase+" ("+error.name+")");} finally{await context?.close();await visitor?.close();await browser?.close();await f.close();}
}
await writeFile(join(out,'capture.json'),JSON.stringify({schema:'logbook-synthetic-edit-and-invitation-guide-v1',source,commit:process.env.GITHUB_SHA,responsive,physicalPhone:false,syntheticOnly:true,credentialRedacted:true,actualEditArchiveRestore:true,actualInviteRevoked:true,actualHttps:true,normalPagedPackage:true,outwardRequests:0,errors:0,captures},null,2)+'\n',{flag:'wx'});
console.log(JSON.stringify({captures:captures.length,syntheticOnly:true,credentialRedacted:true,actualEditArchiveRestore:true,actualInviteRevoked:true}));
