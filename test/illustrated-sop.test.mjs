import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,mkdtempSync,rmSync,symlinkSync,mkdirSync} from 'node:fs';
import {join} from 'node:path';
import {guideFiles,verifyGuideContents,buildIllustratedGuide} from '../scripts/illustrated-sop.mjs';
test('illustrated guide exact actual synthetic screenshot custody; missing/changed assets fail',()=>{
 const files=new Map(guideFiles.map(name=>[name,readFileSync(new URL('../illustrated-sop/'+name,import.meta.url))]));
 const receipt=JSON.parse(readFileSync(new URL('../illustrated-sop/capture.json',import.meta.url),'utf8'));
 assert.equal(verifyGuideContents(files,receipt),true);
 const guide=files.get('index.html').toString(),journey=guide.indexOf('data-guide-section="workflow"'),detail=guide.indexOf('data-guide-section="appendix"');assert.ok(journey>=0&&journey<guide.indexOf('id="01-new"')&&guide.indexOf('id="05-edit"')<detail&&detail<guide.indexOf('id="06-delete"')&&guide.indexOf('id="07-manage"')>detail);assert.match(guide,/一次完整維修／交接流程/);assert.match(guide,/功能與按鈕詳解/);assert.match(guide,/自己填 Tool ID/);assert.match(guide,/目前共用紀錄是 0 筆，先完成自己的第一筆/);assert.match(guide,/已有紀錄且原資料寫錯時/);assert.match(guide,/已有誤刪資料要找回時/);assert.match(guide,/不要把多項動作或料號擠在同一格/);assert.match(guide,/不要另新增一筆取代它/);assert.ok(['01-new','02-action','03-save','04-search','05-edit','06-delete','07-manage'].map(id=>guide.indexOf('id="'+id+'"')).every((x,i,a)=>x>=0&&(i===0||x>a[i-1])));assert.doesNotMatch(guide,/<a[^>]+href="images\//);assert.equal((guide.match(/data-mark=/g)||[]).length,0);assert.equal((guide.match(/02-action\.png/g)||[]).length,1);
 assert.throws(()=>verifyGuideContents(files,{...receipt,extra:{...receipt.extra,credentialRedacted:false}}),/extra capture receipt/);
 assert.throws(()=>verifyGuideContents(files,{...receipt,extra:{...receipt.extra,replacement:{...receipt.extra.replacement,only:null}}}),/extra capture receipt/);
 for(const [branch,mutate] of [['action',q=>q.captures[0].geometry[0].badge.x=q.captures[0].geometry[0].frame.x],['action',q=>q.captures[0].geometry[0].headerBottom=900],['action',q=>q.captures[0].geometry[0].actualHit=false],['action',q=>q.captures[0].geometry[0].n=2],['search',q=>q.captures[0].geometry[1].n=1],['search',q=>q.captures[0].feedbackCleared=false],['restore',q=>q.captures[0].geometry.actualHit=false]]){const broken=structuredClone(receipt);mutate(broken.presentation[branch]);assert.throws(()=>verifyGuideContents(files,broken),/unobscured/);}
 const absentCurrent=structuredClone(receipt);delete absentCurrent.presentation;assert.throws(()=>verifyGuideContents(files,absentCurrent),/unobscured context receipt/);
 const altered=new Map(files),html=altered.get('index.html');altered.set('index.html',Buffer.from(html.toString().replaceAll('手機操作：','iPhone 操作')));
 assert.throws(()=>verifyGuideContents(altered,receipt),/readable desktop and mobile labels/);

 const changed=new Map(files),name=guideFiles.find(x=>x.endsWith('.png')),b=Buffer.from(changed.get(name));b[b.length-1]^=1;changed.set(name,b);
 assert.throws(()=>verifyGuideContents(changed,receipt),/screenshot mismatch/);
 const mobileName=guideFiles.find(x=>x.endsWith("-mobile.png"));const mobileMissing=new Map(files);mobileMissing.delete(mobileName);assert.throws(()=>verifyGuideContents(mobileMissing,receipt),/exact assets/);
 assert.throws(()=>verifyGuideContents(files,{...receipt,mobile:{...receipt.mobile,physicalIphone:true}}),/mobile capture receipt/);
 const absent=new Map(files);absent.delete(name);assert.throws(()=>verifyGuideContents(absent,receipt),/exact assets/);
 assert.throws(()=>verifyGuideContents(files,{...receipt,outwardRequests:1}),/capture receipt/);
});

test('guide refuses symlink destination before copying',()=>{
 const root=mkdtempSync(join(process.cwd(),'.sop-package-test-'));
 try{
  const target=join(root,'actual');mkdirSync(target);const link=join(root,'linked');symlinkSync(target,link,'dir');
  assert.throws(()=>buildIllustratedGuide('illustrated-sop',join(link,'sop')),/destination path denied/);
 }finally{rmSync(root,{recursive:true,force:true});}
});
