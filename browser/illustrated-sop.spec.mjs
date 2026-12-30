import {test,expect} from '@playwright/test';
import {createServer} from 'node:http';import {readFile} from 'node:fs/promises';import {guideFiles} from '../scripts/illustrated-sop.mjs';
import {resolve} from 'node:path';
test('illustrated guide actual phone viewport shows full operation contexts and directly readable mobile screenshots',async({page})=>{
 await page.setViewportSize({width:390,height:844});
 const config=JSON.parse(await readFile('vercel.json','utf8')),csp=config.headers.flatMap(h=>h.headers).find(h=>h.key.toLowerCase()==='content-security-policy')?.value;expect(csp).toContain("style-src 'self'");
 const server=createServer(async(req,res)=>{const name=req.url?.slice(1);if(!guideFiles.includes(name)){res.writeHead(404).end();return;}const b=await readFile(resolve('dist/shared/sop',name));res.writeHead(200,{'Content-Security-Policy':csp,'Content-Type':name.endsWith('.png')?'image/png':name.endsWith('.css')?'text/css':'text/html'});res.end(b);});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));try{
 await page.goto('http://127.0.0.1:'+server.address().port+'/index.html');
 const desktop=page.locator('figure.desktop .operation-context'),mobile=page.locator('figure.mobile');
 await expect(desktop).toHaveCount(19);await expect(mobile).toHaveCount(19);await expect(page.locator(".mode-mobile")).toBeVisible();await expect(page.locator(".mode-desktop")).toBeHidden();await page.locator(".desktop-mode-link").click();await expect(page.locator(".mode-desktop")).toBeVisible();await expect(page.locator(".mode-mobile")).toBeHidden();
 for(const box of await desktop.all()){
  await box.scrollIntoViewIfNeeded();
  const r=await box.evaluate(el=>{const i=el.querySelector('img'),b=el.getBoundingClientRect(),q=i.getBoundingClientRect();return {width:b.width,height:b.height,ratio:q.width/q.height,expected:i.naturalWidth/i.naturalHeight,scale:q.width/i.naturalWidth,loaded:i.complete&&i.naturalWidth>0};});
  expect(r.loaded).toBe(true);expect(r.width).toBeGreaterThan(310);expect(r.height).toBeGreaterThan(100);expect(Math.abs(r.ratio-r.expected)).toBeLessThan(.02);
 }
 await page.locator('.mobile-mode-link').click();await expect(page.locator('.mode-mobile')).toBeVisible();for(const f of await mobile.all()){await expect(f.locator('figcaption')).toContainText('手機操作');await expect(f.locator('img')).toBeVisible();expect(await f.locator('img').evaluate(i=>i.getBoundingClientRect().width/i.naturalWidth)).toBeGreaterThan(.80);}
 await expect(page.locator('.sop-step-label')).toHaveCount(62);
 await expect(page.locator('.sop-picture-instruction')).toHaveCount(38);
 for(const mode of ['desktop','mobile']){await page.locator('.'+mode+'-mode-link').click();for(const f of await page.locator('.mode-'+mode+' figure').all()){await expect(f.locator('.sop-step-label').first()).toBeVisible();await expect(f.locator('.sop-picture-instruction')).toBeVisible();}const anchor=page.locator('.mode-'+mode+' .toc a').first();await anchor.click();await page.reload();await expect(page.locator('.mode-'+mode)).toBeVisible();}
 await expect(page.locator('.mode-desktop figure')).toHaveCount(19);await expect(page.locator('.mode-mobile figure')).toHaveCount(19);await expect(page.locator('[data-mark]')).toHaveCount(0);await expect(page.locator('a[href^="images/"]')).toHaveCount(0);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
 await page.locator('.desktop-mode-link').click();const zoom=page.locator('#zoom-2'),box=page.locator('[id="02-action"] figure.desktop .operation-context');await expect(zoom).toBeVisible();await zoom.check();expect(await box.evaluate(el=>{const i=el.querySelector('img');el.scrollLeft=120;return i.getBoundingClientRect().width===i.naturalWidth&&el.scrollLeft>0&&el.scrollWidth>el.clientWidth;})).toBe(true);expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(390);await zoom.uncheck();expect(await box.evaluate(el=>el.scrollWidth===el.clientWidth)).toBe(true);

 await page.setViewportSize({width:1280,height:900});for(const img of await page.locator('figure.desktop img').all()){const r=await img.evaluate(i=>({scale:i.getBoundingClientRect().width/i.naturalWidth,ratio:i.getBoundingClientRect().width/i.getBoundingClientRect().height,expected:i.naturalWidth/i.naturalHeight}));expect(r.scale).toBeGreaterThan(.55);expect(Math.abs(r.ratio-r.expected)).toBeLessThan(.02);}expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(1280);
 }finally{await new Promise(r=>server.close(r));}
});
