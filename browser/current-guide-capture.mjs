import assert from 'node:assert/strict';
import {chromium,webkit,expect} from '@playwright/test';
import {runFixture} from '../prototype/phone-harness/server.mjs';
import {mkdir,writeFile,readFile,readdir} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {join} from 'node:path';
import {computeRuntimeStaticDigest} from '../scripts/release-runtime-manifest.mjs';
const sourceDigest='1068bc8a2ed00782291f26779ce4a93d1ead1bb338512b7b6238fe18911d1522';
const sourceCommit='930e446796e62d98ad9299b905f5bd098f953e00';
const raw=new Map();
for(const file of ['app.mjs','bound-editor.mjs','bounded-record-lifecycle.mjs','core.mjs','index.html','paged-viewer.mjs','style.css','summary-contract.mjs','summary-ui.mjs','summary-view.mjs','icon-180.png','icon-192.png','icon-512.png','manifest.webmanifest'])raw.set(file,await readFile('dist/shared/'+file));
assert.equal(computeRuntimeStaticDigest(n=>raw.get(n)),sourceDigest,'Exact deployed runtime before fixture');
const out=process.env.SOP_CAPTURE_DIR;assert.ok(out);await mkdir(out,{recursive:true});assert.deepEqual(await readdir(out),[]);
const tls={key:await readFile(process.env.SOP_FIXTURE_TLS_KEY),cert:await readFile(process.env.SOP_FIXTURE_TLS_CERT)};
const H=b=>createHash('sha256').update(b).digest('hex'),captures=[],checks=[];
const model='教學機型',machine='教學機台-A01',chamber='教學腔室-PM7';
for(const [mode,engine,width,height] of [['desktop',chromium,1280,840],['mobile',webkit,390,844]]){
 const f=await runFixture({normalPackage:true,tls});let browser,phase='browser';
 const contexts=[],errors=[],outward=[];
 try{
  browser=await engine.launch();
  async function page(role){
   const c=await browser.newContext({viewport:{width,height},isMobile:mode==='mobile',hasTouch:mode==='mobile',deviceScaleFactor:1,serviceWorkers:'block',ignoreHTTPSErrors:true});contexts.push(c);
   await c.route(/^https?:/u,r=>{if(new URL(r.request().url()).origin===f.origin)return r.continue();outward.push(1);return r.abort();});
   const p=await c.newPage();p.on('pageerror',e=>errors.push(e.name));p.setDefaultTimeout(8000);
   await p.goto(f.origin+'/#invite='+f.roles[role].token);await expect(p.getByRole('heading',{name:'查紀錄'})).toBeVisible();assert.equal(p.url(),f.origin+'/');
   await expect(p.locator('#count')).toHaveText(role==='viewer'?'唯讀紀錄':'可編輯紀錄');
   return p;
  }
  async function shot(p,file,targets,role){
   await expect(p.locator('#feedback')).toHaveText('',{timeout:6000});
   await p.evaluate(()=>document.fonts?.ready.then(()=>undefined));
   await targets[0].locator.evaluate(el=>el.scrollIntoView({block:'center',inline:'nearest'}));
   let boxes=await Promise.all(targets.map(t=>t.locator.boundingBox()));
   assert.ok(boxes.every(Boolean));
   const min=Math.min(...boxes.map(b=>b.y)),max=Math.max(...boxes.map(b=>b.y+b.height));
   if(min<60||max>height-4)await p.evaluate(delta=>window.scrollBy(0,delta),(min+max)/2-(height+60)/2);
   boxes=await Promise.all(targets.map(t=>t.locator.boundingBox()));
   assert.ok(boxes.every(b=>b&&b.x>=0&&b.y>=0&&b.x+b.width<=width+1&&b.y+b.height<=height+1),mode+' '+file+' actual bounds');
   assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth),width,'No horizontal overflow');
   const url=new URL(p.url());assert.equal(url.origin,f.origin);assert.equal(url.pathname,'/');assert.ok(['','#new','#history'].includes(url.hash),'No invitation token in screenshot URL');
   const name=file+'-'+mode+'.png',png=await p.screenshot({scale:'css',animations:'disabled'});assert.ok(png.length>9000);
   const dimensions=[png.readUInt32BE(16),png.readUInt32BE(20)];assert.deepEqual(dimensions,[width,height]);
   await writeFile(join(out,name),png,{flag:'wx'});captures.push({name,mode,role,sha256:H(png),bytes:png.length,dimensions,controls:boxes.map((b,i)=>({...b,role:targets[i].role}))});
  }
  async function write(p,path,op,revision){const got=p.waitForResponse(r=>r.url().endsWith(path)&&r.request().method()==='POST');await op();const result=await got;assert.equal(result.status(),201);if(revision!==undefined)assert.equal(result.request().postDataJSON().expectedRevision,revision);return result;}
  async function openGroup(p){const g=p.getByRole('button',{name:model+' · 已載入 1',exact:true});await g.waitFor();if(await g.getAttribute('aria-expanded')==='false')await g.click();const m=p.getByRole('button',{name:/^[0-9]{4}-[0-9]{2} · 已載入 1$/u});if(await m.getAttribute('aria-expanded')==='false')await m.click();}
  phase='editor-create';
  const editor=await page('editor');await editor.locator('a.quick-add[data-start]').click();
  await expect(editor.locator('#entry [name=model]')).toHaveAttribute('placeholder','輸入機型');
  await editor.locator('#entry [name=model]').fill(model);await editor.locator('#entry [name=machine]').fill(machine);
  await editor.locator('#entry [name=chamber]').selectOption('@logbook:add-chamber');await editor.locator('#entry [name=newChamber]').fill(chamber);
  await editor.locator('#actions input').first().fill('教學紀錄：確認設備狀態');
  const made=await write(editor,'/api/shared/records',()=>editor.locator('#save-entry').click());const id=(await made.json()).id;assert.ok(id);
  phase='actual-facets';
  const modelChip=editor.locator('#model-tabs').getByRole('button',{name:model,exact:true});
  await expect(modelChip).toBeVisible();await expect(editor.locator('#model-tabs')).not.toContainText('示範');
  const chamberFilter=editor.locator('#filters select[name=chamber]');await expect(chamberFilter.locator('option')).toHaveText(['全部',chamber]);
  await expect(editor.getByRole('button',{name:'讀取更多機型',exact:true})).toHaveCount(0);await expect(editor.getByRole('button',{name:'讀取更多 Chamber',exact:true})).toHaveCount(0);
  await shot(editor,'04-facets',[{locator:modelChip,role:'real-model'},{locator:chamberFilter,role:'real-chamber'},{locator:editor.locator('#count'),role:'editor-role'}],'editor');
  phase='actual-edit';
  await openGroup(editor);const edit=editor.getByRole('button',{name:'編輯',exact:true}),rowDelete=editor.getByRole('button',{name:'刪除紀錄…',exact:true});
  await shot(editor,'05-row-actions',[{locator:edit,role:'edit'},{locator:rowDelete,role:'delete-open'}],'editor');
  await edit.click();await expect(editor.getByRole('heading',{name:'編輯紀錄'})).toBeVisible();
  await editor.locator('#actions input').first().fill('教學紀錄：已確認設備狀態');await editor.evaluate(()=>document.activeElement?.blur());
  const save=editor.getByRole('button',{name:'儲存更正',exact:true});
  await shot(editor,'05-save-edit',[{locator:save,role:'save-edit'}],'editor');
  await write(editor,'/'+id+'/edit',()=>save.click(),0);
  await expect(editor.getByText(machine+' · 教學紀錄：已確認設備狀態',{exact:true})).toBeVisible();
  phase='actual-delete';await openGroup(editor);await rowDelete.click();
  const del=editor.getByRole('button',{name:'刪除',exact:true});await shot(editor,'06-delete',[{locator:del,role:'archive-confirm'}],'editor');
  editor.once('dialog',d=>d.accept());await write(editor,'/'+id+'/archive',()=>del.click(),1);
  await expect(editor.getByRole('button',{name:model+' · 已載入 1',exact:true})).toHaveCount(0);
  phase='actual-restore';
  const owner=await page('owner');await owner.locator('#archived').click();await openGroup(owner);await owner.getByRole('button',{name:'查看完整紀錄',exact:true}).click();
  const restore=owner.getByRole('button',{name:'還原',exact:true});await shot(owner,'06-restore',[{locator:restore,role:'restore'},{locator:owner.locator('#count'),role:'owner-role'}],'owner');
  owner.once('dialog',d=>d.accept());await write(owner,'/'+id+'/restore',()=>restore.click(),2);
  phase='actual-viewer';const reader=await page('viewer');await openGroup(reader);await reader.getByRole('button',{name:'查看完整紀錄',exact:true}).click();
  await expect(reader.getByText(machine+' · 教學紀錄：已確認設備狀態',{exact:true})).toBeVisible();
  await expect(reader.getByRole('button',{name:'編輯',exact:true})).toHaveCount(0);await expect(reader.getByRole('button',{name:'刪除紀錄…',exact:true})).toHaveCount(0);
  await shot(reader,'07-viewer-role',[{locator:reader.locator('#count'),role:'viewer-role'}],'viewer');
  assert.deepEqual(outward,[]);assert.deepEqual(errors,[]);assert.equal(f.fullListCalls,0);
  checks.push({mode,actualRole:true,actualRealFacets:true,actualEditArchiveRestore:true,actualViewerNoWrite:true,externalRequests:0});
 }catch(e){throw Error('Current guide capture '+mode+' held at '+phase+': '+e.name);}finally{await Promise.all(contexts.map(c=>c.close()));await browser?.close();await f.close();}
}
assert.equal(captures.length,12);
await writeFile(join(out,'capture.json'),JSON.stringify({schema:'logbook-actual-current-guide-roles-facets-edit-v1',sourceCommit,sourceDigest,producerCommit:process.env.GITHUB_SHA,syntheticOnly:true,physicalPhone:false,productionWrites:false,credentialRedacted:true,checks,captures},null,2)+'\n',{flag:'wx'});
