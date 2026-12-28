import {assertStaticSop} from './static-sop-policy.mjs';
import {readFileSync,readdirSync,lstatSync,mkdirSync,writeFileSync} from 'node:fs';
import {join,dirname,resolve} from 'node:path';
import {createHash} from 'node:crypto';
const names=Object.freeze(['01-new','02-action','03-save','04-search'].flatMap(n=>['desktop','mobile'].map(d=>n+'-'+d+'.png')));
const currentNames=Object.freeze(['04-facets','05-row-actions','05-save-edit','06-delete','06-restore','07-viewer-role'].flatMap(n=>['desktop','mobile'].map(d=>n+'-'+d+'.png')));
export const guideFiles=Object.freeze(['index.html','style.css',...[...names,...currentNames].map(n=>'images/'+n)]);
const H=b=>createHash('sha256').update(b).digest('hex');
const sources={html:'048a84a432c08620d8b2c44f0412d3ce3ee1ee9d73cdaf02d73ed9e86e13a7b1',app:'38342459235467ce18ff3f5ec6c3dd2000373e244c618fb1fa4514fe26fe1e19',css:'48ea74b7d57ae1237ae6fc69a60a4207a5301c7768e82535402a6d84269d7804'};
const actualSources={desktop:{entry:'cdc1233b0d2105adea38f592bfafa9cf94fd0e38b201c9df2b017d3c66530527',query:'b86a0c8f8dee281c26d426a9fabc08cae9230781bd2a9479e06a96d97e837c60'},mobile:{entry:'72e547ad553c37e2342eb619cef2e1d901d7b5308a24ae12de5d5d819aa5f9b6',query:'bc12cb0ecbb8fa734338266a9547a1c54bf8911a404a72b75cb2a4e0cc2b38d5'}};
export function verifyGuideContents(files,r){
 if(!(files instanceof Map)||files.size!==guideFiles.length||guideFiles.some(name=>!Buffer.isBuffer(files.get(name))))throw Error('Illustrated SOP requires exact assets');
 const html=files.get('index.html').toString('utf8');assertStaticSop(html,files.get('style.css').toString('utf8'),'https://machine-logbook-beta.vercel.app/');if(!html.includes('data-guide-state="observed-live-shared-first-use"')||!html.includes('style.css'))throw Error('SOP actual shared first-use guide required');
 if(r?.schema!=='logbook-live-shared-blank-guide-v1'||r.observedUrl!=='https://machine-logbook-beta.vercel.app/'||JSON.stringify(r.source)!==JSON.stringify(sources)||!(/^[a-f0-9]{64}$/.test(r.previousGuideReceiptSHA??''))||r.sourceCaptureMethod!=='Chrome native screenshot, current authorized shared session, subsequent unchanged page readback'||JSON.stringify(r.phoneViewport)!=='[393,852]'||r.physicalPhone!==false||r.observedRecordCount!==0||r.productionWrites!==false||r.enteredRecordData!==false||r.credentialOrInvitationExposed!==false||JSON.stringify(r.conditionalNotCaptured)!==JSON.stringify(['edit','handoff','delete','restore','invite-create','invite-copy','invite-revoke'])||r.captures?.length!==names.length)throw Error('SOP actual blank shared capture receipt mismatch');
 const rows=new Map(r.captures.map(q=>[q.name,q]));if(rows.size!==names.length||names.some(n=>!rows.has(n)))throw Error('SOP actual image receipt mismatch');
 for(const name of names){const q=rows.get(name),mobile=name.endsWith('-mobile.png'),query=name.startsWith('04-search'),save=name.startsWith('03-save'),b=files.get('images/'+name),[w,h]=q.dimensions??[],[sw,sh]=q.sourceDimensions??[],[x1,y1,x2,y2]=q.sourceCrop??[],factor=mobile?3:2;
 if(q.sourceSHA!==actualSources[mobile?'mobile':'desktop'][query?'query':'entry']||q.actualSharedBlank!==true||q.productionWrites!==false||(query&&q.observedRecordCount!==0)||![w,h,sw,sh,x1,y1,x2,y2].every(Number.isInteger)||x1<0||y1<0||x2>sw||y2>sh||x2-x1!==w*factor||y2-y1!==h*factor||(mobile&&w!==393)||b.length!==q.bytes||H(b)!==q.sha256||b.subarray(0,8).toString('hex')!=='89504e470d0a1a0a'||b.readUInt32BE(16)!==w||b.readUInt32BE(20)!==h||html.split('src="images/'+name+'"').length!==2||q.geometry?.length!==(save?1:2))throw Error('SOP actual screenshot mismatch: '+name);
 for(const [i,g] of q.geometry.entries()){const [l,t,rr,bb]=g.frame??[];if(![l,t,rr,bb].every(Number.isFinite)||l<0||t<0||rr<=l||bb<=t||rr>=w||bb>=h||g.n!==(save?null:i+1))throw Error('SOP actual callout geometry mismatch: '+name);if(save){if(g.badge!==null)throw Error('SOP actual callout geometry mismatch');}else {const [a,c,d,e]=g.badge??[];if(![a,c,d,e].every(Number.isFinite)||a<0||c<0||d!==(mobile?18:22)||e!==d||a+d>=l||c+e>h)throw Error('SOP actual callout geometry mismatch: '+name);}}
 }
 // Keep the historical blank-session receipt independently verified above. The new
 // screenshots are actual isolated PG17 interactions from the exact released runtime.
 const current=r.currentOperations,artifact=r.currentArtifact,css=files.get('style.css').toString('utf8');
 if(H(JSON.stringify(current??null))!=='eb522c3480529f08d6fd6f453566a9531498ad9f8c51f51d2fd9340795887292'||JSON.stringify(artifact)!==JSON.stringify({runId:52369146739,artifactId:18080662220,sha256:'7f30877bfb4bcd483b79eefd0c261db114f438600d76d0235813827cc6d9b557'}))throw Error('SOP actual current operations receipt mismatch');
 const currentRows=new Map(current.captures.map(q=>[q.name,q]));if(currentRows.size!==currentNames.length||currentNames.some(n=>!currentRows.has(n)))throw Error('SOP actual current screenshot roster mismatch');
 const markCount=current.captures.reduce((n,q)=>n+q.controls.length,0);
 if((html.match(/class="guide-current-mark /g)||[]).length!==markCount)throw Error('SOP actual current mark count mismatch');
 for(const name of currentNames){const q=currentRows.get(name),b=files.get('images/'+name),[w,h]=q.dimensions;
  if(b.length!==q.bytes||H(b)!==q.sha256||b.subarray(0,8).toString('hex')!=='89504e470d0a1a0a'||b.readUInt32BE(16)!==w||b.readUInt32BE(20)!==h||html.split('src="images/'+name+'"').length!==2)throw Error('SOP actual current screenshot mismatch: '+name);
  for(const [i,c] of q.controls.entries()){const {x,y,width,height}=c,mark='mark-'+name.slice(0,-4)+'-'+i;
   if(![x,y,width,height].every(Number.isFinite)||x<0||y<0||width<=0||height<=0||x+width>w||y+height>h)throw Error('SOP actual current mark bounds mismatch');
   const pct=(v,n)=>(100*v/n).toFixed(8)+'%';
   const rule='.'+mark+'{left:'+pct(x,w)+';top:'+pct(y,h)+';width:'+pct(width,w)+';height:'+pct(height,h)+'}';
   if(css.split(rule).length!==2||html.split('class="guide-current-mark '+mark+'"').length!==2)throw Error('SOP actual current mark geometry mismatch: '+name);
  }
 }
 const journey=html.indexOf('data-guide-section="workflow"'),detail=html.indexOf('data-guide-section="appendix"');if(!(journey>=0&&journey<html.indexOf('id="01-new"')&&html.indexOf('id="05-edit"')<detail&&detail<html.indexOf('id="06-delete"'))||!['01-new','02-action','03-save','04-search','05-edit','06-delete','07-manage'].map(id=>html.indexOf('id="'+id+'"')).every((x,i,a)=>x>=0&&(i===0||x>a[i-1]))||!html.includes('目前共用清單為 0 筆')||!html.includes('網頁原有輸入提示，不是已填寫資料')||html.includes('iPhone 操作')||(html.match(/<figcaption>手機操作：/g)||[]).length!==(names.length+currentNames.length)/2||(html.match(/class="operation-context/g)||[]).length!==names.length+currentNames.length||(html.match(/class="context-zoom" type="checkbox"/g)||[]).length!==(names.length+currentNames.length)/2||(html.match(/data-mark=/g)||[]).length!==0||/<a[^>]+href="images\//u.test(html))throw Error('SOP actual workflow and readable desktop/mobile context required');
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
 return Object.freeze({files:files.size,images:names.length+currentNames.length});
}
