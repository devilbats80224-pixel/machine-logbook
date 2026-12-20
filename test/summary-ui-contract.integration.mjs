import test from 'node:test';
import assert from 'node:assert/strict';
import {setupShared} from './shared-fixture.mjs';
import {createLogbookContract} from '../prototype/summary-contract.mjs';
import {mountBoundEditReadback} from '../prototype/bound-editor.mjs';

const complete={protectedSummaries:true,collectionEpoch:true,protectedDetail:true,
 protectedHistory:true,pagedFacets:true,sameOriginRecordWrites:true,draftReconciliation:true};
test('checked transport reaches exact staged protected panes, stale cursor and write reconciliation on disposable PG',async()=>{
 const f=await setupShared({recordReadPilot:true,recordEpochPilot:true,recordHistoryPilot:true,
   recordFacetPagingPilot:true,forbidFullList:true});
 try{
  const request=(cookie)=>(path,{method='GET',body,signal}={})=>fetch(f.origin+path,{method,signal,
   headers:{...(body===undefined?{}:{Origin:f.origin,'Content-Type':'application/json'}),...(cookie?{Cookie:cookie}:{})},
   ...(body===undefined?{}:{body:JSON.stringify(body)})});
  const redemption=await request()('/api/shared/redeem',{method:'POST',body:{token:f.editor.token}});
  assert.equal(redemption.status,204);
  const raw=request(redemption.headers.get('set-cookie').split(';')[0]);
  async function post(path,body){
   const response=await raw(path,{method:'POST',body});assert.equal(response.status,201);return response.json();
  }
  const top=await post('/api/shared/records',{model:'SYN-A',machine:'TEST-TOP',chamber:'新增 Chamber',type:'保養',
    shift:'夜班',actions:['合成操作'],parts:['EX-42'],eventAt:'2027-01-01T00:00'});
  await post('/api/shared/records/'+top.id+'/updates',{status:'待驗證',note:'base pressure 測試'});
  await post('/api/shared/records/'+top.id+'/edit',{...top,expectedRevision:0,actions:['已檢視']});
  const dec=top.eventAt.replace('16:00:00','15:59:00');
  const fixture=Array.from({length:35},(_,n)=>({...top,id:'a1000000-0000-4000-8000-'+String(n).padStart(12,'0'),
    machine:'TEST-'+n,chamber:'C-'+n,eventAt:dec,actions:['確認抽氣速度偏慢'],updates:[],revisions:[],archived:n===34}));
  await f.pool.query("INSERT INTO logbook_records(id,created_at,doc) SELECT (j->>'id')::uuid,(j->>'created')::timestamptz,j FROM jsonb_array_elements($1::jsonb) j",[JSON.stringify(fixture)]);
  const views=[],detail=[],history=[],facets=[],writes=[];
  const transport=[];let dropNextWrite=false;
  const ui=createLogbookContract({capabilities:complete,role:'editor',render:v=>views.push(v),
    showRecord:v=>detail.push(v),showHistory:v=>history.push(v),showFacets:v=>facets.push(v),
    async request(path,opts){
     assert.ok(path.startsWith('/api/shared/'));
     assert.notEqual(path,'/api/shared/records','bounded UI never downloads a legacy record list');
     transport.push({path,...opts});
     const response=await raw(path,opts);
     assert.equal(response.headers.get('cache-control'),'private, no-store');
     const data=await response.json();
     if(!response.ok)throw Object.assign(Error(data.error),{status:response.status,code:data.code});
     if(response.status===201){
      writes.push(path);
      if(dropNextWrite){dropNextWrite=false;throw Error('confirmed by fixture server but unavailable to caller');}
     }
     return data;
    }});
  const activeFilter={q:'真空',dateFrom:'2026-12-31',dateTo:'2027-01-01',model:'SYN-A'};
  await ui.setFilters(activeFilter);
  assert.equal(views.at(-1).phase,'ready','protected bounded list must be available, not fall back to the legacy list');
  assert.equal(views.at(-1).groups[0].months[0].period,'2027-01');
  assert.equal(views.at(-1).loadedCount,30);assert.equal(views.at(-1).canLoadMore,true);
  assert.equal(await ui.openRecord(top.id,'edit'),true);
  assert.equal(detail.at(-1).record.expectedRevision,1);
  assert.equal('updates' in detail.at(-1).record,false);
  assert.equal(await ui.readHistory('revision'),true);
  assert.equal(history.at(-1).items[0].entry.kind,'edit');
  assert.equal(await ui.readHistory('handoff'),true);
  assert.equal(history.at(-1).items[0].entry.note,'base pressure 測試');
  await ui.readFacet({scope:'entry',facet:'chamber'});
  assert.ok(facets.at(-1).items.includes('新增 Chamber'));
  assert.ok(facets.at(-1).items.includes('C-34'),'entry options retain archived Chamber history');
  assert.equal(await ui.openRecord(top.id,'handoff'),true);
  ui.setDraft('handoff',{status:'待驗證',note:'新增一次合成交接'});
  dropNextWrite=true;
  assert.equal(await ui.saveDraft(top.id,'handoff'),false);
  assert.equal(views.at(-1).phase,'stale');
  assert.equal(writes.length,1);
  await ui.restart();
  assert.equal(views.at(-1).loadedCount,30);
  assert.equal(ui.getDraft(top.id,'handoff').note,'新增一次合成交接');
  assert.equal((await ui.readBeforeRetry()).handoffCount,2);
  assert.equal(await ui.saveDraft(top.id,'handoff'),false,'a GET does not unlock an uncertain write');
  assert.equal(ui.discardAfterReview({confirmed:true}),true);
  assert.equal(writes.length,1);
  await ui.openRecord(top.id,'edit');
  const submit=mountBoundEditReadback({view:ui,selection:detail.at(-1),refreshCurrent:()=>ui.setFilters(activeFilter)});
  const boundary=transport.length;
  assert.deepEqual(await submit({model:top.model,machine:top.machine,chamber:top.chamber,type:top.type,shift:top.shift,
    actions:['合成修正'],parts:top.parts,eventAt:'2027-01-01T00:00',expectedRevision:99}),{saved:true,reopened:true});
  assert.equal(writes.length,2);
  assert.deepEqual(transport.slice(boundary).map(v=>v.path),['/api/shared/records/'+top.id+'/edit',
   '/api/shared/record-summaries','/api/shared/records/'+top.id+'?archive=0']);
  assert.deepEqual(transport[boundary+1].body,{...activeFilter,archive:false,pageSize:30});
  assert.equal(detail.at(-1).record.expectedRevision,2);
  assert.deepEqual(detail.at(-1).record.actions,['合成修正']);
  // A separate session commits an ordinary write across our current summary
  // cursor; only an explicit restart may mix in its newer snapshot.
  await post('/api/shared/records/'+top.id+'/updates',{status:'待驗證',note:'其他操作'});
  await ui.loadMore();assert.equal(views.at(-1).phase,'stale');
  assert.equal(views.at(-1).loadedCount,30);
  await ui.restart();await ui.loadMore();
  assert.equal(views.at(-1).loadedCount,35);
  await f.pool.query('UPDATE logbook_invites SET revoked_at=now() WHERE id=$1',[f.editor.id]);
  assert.equal(await ui.openRecord(top.id,'read'),false);
  assert.equal(views.at(-1).phase,'locked');assert.equal(detail.at(-1),null);
 }finally{await f.close();}
});

