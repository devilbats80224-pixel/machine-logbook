import test from 'node:test';import assert from 'node:assert/strict';import {extractMachinePortalCard,MACHINE_PORTAL_ROOT} from './machine-portal-card.mjs';
const card=(h,href,text='開啟APP頁面')=>'<article class="card"><h3>'+h+'</h3><p>示範</p><div class="card-actions"><a class="btn" href="'+href+'">'+text+'</a></div></article>';
const current=card('翻譯','https://example.invalid/')+card('機台日誌',MACHINE_PORTAL_ROOT)+card('料件訂單','https://example.invalid/orders');
test('real new portal wording requires exact machine heading and URL, not global common button text',()=>{
 const old=[...current.matchAll(/<a\b[^>]*\bhref="https:\/\/machine-logbook-beta\.vercel\.app\/"[^>]*>\s*開啟機台日誌\s*<\/a>/gu)];assert.equal(old.length,0);
 const found=extractMachinePortalCard(current);assert.equal(found.href,MACHINE_PORTAL_ROOT);assert.equal(found.cardHTML,card('機台日誌',MACHINE_PORTAL_ROOT));assert.equal(found.anchorHTML,'<a class="btn" href="'+MACHINE_PORTAL_ROOT+'">開啟APP頁面</a>');
 for(const invalid of [card('料件訂單',MACHINE_PORTAL_ROOT),card('機台日誌',MACHINE_PORTAL_ROOT+'?x=1'),card('機台日誌',MACHINE_PORTAL_ROOT,'開啟機台日誌'),current+card('別的工具',MACHINE_PORTAL_ROOT),current+card('機台日誌','https://example.invalid/'),card('機台日誌',MACHINE_PORTAL_ROOT).replace('href=','data-href='),card('機台日誌',MACHINE_PORTAL_ROOT).replace('class="btn"','data-class="btn"')])assert.throws(()=>extractMachinePortalCard(invalid),/Expected/);
});

test('strict exact legacy dual link and redesigned FabHub list card',()=>{
 const old=card('機台日誌',MACHINE_PORTAL_ROOT).replace('</div>','<a class="btn secondary" href="'+MACHINE_PORTAL_ROOT+'sop/">閱讀 SOP（圖文）</a></div>');
 assert.equal(extractMachinePortalCard(old).label,'開啟APP頁面');
 const fresh=old.replace('<article class="card">','<li class="card" data-tool="machine-logbook">').replace('</article>','</li>').replace('開啟APP頁面','打開').replace('閱讀 SOP（圖文）','閱讀 SOP');
 assert.equal(extractMachinePortalCard(fresh).label,'打開');
 for(const bad of [fresh.replace('data-tool="machine-logbook"','data-tool="other"'),fresh.replace('sop/">','wrong/">'),fresh.replace('閱讀 SOP','打開'),fresh.replace('打開','開啟APP頁面')])assert.throws(()=>extractMachinePortalCard(bad),/Expected/);
});
