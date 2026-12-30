import {assertStaticSop} from './static-sop-policy.mjs';
import {readFileSync,readdirSync,lstatSync,mkdirSync,writeFileSync} from 'node:fs';
import {join,dirname,resolve} from 'node:path';
import {createHash} from 'node:crypto';
const historicalNames=Object.freeze(['01-new','02-action','03-save','04-search'].flatMap(n=>['desktop','mobile'].map(d=>n+'-'+d+'.png')));
const names=Object.freeze(['daily-01-start','daily-02-action','daily-03-save','daily-04-search','daily-04-facets'].flatMap(n=>['desktop','mobile'].map(d=>n+'-'+d+'.png')));
const currentNames=Object.freeze(['05-row-actions','05-save-edit','06-delete','06-restore','07-viewer-role'].flatMap(n=>['desktop','mobile'].map(d=>n+'-'+d+'.png')));
const recycleNames=Object.freeze(["06-purge-desktop.png","06-purge-mobile.png"]);
const popupNames=Object.freeze(["new-fields-desktop.png", "new-chamber-desktop.png", "saved-result-desktop.png", "handoff-form-desktop.png", "handoff-save-desktop.png", "invite-form-desktop.png", "invite-create-desktop.png", "invite-result-desktop.png", "new-fields-mobile.png", "new-chamber-mobile.png", "saved-result-mobile.png", "handoff-form-mobile.png", "handoff-save-mobile.png", "invite-form-mobile.png", "invite-create-mobile.png", "invite-result-mobile.png"]);
export const guideFiles=Object.freeze(['index.html','style.css',...[...names,...currentNames,...recycleNames,...popupNames].map(n=>'images/'+n)]);
const H=b=>createHash('sha256').update(b).digest('hex');
const sources={html:'048a84a432c08620d8b2c44f0412d3ce3ee1ee9d73cdaf02d73ed9e86e13a7b1',app:'38342459235467ce18ff3f5ec6c3dd2000373e244c618fb1fa4514fe26fe1e19',css:'48ea74b7d57ae1237ae6fc69a60a4207a5301c7768e82535402a6d84269d7804'};
export function verifyGuideContents(files,r){
 if(!(files instanceof Map)||files.size!==guideFiles.length||guideFiles.some(name=>!Buffer.isBuffer(files.get(name))))throw Error('Illustrated SOP requires exact assets');
 const html=files.get('index.html').toString('utf8');assertStaticSop(html,files.get('style.css').toString('utf8'),'https://machine-logbook-beta.vercel.app/');if(!html.includes('data-guide-state="observed-live-shared-first-use"')||!html.includes('style.css'))throw Error('SOP actual shared first-use guide required');
 if(r?.schema!=='logbook-live-shared-blank-guide-v1'||r.observedUrl!=='https://machine-logbook-beta.vercel.app/'||JSON.stringify(r.source)!==JSON.stringify(sources)||!(/^[a-f0-9]{64}$/.test(r.previousGuideReceiptSHA??''))||r.sourceCaptureMethod!=='Chrome native screenshot, current authorized shared session, subsequent unchanged page readback'||JSON.stringify(r.phoneViewport)!=='[393,852]'||r.physicalPhone!==false||r.observedRecordCount!==0||r.productionWrites!==false||r.enteredRecordData!==false||r.credentialOrInvitationExposed!==false||JSON.stringify(r.conditionalNotCaptured)!==JSON.stringify(['edit','handoff','delete','restore','invite-create','invite-copy','invite-revoke'])||r.captures?.length!==historicalNames.length)throw Error('SOP actual blank shared capture receipt mismatch');
 // The previous screenshots are preserved in Git history. Pin the historical
 // receipt instead of publishing outdated navigation in the current guide.
 if(H(JSON.stringify(r.captures))!=='6f7cd1fac0bd2267a57b210ac9c13d7c13ec44b13c9cef887e4ecfb28ce7c93a')throw Error('SOP actual historical image receipt mismatch');
 // Keep the historical blank-session receipt independently verified above. The new
 // screenshots are actual isolated PG17 interactions from the exact released runtime.
 const current=r.currentOperations,artifact=r.currentArtifact,css=files.get('style.css').toString('utf8');
 if(H(JSON.stringify(current??null))!=='eb522c3480529f08d6fd6f453566a9531498ad9f8c51f51d2fd9340795887292'||JSON.stringify(artifact)!==JSON.stringify({runId:52369146739,artifactId:18080662220,sha256:'7f30877bfb4bcd483b79eefd0c261db114f438600d76d0235813827cc6d9b557'}))throw Error('SOP actual current operations receipt mismatch');
 const currentRows=new Map(current.captures.map(q=>[q.name,q]));if(currentRows.size!==12||currentNames.some(n=>!currentRows.has(n)))throw Error('SOP actual current screenshot roster mismatch');
 const daily=r.dailyOperations, dailyArtifact=r.dailyArtifact;
 if(H(JSON.stringify(daily??null))!=='428d086d70d53abf2cf8df1e805600795156233c394ded6fdb76118a88bad79d'||JSON.stringify(dailyArtifact)!=='{"runId":52455431346,"artifactId":18117278402,"sha256":"ae572318a17f1189ec02b7e777f1c543e2a9a26dc49dc1837e4bb43528384434"}')throw Error('SOP actual daily operations receipt mismatch');
 const dailyRows=new Map(daily.captures.map(q=>[q.name,q]));if(dailyRows.size!==names.length||names.some(n=>!dailyRows.has(n)))throw Error('SOP actual daily screenshot roster mismatch');
 const recycle=r.recycleOperations;if(H(JSON.stringify(recycle??null))!=="2cbd36b07c2488975fc1f2bce9b708025c264b35511ccccd55966da28aa18cc6"||JSON.stringify(r.recycleArtifact)!=='{"runId":52485033158,"artifactId":18129088779,"sha256":"a74677e4cab0099438971d5f2d8eae8c83e095926e3fc556d3f63b550b3cc331"}'||!recycle.syntheticOnly||recycle.productionWrites||!recycle.actualPurgeAndReload||!recycle.secondConfirmationCancellationPreserved||JSON.stringify(recycle.captures.map(q=>q.name))!==JSON.stringify(recycleNames))throw Error("SOP actual recycle operations receipt mismatch");
 const popup=r.popupOperations;if(H(JSON.stringify(popup??null))!=='476ea116236e038cd53455f2ad07a8ba2ce3efd3d31743f528b49527ee4fe405'||popup?.productionWrites!==false||popup?.credentialExposed!==false||popup?.actualCreateAndHandoff!==true||popup?.actualInvitationLifecycle!==true||JSON.stringify(popup.captures.map(q=>q.name))!==JSON.stringify(popupNames))throw Error('Machine SOP true popup receipt mismatch');
 const activeRows=new Map([...currentNames.map(n=>[n,currentRows.get(n)]),...dailyRows,...recycle.captures.map(q=>[q.name,q]),...popup.captures.map(q=>[q.name,q])]);
 const markCount=[...activeRows.values()].reduce((n,q)=>n+q.controls.length,0);
 if((html.match(/class="guide-current-mark /g)||[]).length!==markCount)throw Error('SOP actual current mark count mismatch');
 for(const [name,q] of activeRows){const b=files.get('images/'+name),[w,h]=q.dimensions;
  if(b.length!==q.bytes||H(b)!==q.sha256||b.subarray(0,8).toString('hex')!=='89504e470d0a1a0a'||b.readUInt32BE(16)!==w||b.readUInt32BE(20)!==h||html.split('src="images/'+name+'"').length!==2)throw Error('SOP actual current screenshot mismatch: '+name);
  for(const [i,c] of q.controls.entries()){const {x,y,width,height}=c,mark='mark-'+name.slice(0,-4)+'-'+i;
   if(![x,y,width,height].every(Number.isFinite)||x<0||y<0||width<=0||height<=0||x+width>w||y+height>h)throw Error('SOP actual current mark bounds mismatch');
   const pct=(v,n)=>(100*v/n).toFixed(8)+'%';
   const rule='.'+mark+'{left:'+pct(x,w)+';top:'+pct(y,h)+';width:'+pct(width,w)+';height:'+pct(height,h)+'}';
   if(css.split(rule).length!==2||html.split('class="guide-current-mark '+mark+'"').length!==2)throw Error('SOP actual current mark geometry mismatch: '+name);
  }
 }
 const journey=html.indexOf('data-guide-section="workflow"'),detail=html.indexOf('data-guide-section="appendix"');if(!(journey>=0&&journey<html.indexOf('id="01-new"')&&html.indexOf('id="05-edit"')<detail&&detail<html.indexOf('id="06-delete"'))||!['01-new','02-action','03-save','04-search','05-edit','06-delete','07-manage'].map(id=>html.indexOf('id="'+id+'"')).every((x,i,a)=>x>=0&&(i===0||x>a[i-1]))||!html.includes('隔離教學資料')||!html.includes('狀態')||html.includes('iPhone 操作')||(html.match(/<figcaption>手機操作：/g)||[]).length!==(names.length+currentNames.length+recycleNames.length+popupNames.length)/2||(html.match(/class="operation-context/g)||[]).length!==names.length+currentNames.length+recycleNames.length+popupNames.length||(html.match(/class="context-zoom" type="checkbox"/g)||[]).length!==(names.length+currentNames.length+recycleNames.length+popupNames.length)/2||(html.match(/data-mark=/g)||[]).length!==0||/<a[^>]+href="images\//u.test(html))throw Error('SOP actual workflow and readable desktop/mobile context required');
 return true;
}
function exactFiles(root){const result=[];function walk(rel=''){for(const name of readdirSync(join(root,rel))){const p=join(rel,name),st=lstatSync(join(root,p));if(st.isSymbolicLink())throw Error('SOP symlink denied');if(st.isDirectory())walk(p);else if(st.isFile())result.push(p.replaceAll('\\','/'));else throw Error('Unexpected SOP entry');}}walk();return result.sort();}
export function buildIllustratedGuide(source,dest){
 const expected=[...guideFiles,'capture.json'].sort();
 if(JSON.stringify(exactFiles(source))!==JSON.stringify(expected))throw Error('Unexpected SOP source assets');
 const files=new Map(guideFiles.map(name=>[name,readFileSync(join(source,name))])),receipt=JSON.parse(readFileSync(join(source,'capture.json'),'utf8'));verifyGuideContents(files,receipt);
 // Do not follow a stale build's symlink or write unexpected destination
 // entries before checking the exact output directory tree.
 const absolute=resolve(dest),ensureDir=p=>{if(dirname(p)!==p)ensureDir(dirname(p));const st=lstatSync(p,{throwIfNoEntry:false});if(st){if(st.isSymbolicLink()||!st.isDirectory())throw Error('SOP destination path denied');return;}mkdirSync(p);};
 ensureDir(absolute);
 const existing=exactFiles(absolute);if(existing.some(n=>!guideFiles.includes(n)))throw Error('Unexpected packaged SOP assets');
 for(const [name,b] of files){const path=join(absolute,name);ensureDir(dirname(path));const st=lstatSync(path,{throwIfNoEntry:false});if(st&&(st.isSymbolicLink()||!st.isFile()))throw Error('SOP destination asset denied');writeFileSync(path,b);}
 if(JSON.stringify(exactFiles(dest))!==JSON.stringify([...guideFiles].sort()))throw Error('Unexpected packaged SOP assets');
 for(const [name,b] of files)if(!readFileSync(join(dest,name)).equals(b))throw Error('Packaged SOP readback mismatch: '+name);
 return Object.freeze({files:files.size,images:names.length+currentNames.length+recycleNames.length+popupNames.length});
}
