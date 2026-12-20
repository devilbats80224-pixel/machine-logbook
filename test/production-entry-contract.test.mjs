import test from 'node:test';
import assert from 'node:assert/strict';
import {openSharedRecordView} from '../web/core.mjs';
test('only an authoritative legacy contract permits the full-list request',async()=>{
 const cases=[undefined,null,{contract:2,mode:'legacy'},{contract:1,mode:'disabled'},
  {contract:1,mode:'legacy',unexpected:true},new Error('service unavailable')];
 for(const result of cases){
  const paths=[];
  await assert.rejects(openSharedRecordView({request:async path=>{
    paths.push(path);if(result instanceof Error)throw result;return result;
  }}));
  assert.deepEqual(paths,['/api/record-view']);
 }
 const paths=[];
 const rows=await openSharedRecordView({request:async path=>{
  paths.push(path);return path==='/api/record-view'?{contract:1,mode:'legacy'}:['synthetic-row'];
 }});
 assert.deepEqual(paths,['/api/record-view','/api/records']);assert.deepEqual(rows,['synthetic-row']);
});
test('paged unavailable/rejected never silently reloads legacy records',async()=>{
 for(const [openPaged,works] of [[undefined,false],[()=>Promise.reject(Error('data unavailable')),false],[()=>['bounded-first-page'],true]]){
  const paths=[];
  const op=openSharedRecordView({openPaged,request:async path=>{
   paths.push(path);return {contract:1,mode:'paged'};
  }});
  if(!works)await assert.rejects(op);
  else assert.deepEqual(await op,['bounded-first-page']);
  assert.deepEqual(paths,['/api/record-view']);
 }
});

test('real HTTP handler reports default legacy only after authorization and denies downgrade in requested paged mode',async()=>{
 const {buildHandler}=await import('../shared/http.mjs');
 let listCalls=0;
 const store={identity:async s=>s==='fixture'?{role:'viewer'}:null,list:async()=>{listCalls++;return ['fixture'];}};
 const base={store,origin:'http://127.0.0.1:8000'};
 const build=(cfg)=>buildHandler({...base,...cfg});
 async function get(handler,path,cookie=true){
  const r={writeHead(code,headers){this.code=code;this.headers=headers;},
   end(body){this.data=JSON.parse(body);}};
  await handler({url:'/api/logbook?route='+path,method:'GET',headers:cookie?{cookie:'__Host-logbook=fixture'}:{}},r);
  assert.equal(r.headers['Cache-Control'],'private, no-store');
  return [r.code,r.data];
 }
 const legacy=build({});
 assert.equal((await get(legacy,'record-view',false))[0],401);
 assert.deepEqual(await get(legacy,'record-view'),[200,{contract:1,mode:'legacy'}]);
 assert.equal((await get(legacy,'records'))[0],200);
 const incomplete=build({recordPresentationPilot:true,recordReadPilot:true});
 assert.equal((await get(incomplete,'record-view'))[0],503);
 assert.equal((await get(incomplete,'records'))[0],503);
 const paged=build({recordPresentationPilot:true,recordReadPilot:true,recordEpochPilot:true,recordHistoryPilot:true,recordFacetPagingPilot:true});
 assert.deepEqual(await get(paged,'record-view'),[200,{contract:1,mode:'paged'}]);
 assert.equal((await get(paged,'records'))[0],409);
 assert.equal(listCalls,1);
});
