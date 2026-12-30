import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,mkdtempSync,rmSync,symlinkSync,mkdirSync} from 'node:fs';
import {join} from 'node:path';
import {guideFiles,verifyGuideContents,buildIllustratedGuide} from '../scripts/illustrated-sop.mjs';
test('illustrated guide captures actual empty shared state, exact current source and screenshot custody',()=>{
 const files=new Map(guideFiles.map(name=>[name,readFileSync(new URL('../illustrated-sop/'+name,import.meta.url))]));
 const receipt=JSON.parse(readFileSync(new URL('../illustrated-sop/capture.json',import.meta.url),'utf8'));assert.equal(verifyGuideContents(files,receipt),true);const guide=files.get('index.html').toString();assert.match(guide,/自行填機型/); assert.match(guide,/新增 Chamber/); assert.match(guide,/事件類型與班別/); assert.match(guide,/日期區間/); assert.match(guide,/清除篩選/); assert.match(guide,/補充內容/); assert.match(guide,/瀏覽器登入最多保留 7 天/); assert.match(guide,/自己填 Tool ID/);assert.match(guide,/不要把多項動作或料號擠在同一格/);assert.match(guide,/不要另新增一筆取代它/);assert.match(guide,/目前共用紀錄是 0 筆，先完成自己的第一筆/);assert.match(guide,/已有紀錄且原資料寫錯時/);assert.match(guide,/已有誤刪資料要找回時/);assert.match(guide,/隔離教學資料/);assert.match(guide,/狀態/);assert.doesNotMatch(guide,/<a[^>]+href="images\//);assert.equal((guide.match(/data-mark=/g)||[]).length,0);assert.equal((guide.match(/class="operation-context/g)||[]).length,38);
 for(const mutate of [q=>q.enteredRecordData=true,q=>q.productionWrites=true,q=>q.observedRecordCount=1,q=>q.credentialOrInvitationExposed=true,q=>q.conditionalNotCaptured=[],q=>q.captures[0].sourceSHA='0'.repeat(64),q=>q.captures[0].geometry[0].n=2,q=>q.captures[0].geometry[0].badge[0]=q.captures[0].geometry[0].frame[0],q=>q.captures[0].sourceCrop[2]+=1,q=>q.captures.find(q=>q.name==='04-search-mobile.png').observedRecordCount=1]){const broken=structuredClone(receipt);mutate(broken);assert.throws(()=>verifyGuideContents(files,broken),/SOP actual/);}
 const altered=new Map(files),html=altered.get('index.html');altered.set('index.html',Buffer.from(html.toString().replaceAll('手機操作：','iPhone 操作')));assert.throws(()=>verifyGuideContents(altered,receipt),/readable desktop\/mobile/);
 const changed=new Map(files),name=guideFiles.find(x=>x.endsWith('.png')),b=Buffer.from(changed.get(name));b[b.length-1]^=1;changed.set(name,b);
 assert.throws(()=>verifyGuideContents(changed,receipt),/screenshot mismatch/);
 const mobileName=guideFiles.find(x=>x.endsWith("-mobile.png"));const mobileMissing=new Map(files);mobileMissing.delete(mobileName);assert.throws(()=>verifyGuideContents(mobileMissing,receipt),/exact assets/);
 assert.throws(()=>verifyGuideContents(files,{...receipt,physicalPhone:true}),/blank shared capture receipt/);
 const absent=new Map(files);absent.delete(name);assert.throws(()=>verifyGuideContents(absent,receipt),/exact assets/);
 assert.throws(()=>verifyGuideContents(files,{...receipt,productionWrites:true}),/capture receipt/);
});

test('guide refuses symlink destination before copying',()=>{
 const root=mkdtempSync(join(process.cwd(),'.sop-package-test-'));
 try{
  const target=join(root,'actual');mkdirSync(target);const link=join(root,'linked');symlinkSync(target,link,'dir');
  assert.throws(()=>buildIllustratedGuide('illustrated-sop',join(link,'sop')),/destination path denied/);
 }finally{rmSync(root,{recursive:true,force:true});}
});

test('current actual isolated screenshots and red geometry are independently pinned without weakening historic capture custody',()=>{
 const files=new Map(guideFiles.map(name=>[name,readFileSync(new URL('../illustrated-sop/'+name,import.meta.url))]));
 const r=JSON.parse(readFileSync(new URL('../illustrated-sop/capture.json',import.meta.url),'utf8'));
 assert.equal(r.currentOperations.captures.length,12);
 assert.equal(r.currentOperations.syntheticOnly,true);assert.equal(r.currentOperations.productionWrites,false);
 const wrong=structuredClone(r);wrong.currentOperations.captures[0].controls[0].x+=1;
 assert.throws(()=>verifyGuideContents(files,wrong),/current operations receipt/);
 const current=new Map(files),name='images/05-row-actions-mobile.png',b=Buffer.from(current.get(name));b[b.length-1]^=1;current.set(name,b);
 assert.throws(()=>verifyGuideContents(current,r),/current screenshot mismatch/);
 assert.equal(r.dailyOperations.captures.length,10);
 const brokenDaily=structuredClone(r);brokenDaily.dailyOperations.captures[0].controls[0].x+=1;assert.throws(()=>verifyGuideContents(files,brokenDaily),/daily operations receipt/);
 const altered=new Map(files),css=altered.get('style.css').toString();altered.set('style.css',Buffer.from(css.replace(/(\.mark-daily-04-facets-desktop-0\{left:)[^;]*/, '$1'+'0%')));
 assert.throws(()=>verifyGuideContents(altered,r),/current mark geometry mismatch/);
});

// Every authentic captured picture must carry its own red numbered action,
// not just a separate paragraph or an annotation-free gallery.
test('every real operation screenshot has on-image ordered action labels and adjacent instructions',async()=>{
 const html=readFileSync(new URL('../illustrated-sop/index.html',import.meta.url),'utf8');
 const figures=[...html.matchAll(/<figure[^>]*>[\s\S]*?<\/figure>/g)].map(m=>m[0]);
 assert.equal(figures.length,38);
 let total=0;
 for(const figure of figures){
  const image=figure.match(/<img[^>]+src="images\/([^"]+)"/);
  assert.ok(image);
  const labels=[...figure.matchAll(/<span class="sop-step-label [^"]+">([^<]+)<\/span>/g)];
  assert.ok(labels.length>=1,image[1]+' missing on-image action');
  for(const label of labels){assert.match(label[1],/^\d+-\d+(?:\.\d+)? .+/);assert.match(label[1],/[㐀-鿿]/);}
  const inside=figure.lastIndexOf('class="sop-step-label'),after=figure.indexOf('class="sop-picture-instruction"');
  assert.ok(inside>figure.indexOf('<img')&&after>inside&&after<figure.indexOf('</figure>'),image[1]+' missing adjacent instruction');
  total+=labels.length;
 }
 assert.equal(total,62);
});

test('red action annotations state actual operation purpose',async()=>{const redHTML=(await import('node:fs/promises')).readFile;const red=await redHTML(new URL('../illustrated-sop/index.html',import.meta.url),'utf8');assert.ok(red.includes(">1-1 建立本次維修紀錄<"));assert.ok(!red.includes(">1-1 點「記一筆」<"));});
