import {readFileSync,readdirSync,lstatSync,mkdirSync,writeFileSync} from 'node:fs';
import {join,dirname,resolve} from 'node:path';
import {createHash} from 'node:crypto';
export const guideFiles=Object.freeze(['index.html','style.css','images/01-new.png','images/02-action.png','images/03-save.png','images/04-search.png','images/01-new-mobile.png','images/02-action-mobile.png','images/02-part-mobile.png','images/03-save-mobile.png','images/04-search-mobile.png']);
const H=b=>createHash('sha256').update(b).digest('hex');
export function verifyGuideContents(files,receipt){
 if(!(files instanceof Map)||files.size!==guideFiles.length||guideFiles.some(name=>!Buffer.isBuffer(files.get(name))))throw Error('Illustrated SOP requires exact assets');
 const html=files.get('index.html').toString('utf8');
 if(!html.includes('data-guide-state="verified-synthetic-screenshots"')||html.includes('draft-awaiting')||!html.includes('style.css'))throw Error('SOP is not the verified complete guide');
 if(receipt?.schema!=='illustrated-logbook-synthetic-capture-v1'||receipt.syntheticRecordVerified!==true||receipt.outwardRequests!==0||receipt.errors!==0||Object.keys(receipt.images??{}).length!==9)throw Error('SOP actual synthetic capture receipt missing');
 const mobile=receipt.mobile;
 if(mobile?.schema!=='logbook-iphone-webkit-synthetic-sop-v1'||mobile.htmlSHA!==receipt.htmlSHA||mobile.physicalIphone!==false||mobile.syntheticOnly!==true||mobile.syntheticRecordVerified!==true||mobile.outwardRequests!==0||mobile.errors!==0||mobile.captures?.length!==5||!mobile.artifactSHA||!mobile.prHead)throw Error('SOP actual mobile capture receipt missing');
 const mobileRows=new Map(mobile.captures.map(q=>[q.filename,q]));
 if(mobileRows.size!==5)throw Error('Duplicate mobile screenshot receipt');
 for(const name of guideFiles.filter(x=>x.endsWith('.png'))){const b=files.get(name),r=receipt.images[name.slice(7)];if(!r||b.length!==r.bytes||H(b)!==r.sha256||b.subarray(0,8).toString('hex')!=='89504e470d0a1a0a'||b.readUInt32BE(16)!==(name.endsWith('-mobile.png')?390:1100)||b.readUInt32BE(20)!==(name.endsWith('-mobile.png')?664:820)||r.dimensions?.[0]!==b.readUInt32BE(16)||r.dimensions?.[1]!==b.readUInt32BE(20)||(name.endsWith('-mobile.png')&&(!mobileRows.has(name.slice(7))||mobileRows.get(name.slice(7)).sha256!==r.sha256||mobileRows.get(name.slice(7)).bytes!==r.bytes||JSON.stringify(mobileRows.get(name.slice(7)).dimensions)!==JSON.stringify(r.dimensions)))||html.split('src="'+name+'"').length!==2)throw Error('SOP screenshot mismatch: '+name);}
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
 return Object.freeze({files:files.size,images:9});
}
