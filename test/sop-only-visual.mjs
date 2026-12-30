import {assertStaticSop,SOP_CSP} from '../scripts/static-sop-policy.mjs';
// Actual package-only view, both engines, all viewports; no external page requests.
import assert from 'node:assert/strict';import {chromium,webkit} from '@playwright/test';
import {createServer} from 'node:http';import {readFile,readdir,lstat} from 'node:fs/promises';import {resolve,join} from 'node:path';
const root=resolve(process.env.SOP_PACKAGE_ROOT??'');assert.ok(process.env.SOP_PACKAGE_ROOT);
const project=process.env.SOP_PROJECT,expected=project==='translator'?'https://devilbats80224-pixel.github.io/offline-manual-translator/':project==='logbook'?'https://machine-logbook-beta.vercel.app/':null;assert.ok(expected);
const names=['index.html','style.css',...(await readdir(join(root,'images'))).map(x=>'images/'+x)];
assert.ok(names.every(n=>/^(?:index\.html|style\.css|images\/[a-z0-9]+(?:-[a-z0-9]+)*\.png)$/u.test(n)));
for(const n of names)assert.ok((await lstat(join(root,n))).isFile());
assertStaticSop(await readFile(join(root,'index.html'),'utf8'),await readFile(join(root,'style.css'),'utf8'),expected);
const server=createServer(async(req,res)=>{const n=new URL(req.url,'http://127.0.0.1').pathname.slice(1);if(!names.includes(n)){res.writeHead(404).end();return;}const b=await readFile(join(root,n));res.writeHead(200,{'content-type':n.endsWith('.png')?'image/png':n.endsWith('.css')?'text/css; charset=utf-8':'text/html; charset=utf-8'});res.end(b);});
await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+server.address().port;
try{for(const [name,engine] of [['chromium',chromium],['webkit',webkit]]){const browser=await engine.launch();try{for(const width of [320,375,390,430,1280]){
 const page=await browser.newPage({viewport:{width,height:844},isMobile:width<900&&name==='webkit',hasTouch:width<900,deviceScaleFactor:1});let rejected=0;
 await page.route('**/*',route=>{if(route.request().url().startsWith(origin+'/'))return route.continue();rejected++;return route.abort();});
 try{await page.goto(origin+'/index.html');assert.equal(await page.locator('meta[http-equiv="Content-Security-Policy"]').getAttribute('content'),SOP_CSP);const count=await page.locator('img').count();assert.equal(count,names.length-2);assert.ok(count>0);
 const images=await page.locator('img').evaluateAll(xs=>xs.map(i=>({complete:i.complete,width:i.naturalWidth,height:i.naturalHeight,rendered:i.getBoundingClientRect().width})));
 assert.ok(images.every(x=>x.complete&&x.width>0&&x.height>0&&x.rendered>100));
 const numbered=await page.locator('figure').evaluateAll(fs=>{let labels=0;const errors=[],overlap=(a,b)=>a.left<b.right&&a.right>b.left&&a.top<b.bottom&&a.bottom>b.top;for(const f of fs){const i=f.querySelector('img');if(!i)continue;const r=i.getBoundingClientRect(),tags=[...f.querySelectorAll('.sop-step-label')],frames=[...f.querySelectorAll('.guide-current-mark')].map(e=>e.getBoundingClientRect());if(!tags.length||!f.querySelector('.sop-picture-instruction'))errors.push(i.src+' no per-image action');for(const t of tags){labels++;const b=t.getBoundingClientRect();if(b.left<r.left-1||b.top<r.top-1||b.right>r.right+1||b.bottom>r.bottom+1||t.scrollWidth>t.clientWidth+1||frames.some(a=>overlap(a,b))||tags.some(x=>x!==t&&overlap(x.getBoundingClientRect(),b)))errors.push(i.src+' '+t.textContent+' obscures a marked control or clips');}}return {labels,errors};});assert.equal(numbered.labels,36);assert.deepEqual(numbered.errors,[]);
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),width);
 assert.ok(await page.locator('figcaption').filter({hasText:'手機操作：'}).count()>0);
 const links=await page.locator('a[href]').evaluateAll(xs=>xs.map(x=>({raw:x.getAttribute('href'),target:x.getAttribute('target'),exists:x.hash?!!document.getElementById(x.hash.slice(1)):false})));
 assert.ok(links.some(x=>x.raw===expected));assert.ok(links.every(x=>x.raw===expected||(x.raw.startsWith('#')&&x.exists)));
 for(const link of links.filter(x=>x.raw.startsWith('#'))){const a=page.locator('a[href="'+link.raw+'"]').first();await a.click();assert.equal(new URL(page.url()).hash,link.raw);}
 assert.equal(rejected,0);console.log('Actual packaged guide',project,name,width,'images',count,'overflow 0, anchors verified');
 }finally{await page.close();}}}finally{await browser.close();}}}finally{await new Promise(r=>server.close(r));}
