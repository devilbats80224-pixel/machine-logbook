import assert from 'node:assert/strict';
import {chromium,webkit,devices,expect} from '@playwright/test';
import {runFixture} from '../prototype/phone-harness/server.mjs';
import {mkdir,readFile,writeFile,readdir} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {join} from 'node:path';
const out=process.env.SOP_CAPTURE_DIR;if(!out)throw Error('isolated output required');await mkdir(out,{recursive:true});assert.deepEqual(await readdir(out),[]);
const H=b=>createHash('sha256').update(b).digest('hex'),captures=[];
const files=['index.html','app.mjs','paged-viewer.mjs','bounded-record-lifecycle.mjs','style.css'];
const source=Object.fromEntries(await Promise.all(files.map(async n=>[n,H(await readFile('dist/shared/'+n))])));
const tls={key:await readFile(process.env.SOP_FIXTURE_TLS_KEY),cert:await readFile(process.env.SOP_FIXTURE_TLS_CERT)};
for(const mobile of [false,true]){
 const mode=mobile?'mobile':'desktop', f=await runFixture({normalPackage:true,tls});
 let browser,context;let stage='boot';
 try{
  browser=await (mobile?webkit:chromium).launch();context=await browser.newContext({...mobile?devices['iPhone 13']:{viewport:{width:1280,height:840}},deviceScaleFactor:1,serviceWorkers:'block',ignoreHTTPSErrors:true});
  let outward=0;const errors=[];
  await context.route(/^https?:/u,r=>{if(r.request().url().startsWith(f.origin+'/'))return r.continue();outward++;return r.abort();});
  const p=await context.newPage();p.on('pageerror',e=>errors.push(e.name));
  const reply=async(path,op)=>{const ready=p.waitForResponse(r=>r.url().endsWith(path)&&r.request().method()==='POST');await op();const res=await ready;assert.equal(res.status(),201);return res;};
  stage='create';await p.goto(f.origin+'/#invite='+f.roles.owner.token);await expect(p.getByRole('heading',{name:'查紀錄'})).toBeVisible();assert.equal(p.url(),f.origin+'/');
  await p.getByRole('link',{name:'記一筆',exact:true}).click();await p.getByLabel('機型',{exact:true}).fill('DEMO-FAMILY');await p.locator('#entry').getByLabel('Tool ID',{exact:true}).fill('DEMO-RECYCLE');await p.getByLabel('Action 1',{exact:true}).fill('隔離教學：測試紀錄');const made=await reply('/api/shared/records',()=>p.getByRole('button',{name:'儲存紀錄'}).click());const id=(await made.json()).id;
  const open=async()=>{const g=p.getByRole('button',{name:'DEMO-FAMILY · 已載入 1',exact:true});await g.waitFor();if(await g.getAttribute('aria-expanded')==='false')await g.click();const m=p.getByRole('button',{name:/^[0-9]{4}-[0-9]{2} · 已載入 1$/u});if(await m.getAttribute('aria-expanded')==='false')await m.click();};
  await open();await p.getByRole('button',{name:'刪除紀錄…',exact:true}).click();p.once('dialog',d=>d.accept());stage='archive';await reply('/'+id+'/archive',()=>p.getByRole('button',{name:'刪除',exact:true}).click());
  await expect(p.getByRole('button',{name:'DEMO-FAMILY · 已載入 1',exact:true})).toHaveCount(0);
  await p.locator('#archived').click();await open();await p.getByRole('button',{name:'查看完整紀錄',exact:true}).click();
  const restore=p.getByRole('button',{name:'還原',exact:true}),purge=p.getByRole('button',{name:'永久刪除',exact:true});
  stage='screenshot';await purge.evaluate(el=>el.scrollIntoView({block:'center'}));await expect(restore).toBeVisible();await expect(purge).toBeVisible();
  const controls=[];for(const [target,role] of [[restore,'restore'],[purge,'purge']]){const b=await target.boundingBox(),v=p.viewportSize();assert.ok(b&&b.x>=0&&b.y>=0&&b.x+b.width<=v.width&&b.y+b.height<=v.height);controls.push({...b,role});}
  assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth),p.viewportSize().width);
  const name='06-purge-'+mode+'.png',data=await p.screenshot({scale:'css',animations:'disabled'});await writeFile(join(out,name),data,{flag:'wx'});captures.push({name,sha256:H(data),bytes:data.length,dimensions:[data.readUInt32BE(16),data.readUInt32BE(20)],controls});
  stage='cancel';let count=0,requestCount=0;p.on('request',r=>{if(r.url().endsWith('/purge'))requestCount++;});
  const cancel=d=>++count===1?d.accept():d.dismiss();p.on('dialog',cancel);await purge.click();p.off('dialog',cancel);assert.equal(count,2);assert.equal(requestCount,0);
  stage='purge';const yes=d=>d.accept();p.on('dialog',yes);await reply('/'+id+'/purge',()=>purge.click());p.off('dialog',yes);
  await expect(p.getByText('已永久刪除，無法還原。',{exact:true})).toBeVisible();
  await expect(p.getByRole('button',{name:'DEMO-FAMILY · 已載入 1',exact:true})).toHaveCount(0);
  await p.reload();await p.locator('#archived').click();await expect(p.getByRole('button',{name:'DEMO-FAMILY · 已載入 1',exact:true})).toHaveCount(0);
  assert.equal(outward,0);assert.deepEqual(errors,[]);assert.equal(f.fullListCalls,0);
 }catch(e){throw Error(mode+' recycle first held stage '+stage+' ('+e.name+')');}finally{await context?.close();await browser?.close();await f.close();}
}
await writeFile(join(out,'capture.json'),JSON.stringify({schema:'logbook-actual-recycle-v1',source,commit:process.env.GITHUB_SHA,syntheticOnly:true,productionWrites:false,actualArchiveRestoreControls:true,secondConfirmationCancellationPreserved:true,actualPurgeAndReload:true,physicalPhone:false,captures},null,2)+'\n',{flag:'wx'});
