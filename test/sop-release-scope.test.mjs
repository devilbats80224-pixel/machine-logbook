import test from 'node:test';import assert from 'node:assert/strict';
import {classifySopRelease,runtimeTreeDigest} from '../scripts/sop-release-scope.mjs';
const hash=x=>x.repeat(40),row=(path,n='a',mode='100644')=>({path,mode,oid:hash(n)});
const root=[row('src/app.mjs'),row('.github/workflows/verify.yml'),row('scripts/stage-illustrated-sop.mjs'),row('illustrated-sop/index.html'),row('illustrated-sop/style.css'),row('illustrated-sop/capture.json'),row('illustrated-sop/images/01-action-mobile.png')];
const head=root.map(r=>r.path==='illustrated-sop/index.html'?{...r,oid:hash('b')}:r);
const input={base:hash('1'),head:hash('2'),live:hash('3'),baseTree:root,liveTree:root,headTree:head,liveRuntimeTree:runtimeTreeDigest(root),baseAncestor:true,liveAncestor:true,sameProject:true,manifestAttested:true};
test('exact trusted guide-only change is only eligible, never publish authority',()=>{
 const q=classifySopRelease(input);assert.equal(q.lane,'docs-candidate');assert.equal(q.publicationAuthorized,false);assert.deepEqual(q.changed,['illustrated-sop/index.html']);
});
test('any runtime, workflow, verification script, unknown or nonregular guide path goes to full original product lane',()=>{
 for(const extra of [row('src/app.mjs','b'),row('.github/workflows/verify.yml','b'),row('scripts/stage-illustrated-sop.mjs','b'),row('test/guide.test.mjs'),row('illustrated-sop/inject.mjs'),row('illustrated-sop/images/01-action-mobile.png','a','120000'),row('README.md')]){
  const headTree=[...head.filter(r=>r.path!==extra.path),extra];
  assert.equal(classifySopRelease({...input,headTree}).lane,'product',extra.path);
 }
 const baseTree=[...root,row('unreleased-runtime')];assert.equal(classifySopRelease({...input,baseTree}).lane,'product');
});
test('unattested or stale live custody, no-op and invalid tree all force full lane',()=>{
 for(const bad of [{manifestAttested:false},{sameProject:false},{baseAncestor:false},{liveAncestor:false},{live:'main'},{liveRuntimeTree:'0'.repeat(64)},{headTree:root},{headTree:head.slice(0,-3)},{headTree:[...head,head[0]]},{headTree:[...head,row('illustrated-sop/../src/app.mjs')]}])assert.equal(classifySopRelease({...input,...bad}).lane,'product');
});
import {validateLiveManifest} from '../scripts/sop-release-observe.mjs';
test('only exact official release schemas, including prior verified guide assets, are accepted',()=>{
 const runtime={commit:hash('1'),index_sha256:'a'.repeat(64),sop_pdf_sha256:'b'.repeat(64),sop_full_sha256:'c'.repeat(64),sop_contextual_session_sha256:'d'.repeat(64)};
 const guide={ 'sop/index.html':'e'.repeat(64),'sop/style.css':'f'.repeat(64),'sop/images/01-action-mobile.png':'0'.repeat(64)};
 assert.equal(validateLiveManifest('translator',runtime),true);
 assert.equal(validateLiveManifest('translator',{...runtime,illustrated_sop:guide}),true);
 for(const x of [{...runtime,commit:'main'},{...runtime,unknown:'x'},{...runtime,illustrated_sop:{...guide,'sop/../index.html':'a'.repeat(64)}},{...runtime,illustrated_sop:{'sop/index.html':'a'.repeat(64)}}])assert.equal(validateLiveManifest('translator',x),false);
 assert.equal(validateLiveManifest('logbook',{commit:hash('1'),runtime_static_sha256:'a'.repeat(64)}),true);
 assert.equal(validateLiveManifest('logbook',runtime),false);
});

