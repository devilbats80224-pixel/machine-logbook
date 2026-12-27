// Fail-closed, pure scope decision. A caller must separately attest official live release bytes,
// run the actual guide package/dual-device checks and authorize publication. Not a release grant.
import {createHash} from 'node:crypto';
const SHA=/^[0-9a-f]{40}$/u;
const DIGEST=/^[0-9a-f]{64}$/u;
const PATH=/^(?:illustrated-sop\/(?:index\.html|style\.css|capture\.json|images\/[a-z0-9]+(?:-[a-z0-9]+)*\.png))$/u;
const validRow=r=>r&&typeof r.path==='string'&&SHA.test(r.oid??'')&&['100644','100755','120000','160000'].includes(r.mode);
function toMap(rows){
 if(!Array.isArray(rows)||!rows.every(validRow))throw Error('Invalid complete Git tree');
 const map=new Map(rows.map(r=>[r.path,r]));
 if(map.size!==rows.length||[...map.keys()].some(p=>!p||p.includes('\0')||p.startsWith('/')||p.split('/').some(k=>k==='.'||k==='..'||!k)))throw Error('Invalid Git tree paths');
 return map;
}
const allowed=(path,row)=>PATH.test(path)&&(!row||row.mode==='100644');
function changes(a,b){
 return [...new Set([...a.keys(),...b.keys()])].filter(p=>{
  const x=a.get(p),y=b.get(p);return x?.oid!==y?.oid||x?.mode!==y?.mode;
 });
}
export function runtimeTreeDigest(rows){
 const tree=toMap(rows);
 const runtime=[...tree.values()].filter(row=>!allowed(row.path,row)).sort((a,b)=>a.path<b.path?-1:a.path>b.path?1:0);
 return createHash('sha256').update(JSON.stringify(runtime.map(({path,mode,oid})=>[path,mode,oid]))).digest('hex');
}
export function classifySopRelease({base,head,live,liveRuntimeTree,baseTree,headTree,liveTree,baseAncestor,liveAncestor,sameProject,manifestAttested}={}){
 const product=reason=>Object.freeze({lane:'product',reason});
 if(![base,head,live].every(x=>typeof x==='string'&&SHA.test(x))||!DIGEST.test(liveRuntimeTree??'')||baseAncestor!==true||liveAncestor!==true||sameProject!==true||manifestAttested!==true)return product('missing-current-runtime-custody');
 try{
  const b=toMap(baseTree),h=toMap(headTree),l=toMap(liveTree);
  if(runtimeTreeDigest(liveTree)!==liveRuntimeTree||runtimeTreeDigest(headTree)!==liveRuntimeTree||runtimeTreeDigest(baseTree)!==liveRuntimeTree)return product('runtime-tree-diff');
  const changed=changes(b,h),sinceLive=changes(l,h);
  if(!changed.length||!sinceLive.length)return product('no-guide-change');
  if([...changed,...sinceLive].some(p=>![b.get(p),h.get(p),l.get(p)].every(row=>allowed(p,row))))return product('unknown-or-untrusted-path');
  if(!['illustrated-sop/index.html','illustrated-sop/style.css','illustrated-sop/capture.json'].every(p=>allowed(p,h.get(p))&&h.has(p)))return product('missing-guide-package');
  return Object.freeze({lane:'docs-candidate',base,head,live,liveRuntimeTree,changed:Object.freeze(changed.sort()),publicationAuthorized:false});
 }catch{return product('invalid-tree');}
}
