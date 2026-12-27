import {readFileSync,readdirSync,lstatSync,mkdirSync,writeFileSync} from 'node:fs';
import {join,dirname,resolve} from 'node:path';
import {createHash} from 'node:crypto';
export const guideFiles=Object.freeze(['index.html','style.css','images/01-new.png','images/02-action.png','images/03-save.png','images/04-search.png','images/01-new-mobile.png','images/02-action-mobile.png','images/02-part-mobile.png','images/03-save-mobile.png','images/04-search-mobile.png','images/04-search-result-mobile.png',...["images/05-edit-desktop.png", "images/05-save-edit-desktop.png", "images/05-handoff-desktop.png", "images/05-handoff-save-desktop.png", "images/06-delete-desktop.png", "images/06-restore-desktop.png", "images/07-manage-desktop.png", "images/07-create-desktop.png", "images/07-copy-desktop.png", "images/07-revoke-desktop.png", "images/05-edit-mobile.png", "images/05-save-edit-mobile.png", "images/05-handoff-mobile.png", "images/05-handoff-save-mobile.png", "images/06-delete-mobile.png", "images/06-restore-mobile.png", "images/07-manage-mobile.png", "images/07-create-mobile.png", "images/07-copy-mobile.png", "images/07-revoke-mobile.png"]]);
const H=b=>createHash('sha256').update(b).digest('hex');
export function verifyGuideContents(files,receipt){
 if(!(files instanceof Map)||files.size!==guideFiles.length||guideFiles.some(name=>!Buffer.isBuffer(files.get(name))))throw Error('Illustrated SOP requires exact assets');
 const html=files.get('index.html').toString('utf8');
 if(!html.includes('data-guide-state="verified-synthetic-screenshots"')||html.includes('draft-awaiting')||!html.includes('style.css'))throw Error('SOP is not the verified complete guide');
 if(receipt?.schema!=='illustrated-logbook-synthetic-capture-v1'||receipt.syntheticRecordVerified!==true||receipt.outwardRequests!==0||receipt.errors!==0||Object.keys(receipt.images??{}).length!==30)throw Error('SOP actual synthetic capture receipt missing');
 const mobile=receipt.mobile;
 if(mobile?.schema!=='logbook-iphone-webkit-synthetic-sop-v1'||mobile.htmlSHA!==receipt.htmlSHA||mobile.physicalIphone!==false||mobile.syntheticOnly!==true||mobile.syntheticRecordVerified!==true||mobile.outwardRequests!==0||mobile.errors!==0||mobile.captures?.length!==5||!mobile.artifactSHA||!mobile.prHead)throw Error('SOP actual mobile capture receipt missing');

 const extra=receipt.extra, validExtra=q=>q?.schema==='logbook-synthetic-edit-and-invitation-guide-v1'&&q.syntheticOnly===true&&q.physicalPhone===false&&q.credentialRedacted===true&&q.actualEditArchiveRestore===true&&q.actualInviteRevoked===true&&q.actualHttps===true&&q.normalPagedPackage===true&&q.outwardRequests===0&&q.errors===0&&/^[0-9a-f]{64}$/.test(q.artifactSHA??'')&&Object.keys(q.source??{}).length===3&&['html','app','css'].every(k=>/^[0-9a-f]{64}$/.test(q.source[k]));
 if(!validExtra(extra)||!validExtra(extra.replacement)||extra.captures?.length!==20||extra.originalCaptures?.length!==20||extra.replacement.only!=='05-edit-mobile'||extra.replacement.captures?.length!==1||extra.replacement.captures[0].name!=='05-edit-mobile.png'||JSON.stringify(extra.source)!==JSON.stringify(extra.replacement.source))throw Error('SOP exact extra capture receipt missing');
 const extraRows=new Map(extra.captures.map(q=>[q.name,q])),originalRows=new Map(extra.originalCaptures.map(q=>[q.name,q]));
 if(extraRows.size!==20||originalRows.size!==20||[...extraRows].some(([k,q])=>k!=='05-edit-mobile.png'&&JSON.stringify(q)!==JSON.stringify(originalRows.get(k)))||JSON.stringify(extraRows.get('05-edit-mobile.png'))!==JSON.stringify(extra.replacement.captures[0]))throw Error('SOP replacement receipt mismatch');
 const presentation=receipt.presentation,action=presentation?.action,search=presentation?.search,restore=presentation?.restore,prior=presentation?.priorImages;
 const checkedRun=(q,schema,commit)=>q?.schema===schema&&q.commit===commit&&q.htmlSHA===receipt.htmlSHA&&q.syntheticOnly===true&&q.physicalPhone===false&&/^[0-9a-f]{64}$/.test(q.artifactSHA??'')&&q.checks?.length===2&&q.checks[0].mobile===false&&q.checks[1].mobile===true&&q.checks.every(c=>c.syntheticRecordVerified===true&&c.outward===0&&c.errors===0);
 if(!checkedRun(action,'logbook-actual-unobscured-action-part-v1','97162e49e2f2703d98d61f441f2854133e38050a')||!checkedRun(search,'logbook-actual-unobscured-action-part-search-v1','c35312ac205046254eaed7d2607785ec1476e0a7')||!validExtra(restore)||restore.commit!=='3c0690db727f09f86b7124041e433fa300522f7f'||restore.only!=='06-restore-pair'||JSON.stringify(restore.source)!==JSON.stringify(extra.source)||search.replacement?.commit!=='ed92f7cf7617f9526f32db394964552b5701cbad'||search.replacement?.schema!==search.schema||search.replacement?.syntheticOnly!==true||search.replacement?.physicalPhone!==false||search.replacement?.htmlSHA!==receipt.htmlSHA||search.replacement?.checks?.length!==1||search.replacement.checks[0].mobile!==true||search.replacement.checks[0].syntheticRecordVerified!==true||search.replacement.checks[0].outward!==0||search.replacement.checks[0].errors!==0||!/^[0-9a-f]{64}$/.test(search.replacement.artifactSHA??'')||search.replacement?.captures?.length!==1||search.originalResult?.filename!=='04-search-result-mobile.png'||JSON.stringify(search.captures[2])!==JSON.stringify(search.replacement.captures[0])||!prior||Object.keys(prior).length!==7)throw Error('SOP actual unobscured context receipt missing');
 const markerNumbers={'02-action.png':[1,2],'02-action-mobile.png':[1],'02-part-mobile.png':[2],'04-search.png':[1,2,3],'04-search-mobile.png':[1],'04-search-result-mobile.png':[2]};
 const replacements=new Map(),roles={
 '02-action.png':['#add-action','#add-part'],'02-action-mobile.png':['#add-action'],'02-part-mobile.png':['#add-part'],'04-search.png':['#keywords','#date-mode','#filters'],'04-search-mobile.png':['#keywords'],'04-search-result-mobile.png':['#list'],'06-restore-desktop.png':['restore'],'06-restore-mobile.png':['restore']};
 for(const [group,items] of [['action',action.captures],['search',search.captures],['restore',restore.captures]]){
 if(!Array.isArray(items)||items.length!==(group==='restore'?2:3))throw Error('SOP unobscured capture set mismatch');
 for(const q of items){const k=q.filename??q.name,expected=roles[k],geometry=Array.isArray(q.geometry)?q.geometry:[q.geometry],width=q.dimensions?.[0],height=q.dimensions?.[1];
 if(!expected||replacements.has(k)||geometry.length!==expected.length||(group==='search'&&q.feedbackCleared!==true))throw Error('SOP unobscured capture role mismatch');
 for(const [i,a] of geometry.entries()){const b=a.button??a.area,f=a.frame,d=a.badge,l=a.leader,right=group!=='search';
 const inside=(r)=>r&&[r.x,r.y,r.width,r.height].every(Number.isFinite)&&r.x>=0&&r.y>=0&&r.width>0&&r.height>0&&r.x+r.width<=width+.01&&r.y+r.height<=height+.01;
 if(!a||a.actualHit!==true||(group!=='restore'&&(a.id!==expected[i]||a.n!==markerNumbers[k]?.[i]))||!inside(b)||!inside(f)||!inside(d)||!Number.isFinite(a.headerBottom)||f.y<a.headerBottom+6||f.x>b.x||f.y>b.y||f.x+f.width<b.x+b.width||f.y+f.height<b.y+b.height||d.width!==22||d.height!==22||Math.abs(l.y-(d.y+11))>.01||l.width<7||Math.abs(l.x+(right?0:l.width)-(right?f.x+f.width:f.x))>.01||Math.abs(l.x+(right?l.width:0)-(right?d.x:d.x+d.width))>.01||(right?d.x<f.x+f.width+7:d.x+d.width>f.x-7))throw Error('SOP unobscured annotation geometry mismatch: '+k);
 if(group==='action'&&(!inside(a.fieldset)||a.fieldset.y<a.headerBottom+6))throw Error('SOP actual source fieldset obscured: '+k);
 }
 replacements.set(k,q);
 }}
 if(replacements.size!==8||Object.keys(roles).some(k=>!replacements.has(k))||Object.keys(prior).some(k=>!replacements.has(k)||k==='04-search-result-mobile.png'))throw Error('SOP unobscured capture set mismatch');
 const mobileRows=new Map(mobile.captures.map(q=>[q.filename,q]));
 if(mobileRows.size!==5)throw Error('Duplicate mobile screenshot receipt');
 for(const name of guideFiles.filter(x=>x.endsWith('.png'))){const b=files.get(name),k=name.slice(7),r=receipt.images[k],isMobile=name.endsWith('-mobile.png'),isExtra=extraRows.has(k),q=isExtra?extraRows.get(k):isMobile?mobileRows.get(k):null,replacement=replacements.get(k),original=prior[k],readback=replacement??q;
  if(replacement&&k!=='04-search-result-mobile.png'&&(!original||((isMobile||isExtra)&&(!q||q.sha256!==original.sha256||q.bytes!==original.bytes||JSON.stringify(q.dimensions)!==JSON.stringify(original.dimensions)))))throw Error('SOP original capture receipt mismatch: '+k);
  if(!r||b.length!==r.bytes||H(b)!==r.sha256||b.subarray(0,8).toString('hex')!=='89504e470d0a1a0a'||b.readUInt32BE(16)!==(isMobile?390:isExtra?1280:1100)||b.readUInt32BE(20)!==(isMobile?664:isExtra?840:820)||r.dimensions?.[0]!==b.readUInt32BE(16)||r.dimensions?.[1]!==b.readUInt32BE(20)||((isMobile||isExtra||replacement)&&(!readback||readback.sha256!==r.sha256||readback.bytes!==r.bytes||JSON.stringify(readback.dimensions)!==JSON.stringify(r.dimensions)))||html.split('src="'+name+'"').length!==2)throw Error('SOP screenshot mismatch: '+name);}
 if(html.includes('iPhone 操作')||!html.includes('手機操作：')||(html.match(/class="operation-context/g)||[]).length!==30||(html.match(/data-mark=/g)||[]).length!==0||(html.match(/class="context-zoom" type="checkbox"/g)||[]).length!==14||/<a[^>]+href="images\//u.test(html))throw Error('SOP readable desktop and mobile labels required');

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
 return Object.freeze({files:files.size,images:30});
}
