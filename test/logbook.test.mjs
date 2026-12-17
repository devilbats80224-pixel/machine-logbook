import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {once} from 'node:events';
import {search,seed,record,canonical} from '../web/core.mjs';
test('live search combines facets, aliases and exact part identifiers',()=>{
 const q={machine:'DEMO-A02',chamber:'B',type:'換件',status:'待驗證'};
 for(const term of ['真空','抽氣慢','base pressure','DEMO OR 042','真空 DEMO-OR-042'])assert.deepEqual(search(seed,{...q,q:term}).map(r=>r.id),['example-1']);
 assert.equal(search(seed,{...q,chamber:'A',q:'真空'}).length,0);
 assert.equal(search(seed,{status:'已復機',q:'已交還'}).length,1);
 assert.equal(search(seed,{q:'其他料號'}).length,0);
});
test('server validates structured fields instead of allowing arbitrary inputs',()=>{
 assert.throws(()=>record({machine:' ',chamber:'B',type:'換件',part:'',action:'x'},'x','2026','demo'));
 assert.throws(()=>record({machine:'DEMO-A02',chamber:'B',type:'換件',part:'',action:' '},'x','2026','demo'));
});
test('simultaneous clients and multiple followups persist without overwriting history',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'logbook-test-')), file=join(dir,'journal.jsonl');
 let proc;
 async function start(){
   proc=spawn(process.execPath,['server.mjs'],{env:{...process.env,LOGBOOK_DATA:file,PORT:'0'}});
   const [buf]=await once(proc.stdout,'data');return 'http://127.0.0.1:'+String(buf).trim();
 }
 async function stop(){proc.kill();await once(proc,'exit');proc=null;}
 const add=(root,path,x,origin)=>fetch(root+path,{method:'POST',headers:{'Content-Type':'application/json',...(origin?{Origin:origin}:{})},body:JSON.stringify(x)});
 try{
   let root=await start();
   const data={machine:'DEMO-A02',chamber:'B',type:'換件',part:'DEMO-002',action:'first'};
   const [a,b]=await Promise.all([add(root,'/api/records',data),add(root,'/api/records',{...data,action:'second'})]);
   assert.equal(a.status,201);assert.equal(b.status,201);const x=await a.json(), y=await b.json();
   assert.notEqual(x.id,y.id);
   const path='/api/records/'+x.id+'/updates';
   assert.equal((await add(root,path,{status:'已復機',note:'first review'},'https://example.com')).status,403);
   assert.equal((await add(root,path,{status:'未排除',note:'first review'})).status,201);
   assert.equal((await add(root,path,{status:'已復機',note:'second review'})).status,201);
   const p='/api/records/'+x.id+'/';
   const edit={model:'示範新機型',machine:'TOOL-NEW',chamber:'PM-7',type:'保養',actions:['corrected','reinstall'],parts:['AA','BB'],eventAt:'2025-10-05T19:20',shift:'夜班',expectedRevision:0};
   assert.equal((await add(root,p+'edit',edit)).status,201);
   assert.equal((await add(root,p+'edit',edit)).status,409);
   assert.equal((await add(root,p+'archive',{expectedRevision:1})).status,201);
   assert.equal((await add(root,path,{status:'已復機',note:'must reject'})).status,409);
   assert.equal((await add(root,p+'restore',{expectedRevision:2})).status,201);
   await stop();root=await start();
   const all=await fetch(root+'/api/records').then(r=>r.json()), current=all.find(r=>r.id===x.id);
   assert.equal(all.length,5);
   assert.deepEqual(current.actions,['corrected','reinstall']);assert.deepEqual(current.parts,['AA','BB']);assert.equal(current.machine,'TOOL-NEW');assert.equal(current.chamber,'PM-7');assert.equal(current.eventAt,'2025-10-05T11:20:00.000Z');assert.equal(current.created,x.created);assert.equal(current.shift,'夜班');assert.equal(current.archived,false);assert.deepEqual(current.revisions[0].previous.actions,['first']);assert.deepEqual(current.revisions.map(v=>v.kind),['edit','archive','restore']);assert.equal(current.status,'已復機');
   assert.deepEqual(current.updates.map(v=>v.note),['first review','second review']);
   assert.equal((await readFile(file,'utf8')).trim().split('\n').length,7);
 }finally{if(proc)await stop();await rm(dir,{recursive:true,force:true});}
});

test('old records keep text, model tabs filter, action and part rows remain independent',()=>{
 const r=canonical({id:'old',created:'2026',machine:'OLD-3',chamber:'B',type:'換件',action:'整段舊紀錄',part:'P-1',status:'待驗證',updates:[]});
 assert.deepEqual(r.parts,['P-1']);assert.deepEqual(r.actions,['整段舊紀錄']);
 const fresh=record({model:'客製型號',machine:'TOOL-MINE',type:'保養',chamber:'A',actions:['拆換','回裝'],parts:['DEMO-K1','DEMO-K2']},'new','2026','test');
 assert.deepEqual(fresh.actions,['拆換','回裝']); assert.deepEqual(fresh.parts,['DEMO-K1','DEMO-K2']);
 assert.equal(search([r,fresh],{q:'回裝 DEMO-K2',model:'客製型號'}).length,1);
 assert.equal(search([r,fresh],{q:'回裝 DEMO-K2',model:'未分類'}).length,0);
});

test('event dates use Taipei midnight and both range boundaries are inclusive',()=>{
 const late={...seed[0],id:'before',eventAt:'2026-11-30T15:59:00.000Z'};
 const early={...seed[0],id:'after',eventAt:'2026-11-30T16:00:00.000Z'};
 const end={...seed[0],id:'end',eventAt:'2026-12-01T15:59:00.000Z'};
 const later={...seed[0],id:'later',eventAt:'2026-12-01T16:00:00.000Z'};
 const r=[late,early,end,later];
 assert.deepEqual(search(r,{dateFrom:'2026-12-01',dateTo:'2026-12-01'}).map(v=>v.id),['end','after']);
 assert.deepEqual(search(r,{dateFrom:'2026-11-30',dateTo:'2026-12-01',chamber:'B',q:'真空'}).map(v=>v.id),['end','after','before']);
 assert.deepEqual(search(r,{dateFrom:'2026-12-02',dateTo:'2026-11-30'}),[]);
});
