import {execFileSync} from 'node:child_process';
import {runtimeTreeDigest,classifySopRelease} from './sop-release-scope.mjs';
const SHA=/^[0-9a-f]{40}$/u,DIGEST=/^[0-9a-f]{64}$/u;
const official=Object.freeze({
 translator:{origin:'https://devilbats80224-pixel.github.io',path:'/offline-manual-translator/build.json',fields:['index_sha256','sop_pdf_sha256','sop_full_sha256','sop_contextual_session_sha256']},
 logbook:{origin:'https://machine-logbook-beta.vercel.app',path:'/runtime-build.json',fields:['runtime_static_sha256']}
});
const git=(cwd,args)=>execFileSync('git',args,{cwd,encoding:'buffer',maxBuffer:32*1024*1024,stdio:['ignore','pipe','pipe']});
export function readGitTree(cwd,commit){
 if(!SHA.test(commit))throw Error('Expected immutable Git commit');
 if(git(cwd,['rev-parse','--verify',commit+'^{commit}']).toString().trim()!==commit)throw Error('Unresolved commit');
 const text=new TextDecoder('utf-8',{fatal:true}).decode(git(cwd,['ls-tree','--full-tree','-r','-z',commit]));
 if(!text.endsWith('\0'))throw Error('Incomplete Git tree');
 return text.slice(0,-1).split('\0').map(line=>{
  const m=/^(100644|100755|120000|160000) (?:blob|commit) ([a-f0-9]{40})\t([\s\S]+)$/u.exec(line);
  if(!m)throw Error('Invalid Git tree record');return {mode:m[1],oid:m[2],path:m[3]};
 });
}
const ancestor=(cwd,a,b)=>{try{git(cwd,['merge-base','--is-ancestor',a,b]);return true;}catch{return false;}};
export function validateLiveManifest(project,live){
 const config=official[project];
 if(!config||!live||typeof live!=='object'||Array.isArray(live))return false;
 const keys=Object.keys(live).sort(),expected=['commit',...config.fields];
 if(project==='translator'&&Object.hasOwn(live,'illustrated_sop')){
  const m=live.illustrated_sop;
  if(!m||typeof m!=='object'||Array.isArray(m)||!Object.hasOwn(m,'sop/index.html')||!Object.hasOwn(m,'sop/style.css')||Object.keys(m).length>200||
  Object.entries(m).some(([p,h])=>!/^sop\/(?:index\.html|style\.css|images\/[a-z0-9]+(?:-[a-z0-9]+)*\.png)$/u.test(p)||!DIGEST.test(h)))return false;
  expected.push('illustrated_sop');
 }
 return JSON.stringify(keys)===JSON.stringify(expected.sort())&&SHA.test(live.commit??'')&&config.fields.every(k=>DIGEST.test(live[k]??''));
}
export async function observeReleaseScope({cwd,project,base,head,fetcher=fetch}){
 const config=official[project],hold=reason=>({lane:'product',reason});
 if(!config||!SHA.test(base??'')||!SHA.test(head??''))return hold('invalid-project-or-commit');
 try{
  // Only the current normal official HTTPS endpoint; no alternate, redirect or supplied URL.
  const url=config.origin+config.path,res=await fetcher(url,{redirect:'error',cache:'no-store',signal:AbortSignal.timeout(15000)});
  if(!res.ok||res.url!==url||res.redirected)return hold('missing-live-release');
  // Bound response before accepting JSON; prevent unknown payload or invalid SHA.
  const reader=res.body.getReader();let size=0,parts=[];
  try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>8192)throw Error('Unbounded release manifest');parts.push(value);}}finally{await reader.cancel();}
  const live=JSON.parse(Buffer.concat(parts).toString('utf8'));
  if(!validateLiveManifest(project,live))return hold('invalid-live-release');
  const liveTree=readGitTree(cwd,live.commit),digest=runtimeTreeDigest(liveTree);
  // This is only eligibility observation. The subsequent package/publish stage must stream
  // and check exact official runtime artifact bytes and verify guide package+all actual device views.
  const scope=classifySopRelease({base,head,live:live.commit,baseTree:readGitTree(cwd,base),headTree:readGitTree(cwd,head),liveTree,liveRuntimeTree:digest,baseAncestor:ancestor(cwd,base,head),liveAncestor:ancestor(cwd,live.commit,head),sameProject:true,manifestAttested:true});
  return scope.lane==='docs-candidate'?Object.freeze({...scope,runtimePin:Object.freeze(Object.fromEntries(['commit',...config.fields].map(k=>[k,live[k]])))}):scope;
 }catch{return hold('release-or-tree-unavailable');}
}
