import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {once} from 'node:events';
import {search,seed,record} from '../web/core.mjs';
test('live search combines facets, aliases and exact part identifiers',()=>{
 const q={machine:'DEMO-A02',chamber:'B',type:'換件',status:'待驗證'};
 for(const term of ['真空','抽氣慢','base pressure','DEMO OR 042','真空 DEMO-OR-042'])assert.deepEqual(search(seed,{...q,q:term}).map(r=>r.id),['example-1']);
 assert.equal(search(seed,{...q,chamber:'A',q:'真空'}).length,0);
 assert.equal(search(seed,{status:'已復機',q:'已交還'}).length,1);
 assert.equal(search(seed,{q:'其他料號'}).length,0);
});
test('server validates structured fields instead of allowing arbitrary inputs',()=>{
 assert.throws(()=>record({machine:'PRIVATE',chamber:'B',type:'換件',part:'',action:'x'},'x','2026','demo'));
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
   await stop();root=await start();
   const all=await fetch(root+'/api/records').then(r=>r.json()), current=all.find(r=>r.id===x.id);
   assert.equal(all.length,5);
   assert.equal(current.action,'first');assert.equal(current.status,'已復機');
   assert.deepEqual(current.updates.map(v=>v.note),['first review','second review']);
   assert.equal((await readFile(file,'utf8')).trim().split('\n').length,4);
 }finally{if(proc)await stop();await rm(dir,{recursive:true,force:true});}
});
