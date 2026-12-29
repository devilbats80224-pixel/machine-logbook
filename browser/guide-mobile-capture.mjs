// Actual isolated iPhone-sized WebKit capture for the illustrated SOP.
import {webkit,devices} from '@playwright/test';
import {createServer} from 'node:http';
import {readFile,mkdir,readdir,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {join} from 'node:path';
import assert from 'node:assert/strict';
const H=b=>createHash('sha256').update(b).digest('hex'),html=await readFile('dist/index.html');
assert.equal(H(html),'047b6e6d032c28fe3709ba261e8a2ed54ff7481812d1444c1ddda37661fa52f5','capture must use exact unchanged standalone synthetic app');
const out=process.env.SOP_CAPTURE_DIR;if(!out)throw Error('Specify hosted capture output directory');await mkdir(out,{recursive:true});assert.deepEqual(await readdir(out),[]);
const server=createServer((req,res)=>{if(req.method==='GET'&&req.url==='/'){res.writeHead(200,{'content-type':'text/html; charset=utf-8'});res.end(html);}else{res.writeHead(404);res.end();}});
await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+server.address().port;
let browser,context;const captures=[],errors=[];let outward=0;
try{
 browser=await webkit.launch();context=await browser.newContext({...devices['iPhone 13'],serviceWorkers:'block'});
 await context.route('**/*',r=>{if(r.request().url().startsWith(origin+'/'))return r.continue();outward++;return r.abort();});
 await context.addInitScript(()=>localStorage.setItem('machine-logbook-demo-v1','[]'));
 const page=await context.newPage();page.on('pageerror',e=>errors.push(e.name));await page.goto(origin+'/');await page.locator('#mode').waitFor();
 async function shot(name,target,label){
  await target.scrollIntoViewIfNeeded();let b=await target.boundingBox(),v=page.viewportSize();assert.ok(b&&v);
  if(b.y<75||b.y+b.height>v.height-12){await target.evaluate(el=>el.scrollIntoView({block:'center',inline:'nearest'}));await page.waitForTimeout(75);b=await target.boundingBox();}
  assert.ok(b&&b.x>=0&&b.y>=0&&b.x+b.width<=v.width+2&&b.y+b.height<=v.height+2,'actual target fully visible '+name);
  await page.evaluate(({b,label})=>{const d=document.createElement('div');d.id='actual-sop-callout';d.style.cssText='position:fixed;z-index:2147483647;pointer-events:none;box-sizing:border-box;border:3px solid #c92026;border-radius:6px;left:'+Math.max(1,b.x-3)+'px;top:'+Math.max(1,b.y-3)+'px;width:'+(b.width+6)+'px;height:'+(b.height+6)+'px';const tag=document.createElement('span');tag.textContent=label;tag.style.cssText='position:absolute;left:0;top:-22px;padding:2px 5px;background:#c92026;color:white;font:bold 12px sans-serif;white-space:nowrap;border-radius:4px';if(b.y<30)tag.style.top='0px';d.append(tag);document.body.append(d);},{b,label});
  const png=await page.screenshot({animations:'disabled',scale:'css'});await page.evaluate(()=>document.getElementById('actual-sop-callout')?.remove());assert.ok(png.length>9000);
  assert.deepEqual([png.readUInt32BE(16),png.readUInt32BE(20)],[v.width,v.height]);await writeFile(join(out,name),png,{flag:'wx'});captures.push({filename:name,sha256:H(png),bytes:png.length,dimensions:[v.width,v.height]});
 }
 const start=page.locator('a.quick-add[data-start]');await shot('01-new-mobile.png',start,'① 記一筆');await start.click();
 await page.locator('#entry').waitFor();await page.locator('#entry select[name=chamber]').selectOption({label:'＋ 新增 Chamber'});await page.getByLabel('新增 Chamber 名稱',{exact:true}).fill('DEMO-C');await page.locator('#entry').getByLabel('機型').fill('教學示範機型');await page.locator('#entry').getByLabel('Tool ID').fill('DEMO-001');await page.locator('#entry').getByLabel('班別').selectOption('夜班');await page.getByLabel('事件日期',{exact:true}).fill('2026-12-26');await page.getByLabel('事件時間',{exact:true}).fill('19:20');
 await page.getByLabel('Action 1',{exact:true}).fill('測試：例行外觀檢查');await page.getByRole('button',{name:'新增 Action'}).click();await page.getByLabel('Action 2',{exact:true}).fill('確認示範機件狀態');await page.getByLabel('料號 1',{exact:true}).fill('DEMO-PART-01');await page.getByRole('button',{name:'新增料號'}).click();await page.getByLabel('料號 2',{exact:true}).fill('DEMO-PART-02');await page.evaluate(()=>document.activeElement?.blur());
 await shot('02-action-mobile.png',page.locator('#add-action'),'② 新增動作');await shot('02-part-mobile.png',page.locator('#add-part'),'② 新增料號');await shot('03-save-mobile.png',page.locator('#save-entry'),'③ 儲存紀錄');await page.locator('#save-entry').click();
 const row=page.locator('.event').filter({hasText:'DEMO-PART-01'});await row.waitFor();assert.ok((await row.innerText()).includes('DEMO-PART-02'));await page.getByRole('searchbox').fill('DEMO-PART-01');await page.evaluate(()=>document.activeElement?.blur());await row.waitFor();await shot('04-search-mobile.png',page.getByRole('searchbox'),'④ 關鍵字查詢');
 assert.deepEqual(errors,[]);assert.equal(outward,0);assert.equal(captures.length,5);
 await writeFile(join(out,'capture.json'),JSON.stringify({schema:'logbook-iphone-webkit-synthetic-sop-v1',htmlSHA:H(html),browser:'Playwright WebKit iPhone 13 emulation',physicalIphone:false,commit:process.env.GITHUB_SHA??null,syntheticOnly:true,syntheticRecordVerified:true,outwardRequests:outward,errors:errors.length,captures},null,2)+'\n',{flag:'wx'});
 console.log(JSON.stringify({capture:'actual hosted WebKit synthetic',count:captures.length,htmlSHA:H(html),outward,errors:errors.length}));
}finally{await context?.close();await browser?.close();await new Promise(r=>server.close(r));}
