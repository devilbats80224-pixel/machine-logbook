import assert from 'node:assert/strict';
import {chromium,webkit,expect} from '@playwright/test';
import {runFixture} from '../prototype/phone-harness/server.mjs';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {join} from 'node:path';
const out=process.env.SOP_CAPTURE_DIR;assert.ok(out);await mkdir(out,{recursive:true});
const H=b=>createHash('sha256').update(b).digest('hex');
const source=Object.fromEntries(await Promise.all(['index.html','app.mjs','style.css'].map(async n=>[n,H(await readFile('dist/shared/'+n))])));
const tls={key:await readFile(process.env.SOP_FIXTURE_TLS_KEY),cert:await readFile(process.env.SOP_FIXTURE_TLS_CERT)};
const captures=[];
for(const [name,engine,width] of [['desktop',chromium,1280],['mobile',webkit,390]]){
 const f=await runFixture({normalPackage:true,tls});let browser,context;
 try{
  browser=await engine.launch();context=await browser.newContext({viewport:{width,height:844},deviceScaleFactor:1,isMobile:width<900,hasTouch:width<900,ignoreHTTPSErrors:true,serviceWorkers:'block'});
  let outward=0;const errors=[];await context.route(/^https?:/u,r=>{if(r.request().url().startsWith(f.origin+'/'))return r.continue();outward++;return r.abort();});
  const p=await context.newPage();p.on('pageerror',e=>errors.push(e.name));await p.goto(f.origin+'/#invite='+f.roles.editor.token);await expect(p.getByRole('heading',{name:'查紀錄'})).toBeVisible();assert.equal(p.url(),f.origin+'/');
  async function shot(key,targets){
   await p.evaluate(()=>document.activeElement?.blur());
   const controls=[];for(const target of targets){const box=await target.boundingBox();assert.ok(box&&box.x>=0&&box.y>=0&&box.x+box.width<=width+1&&box.y+box.height<=845,key+' '+JSON.stringify(box));controls.push(box);}
   assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth),width);
   const png=await p.screenshot({animations:'disabled',scale:'css'});assert.deepEqual([png.readUInt32BE(16),png.readUInt32BE(20)],[width,844]);
   const filename=key+'-'+name+'.png';await writeFile(join(out,filename),png,{flag:'wx'});captures.push({name:filename,sha256:H(png),bytes:png.length,dimensions:[width,844],controls});
  }
  await p.evaluate(()=>window.scrollTo(0,0));
  await shot('daily-01-start',[p.locator('a.quick-add[data-start]')]);
  await shot('daily-04-search',[p.getByRole('searchbox'),p.locator('#filters select[name=status]')]);
  await p.locator('a.quick-add[data-start]').click();await p.locator('#entry [name=model]').fill('教學機型');await p.locator('#entry [name=machine]').fill('DEMO-001');
  await p.locator('#actions input').first().fill('教學：設備檢查');await p.locator('#parts input').first().fill('DEMO-PART');
  await p.locator('#add-action').evaluate(e=>e.scrollIntoView({block:'center'}));await shot('daily-02-action',[p.locator('#add-action'),p.locator('#add-part')]);
  await p.locator('#save-entry').evaluate(e=>e.scrollIntoView({block:'center'}));await shot('daily-03-save',[p.locator('#save-entry'),p.locator('#cancel-edit')]);
  const made=p.waitForResponse(r=>r.url().endsWith('/api/shared/records')&&r.request().method()==='POST');await p.locator('#save-entry').click();assert.equal((await made).status(),201);
  await expect(p.locator('#model-tabs')).toContainText('教學機型');await p.locator('#model-tabs').evaluate(e=>e.scrollIntoView({block:'center'}));
  await shot('daily-04-facets',[p.locator('#model-tabs'),p.locator('#filters select[name=chamber]')]);
  assert.equal(f.fullListCalls,0);assert.deepEqual(errors,[]);assert.equal(outward,0);
 }finally{await context?.close();await browser?.close();await f.close();}
}
await writeFile(join(out,'capture.json'),JSON.stringify({schema:'logbook-daily-flow-v1',source,commit:process.env.GITHUB_SHA,syntheticOnly:true,productionWrites:false,outwardRequests:0,physicalPhone:false,captures},null,2)+'\n',{flag:'wx'});
console.log(JSON.stringify({dailyScreenshotCount:captures.length,syntheticOnly:true,productionWrites:false}));