test('bounded native archive/restore operators use the exact authorized header through PostgreSQL',async()=>{
 const {bindRecordLifecycle,readRecordLifecycleState}=await import('../web/bounded-record-lifecycle.mjs');
 const f=await setupShared({recordReadPilot:true,recordEpochPilot:true,recordHistoryPilot:true,recordFacetPagingPilot:true,forbidFullList:true});
 const calls=[];
 async function request(cookie,path,{method='GET',body}={}){
  assert.notEqual(path,'/api/shared/records',method==='GET'?'legacy full list forbidden':'use explicit create below');
  calls.push([method,path]);
  const r=await fetch(f.origin+path,{method,headers:{...(cookie?{Cookie:cookie}:{}),
   ...(body?{Origin:f.origin,'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});
  assert.equal(r.headers.get('cache-control'),'private, no-store');
  if(r.status===204)return r.headers.get('set-cookie').split(';')[0];
  if(!r.ok)throw Object.assign(Error('fixture HTTP'),{status:r.status});
  return r.json();
 }
 try{
  const ed=await request(null,'/api/shared/redeem',{method:'POST',body:{token:f.editor.token}});
  const owner=await request(null,'/api/shared/redeem',{method:'POST',body:{token:f.owner.token}});
  const created=await fetch(f.origin+'/api/shared/records',{method:'POST',headers:{Cookie:ed,Origin:f.origin,'Content-Type':'application/json'},
   body:JSON.stringify({model:'SYN',machine:'LIFE',chamber:'Demo Chamber',type:'保養',shift:'夜班',actions:['synthetic'],parts:[],eventAt:'2026-12-31T23:55'})});
  assert.equal(created.status,201);const {id}=await created.json();
  const path='/api/shared/records/'+id;
  const member=(...args)=>request(ed,...args),admin=(...args)=>request(owner,...args);
  const original=await member(path+'?archive=0');
  const conflict=bindRecordLifecycle({record:{...original,expectedRevision:4},role:'editor',isCurrent:()=>true,request:member});
  assert.equal(await conflict({confirmed:true}),'conflict');
  assert.equal(await conflict({confirmed:true}),'blocked');
  const lost=bindRecordLifecycle({record:original,role:'editor',isCurrent:()=>true,request:async(...args)=>{await member(...args);throw Error('response lost');}});
  assert.equal(await lost({confirmed:true}),'unknown');
  assert.equal(await lost({confirmed:true}),'blocked');
  assert.deepEqual(await readRecordLifecycleState({witness:original,request:member}),{id,archived:true,revision:1});
  const archived=await admin(path+'?archive=1');
  assert.equal(bindRecordLifecycle({record:archived,role:'editor',isCurrent:()=>true,request:member}),null);
  const restore=bindRecordLifecycle({record:archived,role:'owner',isCurrent:()=>true,request:admin});
  assert.equal(await restore({confirmed:true}),'saved');
  assert.deepEqual(await readRecordLifecycleState({witness:archived,request:admin}),{id,archived:false,revision:2});
  assert.deepEqual(calls.filter(([method])=>method==='POST').map(x=>x[1]),
   ['/api/shared/redeem','/api/shared/redeem',path+'/archive',path+'/archive',path+'/restore']);
 }finally{await f.close();}
});
