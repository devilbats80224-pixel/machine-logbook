import assert from 'node:assert/strict';
import {chromium,webkit,devices,expect} from '@playwright/test';
import {runFixture} from '../prototype/phone-harness/server.mjs';
import {mkdir,readdir,writeFile,readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {join} from 'node:path';
const out=process.env.SOP_CAPTURE_DIR;if(!out)throw Error('Specify isolated hosted screenshot directory');await mkdir(out,{recursive:true});assert.deepEqual(await readdir(out),[]);
const H=b=>createHash('sha256').update(b).digest('hex'),captures=[],source={html:H(await readFile('dist/shared/index.html')),app:H(await readFile('dist/shared/app.mjs')),css:H(await readFile('dist/shared/style.css'))};
const tls={key:await readFile(process.env.SOP_FIXTURE_TLS_KEY),cert:await readFile(process.env.SOP_FIXTURE_TLS_CERT)};
const only=process.env.SOP_CAPTURE_ONLY||null;if(only!==null)assert.equal(only,"06-restore-pair");
for(const mobile of [false,true]){
 const mode=mobile?'mobile':'desktop',f=await runFixture({normalPackage:true,tls});let browser,context,visitor,phase="browser-boot";
 try{
  browser=await (mobile?webkit:chromium).launch();const opts={...mobile?devices['iPhone 13']:{viewport:{width:1280,height:840}},serviceWorkers:'block',ignoreHTTPSErrors:true};
  context=await browser.newContext(opts);visitor=await browser.newContext(opts);let outward=0;const errors=[];
  for(const c of [context,visitor])await c.route(/^https?:/,r=>{if(r.request().url().startsWith(f.origin+'/'))return r.continue();outward++;return r.abort();});
  const p=await context.newPage();p.on('pageerror',e=>errors.push(e.name));const reader=await visitor.newPage();reader.on('pageerror',e=>errors.push(e.name));
  phase="owner-session";
  await p.goto(f.origin+'/#invite='+f.roles.owner.token);await expect(p.getByRole('heading',{name:'查紀錄'})).toBeVisible();assert.equal(p.url(),f.origin+'/');
  async function shot(file,target,label){
   if(file!=='06-restore')return;
   await expect(p.locator('#feedback')).toHaveText('',{timeout:6000});
   await target.evaluate(el=>el.scrollIntoView({block:'center',inline:'nearest'}));
   await target.scrollIntoViewIfNeeded();let b=await target.boundingBox(),v=p.viewportSize();assert.ok(b&&v);
   if(b.y<65||b.y+b.height>v.height-5){await target.evaluate(el=>el.scrollIntoView({block:'center',inline:'nearest'}));b=await target.boundingBox();}
   assert.ok(b&&b.x>=0&&b.y>=0&&b.x+b.width<=v.width+2&&b.y+b.height<=v.height+2,'visible actual operation '+file);
   const geometry=await target.evaluate(el=>{const b=el.getBoundingClientRect(),v={width:innerWidth,height:innerHeight},header=Math.max(0,...[...document.querySelectorAll('*')].filter(x=>{const r=x.getBoundingClientRect(),p=getComputedStyle(x).position;return(p==='sticky'||p==='fixed')&&r.top<=2&&r.bottom>0&&r.width>innerWidth*.5;}).map(x=>x.getBoundingClientRect().bottom)),cy=b.y+b.height/2,frame={x:b.x-2,y:b.y-2,width:b.width+4,height:b.height+4},badge={x:b.right+19,y:cy-11,width:22,height:22},hit=document.elementFromPoint(b.x+b.width/2,cy),bh=document.elementFromPoint(badge.x+11,badge.y+11);if(!(hit===el||el.contains(hit))||!bh||bh.closest('button,input,select,textarea,label,a')||frame.y<header+6||badge.x+22>v.width-6||frame.y+frame.height>v.height-6)throw Error('Restore target or badge overlaps actual control');return{frame,badge,leader:{x:frame.x+frame.width,y:cy,width:badge.x-frame.x-frame.width},headerBottom:header,actualHit:true,button:{x:b.x,y:b.y,width:b.width,height:b.height}};});
   await p.evaluate(q=>{const layer=document.createElement('div');layer.id='guide-callout';Object.assign(layer.style,{position:'fixed',inset:'0',zIndex:'2147483647',pointerEvents:'none'});const frame=document.createElement('div');Object.assign(frame.style,{position:'absolute',left:q.frame.x+'px',top:q.frame.y+'px',width:q.frame.width+'px',height:q.frame.height+'px',border:'3px solid #c92026',borderRadius:'5px',boxSizing:'border-box'});const leader=document.createElement('div');Object.assign(leader.style,{position:'absolute',left:q.leader.x+'px',top:q.leader.y+'px',width:q.leader.width+'px',height:'2px',background:'#c92026'});const badge=document.createElement('div');badge.textContent='6';Object.assign(badge.style,{position:'absolute',left:q.badge.x+'px',top:q.badge.y+'px',width:'22px',height:'22px',borderRadius:'50%',background:'#c92026',color:'white',textAlign:'center',font:'700 14px/22px sans-serif'});layer.append(frame,leader,badge);document.body.append(layer);},geometry);
   const name=file+'-'+mode+'.png',png=await p.screenshot({scale:'css',animations:'disabled'});await p.evaluate(()=>document.getElementById('guide-callout')?.remove());assert.ok(png.length>9000);await writeFile(join(out,name),png,{flag:'wx'});captures.push({name,sha256:H(png),bytes:png.length,dimensions:[png.readUInt32BE(16),png.readUInt32BE(20)],mode,geometry});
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
  assert.equal(outward,0);assert.equal(f.fullListCalls,0);assert.deepEqual(errors,[]);
 } catch(error){throw Error("Synthetic actual guide "+mode+" first held stage "+phase+" ("+error.name+")");} finally{await context?.close();await visitor?.close();await browser?.close();await f.close();}
}
await writeFile(join(out,'capture.json'),JSON.stringify({schema:'logbook-synthetic-edit-and-invitation-guide-v1',source,commit:process.env.GITHUB_SHA,only,physicalPhone:false,syntheticOnly:true,credentialRedacted:true,actualEditArchiveRestore:true,actualInviteRevoked:true,actualHttps:true,normalPagedPackage:true,outwardRequests:0,errors:0,captures},null,2)+'\n',{flag:'wx'});
console.log(JSON.stringify({captures:captures.length,syntheticOnly:true,credentialRedacted:true,actualEditArchiveRestore:true,actualInviteRevoked:true}));
