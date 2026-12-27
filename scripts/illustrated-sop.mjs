import {readFileSync,readdirSync,lstatSync,mkdirSync,writeFileSync} from 'node:fs';
import {join,dirname,resolve} from 'node:path';
import {createHash} from 'node:crypto';
export const guideFiles=Object.freeze(['index.html','style.css','images/01-new.png','images/02-action.png','images/03-save.png','images/04-search.png','images/01-new-mobile.png','images/02-action-mobile.png','images/02-part-mobile.png','images/03-save-mobile.png','images/04-search-mobile.png',...["images/05-edit-desktop.png", "images/05-save-edit-desktop.png", "images/05-handoff-desktop.png", "images/05-handoff-save-desktop.png", "images/06-delete-desktop.png", "images/06-restore-desktop.png", "images/07-manage-desktop.png", "images/07-create-desktop.png", "images/07-copy-desktop.png", "images/07-revoke-desktop.png", "images/05-edit-mobile.png", "images/05-save-edit-mobile.png", "images/05-handoff-mobile.png", "images/05-handoff-save-mobile.png", "images/06-delete-mobile.png", "images/06-restore-mobile.png", "images/07-manage-mobile.png", "images/07-create-mobile.png", "images/07-copy-mobile.png", "images/07-revoke-mobile.png"]]);
const H=b=>createHash('sha256').update(b).digest('hex');
export function verifyGuideContents(files,receipt){
 if(!(files instanceof Map)||files.size!==guideFiles.length||guideFiles.some(name=>!Buffer.isBuffer(files.get(name))))throw Error('Illustrated SOP requires exact assets');
 const html=files.get('index.html').toString('utf8');
 if(!html.includes('data-guide-state="verified-synthetic-screenshots"')||html.includes('draft-awaiting')||!html.includes('style.css'))throw Error('SOP is not the verified complete guide');
 if(receipt?.schema!=='illustrated-logbook-synthetic-capture-v1'||receipt.syntheticRecordVerified!==true||receipt.outwardRequests!==0||receipt.errors!==0||Object.keys(receipt.images??{}).length!==29)throw Error('SOP actual synthetic capture receipt missing');
 const mobile=receipt.mobile;
 if(mobile?.schema!=='logbook-iphone-webkit-synthetic-sop-v1'||mobile.htmlSHA!==receipt.htmlSHA||mobile.physicalIphone!==false||mobile.syntheticOnly!==true||mobile.syntheticRecordVerified!==true||mobile.outwardRequests!==0||mobile.errors!==0||mobile.captures?.length!==5||!mobile.artifactSHA||!mobile.prHead)throw Error('SOP actual mobile capture receipt missing');

 const extra=receipt.extra, validExtra=q=>q?.schema==='logbook-synthetic-edit-and-invitation-guide-v1'&&q.syntheticOnly===true&&q.physicalPhone===false&&q.credentialRedacted===true&&q.actualEditArchiveRestore===true&&q.actualInviteRevoked===true&&q.actualHttps===true&&q.normalPagedPackage===true&&q.outwardRequests===0&&q.errors===0&&/^[0-9a-f]{64}$/.test(q.artifactSHA??'')&&Object.keys(q.source??{}).length===3&&['html','app','css'].every(k=>/^[0-9a-f]{64}$/.test(q.source[k]));
 if(!validExtra(extra)||!validExtra(extra.replacement)||extra.captures?.length!==20||extra.originalCaptures?.length!==20||extra.replacement.only!=='05-edit-mobile'||extra.replacement.captures?.length!==1||extra.replacement.captures[0].name!=='05-edit-mobile.png'||JSON.stringify(extra.source)!==JSON.stringify(extra.replacement.source))throw Error('SOP exact extra capture receipt missing');
 const extraRows=new Map(extra.captures.map(q=>[q.name,q])),originalRows=new Map(extra.originalCaptures.map(q=>[q.name,q]));
 if(extraRows.size!==20||originalRows.size!==20||[...extraRows].some(([k,q])=>k!=='05-edit-mobile.png'&&JSON.stringify(q)!==JSON.stringify(originalRows.get(k)))||JSON.stringify(extraRows.get('05-edit-mobile.png'))!==JSON.stringify(extra.replacement.captures[0]))throw Error('SOP replacement receipt mismatch');
 const mobileRows=new Map(mobile.captures.map(q=>[q.filename,q]));
 if(mobileRows.size!==5)throw Error('Duplicate mobile screenshot receipt');
 for(const name of guideFiles.filter(x=>x.endsWith('.png'))){const b=files.get(name),k=name.slice(7),r=receipt.images[k],isMobile=name.endsWith('-mobile.png'),isExtra=extraRows.has(k),q=isExtra?extraRows.get(k):isMobile?mobileRows.get(k):null;
  if(!r||b.length!==r.bytes||H(b)!==r.sha256||b.subarray(0,8).toString('hex')!=='89504e470d0a1a0a'||b.readUInt32BE(16)!==(isMobile?390:isExtra?1280:1100)||b.readUInt32BE(20)!==(isMobile?664:isExtra?840:820)||r.dimensions?.[0]!==b.readUInt32BE(16)||r.dimensions?.[1]!==b.readUInt32BE(20)||((isMobile||isExtra)&&(!q||q.sha256!==r.sha256||q.bytes!==r.bytes||JSON.stringify(q.dimensions)!==JSON.stringify(r.dimensions)))||html.split('src="'+name+'"').length!==(k==='02-action.png'?3:2))throw Error('SOP screenshot mismatch: '+name);}
 if(html.includes('iPhone 操作')||!html.includes('手機操作：')||(html.match(/class="operation-context/g)||[]).length!==29||(html.match(/data-mark=/g)||[]).length!==5||/<a[^>]+href="images\//u.test(html))throw Error('SOP readable desktop and mobile labels required');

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
 return Object.freeze({files:files.size,images:29});
}
