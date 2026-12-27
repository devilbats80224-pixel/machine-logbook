import {test,expect} from '@playwright/test';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
test('illustrated guide actual phone viewport shows readable focused desktop controls and mobile screenshots',async({page})=>{
 await page.setViewportSize({width:390,height:844});
 await page.goto(pathToFileURL(resolve('dist/shared/sop/index.html')).href);
 const desktop=page.locator('figure.desktop .focus'),mobile=page.locator('figure.mobile');
 await expect(desktop).toHaveCount(15);await expect(mobile).toHaveCount(15);
 for(const box of await desktop.all()){
  await box.scrollIntoViewIfNeeded();
  const r=await box.evaluate(el=>{const i=el.querySelector('img'),b=el.getBoundingClientRect(),q=i.getBoundingClientRect();return {width:b.width,height:b.height,image:q.width,scale:q.width/i.naturalWidth,loaded:i.complete&&i.naturalWidth>0};});
  expect(r.loaded).toBe(true);expect(r.width).toBeGreaterThan(310);expect(r.height).toBeGreaterThan(100);expect(r.scale).toBeGreaterThan(.70);
 }
 for(const f of await mobile.all()){await expect(f.locator('figcaption')).toContainText('手機操作');await expect(f.locator('img')).toBeVisible();}
 expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});
