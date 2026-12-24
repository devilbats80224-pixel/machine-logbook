import test from 'node:test';
import assert from 'node:assert/strict';
import {record,change,canonical,applyChange,search,partItemsOf} from '../web/core.mjs';
const fields={machine:'TOOL-A',chamber:'A',type:'換件',actions:['換件']};
const created='2026-12-24T00:00:00.000Z';
test('separate consumable names and part numbers survive creation, search, edit, name-only and legacy',()=>{
 const r=record({...fields,partItems:[{number:'X-01',name:'密封件'},{number:'',name:'高纖無塵布'}]},'r',created,'demo');
 assert.deepEqual(r.parts,['X-01']);
 assert.deepEqual(partItemsOf(r),[{number:'X-01',name:'密封件'},{number:'',name:'高纖無塵布'}]);
 assert.deepEqual(search([r],{q:'高纖無塵布'}).map(x=>x.id),['r']);
 const old=canonical({parts:['OLD'],created});
 assert.deepEqual(partItemsOf(old),[{number:'OLD',name:''}]);
 const oldEdit=change('edit',{...fields,parts:['X-01']},r,created,'demo');
 assert.deepEqual(oldEdit.next.partItems,r.partItems);
 assert.throws(()=>change('edit',{...fields,parts:['CHANGED']},r,created,'demo'),/重新開啟/);
 const next=change('edit',{...fields,partItems:[{number:'X-02',name:'新密封件'}]},r,created,'demo');
 applyChange(r,next);assert.deepEqual(r.parts,['X-02']);assert.equal(r.partItems[0].name,'新密封件');
 assert.equal(next.previous.partItems[0].name,'密封件');
});
test('legacy editing remains possible when no names would be lost, and invalid structured rows refuse',()=>{
 const r=record({...fields,partItems:[{number:'X',name:''}]},'r',created,'demo');
 applyChange(r,change('edit',{...fields,parts:['Y']},r,created,'demo'));
 assert.deepEqual(partItemsOf(r),[{number:'Y',name:''}]);
 for(const bad of [[{number:'X',name:'Y',other:true}],[{number:'X',name:1}],Array.from({length:31},()=>({number:'X',name:'Y'}))]){
  assert.throws(()=>record({...fields,partItems:bad},'bad',created,'demo'));
 }
});
test('actual local journal round trip retains structured names on reopen',async()=>{
 const {spawn}=await import('node:child_process'),{once}=await import('node:events');
 const {mkdtemp,rm}=await import('node:fs/promises'),{tmpdir}=await import('node:os'),{join}=await import('node:path');
 const dir=await mkdtemp(join(tmpdir(),'logbook-name-')),file=join(dir,'journal.jsonl');
 let proc;
 async function launch(){
  proc=spawn(process.execPath,['server.mjs'],{env:{...process.env,LOGBOOK_DATA:file,PORT:'0'}});
  const [b]=await once(proc.stdout,'data');return 'http://127.0.0.1:'+String(b).trim();
 }
 async function stop(){if(proc){const exited=once(proc,'exit');proc.kill();await exited;proc=null;}}
 try{
  let root=await launch();
  const response=await fetch(root+'/api/records',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...fields,partItems:[{number:'A',name:'密封件'},{number:'',name:'無塵布'}]})});
  assert.equal(response.status,201);const saved=await response.json();assert.deepEqual(saved.parts,['A']);
  await stop();root=await launch();
  const listing=await (await fetch(root+'/api/records')).json();
  const loaded=listing.find(x=>x.id===saved.id);
  assert.deepEqual(partItemsOf(loaded),saved.partItems);
 }finally{await stop();await rm(dir,{recursive:true,force:true});}
});

test('bounded SQL adapters retain separate partItems only in protected match/detail projections',async()=>{
 const {listRecordSummaries}=await import('../shared/record-summaries.mjs');
 const {protectedRecordHistory}=await import('../shared/protected-record-history.mjs');
 const id='a1000000-0000-4000-8000-000000000042',session='synthetic-session';
 const partItems=[{number:'',name:'名稱搜尋'}];
 const summary={model:'SYN',machine:'TOOL',chamber:'A',type:'保養',shift:'未填',status:'待驗證',archived:false,partCount:1,actionCount:1,handoffCount:0,revisionCount:0};
 const match={actions:['動作'],parts:[],partItems,updates:[]};
 const list=await listRecordSummaries(async(sql,values)=>{
   assert.match(sql,/'partItems',doc->'partItems'/);
   assert.match(sql,/'partCount',CASE WHEN jsonb_typeof\(doc->'partItems'\)/);
   assert.equal(values[0],session);
   return {rows:[{allowed:true,current:true,stamp:'a'.repeat(64),id,summary,match,event_at:new Date(created),created_at:new Date(created),event_key:created,created_key:created}]};
 },{q:'名稱搜尋'},{sessionHash:session,collectionScope:'synthetic'});
 assert.deepEqual(list.items.map(x=>x.id),[id]);assert.equal(list.items[0].partCount,1);assert.equal('partItems' in list.items[0],false);
 const detail=await protectedRecordHistory(async(sql,values)=>{
   assert.match(sql,/CASE WHEN jsonb_typeof\(doc->'partItems'\)='array' THEN jsonb_build_object\('partItems',doc->'partItems'\)/);
   assert.equal(values[0],session);
   return {rows:[{allowed:true,stamp:'a'.repeat(64),detail:{id,partItems,parts:[],expectedRevision:0,handoffCount:0}}]};
 },session,'synthetic',{id,archive:[],extraParameters:false,stream:[],cursor:[],kind:'detail'});
 assert.deepEqual(detail.partItems,partItems);
 assert.deepEqual(detail.historyLinks,{revision:null,handoff:null});
});
